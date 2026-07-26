package handlers

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestRespondDocumentDownloadError(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		err        error
		wantStatus int
	}{
		{name: "cross tenant", err: errors.New("access denied"), wantStatus: http.StatusForbidden},
		{name: "missing document", err: errors.New("document not found"), wantStatus: http.StatusNotFound},
		{name: "missing file", err: errors.New("document has no file uploaded"), wantStatus: http.StatusNotFound},
		{name: "storage failure", err: errors.New("supabase sign error: status 503"), wantStatus: http.StatusInternalServerError},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			recorder := httptest.NewRecorder()
			ctx, _ := gin.CreateTestContext(recorder)
			respondDocumentDownloadError(ctx, tt.err)

			if recorder.Code != tt.wantStatus {
				t.Errorf("status = %d, want %d", recorder.Code, tt.wantStatus)
			}
		})
	}
}
