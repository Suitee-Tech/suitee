// Package app provides the entry point for the toca-ai service.
//
// @title           Toca AI API
// @version         1.0
// @description     Serviço de inteligência artificial do ecossistema Toca (chat com assistente, sugestões contextuais, extração de documentos).
// @host            localhost:8089
// @BasePath        /api/v1
//
// @securityDefinitions.apikey BearerAuth
// @in header
// @name Authorization
package app

import (
	"context"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/clients"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/oginoino/toca/pkg/config"
	pkgcrypto "github.com/oginoino/toca/pkg/crypto"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/tracing"
	"github.com/oginoino/toca/toca-ai/internal/handlers"
	"github.com/oginoino/toca/toca-ai/internal/privacy"
	"github.com/oginoino/toca/toca-ai/internal/repositories"
	"github.com/oginoino/toca/toca-ai/internal/services"
	"github.com/redis/go-redis/v9"
)

func Run() {
	shutdown, err := tracing.InitProvider("toca-ai")
	if err == nil {
		defer func() { _ = shutdown(context.Background()) }()
	} else {
		log.Printf("Failed to initialize OpenTelemetry: %v", err)
	}

	cfg := config.LoadBaseConfig()
	logger.Setup(cfg.Logger)

	pgDB, err := database.ConnectPostgres(context.Background(), cfg.Database)
	if err != nil {
		log.Fatalf("Failed to connect to Postgres: %v", err)
	}
	defer pgDB.Close()

	// Auditoria central: persiste as negações de autorização do pkg/auth em
	// audit.events (o serviço em si delega mutações ao gateway/MCP, que já
	// auditam na origem).
	audit.SetDefault(audit.NewRecorder(pgDB))

	deepseekAPIKey := config.GetEnv("DEEPSEEK_API_KEY", "")
	deepseekBaseURL := config.GetEnv("DEEPSEEK_BASE_URL", "https://api.deepseek.com/v1")
	deepseekModel := services.NormalizeDeepseekModel(config.GetEnv("DEEPSEEK_MODEL", services.DefaultDeepseekModel))
	mcpServerURL := config.GetEnv("MCP_SERVER_URL", "http://toca-mcp:8090")
	ocrServiceURL := config.GetEnv("OCR_SERVICE_URL", "http://toca-ocr:5001")
	maxIterations := config.GetEnvInt("AI_MAX_ITERATIONS", 5)
	timeoutSeconds := config.GetEnvInt("AI_REQUEST_TIMEOUT_SECONDS", 120)

	isRelease := config.IsReleaseEnv(os.Getenv("APP_ENV"), cfg.AppMode)
	if isRelease {
		if deepseekAPIKey == "" {
			logger.Error("missing required env var", "key", "DEEPSEEK_API_KEY")
			os.Exit(1)
		}
		if cfg.Database.ServiceURI == "" {
			logger.Error("missing required config", "key", "DATABASE_URI_SERVICE")
			os.Exit(1)
		}
		if cfg.JWT.SupabaseJWKSURL == "" {
			logger.Error("missing required config", "key", "SUPABASE_JWKS_URL")
			os.Exit(1)
		}
	}

	vaultStore := buildPIIVaultStore(isRelease)

	timeout := time.Duration(timeoutSeconds) * time.Second
	deepseek := services.NewDeepseekClient(deepseekAPIKey, deepseekBaseURL, deepseekModel, timeout)
	mcpClient := services.NewMCPClient(mcpServerURL)
	prompts := services.NewPromptBuilder()
	repo := repositories.NewConversationPostgresRepository(pgDB)
	toolInvRepo := repositories.NewToolInvocationPostgresRepository(pgDB)
	permProvider := auth.NewCorePermissionProvider(clients.NewCoreClient())
	// P1/A8: tool de escrita do agente exige a permissão do domínio na matriz do
	// tenant (a lista de rotas do MCP é grossa: lê/escreve).
	chatSvc := services.NewChatService(deepseek, mcpClient, prompts, repo, toolInvRepo, maxIterations, 2048).
		WithPermissionProvider(permProvider).
		WithPrivacyStore(vaultStore)

	ocrClient := services.NewOCRClient(ocrServiceURL)
	extractionSvc := services.NewExtractionService(ocrClient, deepseek, services.NewExtractionPromptBuilder(), deepseekModel)

	chatHandler := handlers.NewChatHandler(chatSvc, mcpClient)
	convHandler := handlers.NewConversationHandler(repo).
		WithPrivacyStore(vaultStore).
		WithPermissionProvider(permProvider)
	suggestionsHandler := handlers.NewSuggestionsHandler(deepseek, mcpClient).
		WithChatService(chatSvc)
	extractionHandler := handlers.NewExtractionHandler(extractionSvc).
		WithFinancialClient(clients.NewFinancialClient())
	r := handlers.SetupRouter(cfg, chatHandler, convHandler, suggestionsHandler, extractionHandler)

	readiness := health.NewReadinessChecker(health.NewPostgresChecker(pgDB.DB.DB))
	health.RegisterGin(r, "toca-ai", readiness)
	deep := health.NewReadinessChecker(health.NewPostgresDeepChecker(pgDB.DB.DB))
	health.RegisterDeepGin(r, "toca-ai", deep)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           r,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("Starting AI service on port %s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("listen: %s\n", err)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}

func buildPIIVaultStore(isRelease bool) privacy.VaultStore {
	rawKey := config.GetEnv("AI_PII_TOKENIZATION_KEY", "")
	key, err := pkgcrypto.KeyFromHex(rawKey)
	if err != nil {
		if isRelease {
			logger.Error("missing or invalid required env var", "key", "AI_PII_TOKENIZATION_KEY", "error", err.Error())
			os.Exit(1)
		}
		gen, gerr := pkgcrypto.NewRandomKey()
		if gerr != nil {
			logger.Error("failed to generate ephemeral dev PII key", "error", gerr.Error())
			os.Exit(1)
		}
		key = gen
		logger.Warn("AI_PII_TOKENIZATION_KEY not set; using ephemeral per-process dev key")
	}

	ttlMinutes := config.GetEnvInt("AI_PII_TTL_MINUTES", 60)
	if ttlMinutes <= 0 {
		ttlMinutes = 60
	}
	ttl := time.Duration(ttlMinutes) * time.Minute

	redisURI := config.GetEnv("REDIS_URI", "")
	if redisURI == "" {
		if isRelease {
			logger.Error("missing required env var for PII vault in release", "key", "REDIS_URI")
			os.Exit(1)
		}
		logger.Warn("REDIS_URI not set; falling back to in-memory PII vault")
		return privacy.NewMemoryVaultStore()
	}

	opts, err := redis.ParseURL(redisURI)
	if err != nil {
		if isRelease {
			logger.Error("invalid REDIS_URI for PII vault", "error", err.Error())
			os.Exit(1)
		}
		logger.Warn("invalid REDIS_URI; falling back to in-memory PII vault", "error", err.Error())
		return privacy.NewMemoryVaultStore()
	}

	rdb := redis.NewClient(opts)
	store, err := privacy.NewRedisVaultStore(rdb, key, ttl)
	if err != nil {
		if isRelease {
			logger.Error("failed to create Redis PII vault store", "error", err.Error())
			os.Exit(1)
		}
		return privacy.NewMemoryVaultStore()
	}
	return store
}
