package app

import (
	"fmt"

	"github.com/oginoino/toca/pkg/config"
)

type Config struct {
	config.BaseConfig
	Redis       RedisConfig
	FrontendURL string
	BcryptCost  int
}

type RedisConfig struct {
	URI string
}

func LoadAppConfig() *Config {
	fmt.Println("Loading app config...")
	return &Config{
		BaseConfig: config.LoadBaseConfig(),
		Redis: RedisConfig{
			URI: config.GetEnv("REDIS_URI", "redis://localhost:6379"),
		},
		FrontendURL: config.GetEnv("OPERATOR_FRONTEND_URL", config.GetEnv("FRONTEND_URL", "http://localhost:5173")),
		BcryptCost:  config.GetEnvInt("BCRYPT_COST", 12),
	}
}
