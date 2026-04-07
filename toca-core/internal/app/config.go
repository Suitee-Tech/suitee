package app

import (
	"fmt"
	"github.com/oginoino/toca/pkg/config"
)

type Config struct {
	config.BaseConfig
}

func LoadAppConfig() *Config {
	fmt.Println("Loading app config...")
	return &Config{
		BaseConfig: config.LoadBaseConfig(),
	}
}

