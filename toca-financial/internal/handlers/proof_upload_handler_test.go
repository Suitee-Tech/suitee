package handlers

import (
	"bytes"
	"context"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	appcontext "github.com/oginoino/toca/pkg/context"
)

type proofStorageStub struct {
	uploadErr      error
	signErr        error
	deleteErr      error
	uploadedBucket string
	uploadedName   string
	uploadedType   string
	uploadedBody   []byte
	deletedName    string
}

func (s *proofStorageStub) Upload(_ context.Context, bucket, filename, contentType string, content io.Reader) (string, error) {
	s.uploadedBucket = bucket
	s.uploadedName = filename
	s.uploadedType = contentType
	s.uploadedBody, _ = io.ReadAll(content)
	return "", s.uploadErr
}

func (s *proofStorageStub) Delete(_ context.Context, _ string, filename string) error {
	s.deletedName = filename
	return s.deleteErr
}

func (s *proofStorageStub) GetURL(_, _ string) string { return "" }

func (s *proofStorageStub) GetPresignedURL(_ context.Context, _, _ string, _ time.Duration) (string, error) {
	if s.signErr != nil {
		return "", s.signErr
	}
	return "https://files.example.test/proof?token=signed", nil
}

func (s *proofStorageStub) GetPresignedPutURL(context.Context, string, string, time.Duration) (string, error) {
	return "", errors.New("not implemented")
}

func (s *proofStorageStub) IsPrivate(bucket string) bool { return bucket == ProofBucket }

func proofUploadRequest(t *testing.T, kind, filename string, content []byte) *http.Request {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	if err := writer.WriteField("kind", kind); err != nil {
		t.Fatal(err)
	}
	part, err := writer.CreateFormFile("file", filename)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(content); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	req := httptest.NewRequest(http.MethodPost, "/api/v1/proofs", &body)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	ctx := appcontext.WithTenantID(req.Context(), "tenant-a")
	return req.WithContext(ctx)
}

func runProofUpload(t *testing.T, handler *ProofUploadHandler, req *http.Request) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = req
	handler.Upload(c)
	return recorder
}

func TestProofUploadStoresPrivateTenantScopedObject(t *testing.T) {
	storage := &proofStorageStub{}
	pdf := []byte("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF")

	response := runProofUpload(t, NewProofUploadHandler(storage), proofUploadRequest(t, "commission", "comprovante.exe", pdf))

	if response.Code != http.StatusCreated {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
	if storage.uploadedBucket != ProofBucket {
		t.Errorf("bucket = %q, want %q", storage.uploadedBucket, ProofBucket)
	}
	if !strings.HasPrefix(storage.uploadedName, "tenant-a/commission/") || !strings.HasSuffix(storage.uploadedName, ".pdf") {
		t.Errorf("object name = %q, want tenant-scoped canonical PDF path", storage.uploadedName)
	}
	if storage.uploadedType != "application/pdf" {
		t.Errorf("content type = %q, want application/pdf", storage.uploadedType)
	}
	if !bytes.Equal(storage.uploadedBody, pdf) {
		t.Error("uploaded body differs from request body")
	}
	if !strings.Contains(response.Body.String(), "https://files.example.test/proof?token=signed") {
		t.Fatalf("response does not contain signed URL: %s", response.Body.String())
	}
}

func TestProofUploadRejectsUnsupportedContent(t *testing.T) {
	storage := &proofStorageStub{}
	response := runProofUpload(t, NewProofUploadHandler(storage), proofUploadRequest(t, "commission", "fake.pdf", []byte("not a PDF")))

	if response.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
	if storage.uploadedName != "" {
		t.Fatal("unsupported content must not be uploaded")
	}
}

func TestProofUploadHidesStorageFailureAndReturnsServiceUnavailable(t *testing.T) {
	storage := &proofStorageStub{uploadErr: errors.New("internal bucket detail")}
	response := runProofUpload(t, NewProofUploadHandler(storage), proofUploadRequest(t, "commission", "proof.pdf", []byte("%PDF-1.4\n%%EOF")))

	if response.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
	if strings.Contains(response.Body.String(), "internal bucket detail") {
		t.Fatalf("internal storage error leaked to client: %s", response.Body.String())
	}
}

func TestProofUploadCleansObjectWhenSigningFails(t *testing.T) {
	storage := &proofStorageStub{signErr: errors.New("signing failed")}
	response := runProofUpload(t, NewProofUploadHandler(storage), proofUploadRequest(t, "commission", "proof.pdf", []byte("%PDF-1.4\n%%EOF")))

	if response.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
	if storage.deletedName == "" || storage.deletedName != storage.uploadedName {
		t.Errorf("deleted object = %q, uploaded = %q", storage.deletedName, storage.uploadedName)
	}
}
