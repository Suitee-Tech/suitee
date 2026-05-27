package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/oginoino/toca/pkg/tracing"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/logger"
	pkgmw "github.com/oginoino/toca/pkg/middleware"
	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/api/v1/routes"
	"github.com/oginoino/toca/toca-financial/internal/repository"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

// @title           Toca Financial API
// @version         1.0
// @description     Financial service for Toca ecosystem
// @termsOfService  http://swagger.io/terms/

// @contact.name   API Support
// @contact.url    http://www.swagger.io/support
// @contact.email  support@swagger.io

// @license.name  Apache 2.0
// @license.url   http://www.apache.org/licenses/LICENSE-2.0.html

// @host      localhost:8085
// @BasePath  /api/v1

// @securityDefinitions.apikey BearerAuth
// @in header
// @name Authorization

func main() {

	// Initialize OpenTelemetry
	shutdown, err := tracing.InitProvider("toca-financial")
	if err == nil {
		defer func() { _ = shutdown(context.Background()) }()
	} else {
		log.Printf("Failed to initialize OpenTelemetry: %v", err)
	}
	// Load configuration
	cfg := config.LoadBaseConfig()

	// Setup Logger
	logger.Setup(logger.Config{
		Level:  "info",
		Format: "json",
	})
	logger.Info("Starting financial service", "port", cfg.Port)

	// Context with cancellation
	_, cancel := context.WithCancel(context.Background())
	defer cancel()

	pgDB, err := database.ConnectPostgres(context.Background(), cfg.Database)
	if err != nil {
		logger.Error("Failed to connect to Postgres", "error", err)
		os.Exit(1)
	}
	defer pgDB.Close()
	logger.Info("Connected to Postgres database", "name", cfg.Database.Name)

	// Audit recorder for Rental + Invoice mutations.
	audit.SetDefault(audit.NewRecorder(pgDB))

	// Setup Services (needed for event handler)
	commRepo := repository.NewCommissionPostgresRepository(pgDB)
	commService := service.NewCommissionService(commRepo)

	// Feature flag: FINANCIAL_GATEWAY_DISABLED=true desliga o gateway
	// (Abacate Pay). Nenhum checkout é criado, o reconciliation engine
	// não inicia e o GET /financial/gateway-status reporta MANUAL —
	// alimenta o banner do frontend. Default false preserva produção.
	gatewayDisabled := strings.EqualFold(os.Getenv("FINANCIAL_GATEWAY_DISABLED"), "true")

	var paymentGateway service.AbacatePayGateway
	if !gatewayDisabled {
		abacateClient, abacateErr := abacate.New(os.Getenv("PAYMENT_GATEWAY_API_KEY"))
		if abacateErr != nil {
			logger.Error("Failed to initialize Abacate Pay client", "error", abacateErr.Error())
		}
		if abacateClient != nil {
			paymentGateway = abacateClient
		}
	} else {
		logger.Info("Payment gateway disabled by FINANCIAL_GATEWAY_DISABLED=true; running in MANUAL mode")
	}

	chargeRepo := repository.NewChargePostgresRepository(pgDB)
	rentalConfigRepo := repository.NewRentalChargeConfigPostgresRepository(pgDB)
	rentalConfigService := service.NewRentalChargeConfigService(rentalConfigRepo, chargeRepo, paymentGateway, clients.NewDealClient())
	rentalConfigService.SetCrmClient(clients.NewCrmClient())

	// Phase 2.6 — consolidated Rental aggregate. Wired through to the
	// contract.signed handler so a Rental row is created next to the
	// existing rental_charge_config when a RENT contract is signed. The
	// service is built inside the rb branch below once the event bus
	// exists, so we only declare the repo here.
	rentalRepo := repository.NewRentalPostgresRepository(pgDB)

	chargeService := service.NewChargeService(chargeRepo, paymentGateway, rentalConfigRepo)

	// End-to-end billing feature (sale plans + payout orchestration):
	//   - SaleBillingPlanService pre-generates the SALE installments at
	//     contract.signed.
	//   - PayoutOrderService is the operator-driven CRUD over manual
	//     splits/repasses.
	//   - PayoutOrchestrationService materializes payout_orders when a
	//     charge transitions to PAID (wired into the invoice.paid handler).
	saleBillingPlanRepo := repository.NewSaleBillingPlanPostgresRepository(pgDB)
	saleBillingPlanDraftRepo := repository.NewSaleBillingPlanDraftPostgresRepository(pgDB)
	saleBillingPlanService := service.NewSaleBillingPlanService(saleBillingPlanRepo, chargeService, paymentGateway).
		WithDraftRepo(saleBillingPlanDraftRepo)
	payoutOrderRepo := repository.NewPayoutOrderPostgresRepository(pgDB)
	// PayoutOrderService is consumed by the HTTP layer (built in
	// routes.go) — referenced here in main only via the orchestration
	// service that the event handler uses, so we don't need a local var.
	_ = service.NewPayoutOrderService(payoutOrderRepo)
	payoutOrchestration := service.NewPayoutOrchestrationService(payoutOrderRepo, chargeRepo, clients.NewDealClient())

	transferRepo := repository.NewTransferPostgresRepository(pgDB)
	transferService := service.NewTransferService(transferRepo)

	txRepo := repository.NewTransactionPostgresRepository(pgDB)
	txService := service.NewTransactionService(txRepo)

	// Cross-company partnership financials — crossRepo reads core.properties
	// and core.partnerships cross-schema; partnerRoyaltyService persists
	// franchise royalty payables in financial.partner_royalties.
	crossRepo := repository.NewCrossPostgresRepository(pgDB)
	partnerRoyaltyRepo := repository.NewPartnerRoyaltyPostgresRepository(pgDB)
	partnerRoyaltyService := service.NewPartnerRoyaltyService(partnerRoyaltyRepo)

	// Phase 6 (end-to-end financial) — tenant defaults + commission rules.
	// commissionRulesService injetado no contract.signed handler para
	// resolver per-tenant overrides (fecha o TODO #420 em event_handler).
	// tenantFinancialSettingsService injetado em delinquency + rental config
	// para fallback chain contract → tenant → global.
	tenantSettingsRepo := repository.NewTenantFinancialSettingsPostgresRepository(pgDB)
	tenantSettingsService := service.NewTenantFinancialSettingsService(tenantSettingsRepo)
	commissionRulesRepo := repository.NewTenantCommissionRulesPostgresRepository(pgDB)
	commissionRulesService := service.NewCommissionRulesService(commissionRulesRepo)
	// owner_statement_service é instanciado pelo router (consome transferRepo
	// e crossRepo) — não precisa de wire global aqui.
	_ = transferRepo

	// FASE D — Hook que cria o OwnerTransfer mensal ao pagar uma
	// charge. Sem ele, repasse continua manual via Finance modal.
	chargeService.SetTransferHook(service.NewTransferChargeHook(transferService, tenantSettingsService))

	// RabbitMQ & Events
	var eventBus events.EventBus
	var rb *events.RabbitMQEventBus
	if cfg.RabbitMQ.URI != "" {
		rb, err = events.NewRabbitMQEventBusPG(cfg.RabbitMQ.URI, pgDB)
		if err != nil {
			logger.Error("Failed to connect to RabbitMQ", "error", err)
		} else {
			defer rb.Close()
			logger.Info("Connected to RabbitMQ")
			eventBus = rb

			// FASE D — fecha o ciclo do MarkPaid: o handler publica
			// invoice.paid no rb, que o NewInvoicePaidEventHandler
			// (abaixo) consome para marcar Commission PAID + criar
			// PayoutOrders, fechando o downstream sem depender do
			// webhook do gateway.
			chargeService.WithEventBus(rb)

			// Register Handlers
			dealHandler := service.NewDealEventHandler(commService)
			if err := rb.SubscribeWithQueue("toca-financial.deal.converted", "deal.converted", dealHandler); err != nil {
				logger.Error("Failed to subscribe to deal events", "error", err)
			} else {
				logger.Info("Subscribed to deal.converted")
			}

			// Build the rental service now that we have an event bus to
			// publish RentalCreatedEvent on. WithDB enables the atomic
			// publish+commit path: the rental row and the rental.created
			// outbox row land or roll back together. See audit P0.1
			// follow-up.
			rentalService := service.NewRentalService(rentalRepo, rb).WithDB(pgDB)
			// Issue #414 — pass commService so SALE contracts persist
			// Commission domain entities per broker (PENDING → APPROVED →
			// PAID lifecycle). RENT keeps the existing ledger-only flow.
			//
			// crossRepo + partnerRoyaltyService enable the cross-company
			// step: when a deal closes on a property captured by a partner
			// company, the commission is split per the partnership model and
			// (for franchises) a royalty payable is recorded.
			contractSignedHandler := service.NewContractSignedEventHandler(nil, chargeService, transferService, txService, rentalConfigService, rentalService, commService, crossRepo, partnerRoyaltyService, saleBillingPlanService, commissionRulesService)
			if err := rb.SubscribeWithQueue("toca-financial.contract.signed", "contract.signed", contractSignedHandler); err != nil {
				logger.Error("Failed to subscribe to contract.signed events", "error", err)
			} else {
				logger.Info("Subscribed to contract.signed")
			}

			invoicePaidHandler := service.NewInvoicePaidEventHandler(commService, payoutOrchestration)
			if err := rb.SubscribeWithQueue("toca-financial.invoice.paid", "invoice.paid", invoicePaidHandler); err != nil {
				logger.Error("Failed to subscribe to invoice.paid events", "error", err)
			} else {
				logger.Info("Subscribed to invoice.paid")
			}

			// Phase 3.2 — auto-charge for maintenance tickets per tenant
			// policy. The handler is a no-op when payer_role is empty, so
			// existing tenants without a configured policy keep working.
			maintenanceHandler := service.NewMaintenanceRequestedEventHandler(chargeService)
			if err := rb.SubscribeWithQueue("toca-financial.maintenance.requested", "maintenance.requested", maintenanceHandler); err != nil {
				logger.Error("Failed to subscribe to maintenance.requested events", "error", err)
			} else {
				logger.Info("Subscribed to maintenance.requested")
			}

			// FASE 1 (integração total) — reconcile actual_cost on completion.
			// Creates an extra charge for overruns, applies a discount on the
			// original PENDING charge for underruns, or registers a credit
			// transaction when the original was already PAID.
			maintenanceCompletedHandler := service.NewMaintenanceCompletedEventHandler(chargeService, chargeRepo, txService)
			if err := rb.SubscribeWithQueue("toca-financial.maintenance.completed", "maintenance.completed", maintenanceCompletedHandler); err != nil {
				logger.Error("Failed to subscribe to maintenance.completed events", "error", err)
			} else {
				logger.Info("Subscribed to maintenance.completed")
			}

			// FASE 4 (integração total) — EXIT-inspection deductions become
			// Charge type=OTHER against the locatário so the
			// security-deposit balance reflects each line before rescisão.
			deductionsHandler := service.NewInspectionDeductionsHandler(chargeService)
			if err := rb.SubscribeWithQueue("toca-financial.inspection.deductions_recorded", "inspection.deductions_recorded", deductionsHandler); err != nil {
				logger.Error("Failed to subscribe to inspection.deductions_recorded events", "error", err)
			} else {
				logger.Info("Subscribed to inspection.deductions_recorded")
			}

			// Rental management Phase 1 — react to contract termination
			// (cancel future charges, mark rental rescinded, generate fee
			// charge + caução acerto) and to contract readjustment
			// (update RentalChargeConfig.MonthlyAmount for future generations).
			terminatedHandler := service.NewContractTerminatedEventHandler(chargeService, chargeRepo, transferService, txService, rentalRepo)
			if err := rb.SubscribeWithQueue("toca-financial.contract.terminated", "contract.terminated", terminatedHandler); err != nil {
				logger.Error("Failed to subscribe to contract.terminated events", "error", err)
			} else {
				logger.Info("Subscribed to contract.terminated")
			}
			readjustedHandler := service.NewContractReadjustedEventHandler(rentalConfigService)
			if err := rb.SubscribeWithQueue("toca-financial.contract.readjusted", "contract.readjusted", readjustedHandler); err != nil {
				logger.Error("Failed to subscribe to contract.readjusted events", "error", err)
			} else {
				logger.Info("Subscribed to contract.readjusted")
			}

			rb.StartDLQConsumers()
		}
	}

	collectionRepo := repository.NewCollectionPostgresRepository(pgDB)
	delinquencyService := service.NewDelinquencyService(chargeRepo, collectionRepo, eventBus, service.DefaultDelinquencyConfig())
	// Wire the deal client so the engine can read per-contract multa/juros
	// overrides; falls back to the global config when nothing is set on the
	// contract. Safe to call even when DEAL_SERVICE_URL isn't configured —
	// the lookup just returns an error and the global default applies.
	delinquencyService.SetDealClient(clients.NewDealClient())
	// Phase 6 — tenant defaults entram no meio da fallback chain (contract
	// → tenant → global). Sem isso, contratos sem override caem direto no
	// config global.
	delinquencyService.SetTenantSettings(tenantSettingsService)
	rentalConfigService.SetTenantSettings(tenantSettingsService)
	// Wire o DB para o distributed lock (#445). Em deploy multi-pod só
	// um pod processa cada tick — outros pulam silenciosamente.
	delinquencyService.WithDB(pgDB)
	delinquencyService.Start()
	defer delinquencyService.Stop()

	// Reminder engine ("Régua de Comunicação"). Built and started in main
	// so the daily ticker survives even if the HTTP router is rebuilt.
	// SetChargeService is what lets it dispatch — without it the engine is
	// inert. ChargeService here needs the same comm/CRM clients the routes
	// wire (already set on `chargeService` above).
	chargeService.SetCommClient(clients.NewCommClient())
	chargeService.SetCrmClient(clients.NewCrmClient())
	reminderRuleRepo := repository.NewReminderRulePostgresRepository(pgDB)
	reminderRuleService := service.NewReminderRuleService(reminderRuleRepo, chargeRepo)
	reminderRuleService.SetChargeService(chargeService)
	// Issue #446 — wire the collection repository so the engine pauses
	// reminders for charges whose Collection já está em NEGOTIATED /
	// JUDICIAL / GUARANTEE_ACTIVATED. Optional: when nil the engine
	// behaves exactly like before (covers tenants that ainda não
	// onboardaram a delinquency engine).
	reminderRuleService.SetCollectionRepo(collectionRepo)
	reminderRuleService.Start()
	defer reminderRuleService.Stop()

	// Charge reconciliation engine — safety net for missed Abacate Pay
	// billing.paid webhooks. Polls GetCheckout every 30 minutes for PENDING
	// charges within a 7-day window and applies MarkPaid when the gateway
	// reports the checkout PAID. Distributed-lock guarded so only one pod
	// runs each tick. Skipped when gatewayDisabled (sem checkout pra
	// reconciliar, ticks seriam puro custo).
	if !gatewayDisabled && paymentGateway != nil {
		reconciliationService := service.NewChargeReconciliationService(chargeRepo, chargeService, paymentGateway).WithDB(pgDB)
		reconciliationService.Start()
		defer reconciliationService.Stop()
	} else {
		logger.Info("Charge reconciliation engine skipped (gateway disabled or not configured)")
	}

	// Setup Router
	r := routes.SetupRouter(cfg, pgDB, eventBus, delinquencyService)
	r.Use(pkgmw.RequestID())
	r.Use(tracing.Middleware("toca-financial"))
	r.Use(pkgmw.RequestTimeout(0))
	if rb != nil {
		events.RegisterDLQAdminRoutes(r, rb)
	}
	readiness := health.NewReadinessChecker(health.NewPostgresChecker(pgDB.DB.DB))
	if rb != nil {
		readiness.Add(health.NewRabbitMQChecker(rb.Channel()))
	}
	health.RegisterGin(r, "toca-financial", readiness)
	deep := health.NewReadinessChecker(health.NewPostgresDeepChecker(pgDB.DB.DB))
	if rb != nil {
		deep.Add(health.NewRabbitMQChecker(rb.Channel()))
	}
	health.RegisterDeepGin(r, "toca-financial", deep)

	// Start Server
	srv := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: r,
	}

	go func() {
		logger.Info("Starting financial service", "port", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logger.Error("listen failed", "error", err)
		}
	}()

	// Graceful Shutdown
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	logger.Info("Shutting down server...")

	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer shutdownCancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		logger.Error("Server forced to shutdown:", "error", err)
	}

	logger.Info("Server exiting")
}
