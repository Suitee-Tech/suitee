package storage

import (
	"fmt"
	"os"
)

// NewFromEnv initializes a storage Service based on environment variables.
func NewFromEnv() (Service, error) {
	provider := os.Getenv("STORAGE_PROVIDER")
	if provider == "s3" {
		cfg := S3Config{
			Endpoint:       os.Getenv("S3_ENDPOINT"),
			PublicEndpoint: os.Getenv("S3_PUBLIC_ENDPOINT"),
			AccessKey:      os.Getenv("S3_ACCESS_KEY"),
			SecretKey:      os.Getenv("S3_SECRET_KEY"),
			Region:         os.Getenv("S3_REGION"),
			UseSSL:         os.Getenv("S3_USE_SSL") == "true",
		}
		if cfg.Region == "" {
			cfg.Region = "us-east-1"
		}
		return NewS3Storage(cfg)
	}

	// Fallback to local storage
	publicUploadsURL := os.Getenv("PUBLIC_UPLOADS_URL")
	if publicUploadsURL == "" {
		publicUploadsURL = "https://api.suitee.com.br/uploads"
	}
	
	storageDir := os.Getenv("STORAGE_DIR")
	if storageDir == "" {
		storageDir = "/uploads"
	}

	return NewLocalStorage(storageDir, publicUploadsURL)
}