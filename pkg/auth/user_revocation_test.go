package auth

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

type fakeUserRevocationStore struct {
	mu   sync.Mutex
	data map[string]string
}

func newFakeUserRevocationStore() *fakeUserRevocationStore {
	return &fakeUserRevocationStore{data: map[string]string{}}
}

func (f *fakeUserRevocationStore) Set(_ context.Context, key string, value interface{}, _ time.Duration) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	switch v := value.(type) {
	case string:
		f.data[key] = v
	default:
		f.data[key] = ""
	}
	return nil
}

func (f *fakeUserRevocationStore) Delete(_ context.Context, keys ...string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, k := range keys {
		delete(f.data, k)
	}
	return nil
}

func (f *fakeUserRevocationStore) IsRevoked(_ context.Context, tenantID, accountID string) (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	_, ok := f.data[MembershipRevocationKey(tenantID, accountID)]
	return ok, nil
}

func (f *fakeUserRevocationStore) IsRevokedSince(_ context.Context, tenantID, accountID string, issuedAt time.Time) (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	raw := f.data[MembershipRevocationKey(tenantID, accountID)]
	if raw == "" {
		return false, nil
	}
	return revocationMarkRevokesUntil(raw, issuedAt), nil
}

func (f *fakeUserRevocationStore) IsUserSessionRevoked(_ context.Context, accountID, tokenHash string, issuedAt time.Time) (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if tokenHash != "" && f.data[TokenRevocationKey(tokenHash)] != "" {
		return true, nil
	}
	if accountID != "" {
		if raw := f.data[UserRevocationKey(accountID)]; raw != "" && revocationMarkRevokesUntil(raw, issuedAt) {
			return true, nil
		}
	}
	return false, nil
}

func TestUserAndTokenRevocationEnforcement(t *testing.T) {
	gin.SetMode(gin.TestMode)
	store := newFakeUserRevocationStore()
	origChecker := revocationChecker
	SetRevocationChecker(store)
	t.Cleanup(func() { SetRevocationChecker(origChecker) })

	now := time.Now()
	oldTok := signCognitoTestToken(t, Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   "sub-1",
			ExpiresAt: jwt.NewNumericDate(now.Add(time.Hour)),
			IssuedAt:  jwt.NewNumericDate(now.Add(-10 * time.Second)),
		},
		TokenUse:  "access",
		AccountID: "acc-user-1",
		// Sem tenant_id proposital (conta portal / sem empresa)
	})
	otherTok := signCognitoTestToken(t, Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   "sub-1",
			ExpiresAt: jwt.NewNumericDate(now.Add(time.Hour)),
			IssuedAt:  jwt.NewNumericDate(now.Add(2 * time.Second)),
		},
		TokenUse:  "access",
		AccountID: "acc-user-1",
	})

	r := gin.New()
	r.Use(authTestMiddleware(t))
	r.GET("/probe", func(c *gin.Context) { c.Status(http.StatusOK) })

	doReq := func(tok string) int {
		req := httptest.NewRequest(http.MethodGet, "/probe", nil)
		req.Header.Set("Authorization", "Bearer "+tok)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w.Code
	}

	if code := doReq(oldTok); code != http.StatusOK {
		t.Fatalf("expected 200 before revocation, got %d", code)
	}

	// 1. Revogar apenas oldTok mantém otherTok válido.
	if err := RevokeAccessToken(context.Background(), store, oldTok, time.Hour); err != nil {
		t.Fatalf("RevokeAccessToken: %v", err)
	}
	if code := doReq(oldTok); code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for revoked token, got %d", code)
	}
	if code := doReq(otherTok); code != http.StatusOK {
		t.Fatalf("expected 200 for sibling token, got %d", code)
	}

	// 2. Revogar sessões do usuário até now+1 derruba token emitido no passado, mas
	// token emitido depois (futuro relativo) continua aceito.
	_ = store.Set(context.Background(), UserRevocationKey("acc-user-1"), strconv.FormatInt(now.Unix()+1, 10), time.Hour)
	pastTok := signCognitoTestToken(t, Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   "sub-1",
			ExpiresAt: jwt.NewNumericDate(now.Add(time.Hour)),
			IssuedAt:  jwt.NewNumericDate(now.Add(-time.Second)),
		},
		TokenUse:  "access",
		AccountID: "acc-user-1",
	})
	if code := doReq(pastTok); code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for pre-cutoff token, got %d", code)
	}
	if code := doReq(otherTok); code != http.StatusOK {
		t.Fatalf("expected 200 for post-cutoff token, got %d", code)
	}

	// 3. Suspensão da conta bloqueia qualquer token (inclusive emitido no futuro).
	if err := SuspendUserAccount(context.Background(), store, "acc-user-1"); err != nil {
		t.Fatalf("SuspendUserAccount: %v", err)
	}
	if code := doReq(otherTok); code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when account suspended, got %d", code)
	}
}
