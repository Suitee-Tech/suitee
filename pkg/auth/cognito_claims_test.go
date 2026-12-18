package auth

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

func signCognitoTestToken(t *testing.T, claims Claims) string {
	t.Helper()
	if authTestJWKSInstance == nil {
		t.Fatal("authTestJWKSInstance não inicializado")
	}
	tok := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
	tok.Header["kid"] = authTestJWKSInstance.kid
	signed, err := tok.SignedString(authTestJWKSInstance.key)
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}
	return signed
}

func TestMiddlewareExtractsCognitoCustomAttributesAndAccessTokenClaims(t *testing.T) {
	gin.SetMode(gin.TestMode)

	tests := []struct {
		name           string
		claims         Claims
		wantStatus     int
		wantAccountID  string
		wantTenantID   string
		wantPermission string
		wantFuncRole   string
		wantBaseRole   string
		wantPartners   int
	}{
		{
			name: "cognito access token enriched by Pre-Token Lambda V2",
			claims: Claims{
				RegisteredClaims: jwt.RegisteredClaims{
					Subject:   "sub-111",
					ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
					IssuedAt:  jwt.NewNumericDate(time.Now()),
				},
				TokenUse:               "access",
				AccountID:              "acc-111",
				TenantID:               "ten-222",
				Permission:             "admin",
				FunctionalRole:         "gestor",
				BaseRole:               "gestor",
				Type:                   "individual",
				Email:                  "broker@suitee.com.br",
				CustomPartnerTenantIDs: `["ten-p1","ten-p2"]`,
			},
			wantStatus:     http.StatusOK,
			wantAccountID:  "acc-111",
			wantTenantID:   "ten-222",
			wantPermission: "admin",
			wantFuncRole:   "gestor",
			wantBaseRole:   "gestor",
			wantPartners:   2,
		},
		{
			name: "cognito access token with custom:* attributes fallback",
			claims: Claims{
				RegisteredClaims: jwt.RegisteredClaims{
					Subject:   "sub-333",
					ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
					IssuedAt:  jwt.NewNumericDate(time.Now()),
				},
				TokenUse:               "access",
				CustomAccountID:        "acc-333",
				CustomTenantID:         "ten-444",
				CustomPermission:       "corretor",
				CustomFunctionalRole:   "corretor",
				CustomBaseRole:         "corretor",
				CustomType:             "individual",
				CustomPartnerTenantIDs: "ten-p9",
			},
			wantStatus:     http.StatusOK,
			wantAccountID:  "acc-333",
			wantTenantID:   "ten-444",
			wantPermission: "corretor",
			wantFuncRole:   "corretor",
			wantBaseRole:   "corretor",
			wantPartners:   1,
		},
		{
			name: "cognito id token rejected for API bearer auth",
			claims: Claims{
				RegisteredClaims: jwt.RegisteredClaims{
					Subject:   "sub-id-333",
					ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
					IssuedAt:  jwt.NewNumericDate(time.Now()),
				},
				TokenUse:        "id",
				CustomAccountID: "acc-333",
				CustomTenantID:  "ten-444",
			},
			wantStatus: http.StatusUnauthorized,
		},
		{
			name: "cognito access token with unverified email rejected",
			claims: Claims{
				RegisteredClaims: jwt.RegisteredClaims{
					Subject:   "sub-unv-333",
					ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
					IssuedAt:  jwt.NewNumericDate(time.Now()),
				},
				TokenUse:      "access",
				AccountID:     "acc-unv",
				EmailVerified: boolPtr(false),
			},
			wantStatus: http.StatusUnauthorized,
		},
		{
			name: "cognito refresh token rejected",
			claims: Claims{
				RegisteredClaims: jwt.RegisteredClaims{
					Subject:   "sub-444",
					ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
				},
				TokenUse:  "refresh",
				AccountID: "acc-444",
			},
			wantStatus: http.StatusUnauthorized,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			r := gin.New()
			r.Use(authTestMiddleware(t))
			signed := signCognitoTestToken(t, tc.claims)
			var gotAcc, gotTen, gotPerm, gotFuncRole, gotBaseRole string
			var gotPartners []string
			r.GET("/probe", func(c *gin.Context) {
				gotAcc = c.GetString("account_id")
				gotTen = c.GetString("tenant_id")
				gotPerm = c.GetString("permission")
				gotFuncRole = c.GetString("functional_role")
				gotBaseRole = c.GetString("base_role")
				if v, ok := c.Get("partner_tenant_ids"); ok {
					gotPartners, _ = v.([]string)
				}
				c.Status(http.StatusOK)
			})

			req := httptest.NewRequest(http.MethodGet, "/probe", nil)
			req.Header.Set("Authorization", "Bearer "+signed)
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)

			if w.Code != tc.wantStatus {
				t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
			}
			if tc.wantStatus == http.StatusOK {
				if gotAcc != tc.wantAccountID || gotTen != tc.wantTenantID ||
					gotPerm != tc.wantPermission || gotFuncRole != tc.wantFuncRole ||
					gotBaseRole != tc.wantBaseRole || len(gotPartners) != tc.wantPartners {
					t.Fatalf("got acc=%q ten=%q perm=%q func=%q base=%q partners=%v",
						gotAcc, gotTen, gotPerm, gotFuncRole, gotBaseRole, gotPartners)
				}
			}
		})
	}
}

func boolPtr(b bool) *bool { return &b }
