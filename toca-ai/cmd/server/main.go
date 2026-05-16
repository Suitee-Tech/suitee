package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/logger"
	pkgmw "github.com/oginoino/toca/pkg/middleware"
	"github.com/oginoino/toca/pkg/tracing"
	"github.com/oginoino/toca/toca-ai/internal/api/v1/handlers"
	"github.com/oginoino/toca/toca-ai/internal/api/v1/routes"
	"github.com/oginoino/toca/toca-ai/internal/repository"
	"github.com/oginoino/toca/toca-ai/internal/service"
)

func main() {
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

	deepseekAPIKey := config.GetEnv("DEEPSEEK_API_KEY", "")
	deepseekBaseURL := config.GetEnv("DEEPSEEK_BASE_URL", "https://api.deepseek.com/v1")
	deepseekModel := config.GetEnv("DEEPSEEK_MODEL", "deepseek-chat")
	mcpServerURL := config.GetEnv("MCP_SERVER_URL", "http://toca-mcp:8090")
	maxIterations := config.GetEnvInt("AI_MAX_ITERATIONS", 5)
	timeoutSeconds := config.GetEnvInt("AI_REQUEST_TIMEOUT_SECONDS", 120)

	if cfg.AppMode == "release" {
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

	timeout := time.Duration(timeoutSeconds) * time.Second
	deepseek := service.NewDeepseekClient(deepseekAPIKey, deepseekBaseURL, deepseekModel, timeout)
	mcpClient := service.NewMCPClient(mcpServerURL)
	prompts := service.NewPromptBuilder()
	repo := repository.NewConversationPostgresRepository(pgDB)
	toolInvRepo := repository.NewToolInvocationPostgresRepository(pgDB)
	chatSvc := service.NewChatService(deepseek, mcpClient, prompts, repo, toolInvRepo, maxIterations, 2048)

	chatHandler := handlers.NewChatHandler(chatSvc, mcpClient)
	convHandler := handlers.NewConversationHandler(repo)
	suggestionsHandler := handlers.NewSuggestionsHandler(deepseek, mcpClient)
	r := routes.SetupRouter(cfg, chatHandler, convHandler, suggestionsHandler)
	r.Use(pkgmw.RequestID())
	r.Use(tracing.Middleware("toca-ai"))
	r.Use(pkgmw.RequestTimeout(0))

	readiness := health.NewReadinessChecker(health.NewPostgresChecker(pgDB.DB.DB))
	health.RegisterGin(r, "toca-ai", readiness)
	deep := health.NewReadinessChecker(health.NewPostgresDeepChecker(pgDB.DB.DB))
	health.RegisterDeepGin(r, "toca-ai", deep)

	srv := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: r,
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
