package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	appCtx "github.com/oginoino/toca/pkg/context"
)

func TestGetMyPermissions_NoFallbackForUnassignedOrClient(t *testing.T) {
	gin.SetMode(gin.TestMode)
	handler := NewPermissionsHandler(nil)

	cases := []struct {
		name           string
		functionalRole string
		profile        string
	}{
		{name: "client profile with empty role", functionalRole: "", profile: "cliente"},
		{name: "member profile with empty role", functionalRole: "", profile: "member"},
		{name: "owner profile with empty role", functionalRole: "", profile: "owner"},
		{name: "client functional role", functionalRole: "cliente", profile: "member"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(rec)
			req := httptest.NewRequest(http.MethodGet, "/api/v1/me/permissions", nil)
			ctx := appCtx.WithTenantID(req.Context(), "tenant-1")
			ctx = appCtx.WithFunctionalRole(ctx, tc.functionalRole)
			ctx = appCtx.WithUserPermission(ctx, tc.profile)
			c.Request = req.WithContext(ctx)

			handler.GetMyPermissions(c)

			if rec.Code != http.StatusOK {
				t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
			}

			var body struct {
				FunctionalRole string   `json:"functional_role"`
				BaseRole       string   `json:"base_role"`
				Profile        string   `json:"profile"`
				Permissions    []string `json:"permissions"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatalf("invalid json: %v", err)
			}
			if body.FunctionalRole != tc.functionalRole {
				t.Fatalf("expected functional_role %q, got %q", tc.functionalRole, body.FunctionalRole)
			}
			if body.Profile != tc.profile {
				t.Fatalf("expected profile %q, got %q", tc.profile, body.Profile)
			}
			if body.Permissions == nil || len(body.Permissions) != 0 {
				t.Fatalf("expected empty non-nil permissions, got %#v", body.Permissions)
			}
			if body.BaseRole != "" {
				t.Fatalf("expected empty base_role, got %q", body.BaseRole)
			}
		})
	}
}
