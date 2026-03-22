package storage

import (
	"context"
	"io"
)

// Service defines the interface for file storage operations
type Service interface {
	// Upload saves a file to the storage provider and returns its URL
	Upload(ctx context.Context, bucket, filename string, contentType string, content io.Reader) (string, error)
	
	// Delete removes a file from the storage provider
	Delete(ctx context.Context, bucket, filename string) error
	
	// GetURL returns the public URL for a file
	GetURL(bucket, filename string) string
}