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
	return BaseConfig{
		AppEnv:  GetEnv("APP_ENV", "development"),
		AppMode: GetEnv("APP_MODE", "debug"),
		Port:    GetEnv("PORT", "8080"),
		Database: DatabaseConfig{
			URI:         GetEnv("DATABASE_URI", "mongodb://localhost:27017"),
			Name:        GetEnv("DATABASE_NAME", "toca"),
			MaxPoolSize: uint64(GetEnvInt("DATABASE_MAX_POOL_SIZE", 100)),
			MinPoolSize: uint64(GetEnvInt("DATABASE_MIN_POOL_SIZE", 10)),
		},
		Logger: logger.Config{
			Level:  GetEnv("LOG_LEVEL", "info"),
			Format: GetEnv("LOG_FORMAT", "json"),
		},
		CORS: CORSConfig{
			AllowedOrigins:   strings.Split(GetEnv("CORS_ALLOWED_ORIGINS", "*"), ","),
			AllowedMethods:   strings.Split(GetEnv("CORS_ALLOWED_METHODS", "GET,POST,PUT,PATCH,DELETE,OPTIONS"), ","),
			AllowedHeaders:   strings.Split(GetEnv("CORS_ALLOWED_HEADERS", "Authorization,Content-Type,Accept,Origin"), ","),
			AllowCredentials: GetEnvBool("CORS_ALLOW_CREDENTIALS", true),
		},
		JWT: JWTConfig{
			Secret:                 GetEnv("JWT_SECRET", "secret"),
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
