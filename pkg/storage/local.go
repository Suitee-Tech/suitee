package storage

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"
)

// LocalStorage implements Service using the local file system
type LocalStorage struct {
	baseDir string
	baseURL string
}

func NewLocalStorage(baseDir, baseURL string) (*LocalStorage, error) {
	if err := os.MkdirAll(baseDir, 0755); err != nil {
		return nil, err
	}
	return &LocalStorage{
		baseDir: baseDir,
		baseURL: baseURL,
	}, nil
}

func (s *LocalStorage) Upload(ctx context.Context, bucket, filename string, contentType string, content io.Reader) (string, error) {
	dir := filepath.Join(s.baseDir, bucket)
	path := filepath.Join(dir, filename)

	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return "", err
	}

	file, err := os.Create(path)
	if err != nil {
		return "", err
	}
	defer file.Close()

	if _, err := io.Copy(file, content); err != nil {
		return "", err
	}

	return s.GetURL(bucket, filename), nil
}

func (s *LocalStorage) Delete(ctx context.Context, bucket, filename string) error {
	path := filepath.Join(s.baseDir, bucket, filename)
	return os.Remove(path)
}

func (s *LocalStorage) GetURL(bucket, filename string) string {
	return fmt.Sprintf("%s/%s/%s", s.baseURL, bucket, filename)
}

func (s *LocalStorage) GetPresignedURL(ctx context.Context, bucket, filename string, expiry time.Duration) (string, error) {
	// Local storage does not support actual signed URLs, return standard URL
	return s.GetURL(bucket, filename), nil
}

func (s *LocalStorage) GetPresignedPutURL(ctx context.Context, bucket, filename string, expiry time.Duration) (string, error) {
	return "", fmt.Errorf("presigned PUT not supported for local storage")
}

func (s *LocalStorage) IsPrivate(bucket string) bool {
	// Local storage currently exposes everything under /uploads
	return false
}
