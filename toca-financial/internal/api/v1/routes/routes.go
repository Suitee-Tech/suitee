package routes

import (
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/pkg/validation"
	_ "github.com/oginoino/toca/toca-financial/docs"
	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/api/v1/handlers"
	"github.com/oginoino/toca/toca-financial/internal/repository"
	"github.com/oginoino/toca/toca-financial/internal/service"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

func SetupRouter(
	cfg config.BaseConfig,
	pgDB *database.PostgresDB,
	eventBus events.EventBus,
	delinquencyService *service.DelinquencyService,
) *gin.Engine {
	// Initialize JWKS for Supabase JWT validation
	if err := auth.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {
		logger.Error("Failed to initialize JWKS", map[string]interface{}{"error": err.Error()})
	}

	_ = validation.InitGin()

	r := gin.New()
	r.Use(gin.Recovery())
	// Use standard Gin logger for now since we don't have a shared middleware package yet
	r.Use(gin.Logger())
	r.Use(metrics.GinMiddleware("toca-financial"))

	r.GET("/metrics", metrics.Handler())

	// Health check (no auth)
	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "toca-financial"})
	})

	// Dependencies
	fiscalRepo := repository.NewFiscalPostgresRepository(pgDB)

	commRepo := repository.NewCommissionPostgresRepository(pgDB)
	commService := service.NewCommissionService(commRepo)
	commHandler := handlers.NewCommissionHandler(commService)

	invRepo := repository.NewInvoicePostgresRepository(pgDB)
	invService := service.NewInvoiceService(invRepo, eventBus)
	invHandler := handlers.NewInvoiceHandler(invService)

	txRepo := repository.NewTransactionPostgresRepository(pgDB)
	txService := service.NewTransactionService(txRepo)
	txHandler := handlers.NewTransactionHandler(txService)

	paymentRepo := repository.NewPaymentPostgresRepository(pgDB)
	// Feature flag mirroring main.go: FINANCIAL_GATEWAY_DISABLED=true força
	// MANUAL mode. Skipamos a inicialização do abacateClient para evitar
	// custos (1 conexão extra) e logs ruidosos sobre API key ausente.
	gatewayDisabled := strings.EqualFold(os.Getenv("FINANCIAL_GATEWAY_DISABLED"), "true")

	var paymentGateway service.AbacatePayGateway
	var payoutGateway service.PayoutGateway
	var subscriptionGateway service.SubscriptionGateway
	gatewayConfigured := false
	if !gatewayDisabled {
		abacateClient, abacateErr := abacate.New(os.Getenv("PAYMENT_GATEWAY_API_KEY"))
		if abacateErr != nil {
			logger.Error("Failed to initialize Abacate Pay client", map[string]interface{}{"error": abacateErr.Error()})
		}
		// A typed-nil *abacate.Client would defeat the gateway nil-checks inside
		// the services, so only assign the interfaces when the client is real.
		if abacateClient != nil {
			paymentGateway = abacateClient
			payoutGateway = abacateClient
			subscriptionGateway = abacateClient
			gatewayConfigured = true
		}
	}
	gatewayStatusService := service.NewGatewayStatusService(gatewayDisabled, gatewayConfigured)
	gatewayStatusHandler := handlers.NewGatewayStatusHandler(gatewayStatusService)
	paymentService := service.NewPaymentService(paymentRepo, paymentGateway)
	paymentHandler := handlers.NewPaymentHandler(paymentService)

	abacateWebhookEventRepo := repository.NewAbacateWebhookEventPostgresRepository(pgDB)
	abacateWebhookService := service.NewAbacateWebhookService(abacateWebhookEventRepo, paymentService)
	abacateWebhookHandler := handlers.NewAbacateWebhookHandler(
		abacateWebhookService,
		os.Getenv("ABACATEPAY_WEBHOOK_SECRET"),
		os.Getenv("ABACATEPAY_WEBHOOK_ALLOWED_IPS"),
	)

	withdrawalRepo := repository.NewWithdrawalPostgresRepository(pgDB)
	withdrawalService := service.NewWithdrawalService(withdrawalRepo, payoutGateway)
	withdrawalHandler := handlers.NewWithdrawalHandler(withdrawalService)
	// Let the Abacate Pay webhook settle payouts (payout.done / payout.failed).
	abacateWebhookService.SetWithdrawalResolver(withdrawalService)

	// Platform plan subscriptions — status tracked for a soft-warning banner.
	platformSubRepo := repository.NewPlatformSubscriptionPostgresRepository(pgDB)
	platformSubService := service.NewPlatformSubscriptionService(platformSubRepo, subscriptionGateway)
	platformSubHandler := handlers.NewPlatformSubscriptionHandler(platformSubService)
	// subscription.* webhooks re-sync platform subscription statuses.
	abacateWebhookService.SetSubscriptionResolver(platformSubService)

	// Consolidated financial reports (read-only aggregates).
	financialReportRepo := repository.NewFinancialReportPostgresRepository(pgDB)
	financialReportService := service.NewFinancialReportService(financialReportRepo)
	financialReportHandler := handlers.NewFinancialReportHandler(financialReportService)

	chargeRepo := repository.NewChargePostgresRepository(pgDB)
	rentalConfigRepo := repository.NewRentalChargeConfigPostgresRepository(pgDB)
	rentalConfigService := service.NewRentalChargeConfigService(rentalConfigRepo, chargeRepo, paymentGateway, clients.NewDealClient())
	rentalConfigService.SetCrmClient(clients.NewCrmClient())
	rentalConfigHandler := handlers.NewRentalChargeConfigHandler(rentalConfigService)

	chargeService := service.NewChargeService(chargeRepo, paymentGateway, rentalConfigRepo).
		WithEventBus(eventBus)
	// Wire downstream clients for the Notify flow. Both are nil-safe inside
	// the service, so missing envs degrade gracefully instead of crashing.
	chargeService.SetCommClient(clients.NewCommClient())
	chargeService.SetCrmClient(clients.NewCrmClient())
	chargeHandler := handlers.NewChargeHandler(chargeService)
	// Let the Abacate Pay webhook reconcile charge payments (billing.paid).
	abacateWebhookService.SetChargeResolver(chargeService)

	// Phase 5.1 — Rental aggregate + portal-scoped handler. Reuses the same
	// rentalRepo/service the contract.signed event handler builds; this
	// router-time instance just wires the HTTP entrypoints.
	rentalRepo := repository.NewRentalPostgresRepository(pgDB)
	rentalService := service.NewRentalService(rentalRepo, eventBus)
	crossRepo := repository.NewCrossPostgresRepository(pgDB)
	portalRentalHandler := handlers.NewPortalRentalHandler(rentalService, crossRepo)
	// Phase 4 admin handler — powers /rentals + /rentals/:id used by
	// LeadDetails > Locações and the admin RentalDetails page.
	rentalHandler := handlers.NewRentalHandler(rentalService)

	transferRepo := repository.NewTransferPostgresRepository(pgDB)

	// FiscalService usa o repositório de transfers para reconstruir, a
	// partir dos repasses, as operações de locação do TXT da DIMOB (#418)
	// e os totais anuais por proprietário dos informes (#419);
	// WithCrmClient resolve o nome do proprietário.
	fiscalService := service.NewFiscalService(fiscalRepo).
		WithTransferLister(transferRepo).
		WithCrmClient(clients.NewCrmClient())
	fiscalHandler := handlers.NewFiscalHandler(fiscalService)

	// WithEventBus habilita publicação de transfer.processed (#461) —
	// trigger para toca-comm notificar o owner via portal/email/push.
	transferService := service.NewTransferService(transferRepo).WithEventBus(eventBus)
	transferHandler := handlers.NewTransferHandler(transferService)
	// Reuses the same deal-client used by the delinquency engine to enrich
	// the receipt PDF with contract metadata. CRM client adds the owner
	// lead's name + documentation so the demonstrativo prints real names.
	transferHandler.SetDealClient(clients.NewDealClient())
	transferHandler.SetCrmClient(clients.NewCrmClient())

	// Portal-scoped variant — valida account_id antes de devolver transfer
	// ou renderizar receipt PDF (#455/#465 — LGPD guard). Compartilha o
	// mesmo service + clients do handler admin.
	portalTransferHandler := handlers.NewPortalTransferHandler(transferService, crossRepo)
	portalTransferHandler.SetDealClient(clients.NewDealClient())
	portalTransferHandler.SetCrmClient(clients.NewCrmClient())

	// Portal-scoped charges (#460) — gate por account_id via crossRepo.
	// Compartilha o chargeService usado pelo handler admin.
	portalChargeHandler := handlers.NewPortalChargeHandler(chargeService, crossRepo)

	// Portal-scoped informes (#419/#459) — owner consulta e baixa o
	// próprio Informe de Rendimentos. Mesmo guard LGPD por account_id.
	portalInformeHandler := handlers.NewPortalInformeHandler(fiscalService, crossRepo)

	collectionRepo := repository.NewCollectionPostgresRepository(pgDB)
	collectionService := service.NewCollectionService(collectionRepo)
	collectionHandler := handlers.NewCollectionHandler(collectionService)

	utilityAccountRepo := repository.NewUtilityAccountPostgresRepository(pgDB)
	utilityAccountService := service.NewUtilityAccountService(utilityAccountRepo)
	utilityAccountHandler := handlers.NewUtilityAccountHandler(utilityAccountService)
	utilityChargeHandler := handlers.NewUtilityChargeHandler(chargeService, utilityAccountService)

	// End-to-end billing feature handlers.
	saleBillingPlanRepo := repository.NewSaleBillingPlanPostgresRepository(pgDB)
	saleBillingPlanDraftRepo := repository.NewSaleBillingPlanDraftPostgresRepository(pgDB)
	saleBillingPlanService := service.NewSaleBillingPlanService(saleBillingPlanRepo, chargeService, paymentGateway).
		WithDraftRepo(saleBillingPlanDraftRepo)
	saleBillingPlanHandler := handlers.NewSaleBillingPlanHandler(saleBillingPlanService)

	payoutOrderRepo := repository.NewPayoutOrderPostgresRepository(pgDB)
	payoutOrderService := service.NewPayoutOrderService(payoutOrderRepo)
	payoutOrchestration := service.NewPayoutOrchestrationService(payoutOrderRepo, chargeRepo, clients.NewDealClient())
	payoutOrderHandler := handlers.NewPayoutOrderHandler(payoutOrderService, payoutOrchestration)

	reminderRuleRepo := repository.NewReminderRulePostgresRepository(pgDB)
	reminderRuleService := service.NewReminderRuleService(reminderRuleRepo, chargeRepo)
	// Wire the charge service in so the engine can fire reminders. Using a
	// setter avoids the init-time cycle that would happen if the
	// constructors were chained.
	reminderRuleService.SetChargeService(chargeService)
	reminderRuleHandler := handlers.NewReminderRuleHandler(reminderRuleService)

	delinquencyHandler := handlers.NewDelinquencyHandler(delinquencyService)

	// Phase 6 (end-to-end financial) — handlers novos. Tenant settings
	// alimenta defaults financeiros; commission rules expõe a tabela por
	// role; proof upload serve o bucket de comprovantes; owner statement
	// agrega o demonstrativo mensal (admin + portal).
	tenantSettingsRepo := repository.NewTenantFinancialSettingsPostgresRepository(pgDB)
	tenantSettingsService := service.NewTenantFinancialSettingsService(tenantSettingsRepo)
	tenantSettingsHandler := handlers.NewTenantFinancialSettingsHandler(tenantSettingsService)

	// FASE D — TransferChargeHook: cada charge marcada paga dispara
	// a criação do OwnerTransfer mensal idempotente em
	// (tenant, contract, reference_month), fechando o ciclo
	// end-to-end sem depender do webhook do gateway. tenantSettings
	// é o source-of-truth do AdminFeePct (default 10%).
	transferChargeHook := service.NewTransferChargeHook(transferService, tenantSettingsService)
	chargeService.SetTransferHook(transferChargeHook)

	commissionRulesRepo := repository.NewTenantCommissionRulesPostgresRepository(pgDB)
	commissionRulesService := service.NewCommissionRulesService(commissionRulesRepo)
	commissionRulesHandler := handlers.NewCommissionRulesHandler(commissionRulesService)

	ownerStatementService := service.NewOwnerStatementService(transferRepo)
	ownerStatementHandler := handlers.NewOwnerStatementHandler(ownerStatementService, crossRepo)

	// Financial preview engine — read-only, projeta o ciclo financeiro
	// (charges + commissions + transfers) antes da assinatura. Sem
	// efeito colateral; reusa BuildChargesPreview dos services já
	// construídos acima e ResolveBrokerCommissionShares do event_handler.
	financialPreviewService := service.NewFinancialPreviewService(
		clients.NewDealClient(),
		rentalConfigService,
		saleBillingPlanService,
		commissionRulesService,
		tenantSettingsService,
		gatewayDisabled,
	)
	financialPreviewHandler := handlers.NewFinancialPreviewHandler(financialPreviewService)

	// Optional: Supabase storage para proofs. Quando as envs não estão
	// configuradas, registra o handler com storage=nil e o endpoint
	// devolve 500 explicativo no upload (feature flag-friendly).
	var proofUploadHandler *handlers.ProofUploadHandler
	if supURL, supKey := os.Getenv("SUPABASE_URL"), os.Getenv("SUPABASE_SERVICE_ROLE_KEY"); supURL != "" && supKey != "" {
		if sup, sErr := storage.NewSupabaseStorage(storage.SupabaseConfig{URL: supURL, ServiceRoleKey: supKey}); sErr == nil {
			proofUploadHandler = handlers.NewProofUploadHandler(sup)
		} else {
			logger.Warn("supabase storage init failed; proofs upload disabled", "error", sErr.Error())
		}
	} else {
		logger.Warn("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY ausentes; /proofs desabilitado")
	}

	permissionProvider := auth.NewCorePermissionProvider(clients.NewCoreClient())

	// API V1
	v1 := r.Group("/api/v1")

	// Swagger
	v1.GET("/swagger/*any", auth.InternalOrMiddleware(auth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}), auth.RejectFunctionalRole("cliente"), ginSwagger.WrapHandler(swaggerFiles.Handler))

	internalFinancial := v1.Group("/financial/internal")
	internalFinancial.Use(auth.RequireInternalKey())
	{
		internalFinancial.GET("/deals/:id/charges", chargeHandler.ListInternalCharges)
	}

	// Phase 5.1 — Client portal routes. Distinct from `secured` because
	// these endpoints are scoped to authenticated clients (functional_role=
	// cliente) and gate access by JWT account_id rather than admin
	// permissions. See PortalRentalHandler.ListMine for the resolution
	// flow (account_id → leads → rentals).
	clientPortal := v1.Group("/client-portal")
	clientPortal.Use(auth.InternalOrMiddleware(auth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}), auth.RequireFunctionalRole("cliente"))
	{
		clientPortal.GET("/rentals", portalRentalHandler.ListMine)

		// Portal owner — repasses próprios (gate por account_id).
		// LGPD: cada handler valida que o transfer pertence a um lead
		// do account do caller antes de retornar dados/PDF.
		clientPortal.GET("/transfers", portalTransferHandler.ListMine)
		clientPortal.GET("/transfers/:id", portalTransferHandler.GetMine)
		clientPortal.GET("/transfers/:id/receipt", portalTransferHandler.ReceiptMine)

		// Portal charges (#460) — tenant/owner consultam charges das próprias
		// locações. Filtragem por leads do account_id evita vazamento.
		clientPortal.GET("/charges", portalChargeHandler.ListMine)
		clientPortal.GET("/charges/:id", portalChargeHandler.GetMine)

		// Portal informes (#419/#459) — owner consulta e baixa o próprio
		// Informe de Rendimentos (declaração para IR).
		clientPortal.GET("/informes", portalInformeHandler.ListMine)
		clientPortal.GET("/informes/:id/pdf", portalInformeHandler.DownloadMine)

		// Phase 6 — demonstrativo mensal portal (proprietário consulta o
		// próprio mês). LGPD guard interno via crossRepo.LeadIDsForAccount.
		clientPortal.GET("/owner-statements", ownerStatementHandler.GetMine)

		// Phase 6 — QR + recibo no portal. Reuso dos handlers admin com
		// guard de account_id via portalChargeHandler.
		clientPortal.GET("/charges/:id/qr", portalChargeHandler.GetQRMine)
		clientPortal.GET("/charges/:id/receipt", portalChargeHandler.GetReceiptMine)
	}

	secured := v1.Group("")
	secured.Use(auth.InternalOrMiddleware(auth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}), auth.RejectFunctionalRole("cliente"))

	// Gateway status — alimenta o banner "Modo manual ativo" do frontend.
	// Não exige permissão específica: qualquer operador autenticado precisa
	// saber se o sistema está em GATEWAY ou MANUAL mode antes de emitir
	// cobranças (a UX da emissão muda de acordo).
	financial := secured.Group("/financial")
	{
		financial.GET("/gateway-status", gatewayStatusHandler.Get)
	}

	// Financial preview — projeção do ciclo financeiro (charges +
	// commissions + transfers) sem persistir nada. Alimenta a aba
	// "Financeiro (Prévia)" da esteira antes do contract.signed.
	financialPreview := secured.Group("/financial-preview")
	{
		financialPreview.GET("/deals/:id", auth.RequirePermission(permissionProvider, "finance:read"), financialPreviewHandler.PreviewByDeal)
		financialPreview.GET("/contracts/:id", auth.RequirePermission(permissionProvider, "finance:read"), financialPreviewHandler.PreviewByContract)
	}

	commissions := secured.Group("/commissions")
	{
		commissions.POST("", auth.RequirePermission(permissionProvider, "finance:write"), commHandler.Create)
		commissions.GET("", auth.RequirePermission(permissionProvider, "finance:read"), commHandler.List)
		commissions.GET("/:id", auth.RequirePermission(permissionProvider, "finance:read"), commHandler.GetByID)
		// Phase 6 — fluxo CRUD completo de commission
		commissions.GET("/by-deal/:dealId", auth.RequirePermission(permissionProvider, "finance:read"), commHandler.ListByDeal)
		commissions.GET("/by-broker/:brokerId", auth.RequirePermission(permissionProvider, "finance:read"), commHandler.ListByBroker)
		commissions.POST("/:id/approve", auth.RequirePermission(permissionProvider, "finance:write"), commHandler.ApproveCommission)
		commissions.POST("/:id/pay", auth.RequirePermission(permissionProvider, "finance:write"), commHandler.MarkPaid)
		commissions.POST("/:id/cancel", auth.RequirePermission(permissionProvider, "finance:write"), commHandler.CancelCommission)
		commissions.POST("/:id/deductions", auth.RequirePermission(permissionProvider, "finance:write"), commHandler.AddDeduction)
		commissions.DELETE("/:id/deductions/:index", auth.RequirePermission(permissionProvider, "finance:write"), commHandler.RemoveDeduction)
	}

	// Phase 6 — tenant financial settings (defaults aplicados em runtime)
	financialSettings := secured.Group("/financial-settings")
	{
		financialSettings.GET("", auth.RequirePermission(permissionProvider, "finance:read"), tenantSettingsHandler.Get)
		financialSettings.PUT("", auth.RequirePermission(permissionProvider, "finance:write"), tenantSettingsHandler.Update)
	}

	// Phase 6 — tabela de comissão por role (substitui hardcoded 30/20/50)
	commissionRules := secured.Group("/commission-rules")
	{
		commissionRules.GET("", auth.RequirePermission(permissionProvider, "finance:read"), commissionRulesHandler.Get)
		commissionRules.PUT("", auth.RequirePermission(permissionProvider, "finance:write"), commissionRulesHandler.Update)
	}

	// Phase 6 — comprovantes financeiros (payout/charge/commission)
	if proofUploadHandler != nil {
		proofs := secured.Group("/proofs")
		{
			proofs.POST("", auth.RequirePermission(permissionProvider, "finance:write"), proofUploadHandler.Upload)
		}
	}

	// Phase 6 — demonstrativo mensal do proprietário (admin scope)
	ownerStatements := secured.Group("/owner-statements")
	{
		ownerStatements.GET("/:ownerLeadId", auth.RequirePermission(permissionProvider, "finance:read"), ownerStatementHandler.GetAdmin)
	}

	// Platform subscription — the GET endpoints power an org-wide warning
	// banner and are open to any authenticated tenant user (never gate
	// access); subscribing and syncing require finance:write.
	platformSub := secured.Group("/platform-subscription")
	{
		platformSub.GET("", platformSubHandler.GetStatus)
		platformSub.GET("/plans", platformSubHandler.ListPlans)
		platformSub.POST("/subscribe", auth.RequirePermission(permissionProvider, "finance:write"), platformSubHandler.Subscribe)
		platformSub.POST("/sync", auth.RequirePermission(permissionProvider, "finance:write"), platformSubHandler.Sync)
	}

	reports := secured.Group("/reports")
	{
		reports.GET("/financial/summary", auth.RequirePermission(permissionProvider, "finance:read"), financialReportHandler.Summary)
		// Phase 6 — dashboard (DRE + cashflow + KPIs)
		reports.GET("/financial/dre", auth.RequirePermission(permissionProvider, "finance:read"), financialReportHandler.DRE)
		reports.GET("/financial/cashflow", auth.RequirePermission(permissionProvider, "finance:read"), financialReportHandler.CashFlow)
		reports.GET("/financial/kpis", auth.RequirePermission(permissionProvider, "finance:read"), financialReportHandler.KPIs)
	}

	invoices := secured.Group("/invoices")
	{
		invoices.POST("", auth.RequirePermission(permissionProvider, "finance:write"), invHandler.Create)
		invoices.GET("", auth.RequirePermission(permissionProvider, "finance:read"), invHandler.List)
		invoices.GET("/:id", auth.RequirePermission(permissionProvider, "finance:read"), invHandler.GetByID)
		invoices.POST("/:id/pay", auth.RequirePermission(permissionProvider, "finance:write"), invHandler.Pay)
	}

	transactions := secured.Group("/transactions")
	{
		transactions.POST("", auth.RequirePermission(permissionProvider, "finance:write"), txHandler.Create)
		transactions.GET("", auth.RequirePermission(permissionProvider, "finance:read"), txHandler.List)
		transactions.GET("/:id", auth.RequirePermission(permissionProvider, "finance:read"), txHandler.GetByID)
		transactions.PUT("/:id", auth.RequirePermission(permissionProvider, "finance:write"), txHandler.Update)
		transactions.DELETE("/:id", auth.RequirePermission(permissionProvider, "finance:delete"), txHandler.Delete)
	}

	charges := secured.Group("/charges")
	{
		charges.POST("", auth.RequirePermission(permissionProvider, "charges:write"), chargeHandler.Create)
		charges.GET("", auth.RequirePermission(permissionProvider, "charges:read"), chargeHandler.List)
		charges.GET("/overdue", auth.RequirePermission(permissionProvider, "charges:read"), chargeHandler.ListOverdue)
		charges.GET("/:id", auth.RequirePermission(permissionProvider, "charges:read"), chargeHandler.GetByID)
		charges.PUT("/:id", auth.RequirePermission(permissionProvider, "charges:write"), chargeHandler.Update)
		charges.POST("/:id/pay", auth.RequirePermission(permissionProvider, "charges:write"), chargeHandler.Pay)
		charges.POST("/:id/notify", auth.RequirePermission(permissionProvider, "charges:write"), chargeHandler.Notify)
		// Phase 6 — receipt PDF, QR PIX, reconciliação manual
		charges.GET("/:id/receipt", auth.RequirePermission(permissionProvider, "charges:read"), chargeHandler.GetReceipt)
		charges.GET("/:id/qr", auth.RequirePermission(permissionProvider, "charges:read"), chargeHandler.GetQR)
		charges.POST("/:id/reconcile-manual", auth.RequirePermission(permissionProvider, "finance:write"), chargeHandler.ReconcileManual)
		charges.POST("/:id/cancel", auth.RequirePermission(permissionProvider, "finance:write"), chargeHandler.CancelCharge)
	}

	// FASE 4 (integração total) — security-deposit acerto. The front office
	// rescisão modal queries this endpoint to pre-fill devolução vs. dedução.
	contractsRoutes := secured.Group("/contracts")
	{
		contractsRoutes.GET("/:id/security-deposit-balance", auth.RequirePermission(permissionProvider, "charges:read"), chargeHandler.SecurityDepositBalance)
	}

	// Phase 4 admin rental endpoints. Reuses existing `rentals:read` /
	// `rentals:write` permissions defined in pkg/auth/permission_catalog.go.
	rentals := secured.Group("/rentals")
	{
		rentals.GET("", auth.RequirePermission(permissionProvider, "rentals:read"), rentalHandler.List)
		rentals.GET("/:id", auth.RequirePermission(permissionProvider, "rentals:read"), rentalHandler.GetByID)
	}

	utilityAccounts := secured.Group("/utility-accounts")
	{
		utilityAccounts.POST("", auth.RequirePermission(permissionProvider, "charges:write"), utilityAccountHandler.Create)
		utilityAccounts.GET("", auth.RequirePermission(permissionProvider, "charges:read"), utilityAccountHandler.List)
		utilityAccounts.GET("/:id", auth.RequirePermission(permissionProvider, "charges:read"), utilityAccountHandler.GetByID)
		utilityAccounts.PUT("/:id", auth.RequirePermission(permissionProvider, "charges:write"), utilityAccountHandler.Update)
		utilityAccounts.DELETE("/:id", auth.RequirePermission(permissionProvider, "charges:write"), utilityAccountHandler.Delete)
		// VARIABLE_SEPARATE accounts (água/luz por consumo): operator
		// posts the month's amount and the handler emits a standalone
		// TypeUtility charge.
		utilityAccounts.POST("/:id/charge", auth.RequirePermission(permissionProvider, "charges:write"), utilityChargeHandler.Create)
	}

	// Sale billing plan + payout orders — end-to-end billing feature.
	saleBillingPlans := secured.Group("/sale-billing-plans")
	{
		saleBillingPlans.POST("/contracts/:id", auth.RequirePermission(permissionProvider, "charges:write"), saleBillingPlanHandler.Create)
		saleBillingPlans.GET("/contracts/:id", auth.RequirePermission(permissionProvider, "charges:read"), saleBillingPlanHandler.GetByContract)
		// Drafts pré-assinatura: gravados pelo operador na esteira;
		// consumidos pelo contract.signed handler via CreateFromDraft.
		saleBillingPlans.POST("/drafts/deals/:id", auth.RequirePermission(permissionProvider, "charges:write"), saleBillingPlanHandler.UpsertDraft)
		saleBillingPlans.GET("/drafts/deals/:id", auth.RequirePermission(permissionProvider, "charges:read"), saleBillingPlanHandler.GetDraft)
	}

	payoutOrders := secured.Group("/payout-orders")
	{
		payoutOrders.GET("", auth.RequirePermission(permissionProvider, "finance:read"), payoutOrderHandler.List)
		payoutOrders.GET("/:id", auth.RequirePermission(permissionProvider, "finance:read"), payoutOrderHandler.GetByID)
		payoutOrders.POST("/:id/approve", auth.RequirePermission(permissionProvider, "finance:approve_transfer"), payoutOrderHandler.Approve)
		payoutOrders.POST("/:id/mark-paid", auth.RequirePermission(permissionProvider, "finance:approve_transfer"), payoutOrderHandler.MarkPaid)
		payoutOrders.POST("/:id/cancel", auth.RequirePermission(permissionProvider, "finance:write"), payoutOrderHandler.Cancel)
		payoutOrders.POST("/group", auth.RequirePermission(permissionProvider, "finance:write"), payoutOrderHandler.Group)
		// Admin-only "recompute splits" hook — used when commission rules
		// were corrected after the charge cleared.
		payoutOrders.POST("/charges/:id/recompute", auth.RequirePermission(permissionProvider, "finance:approve_transfer"), payoutOrderHandler.RecomputeForCharge)
	}

	reminderRules := secured.Group("/reminder-rules")
	{
		reminderRules.POST("", auth.RequirePermission(permissionProvider, "charges:write"), reminderRuleHandler.Create)
		reminderRules.GET("", auth.RequirePermission(permissionProvider, "charges:read"), reminderRuleHandler.List)
		reminderRules.GET("/:id", auth.RequirePermission(permissionProvider, "charges:read"), reminderRuleHandler.GetByID)
		reminderRules.PUT("/:id", auth.RequirePermission(permissionProvider, "charges:write"), reminderRuleHandler.Update)
		reminderRules.DELETE("/:id", auth.RequirePermission(permissionProvider, "charges:write"), reminderRuleHandler.Delete)
		reminderRules.POST("/run-now", auth.RequirePermission(permissionProvider, "charges:write"), reminderRuleHandler.RunNow)
	}

	rentalChargeConfigs := secured.Group("/rental-charge-configs")
	{
		rentalChargeConfigs.POST("", auth.RequirePermission(permissionProvider, "charges:write"), rentalConfigHandler.Create)
		rentalChargeConfigs.GET("/by-contract/:contract_id", auth.RequirePermission(permissionProvider, "charges:read"), rentalConfigHandler.GetByContractID)
		rentalChargeConfigs.GET("/:id", auth.RequirePermission(permissionProvider, "charges:read"), rentalConfigHandler.GetByID)
		rentalChargeConfigs.PUT("/:id", auth.RequirePermission(permissionProvider, "charges:write"), rentalConfigHandler.Update)
		rentalChargeConfigs.POST("/:id/generate-charges", auth.RequirePermission(permissionProvider, "charges:write"), rentalConfigHandler.GenerateCharges)
		rentalChargeConfigs.POST("/:id/bundled-items", auth.RequirePermission(permissionProvider, "charges:write"), rentalConfigHandler.UpdateBundledItems)
	}

	transfers := secured.Group("/transfers")
	{
		transfers.POST("", auth.RequirePermission(permissionProvider, "finance:write"), transferHandler.Create)
		transfers.GET("", auth.RequirePermission(permissionProvider, "finance:read"), transferHandler.List)
		transfers.GET("/:id", auth.RequirePermission(permissionProvider, "finance:read"), transferHandler.GetByID)
		transfers.POST("/:id/approve", auth.RequirePermission(permissionProvider, "finance:approve_transfer"), transferHandler.Approve)
		transfers.POST("/:id/process", auth.RequirePermission(permissionProvider, "finance:approve_transfer"), transferHandler.Process)
		transfers.GET("/:id/receipt", auth.RequirePermission(permissionProvider, "finance:read"), transferHandler.Receipt)
	}

	// Agency withdrawals ("saque da imobiliária"). Money movement, so approve
	// and submit reuse the high-trust finance:approve_transfer permission.
	withdrawals := secured.Group("/withdrawals")
	{
		withdrawals.POST("", auth.RequirePermission(permissionProvider, "finance:write"), withdrawalHandler.Request)
		withdrawals.GET("", auth.RequirePermission(permissionProvider, "finance:read"), withdrawalHandler.List)
		withdrawals.GET("/:id", auth.RequirePermission(permissionProvider, "finance:read"), withdrawalHandler.GetByID)
		withdrawals.POST("/:id/approve", auth.RequirePermission(permissionProvider, "finance:approve_transfer"), withdrawalHandler.Approve)
		withdrawals.POST("/:id/submit", auth.RequirePermission(permissionProvider, "finance:approve_transfer"), withdrawalHandler.Submit)
		withdrawals.POST("/:id/cancel", auth.RequirePermission(permissionProvider, "finance:write"), withdrawalHandler.Cancel)
	}

	collections := secured.Group("/collections")
	{
		collections.POST("", auth.RequirePermission(permissionProvider, "charges:write"), collectionHandler.Create)
		collections.GET("", auth.RequirePermission(permissionProvider, "charges:read"), collectionHandler.List)
		collections.GET("/:id", auth.RequirePermission(permissionProvider, "charges:read"), collectionHandler.GetByID)
		collections.PUT("/:id", auth.RequirePermission(permissionProvider, "charges:write"), collectionHandler.Update)
		collections.POST("/:id/actions", auth.RequirePermission(permissionProvider, "charges:write"), collectionHandler.AddAction)
		collections.POST("/:id/judicial", auth.RequirePermission(permissionProvider, "charges:write"), collectionHandler.SetJudicial)
		collections.GET("/:id/judicial", auth.RequirePermission(permissionProvider, "charges:read"), collectionHandler.GetJudicial)
		collections.POST("/:id/guarantee", auth.RequirePermission(permissionProvider, "charges:write"), collectionHandler.ActivateGuarantee)
		collections.GET("/:id/guarantee", auth.RequirePermission(permissionProvider, "charges:read"), collectionHandler.GetGuarantee)
		collections.PUT("/:id/guarantee/status", auth.RequirePermission(permissionProvider, "charges:write"), collectionHandler.UpdateGuaranteeStatus)
	}

	delinquency := secured.Group("/delinquency")
	{
		delinquency.GET("/dashboard", auth.RequirePermission(permissionProvider, "charges:read"), delinquencyHandler.GetDashboard)
		delinquency.GET("/aging", auth.RequirePermission(permissionProvider, "charges:read"), delinquencyHandler.GetAgingReport)
		delinquency.GET("/stats", auth.RequirePermission(permissionProvider, "charges:read"), delinquencyHandler.GetStats)
		delinquency.POST("/process", auth.RequirePermission(permissionProvider, "charges:write"), delinquencyHandler.ProcessManual)
	}

	payments := secured.Group("/payments")
	{
		payments.POST("", auth.RequirePermission(permissionProvider, "finance:write"), paymentHandler.CreatePayment)
		payments.GET("/:id", auth.RequirePermission(permissionProvider, "finance:read"), paymentHandler.GetPaymentStatus)
		payments.POST("/:id/cancel", auth.RequirePermission(permissionProvider, "finance:write"), paymentHandler.CancelPayment)
	}

	fiscal := secured.Group("/fiscal")
	{
		fiscal.GET("/calendar", auth.RequirePermission(permissionProvider, "fiscal:read"), fiscalHandler.GetCalendar)
		fiscal.GET("/dimob/:year", auth.RequirePermission(permissionProvider, "fiscal:read"), fiscalHandler.GetDimobStatus)
		fiscal.GET("/dimob/:year/file", auth.RequirePermission(permissionProvider, "fiscal:read"), fiscalHandler.DownloadDimob)
		fiscal.POST("/dimob/generate", auth.RequirePermission(permissionProvider, "fiscal:generate"), fiscalHandler.GenerateDimob)
		fiscal.GET("/nfse", auth.RequirePermission(permissionProvider, "fiscal:read"), fiscalHandler.ListNfse)
		fiscal.POST("/nfse", auth.RequirePermission(permissionProvider, "fiscal:generate"), fiscalHandler.IssueNfse)
		fiscal.GET("/informes", auth.RequirePermission(permissionProvider, "fiscal:read"), fiscalHandler.ListInformes)
		fiscal.GET("/informes/:id/pdf", auth.RequirePermission(permissionProvider, "fiscal:read"), fiscalHandler.DownloadInformePDF)
		fiscal.POST("/informes/generate", auth.RequirePermission(permissionProvider, "fiscal:generate"), fiscalHandler.GenerateInformes)
		fiscal.GET("/reports", auth.RequirePermission(permissionProvider, "fiscal:read"), fiscalHandler.ListReports)
		fiscal.GET("/reports/:id/download", auth.RequirePermission(permissionProvider, "fiscal:read"), fiscalHandler.DownloadReport)
	}

	// Webhooks (No auth middleware — gated by HMAC signature + secret inside the handler)
	webhooks := r.Group("/api/v1/webhooks")
	{
		webhooks.POST("/abacatepay", abacateWebhookHandler.Receive)
	}

	return r
}
