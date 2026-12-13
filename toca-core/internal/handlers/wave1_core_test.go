package handlers

import (
	"bytes"
	"context"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	service "github.com/oginoino/toca-core/internal/services"
	"github.com/oginoino/toca/pkg/virusscan"
)

type fakeVirusScanner struct {
	res virusscan.Result
	err error
}

func (f *fakeVirusScanner) Scan(_ context.Context, r io.Reader) (virusscan.Result, error) {
	_, _ = io.ReadAll(r)
	return f.res, f.err
}

func newJPEGUploadRequest(t *testing.T) *http.Request {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, err := mw.CreateFormFile("file", "photo.jpg")
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	// Minimal JPEG magic bytes + padding
	jpegBytes := append([]byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 'J', 'F', 'I', 'F', 0x00}, bytes.Repeat([]byte{0x00}, 512)...)
	if _, err := fw.Write(jpegBytes); err != nil {
		t.Fatalf("write jpeg: %v", err)
	}
	_ = mw.Close()

	req := httptest.NewRequest(http.MethodPost, "/properties/prop-1/media/images", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	return req
}

func TestPropertyHandler_UploadImage_VirusScannerEnforced(t *testing.T) {
	gin.SetMode(gin.TestMode)

	t.Run("infected file returns 422 and skips storage", func(t *testing.T) {
		st := &storageMock{}
		h := NewPropertyHandler(nil, st, nil).WithVirusScanner(&fakeVirusScanner{
			res: virusscan.Result{Clean: false, Signature: "Eicar-Signature"},
		})
		r := gin.New()
		r.POST("/properties/:id/media/images", h.UploadImage)

		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, newJPEGUploadRequest(t))
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("got %d, want 422: %s", rec.Code, rec.Body.String())
		}
		if st.uploadedFilename != "" {
			t.Fatalf("infected upload reached storage: %s", st.uploadedFilename)
		}
	})

	t.Run("unavailable scanner fails closed with 503", func(t *testing.T) {
		st := &storageMock{}
		h := NewPropertyHandler(nil, st, nil).WithVirusScanner(&fakeVirusScanner{
			err: virusscan.ErrScannerUnavailable,
		})
		r := gin.New()
		r.POST("/properties/:id/media/images", h.UploadImage)

		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, newJPEGUploadRequest(t))
		if rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("got %d, want 503: %s", rec.Code, rec.Body.String())
		}
		if st.uploadedFilename != "" {
			t.Fatalf("unscanned upload reached storage: %s", st.uploadedFilename)
		}
	})

	t.Run("clean scan uploads to storage", func(t *testing.T) {
		st := &storageMock{}
		h := NewPropertyHandler(nil, st, nil).WithVirusScanner(&fakeVirusScanner{
			res: virusscan.Result{Clean: true},
		})
		r := gin.New()
		r.POST("/properties/:id/media/images", h.UploadImage)

		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, newJPEGUploadRequest(t))
		if rec.Code != http.StatusCreated {
			t.Fatalf("got %d, want 201: %s", rec.Code, rec.Body.String())
		}
		if st.uploadedFilename == "" {
			t.Fatal("expected clean upload to persist")
		}
	})
}

func TestCaptacaoHandler_Capturar_ValidationErrorsReturn400(t *testing.T) {
	for _, errCase := range []error{
		service.ErrExclusiveCaptureNotShareable,
		&service.AmenitiesValidationError{Message: "invalid amenity"},
		errors.New("address verification is temporarily unavailable"),
	} {
		_ = errCase
	}

	svc := &fakeCaptacaoPropertyService{createErr: service.ErrExclusiveCaptureNotShareable}
	r := newCaptacaoRouter(svc)
	req := httptest.NewRequest(http.MethodPost, "/captacao", bytes.NewReader(captacaoPayload()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("exclusive capture error status = %d, want 400: %s", rec.Code, rec.Body.String())
	}

	svc.createErr = &service.AmenitiesValidationError{Message: "Comodidade inválida"}
	req2 := httptest.NewRequest(http.MethodPost, "/captacao", bytes.NewReader(captacaoPayload()))
	req2.Header.Set("Content-Type", "application/json")
	rec2 := httptest.NewRecorder()
	r.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusBadRequest {
		t.Fatalf("amenities error status = %d, want 400: %s", rec2.Code, rec2.Body.String())
	}
}

func TestSettingsHandler_CreateWebhook_BlocksSSRF(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	body := bytes.NewBufferString(`{"url":"http://127.0.0.1:8080/internal-hook","events":["deal.created"],"is_active":true}`)
	req := httptest.NewRequest(http.MethodPost, "/company-settings/webhooks", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("SSRF webhook URL status = %d, want 400: %s", rec.Code, rec.Body.String())
	}
}
