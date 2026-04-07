package app

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/logger"
)

const (
	AppName = "toca-auth-service"
)

const (
	EnvironmentDevelopment = "development"
	EnvironmentProduction  = "production"
)

const (
	EnvironmentAppEnv  = "APP_ENV"
	EnvironmentAppMode = "APP_MODE"
)

const (
	EnvironmentPort                 = "PORT"
	EnvironmentCORSAllowedOrigins   = "CORS_ALLOWED_ORIGINS"
	EnvironmentCORSAllowedMethods   = "CORS_ALLOWED_METHODS"
	EnvironmentCORSAllowedHeaders   = "CORS_ALLOWED_HEADERS"
	EnvironmentCORSAllowCredentials = "CORS_ALLOW_CREDENTIALS"
)

const (
	EnvironmentDatabaseURI  = "DATABASE_URI"
	EnvironmentDatabaseName = "DATABASE_NAME"
)

const (
	EnvironmentJWTSecret     = "JWT_SECRET"
	EnvironmentJWTIssuer     = "JWT_ISSUER"
	EnvironmentJWTAudience   = "JWT_AUDIENCE"
	EnvironmentJWTExpiration = "JWT_EXPIRATION"
)

const (
	EnvironmentLogLevel  = "LOG_LEVEL"
	EnvironmentLogFormat = "LOG_FORMAT"

	EnvironmentRateLimitRPS   = "RATE_LIMIT_RPS"
	EnvironmentRateLimitBurst = "RATE_LIMIT_BURST"
)

const (
	EnvironmentRedisURI                = "REDIS_URI"
	EnvironmentAccessTokenExpiration   = "ACCESS_TOKEN_EXPIRATION"
	EnvironmentRefreshTokenExpiration  = "REFRESH_TOKEN_EXPIRATION"
	EnvironmentBcryptCost              = "BCRYPT_COST"
)

const (
	DefaultHTTPPort      = "8090"
	DefaultAppMode       = gin.ReleaseMode
	DefaultDatabaseURI   = "mongodb://localhost:27017"
	DefaultDatabaseName  = "toca_auth_db"
	DefaultJWTIssuer     = "toca-auth-service"
	DefaultJWTAudience   = "toca-auth-audience"
	DefaultJWTExpiration = 24 * time.Hour

	DefaultLogLevel  = "info"
	DefaultLogFormat = "json"

	DefaultRateLimitRPS   = 10.0
	DefaultRateLimitBurst = 20

	DefaultCORSOrigins = "*"
	DefaultCORSMethods = "GET,POST,PUT,PATCH,DELETE,OPTIONS"
	DefaultCORSHeaders = "Authorization,Content-Type,Accept,Origin"

	DefaultRedisURI                = "redis://localhost:6379"
	DefaultAccessTokenExpiration   = 15 * time.Minute
	DefaultRefreshTokenExpiration  = 7 * 24 * time.Hour
	DefaultBcryptCost              = 12
)

type Config struct {
	AppEnv     string
	AppMode    string
	Port       string
	Database   DatabaseConfig
	Logger     logger.Config
	CORS       CORSConfig
	JWT        JWTConfig
	RateLimit  RateLimitConfig
	RabbitMQ   RabbitMQConfig
	Redis      RedisConfig
	FrontendURL string
	BcryptCost  int
}

type RedisConfig struct {
	URI string
}

type RabbitMQConfig struct {
	URI string
}

type DatabaseConfig struct {
	URI  string
	Name string
}

type CORSConfig struct {
	AllowedOrigins   []string
	AllowedMethods   []string
	AllowedHeaders   []string
	AllowCredentials bool
}

type JWTConfig struct {
	Secret               string
	Issuer               string
	Audience             string
	Expiration           time.Duration // kept for backward compat; prefer AccessTokenExpiration
	AccessTokenExpiration  time.Duration
	RefreshTokenExpiration time.Duration
}

type RateLimitConfig struct {
	RPS   float64
	Burst int
}

func LoadAppConfig() *Config {
	fmt.Println("Loading app config...")

	config := &Config{
		AppEnv:  getEnv(EnvironmentAppEnv, EnvironmentDevelopment),
		AppMode: getEnv(EnvironmentAppMode, DefaultAppMode),
		Port:    getEnv(EnvironmentPort, DefaultHTTPPort),
		Database: DatabaseConfig{
			URI:  getEnv(EnvironmentDatabaseURI, DefaultDatabaseURI),
			Name: getEnv(EnvironmentDatabaseName, DefaultDatabaseName),
		},
		Logger: logger.Config{
			Level:  getEnv(EnvironmentLogLevel, DefaultLogLevel),
			Format: getEnv(EnvironmentLogFormat, DefaultLogFormat),
		},
		CORS: CORSConfig{
			AllowedOrigins:   strings.Split(getEnv(EnvironmentCORSAllowedOrigins, DefaultCORSOrigins), ","),
			AllowedMethods:   strings.Split(getEnv(EnvironmentCORSAllowedMethods, DefaultCORSMethods), ","),
			AllowedHeaders:   strings.Split(getEnv(EnvironmentCORSAllowedHeaders, DefaultCORSHeaders), ","),
			AllowCredentials: getEnvBool(EnvironmentCORSAllowCredentials, true),
		},
		JWT: JWTConfig{
			Secret:                 getEnv(EnvironmentJWTSecret, "secret"), // Should be changed in production
			Issuer:                 getEnv(EnvironmentJWTIssuer, DefaultJWTIssuer),
			Audience:               getEnv(EnvironmentJWTAudience, DefaultJWTAudience),
			Expiration:             getEnvDuration(EnvironmentJWTExpiration, DefaultJWTExpiration),
			AccessTokenExpiration:  getEnvDuration(EnvironmentAccessTokenExpiration, DefaultAccessTokenExpiration),
			RefreshTokenExpiration: getEnvDuration(EnvironmentRefreshTokenExpiration, DefaultRefreshTokenExpiration),
		},
		RateLimit: RateLimitConfig{
			RPS:   getEnvFloat(EnvironmentRateLimitRPS, DefaultRateLimitRPS),
			Burst: getEnvInt(EnvironmentRateLimitBurst, DefaultRateLimitBurst),
		},
		RabbitMQ: RabbitMQConfig{
			URI: getEnv("RABBITMQ_URI", "amqp://guest:guest@localhost:5672/"),
		},
		Redis: RedisConfig{
			URI: getEnv(EnvironmentRedisURI, DefaultRedisURI),
		},
		FrontendURL: getEnv("FRONTEND_URL", "http://localhost:5173"),
		BcryptCost:  getEnvInt(EnvironmentBcryptCost, DefaultBcryptCost),
	}

	return config
}

func getEnv(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok {
		return value
	}
	return fallback
}

func getEnvBool(key string, fallback bool) bool {
	if value, ok := os.LookupEnv(key); ok {
		boolValue, err := strconv.ParseBool(value)
		if err == nil {
			return boolValue
		}
	}
	return fallback
}

func getEnvDuration(key string, fallback time.Duration) time.Duration {
	if value, ok := os.LookupEnv(key); ok {
		duration, err := time.ParseDuration(value)
		if err == nil {
			return duration
		}
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	if value, ok := os.LookupEnv(key); ok {
		intValue, err := strconv.Atoi(value)
		if err == nil {
			return intValue
		}
	}
	return fallback
}

func getEnvFloat(key string, fallback float64) float64 {
	if value, ok := os.LookupEnv(key); ok {
		floatValue, err := strconv.ParseFloat(value, 64)
		if err == nil {
			return floatValue
		}
	}
	return fallback
}

