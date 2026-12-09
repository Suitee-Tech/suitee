package storage

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"
)

func TestS3PresignedURLsSignWithPublicEndpointHost(t *testing.T) {
	// Fake internal S3 endpoint only answers bucket initialization calls cleanly
	// while PublicEndpoint points at an unreachable host to prove presigning runs
	// purely offline and binds its SigV4 signature to PublicEndpoint.Host.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodHead, http.MethodPut:
			w.WriteHeader(http.StatusOK)
		default:
			w.WriteHeader(http.StatusOK)
		}
	}))
	defer srv.Close()

	internalParsed, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatalf("parse srv URL: %v", err)
	}

	s, err := NewS3Storage(S3Config{
		Endpoint:       internalParsed.Host,
		PublicEndpoint: "http://public-s3.invalid:9000",
		AccessKey:      "minioadmin",
		SecretKey:      "minioadmin",
		Region:         "us-east-1",
		UseSSL:         false,
	})
	if err != nil {
		t.Fatalf("NewS3Storage: %v", err)
	}

	getURL, err := s.GetPresignedURL(context.Background(), "toca-documents", "tenant-1/contrato/doc.pdf", 15*time.Minute)
	if err != nil {
		t.Fatalf("GetPresignedURL: %v", err)
	}
	parsedGet, err := url.Parse(getURL)
	if err != nil {
		t.Fatalf("parse getURL: %v", err)
	}
	if parsedGet.Scheme != "http" || parsedGet.Host != "public-s3.invalid:9000" {
		t.Fatalf("GetPresignedURL host = %s://%s, want http://public-s3.invalid:9000", parsedGet.Scheme, parsedGet.Host)
	}
	if parsedGet.Query().Get("X-Amz-Signature") == "" {
		t.Fatalf("expected X-Amz-Signature in presigned GET URL: %s", getURL)
	}

	// Verify the signature matches an untouched signature computed directly against public-s3.invalid:9000
	expectedGet, err := s.presignClient.PresignedGetObject(context.Background(), "toca-documents", "tenant-1/contrato/doc.pdf", 15*time.Minute, map[string][]string{})
	if err != nil {
		t.Fatalf("expected PresignedGetObject: %v", err)
	}
	if parsedGet.Query().Get("X-Amz-Signature") != expectedGet.Query().Get("X-Amz-Signature") {
		t.Fatalf("signature mismatch: got %q, want %q", parsedGet.Query().Get("X-Amz-Signature"), expectedGet.Query().Get("X-Amz-Signature"))
	}

	putURL, err := s.GetPresignedPutURL(context.Background(), "toca-documents", "tenant-1/contrato/doc.pdf", 15*time.Minute)
	if err != nil {
		t.Fatalf("GetPresignedPutURL: %v", err)
	}
	parsedPut, err := url.Parse(putURL)
	if err != nil {
		t.Fatalf("parse putURL: %v", err)
	}
	if parsedPut.Host != "public-s3.invalid:9000" {
		t.Fatalf("GetPresignedPutURL host = %q, want public-s3.invalid:9000", parsedPut.Host)
	}

	var _ InternalPresignedService = s
	internalGetURL, err := s.GetInternalPresignedURL(context.Background(), "toca-documents", "tenant-1/contrato/doc.pdf", 15*time.Minute)
	if err != nil {
		t.Fatalf("GetInternalPresignedURL: %v", err)
	}
	parsedInternalGet, err := url.Parse(internalGetURL)
	if err != nil {
		t.Fatalf("parse internalGetURL: %v", err)
	}
	if parsedInternalGet.Scheme != "http" || parsedInternalGet.Host != internalParsed.Host {
		t.Fatalf("GetInternalPresignedURL host = %s://%s, want http://%s", parsedInternalGet.Scheme, parsedInternalGet.Host, internalParsed.Host)
	}
	if parsedInternalGet.Query().Get("X-Amz-Signature") == "" {
		t.Fatalf("expected X-Amz-Signature in internal presigned GET URL: %s", internalGetURL)
	}
	expectedInternalGet, err := s.client.PresignedGetObject(context.Background(), "toca-documents", "tenant-1/contrato/doc.pdf", 15*time.Minute, map[string][]string{})
	if err != nil {
		t.Fatalf("expected internal PresignedGetObject: %v", err)
	}
	if parsedInternalGet.Query().Get("X-Amz-Signature") != expectedInternalGet.Query().Get("X-Amz-Signature") {
		t.Fatalf("internal signature mismatch: got %q, want %q", parsedInternalGet.Query().Get("X-Amz-Signature"), expectedInternalGet.Query().Get("X-Amz-Signature"))
	}
}
