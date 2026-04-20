package config

import (
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/logger"
)

// BaseConfig holds common configuration for all services
type BaseConfig struct {
	AppEnv    string
	AppMode   string
	Port      string
	InternalAPIKey string
	Database  DatabaseConfig
	Logger    logger.Config
	CORS      CORSConfig
	JWT       JWTConfig
	RateLimit RateLimitConfig
	RabbitMQ  RabbitMQConfig
	Email     EmailConfig
}

type EmailConfig struct {
	ResendAPIKey string
	FromAddress  string
	FrontendURL  string
	PortalURL    string
}

type DatabaseConfig struct {
	URI         string
	Name        string
	MaxPoolSize uint64
	MinPoolSize uint64
}

type RabbitMQConfig struct {
	URI string
}

type CORSConfig struct {
	AllowedOrigins   []string
	AllowedMethods   []string
	AllowedHeaders   []string
	AllowCredentials bool
}

type JWTConfig struct {
	Secret                 string
	SupabaseJWKSURL        string // NOVO: URL do JWKS do Supabase
	Issuer                 string
	Audience               string
	Expiration             time.Duration
	AccessTokenExpiration  time.Duration
	RefreshTokenExpiration time.Duration
}

type RateLimitConfig struct {
	RPS   float64
	Burst int
}

// LoadBaseConfig loads the base configuration from environment variables
func LoadBaseConfig() BaseConfig {
	appEnv := GetEnv("APP_ENV", "development")
	appMode := GetEnv("APP_MODE", "debug")

	jwtSecret, _ := os.LookupEnv("JWT_SECRET")
	jwtSecret = strings.TrimSpace(jwtSecret)

	// Supabase URL e Configurações
	supabaseJWKSURL := GetEnv("SUPABASE_JWKS_URL", "")
	if supabaseJWKSURL == "" {
		supabaseURL := GetEnv("SUPABASE_URL", "")
		if supabaseURL != "" {
			supabaseJWKSURL = strings.TrimRight(supabaseURL, "/") + "/auth/v1/.well-known/jwks.json"
		}
	}

	if jwtSecret == "" && supabaseJWKSURL == "" {
		logger.Error("missing required env var: either JWT_SECRET or SUPABASE_JWKS_URL must be provided")
		os.Exit(1)
	}

	if isRelease(appEnv, appMode) && jwtSecret != "" {
		secretLower := strings.ToLower(jwtSecret)
		if len(jwtSecret) < 32 || secretLower == "secret" || secretLower == "changeme" || secretLower == "change-me" {
			logger.Error("invalid JWT secret", "reason", "weak_secret")
			os.Exit(1)
		}
	}

	corsAllowedOrigins := splitAndTrim(GetEnv("CORS_ALLOWED_ORIGINS", "*"))
	corsAllowedMethods := splitAndTrim(GetEnv("CORS_ALLOWED_METHODS", "GET,POST,PUT,PATCH,DELETE,OPTIONS"))
	corsAllowedHeaders := splitAndTrim(GetEnv("CORS_ALLOWED_HEADERS", "Authorization,Content-Type,Accept,Origin,X-Tenant-Id"))
	corsAllowCredentials := GetEnvBool("CORS_ALLOW_CREDENTIALS", true)

	if isRelease(appEnv, appMode) {
		if len(corsAllowedOrigins) == 0 {
			logger.Error("invalid CORS configuration", "reason", "empty_origins")
			os.Exit(1)
		}
		if contains(corsAllowedOrigins, "*") && corsAllowCredentials {
			logger.Error("invalid CORS configuration", "reason", "wildcard_with_credentials")
			os.Exit(1)
		}
	}

	internalAPIKey, _ := os.LookupEnv("INTERNAL_API_KEY")
	internalAPIKey = strings.TrimSpace(internalAPIKey)
	if internalAPIKey == "" {
		logger.Error("missing required env var", "key", "INTERNAL_API_KEY")
		os.Exit(1)
	}

	return BaseConfig{
		AppEnv:  appEnv,
		AppMode: appMode,
		Port:    GetEnv("PORT", "8080"),
		InternalAPIKey: internalAPIKey,
		Database: DatabaseConfig{
			URI:         GetEnv("DATABASE_URI", "postgresql://postgres:postgres@localhost:5432/toca?sslmode=disable"),
			Name:        GetEnv("DATABASE_NAME", "toca"),
			MaxPoolSize: uint64(GetEnvInt("DATABASE_MAX_POOL_SIZE", 100)),
			MinPoolSize: uint64(GetEnvInt("DATABASE_MIN_POOL_SIZE", 10)),
		},
		Logger: logger.Config{
			Level:  GetEnv("LOG_LEVEL", "info"),
			Format: GetEnv("LOG_FORMAT", "json"),
		},
		CORS: CORSConfig{
			AllowedOrigins:   corsAllowedOrigins,
			AllowedMethods:   corsAllowedMethods,
			AllowedHeaders:   corsAllowedHeaders,
			AllowCredentials: corsAllowCredentials,
		},
		JWT: JWTConfig{
			Secret:                 jwtSecret,
			SupabaseJWKSURL:        supabaseJWKSURL,
			Issuer:                 GetEnv("JWT_ISSUER", "toca-api"),
			Audience:               GetEnv("JWT_AUDIENCE", "toca-audience"),
			Expiration:             GetEnvDuration("JWT_EXPIRATION", 24*time.Hour),
			AccessTokenExpiration:  GetEnvDuration("ACCESS_TOKEN_EXPIRATION", 15*time.Minute),
			RefreshTokenExpiration: GetEnvDuration("REFRESH_TOKEN_EXPIRATION", 7*24*time.Hour),
		},
		RateLimit: RateLimitConfig{
			RPS:   GetEnvFloat("RATE_LIMIT_RPS", 10.0),
			Burst: GetEnvInt("RATE_LIMIT_BURST", 20),
		},
		RabbitMQ: RabbitMQConfig{
			URI: GetEnv("RABBITMQ_URI", ""),
		},
		Email: EmailConfig{
			ResendAPIKey: GetEnv("RESEND_API_KEY", ""),
			FromAddress:  GetEnv("EMAIL_FROM", "update@suitee.com.br"),
			FrontendURL:  GetEnv("FRONTEND_URL", ""),
			PortalURL:    GetEnv("PORTAL_URL", ""),
		},
	}
}

func isRelease(appEnv, appMode string) bool {
	if strings.EqualFold(appMode, "release") {
		return true
	}
	return strings.EqualFold(appEnv, "production") || strings.EqualFold(appEnv, "prod")
}

func splitAndTrim(value string) []string {
	parts := strings.Split(value, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		s := strings.TrimSpace(p)
		if s == "" {
			continue
		}
		out = append(out, s)
	}
	return out
}

func contains(values []string, target string) bool {
	for _, v := range values {
		if v == target {
			return true
		}
	}
	return false
}

func GetEnv(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok {
		return value
	}
	return fallback
}

func GetEnvBool(key string, fallback bool) bool {
	if value, ok := os.LookupEnv(key); ok {
		boolValue, err := strconv.ParseBool(value)
		if err == nil {
			return boolValue
		}
	}
	return fallback
}

func GetEnvDuration(key string, fallback time.Duration) time.Duration {
	if value, ok := os.LookupEnv(key); ok {
		duration, err := time.ParseDuration(value)
		if err == nil {
			return duration
		}
	}
	return fallback
}

func GetEnvInt(key string, fallback int) int {
	if value, ok := os.LookupEnv(key); ok {
		intValue, err := strconv.Atoi(value)
		if err == nil {
			return intValue
		}
	}
	return fallback
}

func GetEnvFloat(key string, fallback float64) float64 {
	if value, ok := os.LookupEnv(key); ok {
		floatValue, err := strconv.ParseFloat(value, 64)
		if err == nil {
			return floatValue
		}
	}
	return fallback
}
