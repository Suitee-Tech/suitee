package storage

import (
	"os"
)

// NewFromEnv initializes a storage Service based on environment variables.
func NewFromEnv() (Service, error) {
	provider := os.Getenv("STORAGE_PROVIDER")

	if provider == "supabase" {
		supabaseURL := os.Getenv("SUPABASE_URL")
		serviceKey := os.Getenv("SUPABASE_SERVICE_ROLE_KEY")

		if supabaseURL != "" && serviceKey != "" {
			cfg := SupabaseConfig{
				URL:            supabaseURL,
				PublicURL:      os.Getenv("SUPABASE_PUBLIC_URL"),
				ServiceRoleKey: serviceKey,
			}
			return NewSupabaseStorage(cfg)
		}
	}

	if provider == "s3" {
		accessKey := os.Getenv("S3_ACCESS_KEY")
		if accessKey == "" {
			accessKey = os.Getenv("MINIO_ACCESS_KEY")
		}
		if accessKey == "" {
			accessKey = os.Getenv("MINIO_ROOT_USER")
		}

		secretKey := os.Getenv("S3_SECRET_KEY")
		if secretKey == "" {
			secretKey = os.Getenv("MINIO_SECRET_KEY")
		}
		if secretKey == "" {
			secretKey = os.Getenv("MINIO_ROOT_PASSWORD")
		}

		cfg := S3Config{
			Endpoint:       os.Getenv("S3_ENDPOINT"),
			PublicEndpoint: os.Getenv("S3_PUBLIC_ENDPOINT"),
			AccessKey:      accessKey,
			SecretKey:      secretKey,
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
