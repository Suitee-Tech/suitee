package storage

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// SupabaseConfig contains configuration for the Supabase Storage Service
type SupabaseConfig struct {
	URL            string // The project URL (e.g. https://xyz.supabase.co)
	ServiceRoleKey string // Must be the service_role key to bypass RLS and allow server-side operations
}

// SupabaseStorage implements the Service interface using the Supabase REST API
type SupabaseStorage struct {
	client     *http.Client
	baseURL    string
	serviceKey string
}

// NewSupabaseStorage creates a new Supabase Storage service
func NewSupabaseStorage(cfg SupabaseConfig) (Service, error) {
	if cfg.URL == "" {
		return nil, fmt.Errorf("supabase URL is required")
	}
	if cfg.ServiceRoleKey == "" {
		return nil, fmt.Errorf("supabase Service Role Key is required")
	}

	storageURL := fmt.Sprintf("%s/storage/v1", cfg.URL)
	return &SupabaseStorage{
		client:     &http.Client{Timeout: 30 * time.Second},
		baseURL:    storageURL,
		serviceKey: cfg.ServiceRoleKey,
	}, nil
}

// buildReq creates a new HTTP request with Supabase Auth headers
func (s *SupabaseStorage) buildReq(ctx context.Context, method, endpoint string, body io.Reader) (*http.Request, error) {
	req, err := http.NewRequestWithContext(ctx, method, fmt.Sprintf("%s%s", s.baseURL, endpoint), body)
	if err != nil {
		return nil, err
	}

	req.Header.Set("Authorization", "Bearer "+s.serviceKey)
	req.Header.Set("apikey", s.serviceKey)
	return req, nil
}

func escapeObjectName(name string) string {
	parts := strings.Split(name, "/")
	for i, p := range parts {
		parts[i] = url.PathEscape(p)
	}
	return strings.Join(parts, "/")
}

func (s *SupabaseStorage) Upload(ctx context.Context, bucket, filename string, contentType string, content io.Reader) (string, error) {
	// For small files, buffering is ok. For large files, stream it.
	// Supabase expects a multipart/form-data or binary upload. Here we use standard binary upload.
	endpoint := fmt.Sprintf("/object/%s/%s", bucket, escapeObjectName(filename))

	req, err := s.buildReq(ctx, http.MethodPost, endpoint, content)
	if err != nil {
		return "", fmt.Errorf("failed to create upload request: %w", err)
	}

	if contentType == "" {
		contentType = "application/octet-stream"
	}
	req.Header.Set("Content-Type", contentType)

	resp, err := s.client.Do(req)
	if err != nil {
		return "", fmt.Errorf("failed to upload to supabase: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		bodyBytes, _ := io.ReadAll(resp.Body)
		return "", fmt.Errorf("supabase upload error: status %d body %s", resp.StatusCode, string(bodyBytes))
	}

	return s.GetURL(bucket, filename), nil
}

func (s *SupabaseStorage) Delete(ctx context.Context, bucket, filename string) error {
	endpoint := fmt.Sprintf("/object/%s/%s", bucket, escapeObjectName(filename))

	req, err := s.buildReq(ctx, http.MethodDelete, endpoint, nil)
	if err != nil {
		return err
	}

	resp, err := s.client.Do(req)
	if err != nil {
		return fmt.Errorf("failed to delete from supabase: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 && resp.StatusCode != 404 { // Ignore if not found
		bodyBytes, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("supabase delete error: status %d body %s", resp.StatusCode, string(bodyBytes))
	}

	return nil
}

func (s *SupabaseStorage) GetURL(bucket, filename string) string {
	// For public buckets
	if !s.IsPrivate(bucket) {
		return fmt.Sprintf("%s/object/public/%s/%s", s.baseURL, bucket, escapeObjectName(filename))
	}
	// For private buckets, the generic GetURL shouldn't be used (or it will return an inaccessible link).
	// But to conform with the interface, we return the authenticated route.
	return fmt.Sprintf("%s/object/authenticated/%s/%s", s.baseURL, bucket, escapeObjectName(filename))
}

func (s *SupabaseStorage) GetPresignedURL(ctx context.Context, bucket, filename string, expiry time.Duration) (string, error) {
	endpoint := fmt.Sprintf("/object/sign/%s/%s", bucket, escapeObjectName(filename))

	payload := map[string]interface{}{
		"expiresIn": int(expiry.Seconds()),
	}
	bodyBytes, _ := json.Marshal(payload)

	req, err := s.buildReq(ctx, http.MethodPost, endpoint, bytes.NewReader(bodyBytes))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.client.Do(req)
	if err != nil {
		return "", fmt.Errorf("failed to get presigned url: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		respBytes, _ := io.ReadAll(resp.Body)
		return "", fmt.Errorf("supabase sign error: status %d body %s", resp.StatusCode, string(respBytes))
	}

	var result struct {
		SignedURL string `json:"signedURL"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return "", err
	}

	// Supabase returns relative path "/object/sign/..."
	return s.baseURL + result.SignedURL, nil
}

func (s *SupabaseStorage) GetPresignedPutURL(ctx context.Context, bucket, filename string, expiry time.Duration) (string, error) {
	// Note: Supabase supports presigned uploads (uploadUrl) using a slightly different endpoint
	endpoint := fmt.Sprintf("/object/upload/sign/%s/%s", bucket, escapeObjectName(filename))

	payload := map[string]interface{}{
		"expiresIn": int(expiry.Seconds()),
	}
	bodyBytes, _ := json.Marshal(payload)

	req, err := s.buildReq(ctx, http.MethodPost, endpoint, bytes.NewReader(bodyBytes))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.client.Do(req)
	if err != nil {
		return "", fmt.Errorf("failed to get presigned put url: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		respBytes, _ := io.ReadAll(resp.Body)
		return "", fmt.Errorf("supabase sign upload error: status %d body %s", resp.StatusCode, string(respBytes))
	}

	var result struct {
		URL string `json:"url"` // The presigned PUT URL
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return "", err
	}

	return s.baseURL + result.URL, nil
}

func (s *SupabaseStorage) IsPrivate(bucket string) bool {
	// According to the specification in docs/supabase/migration.md
	switch bucket {
	case "toca-message-attachments", "toca-documents":
		return true
	default:
		// toca-avatars, toca-logos, toca-property-images
		return false
	}
}
