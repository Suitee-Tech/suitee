package handlers_test

// Testes do InAppNotificationHandler (List, GetUnreadCount, MarkAsRead, MarkAllAsRead).
// Usa o router real (commRouterWithRepo) com dublê em memória.

import (
	"context"
	"net/http"
	"testing"

	"github.com/oginoino/toca/toca-comm/internal/domain/notification"
	"github.com/oginoino/toca/toca-comm/internal/repository"
)

// inAppMemRepo é um dublê em memória do InAppNotificationRepository.
type inAppMemRepo struct {
	repository.InAppNotificationRepository

	notifications []*notification.InAppNotification
	errNext       error
}

func (r *inAppMemRepo) Create(_ context.Context, n *notification.InAppNotification) error {
	if r.errNext != nil {
		e := r.errNext
		r.errNext = nil
		return e
	}
	r.notifications = append(r.notifications, n)
	return nil
}

func (r *inAppMemRepo) List(_ context.Context, _, _ string, _, _ int) ([]*notification.InAppNotification, int, error) {
	if r.errNext != nil {
		e := r.errNext
		r.errNext = nil
		return nil, 0, e
	}
	return r.notifications, len(r.notifications), nil
}

func (r *inAppMemRepo) GetUnreadCount(_ context.Context, _, _ string) (int, error) {
	if r.errNext != nil {
		e := r.errNext
		r.errNext = nil
		return 0, e
	}
	count := 0
	for _, n := range r.notifications {
		if !n.IsRead {
			count++
		}
	}
	return count, nil
}

func (r *inAppMemRepo) MarkAsRead(_ context.Context, id, _, _ string) error {
	if r.errNext != nil {
		e := r.errNext
		r.errNext = nil
		return e
	}
	for _, n := range r.notifications {
		if n.ID == id {
			n.IsRead = true
		}
	}
	return nil
}

func (r *inAppMemRepo) MarkAllAsRead(_ context.Context, _, _ string) error {
	if r.errNext != nil {
		e := r.errNext
		r.errNext = nil
		return e
	}
	for _, n := range r.notifications {
		n.IsRead = true
	}
	return nil
}

// commRouterWithInApp sobe o router com repositórios de mensagens e in-app.
func commRouterWithInApp(t *testing.T, jwksURL string, inApp repository.InAppNotificationRepository) interface{ ServeHTTP(http.ResponseWriter, *http.Request) } {
	t.Helper()
	return commRouterFull(t, jwksURL, &minimalMessageRepo{}, inApp)
}

// ─────────────────── testes do InAppNotificationHandler ──────────────────────

// TestInAppHandler_List_HappyPath — GET /notifications/inapp retorna lista paginada.
func TestInAppHandler_List_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	inApp := &inAppMemRepo{}
	r := commRouterFull(t, jwks.server.URL, &minimalMessageRepo{}, inApp)
	token := jwks.tokenWithRole(t, "acc-user", "tenant-1", "corretor")

	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/notifications/inapp?limit=10&offset=0", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("GET inapp notifications: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestInAppHandler_List_DefaultPagination — GET sem params usa defaults seguros.
func TestInAppHandler_List_DefaultPagination(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	inApp := &inAppMemRepo{}
	r := commRouterFull(t, jwks.server.URL, &minimalMessageRepo{}, inApp)
	token := jwks.tokenWithRole(t, "acc-user", "tenant-1", "corretor")

	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/notifications/inapp", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("GET inapp sem params: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestInAppHandler_GetUnreadCount_HappyPath — GET /notifications/inapp/unread-count.
func TestInAppHandler_GetUnreadCount_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	inApp := &inAppMemRepo{}
	r := commRouterFull(t, jwks.server.URL, &minimalMessageRepo{}, inApp)
	token := jwks.tokenWithRole(t, "acc-user", "tenant-1", "corretor")

	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/notifications/inapp/unread-count", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("GET unread count: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestInAppHandler_MarkAsRead_HappyPath — PUT /notifications/inapp/:id/read.
func TestInAppHandler_MarkAsRead_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	inApp := &inAppMemRepo{
		notifications: []*notification.InAppNotification{
			{ID: "notif-01", TenantID: "tenant-1", UserID: "acc-user", IsRead: false},
		},
	}
	r := commRouterFull(t, jwks.server.URL, &minimalMessageRepo{}, inApp)
	token := jwks.tokenWithRole(t, "acc-user", "tenant-1", "corretor")

	w := doCommRequest(t, r, http.MethodPut,
		"/api/v1/notifications/inapp/notif-01/read", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("PUT mark as read: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestInAppHandler_MarkAllAsRead_HappyPath — PUT /notifications/inapp/read-all.
func TestInAppHandler_MarkAllAsRead_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	inApp := &inAppMemRepo{
		notifications: []*notification.InAppNotification{
			{ID: "notif-01", TenantID: "tenant-1", UserID: "acc-user", IsRead: false},
			{ID: "notif-02", TenantID: "tenant-1", UserID: "acc-user", IsRead: false},
		},
	}
	r := commRouterFull(t, jwks.server.URL, &minimalMessageRepo{}, inApp)
	token := jwks.tokenWithRole(t, "acc-user", "tenant-1", "corretor")

	w := doCommRequest(t, r, http.MethodPut,
		"/api/v1/notifications/inapp/read-all", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("PUT mark all as read: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestInAppHandler_PushNotification_CrossTenant — P1/A3: serviço pedindo tenant estrangeiro retorna 403.
func TestInAppHandler_PushNotification_CrossTenant(t *testing.T) {
	inApp := &inAppMemRepo{}
	r := commRouterFull(t, "", &minimalMessageRepo{}, inApp)
	key := withNamedServiceKey(t, "toca-financial", "key-fin-inapp", "tenant-a")

	w := doCommRequest(t, r, http.MethodPost,
		"/api/v1/comm/internal/notifications/acc-user",
		`{"title":"Teste","message":"msg","data":{"tenant_id":"tenant-vitima"}}`,
		map[string]string{"X-Internal-Key": key})

	if w.Code != http.StatusForbidden {
		t.Fatalf("push cross-tenant: esperado 403, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestInAppHandler_PushNotification_OwnTenant — serviço no próprio tenant: 200.
func TestInAppHandler_PushNotification_OwnTenant(t *testing.T) {
	inApp := &inAppMemRepo{}
	r := commRouterFull(t, "", &minimalMessageRepo{}, inApp)
	key := withNamedServiceKey(t, "toca-financial", "key-fin-inapp2", "tenant-b")

	w := doCommRequest(t, r, http.MethodPost,
		"/api/v1/comm/internal/notifications/acc-user",
		`{"title":"Cobrança","message":"Vence amanhã","data":{"tenant_id":"tenant-b"}}`,
		map[string]string{"X-Internal-Key": key})

	if w.Code != http.StatusOK {
		t.Fatalf("push mesmo tenant: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}
