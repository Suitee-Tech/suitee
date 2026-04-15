package storage

import (
	"context"
	"io"
	"time"
)

// Service defines the interface for file storage operations
type Service interface {
	// Upload saves a file to the storage provider and returns its URL
	Upload(ctx context.Context, bucket, filename string, contentType string, content io.Reader) (string, error)
	
	// Delete removes a file from the storage provider
	Delete(ctx context.Context, bucket, filename string) error
	
	// GetURL returns the public URL for a file
	GetURL(bucket, filename string) string

	// GetPresignedURL returns a short-lived signed URL for private files
	GetPresignedURL(ctx context.Context, bucket, filename string, expiry time.Duration) (string, error)

	// GetPresignedPutURL returns a short-lived signed URL for uploading a file via PUT
	GetPresignedPutURL(ctx context.Context, bucket, filename string, expiry time.Duration) (string, error)

	// IsPrivate returns whether a given bucket is private
	IsPrivate(bucket string) bool
}
