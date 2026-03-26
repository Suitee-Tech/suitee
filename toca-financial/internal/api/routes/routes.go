package routes

import (
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	_ "github.com/oginoino/toca/toca-financial/docs"
	"github.com/oginoino/toca/toca-financial/internal/api/handlers"
	"github.com/oginoino/toca/toca-financial/internal/repository/mongodb"
	"github.com/oginoino/toca/toca-financial/internal/service"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

func SetupRouter(
	cfg config.BaseConfig,
	db *database.MongoDB,
	eventBus events.EventBus,
	delinquencyService *service.DelinquencyService,
) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	// Use standard Gin logger for now since we don't have a shared middleware package yet
	r.Use(gin.Logger())

	// Health check (no auth)
	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "toca-financial"})
	})

	// Dependencies
	fiscalRepo := mongodb.NewFiscalRepository(db.DB)
	fiscalService := service.NewFiscalService(fiscalRepo)
	fiscalHandler := handlers.NewFiscalHandler(fiscalService)

	commRepo := mongodb.NewCommissionRepository(db.DB)
	commService := service.NewCommissionService(commRepo)
	commHandler := handlers.NewCommissionHandler(commService)

	invRepo := mongodb.NewInvoiceRepository(db.DB)
	invService := service.NewInvoiceService(invRepo)
	invHandler := handlers.NewInvoiceHandler(invService)

	txRepo := mongodb.NewTransactionRepository(db.DB)
	txService := service.NewTransactionService(txRepo)
	txHandler := handlers.NewTransactionHandler(txService)

	paymentRepo := mongodb.NewPaymentRepository(db.DB)
	abacatePayClient := service.NewAbacatePayClient(os.Getenv("PAYMENT_GATEWAY_API_KEY"))
	paymentService := service.NewPaymentService(paymentRepo, abacatePayClient)
	paymentHandler := handlers.NewPaymentHandler(paymentService)

	chargeRepo := mongodb.NewChargeRepository(db.DB)
	chargeService := service.NewChargeService(chargeRepo, paymentService)
	chargeHandler := handlers.NewChargeHandler(chargeService)

	transferRepo := mongodb.NewTransferRepository(db.DB)
	transferService := service.NewTransferService(transferRepo)
	transferHandler := handlers.NewTransferHandler(transferService)

	collectionRepo := mongodb.NewCollectionRepository(db.DB)
	collectionService := service.NewCollectionService(collectionRepo)
	collectionHandler := handlers.NewCollectionHandler(collectionService)

	delinquencyHandler := handlers.NewDelinquencyHandler(delinquencyService)

	// API V1
	v1 := r.Group("/api/v1")

	// Swagger
	v1.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

	// Apply Auth Middleware
	v1.Use(auth.Middleware(auth.Config{JWTSecret: cfg.JWT.Secret}))

	commissions := v1.Group("/commissions")
	{
		commissions.POST("", commHandler.Create)
		commissions.GET("", commHandler.List)
		commissions.GET("/:id", commHandler.GetByID)
	}

	invoices := v1.Group("/invoices")
	{
		invoices.POST("", invHandler.Create)
		invoices.GET("", invHandler.List)
		invoices.GET("/:id", invHandler.GetByID)
		invoices.POST("/:id/pay", invHandler.Pay)
	}

	transactions := v1.Group("/transactions")
	{
		transactions.POST("", txHandler.Create)
		transactions.GET("", txHandler.List)
		transactions.GET("/:id", txHandler.GetByID)
		transactions.PUT("/:id", txHandler.Update)
		transactions.DELETE("/:id", txHandler.Delete)
	}

	charges := v1.Group("/charges")
	{
		charges.POST("", chargeHandler.Create)
		charges.GET("", chargeHandler.List)
		charges.GET("/overdue", chargeHandler.ListOverdue)
		charges.GET("/:id", chargeHandler.GetByID)
		charges.PUT("/:id", chargeHandler.Update)
		charges.POST("/:id/pay", chargeHandler.Pay)
	}

	transfers := v1.Group("/transfers")
	{
		transfers.POST("", transferHandler.Create)
		transfers.GET("", transferHandler.List)
		transfers.GET("/:id", transferHandler.GetByID)
		transfers.POST("/:id/approve", transferHandler.Approve)
		transfers.POST("/:id/process", transferHandler.Process)
	}

	collections := v1.Group("/collections")
	{
		collections.POST("", collectionHandler.Create)
		collections.GET("", collectionHandler.List)
		collections.GET("/:id", collectionHandler.GetByID)
		collections.PUT("/:id", collectionHandler.Update)
		collections.POST("/:id/actions", collectionHandler.AddAction)
	}

	delinquency := v1.Group("/delinquency")
	{
		delinquency.GET("/dashboard", delinquencyHandler.GetDashboard)
		delinquency.GET("/aging", delinquencyHandler.GetAgingReport)
		delinquency.GET("/stats", delinquencyHandler.GetStats)
		delinquency.POST("/process", delinquencyHandler.ProcessManual)
	}

	payments := v1.Group("/payments")
	{
		payments.POST("", paymentHandler.CreatePayment)
		payments.GET("/:id", paymentHandler.GetPaymentStatus)
		payments.POST("/:id/cancel", paymentHandler.CancelPayment)
	}

	fiscal := v1.Group("/fiscal")
	{
		fiscal.GET("/calendar", fiscalHandler.GetCalendar)
		fiscal.GET("/dimob/:year", fiscalHandler.GetDimobStatus)
		fiscal.POST("/dimob/generate", fiscalHandler.GenerateDimob)
		fiscal.GET("/nfse", fiscalHandler.ListNfse)
		fiscal.POST("/nfse", fiscalHandler.IssueNfse)
		fiscal.GET("/informes", fiscalHandler.ListInformes)
		fiscal.POST("/informes/generate", fiscalHandler.GenerateInformes)
		fiscal.GET("/reports", fiscalHandler.ListReports)
		fiscal.GET("/reports/:id/download", fiscalHandler.DownloadReport)
	}

	// Webhooks (No auth middleware)
	webhooks := r.Group("/api/v1/webhooks")
	{
		webhooks.POST("/abacatepay", paymentHandler.Webhook)
	}

	return r
}
