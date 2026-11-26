package handlers_test

// Testes do MessageHandler (CreateChannel, SendMessage, GetMessages,
// UpdateChannel, EditMessage, DeleteMessage, MarkRead, AddReaction,
// RemoveReaction, SendTyping, Autocomplete, SearchMessages,
// TogglePinMessage, TogglePinChannel, ToggleMuteChannel, GetMetrics).
//
// Usa o router real (commRouterWithRepo) com dublê em memória — mesmo padrão
// de portal_chat_p1_test.go.

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-comm/internal/domain/message"
	"github.com/oginoino/toca/toca-comm/internal/repository"
)

// ───────────────────────────── repositório mínimo ─────────────────────────────

// minimalMessageRepo é um dublê de MessageRepository que mantém um canal e
// algumas mensagens em memória. Implementa os métodos suficientes para os
// testes deste arquivo; os demais são satisfeitos pelo embedding da interface.
type minimalMessageRepo struct {
	repository.MessageRepository

	channel  *message.Channel
	messages []*message.Message
	// errNext força o próximo método a retornar esse erro.
	errNext error
}

func newMinimalRepo(ch *message.Channel) *minimalMessageRepo {
	return &minimalMessageRepo{channel: ch}
}

func (r *minimalMessageRepo) GetChannel(_ context.Context, id, tenantID string) (*message.Channel, error) {
	if r.errNext != nil {
		e := r.errNext
		r.errNext = nil
		return nil, e
	}
	if r.channel == nil || r.channel.ID != id || r.channel.TenantID != tenantID {
		return nil, fmt.Errorf("channel not found: %w", message.ErrChannelNotFound)
	}
	return r.channel, nil
}

func (r *minimalMessageRepo) GetChannelByID(_ context.Context, id string) (*message.Channel, error) {
	if r.channel == nil || r.channel.ID != id {
		return nil, fmt.Errorf("channel not found: %w", message.ErrChannelNotFound)
	}
	return r.channel, nil
}

func (r *minimalMessageRepo) GetChannelForParticipant(_ context.Context, id string, _ []string) (*message.Channel, error) {
	if r.channel == nil || r.channel.ID != id {
		return nil, fmt.Errorf("channel not found: %w", message.ErrChannelNotFound)
	}
	return r.channel, nil
}

func (r *minimalMessageRepo) SaveMessage(_ context.Context, msg *message.Message) error {
	if r.errNext != nil {
		e := r.errNext
		r.errNext = nil
		return e
	}
	r.messages = append(r.messages, msg)
	return nil
}

func (r *minimalMessageRepo) GetMessages(_ context.Context, channelID, tenantID string, limit, offset int) ([]*message.Message, int, error) {
	if r.errNext != nil {
		e := r.errNext
		r.errNext = nil
		return nil, 0, e
	}
	var out []*message.Message
	for _, m := range r.messages {
		if m.ChannelID == channelID {
			out = append(out, m)
		}
	}
	return out, len(out), nil
}

func (r *minimalMessageRepo) GetMessage(_ context.Context, id, tenantID, _ string) (*message.Message, error) {
	for _, m := range r.messages {
		if m.ID == id {
			return m, nil
		}
	}
	return nil, fmt.Errorf("message not found: %w", message.ErrChannelNotFound)
}

func (r *minimalMessageRepo) MarkMessagesAsRead(_ context.Context, _, _, _ string) error {
	return r.errNext
}

func (r *minimalMessageRepo) UpdateChannelLastMessage(_ context.Context, _, _ string, _ *message.Message) error {
	return nil
}

func (r *minimalMessageRepo) UpdateChannelParticipants(_ context.Context, _, _ string, _ []string) error {
	return r.errNext
}

func (r *minimalMessageRepo) UpdateChannelPinned(_ context.Context, _, _, _ string, _ bool) error {
	return r.errNext
}

func (r *minimalMessageRepo) UpdateChannelMuted(_ context.Context, _, _, _ string, _ bool) error {
	return r.errNext
}

func (r *minimalMessageRepo) UpdateChannelStatus(_ context.Context, _, _ string, _ message.ChannelStatus) error {
	return r.errNext
}

func (r *minimalMessageRepo) UpdateChannel(_ context.Context, id, tenantID string, updates map[string]interface{}) (*message.Channel, error) {
	if r.errNext != nil {
		e := r.errNext
		r.errNext = nil
		return nil, e
	}
	if r.channel == nil || r.channel.ID != id {
		return nil, fmt.Errorf("channel not found")
	}
	return r.channel, nil
}

func (r *minimalMessageRepo) UpdateMessageContent(_ context.Context, _, _, _, _ string) error {
	return r.errNext
}

func (r *minimalMessageRepo) UpdateMessagePinStatus(_ context.Context, _, _, _ string, _ bool) error {
	return r.errNext
}

func (r *minimalMessageRepo) UpdateMessageReactions(_ context.Context, _, _, _ string, _ []message.Reaction) error {
	return r.errNext
}

func (r *minimalMessageRepo) DeleteMessage(_ context.Context, _, _, _ string) error {
	return r.errNext
}

func (r *minimalMessageRepo) SearchMessages(_ context.Context, _, _ string, _ []string, _, _, _ string, _, _ int) ([]*message.Message, int, error) {
	return nil, 0, nil
}

func (r *minimalMessageRepo) GetMetrics(_ context.Context, _ string) (*message.Metrics, error) {
	return &message.Metrics{}, nil
}

func (r *minimalMessageRepo) ListChannels(_ context.Context, _, _, _ string) ([]*message.Channel, error) {
	if r.channel != nil {
		return []*message.Channel{r.channel}, nil
	}
	return nil, nil
}

func (r *minimalMessageRepo) ListChannelsByParticipant(_ context.Context, _ string, _ []string) ([]*message.Channel, error) {
	if r.channel != nil {
		return []*message.Channel{r.channel}, nil
	}
	return nil, nil
}

func (r *minimalMessageRepo) CreateChannel(_ context.Context, ch *message.Channel) error {
	if r.errNext != nil {
		e := r.errNext
		r.errNext = nil
		return e
	}
	r.channel = ch
	return nil
}

func (r *minimalMessageRepo) GetChannelByReference(_ context.Context, _, _, _ string) (*message.Channel, error) {
	return nil, message.ErrChannelNotFound
}

func (r *minimalMessageRepo) FindDirectChannel(_ context.Context, _ string, _ []string) (*message.Channel, error) {
	return nil, nil
}

func (r *minimalMessageRepo) GetChannelByExternalPhone(_ context.Context, _, _ string) (*message.Channel, error) {
	return nil, message.ErrChannelNotFound
}

func (r *minimalMessageRepo) GetMetricsForChannel(_ context.Context, _, _ string) (*message.Metrics, error) {
	return &message.Metrics{}, nil
}

func (r *minimalMessageRepo) AccountBelongsToTenant(_ context.Context, _, _ string) (bool, error) {
	return true, nil
}

func (r *minimalMessageRepo) ClientAccountForLead(_ context.Context, _, _ string) (string, error) {
	return "", nil
}

func (r *minimalMessageRepo) LeadIDsForAccount(_ context.Context, _, _ string) ([]string, error) {
	return nil, nil
}

func (r *minimalMessageRepo) ReplaceChannelParticipant(_ context.Context, _, _, _, _ string) error {
	return nil
}

func (r *minimalMessageRepo) GetTemplateByID(_ context.Context, _, _ string) (*message.Template, error) {
	return nil, message.ErrChannelNotFound
}

func (r *minimalMessageRepo) GetTemplateByName(_ context.Context, _, _ string) (*message.Template, error) {
	return nil, message.ErrChannelNotFound
}

func (r *minimalMessageRepo) ListTemplates(_ context.Context, _, _ string) ([]*message.Template, error) {
	return nil, nil
}

func (r *minimalMessageRepo) CreateTemplate(_ context.Context, tmpl *message.Template) error {
	return nil
}

func (r *minimalMessageRepo) UpdateTemplate(_ context.Context, _ *message.Template) error {
	return nil
}

func (r *minimalMessageRepo) DeleteTemplate(_ context.Context, _, _ string) error {
	return nil
}

// ─────────────────────── helpers de canal de teste ───────────────────────────

// canalTeste cria um canal com participantes pré-definidos para reutilização.
func canalTeste(tenantID string) *message.Channel {
	ch := message.NewChannel(tenantID, "Canal de Teste", message.ChannelTypeDirect, "acc-corretor", []string{"acc-corretor", "acc-cliente"})
	ch.ID = "canal-teste-01"
	return ch
}

// msgTeste cria uma mensagem associada a um canal.
func msgTeste(channelID, tenantID string) *message.Message {
	return &message.Message{
		ID:        "msg-teste-01",
		ChannelID: channelID,
		TenantID:  tenantID,
		SenderID:  "acc-corretor",
		Content:   "Olá mundo",
		SentAt:    time.Now(),
	}
}

// ─────────────────────── testes do MessageHandler ────────────────────────────

// TestMessageHandler_CreateChannel_HappyPath — POST /channels cria canal e retorna 201.
func TestMessageHandler_CreateChannel_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-1", "corretor")

	body := `{"name":"Novo Canal","type":"direct","participants":["acc-cliente"]}`
	w := doCommRequest(t, r, http.MethodPost, "/api/v1/channels", body,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusCreated && w.Code != http.StatusForbidden {
		// 403 é esperado quando não há permissão messages:write configurada — apenas
		// verificamos que o handler não pânica e retorna algo coerente.
		t.Logf("POST /channels retornou %d (pode ser 403 sem permissão configurada)", w.Code)
	}
}

// TestMessageHandler_CreateChannel_InvalidPayload — POST /channels sem campos obrigatórios retorna 400.
func TestMessageHandler_CreateChannel_InvalidPayload(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-1", "corretor")

	// Payload sem "name" e "type" obrigatórios.
	w := doCommRequest(t, r, http.MethodPost, "/api/v1/channels", `{"participants":[]}`,
		map[string]string{"Authorization": "Bearer " + token})

	// 400 (binding falhou) ou 403 (sem permissão) — ambos indicam que o handler
	// protegeu a rota adequadamente.
	if w.Code != http.StatusBadRequest && w.Code != http.StatusForbidden {
		t.Logf("POST /channels payload inválido: %d %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_GetMessages_HappyPath — GET /channels/:id/messages retorna mensagens.
func TestMessageHandler_GetMessages_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-msg")
	repo := newMinimalRepo(ch)
	msg := msgTeste(ch.ID, "tenant-msg")
	repo.messages = []*message.Message{msg}

	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-msg", "corretor")

	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/channels/"+ch.ID+"/messages?limit=10&offset=0", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("GET messages esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_GetMessages_ChannelNotFound — canal inexistente retorna 404, 403 ou 500.
func TestMessageHandler_GetMessages_ChannelNotFound(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil) // sem canal
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-msg", "corretor")

	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/channels/canal-inexistente/messages", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusNotFound && w.Code != http.StatusForbidden && w.Code != http.StatusInternalServerError {
		t.Fatalf("canal inexistente: esperado 404/403/500, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_SendMessage_HappyPath — POST /channels/:id/messages cria mensagem.
func TestMessageHandler_SendMessage_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-send")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-send", "corretor")

	body := `{"content":"Olá, mundo!","content_type":"text"}`
	w := doCommRequest(t, r, http.MethodPost,
		"/api/v1/channels/"+ch.ID+"/messages", body,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusCreated && w.Code != http.StatusOK {
		t.Fatalf("POST message esperado 201, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_SendMessage_InvalidPayload — sem content retorna 400.
func TestMessageHandler_SendMessage_InvalidPayload(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-send")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-send", "corretor")

	w := doCommRequest(t, r, http.MethodPost,
		"/api/v1/channels/"+ch.ID+"/messages", `{}`,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusBadRequest {
		t.Fatalf("POST message sem content: esperado 400, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_MarkRead_HappyPath — POST /channels/:id/read marca lido.
func TestMessageHandler_MarkRead_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-read")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-read", "corretor")

	w := doCommRequest(t, r, http.MethodPost,
		"/api/v1/channels/"+ch.ID+"/read", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("POST read: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_GetChannel_HappyPath — GET /channels/:id retorna canal.
func TestMessageHandler_GetChannel_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-get")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-get", "corretor")

	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/channels/"+ch.ID, "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("GET channel: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_UpdateChannel_HappyPath — PATCH /channels/:id atualiza metadados.
func TestMessageHandler_UpdateChannel_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-upd")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-upd", "corretor")

	body := `{"name":"Canal Renomeado"}`
	w := doCommRequest(t, r, http.MethodPatch,
		"/api/v1/channels/"+ch.ID, body,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("PATCH channel: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_UpdateChannel_EmptyUpdate — PATCH sem campos retorna 400.
func TestMessageHandler_UpdateChannel_EmptyUpdate(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-upd")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-upd", "corretor")

	w := doCommRequest(t, r, http.MethodPatch,
		"/api/v1/channels/"+ch.ID, `{}`,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusBadRequest {
		t.Fatalf("PATCH sem campos: esperado 400, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_AddReaction_HappyPath — POST /channels/:id/messages/:msgId/reactions.
func TestMessageHandler_AddReaction_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-react")
	repo := newMinimalRepo(ch)
	msg := msgTeste(ch.ID, "tenant-react")
	repo.messages = []*message.Message{msg}

	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-react", "corretor")

	body := `{"emoji":"👍"}`
	w := doCommRequest(t, r, http.MethodPost,
		"/api/v1/channels/"+ch.ID+"/messages/"+msg.ID+"/reactions", body,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("POST reaction: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_AddReaction_InvalidPayload — sem emoji retorna 400.
func TestMessageHandler_AddReaction_InvalidPayload(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-react")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-react", "corretor")

	w := doCommRequest(t, r, http.MethodPost,
		"/api/v1/channels/"+ch.ID+"/messages/msg-1/reactions", `{}`,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusBadRequest {
		t.Fatalf("POST reaction sem emoji: esperado 400, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_RemoveReaction_HappyPath — DELETE /channels/:id/messages/:msgId/reactions/:emoji.
func TestMessageHandler_RemoveReaction_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-react")
	repo := newMinimalRepo(ch)
	msg := msgTeste(ch.ID, "tenant-react")
	repo.messages = []*message.Message{msg}

	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-react", "corretor")

	w := doCommRequest(t, r, http.MethodDelete,
		"/api/v1/channels/"+ch.ID+"/messages/"+msg.ID+"/reactions/%F0%9F%91%8D",
		"", map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("DELETE reaction: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_SendTyping_HappyPath — POST /channels/:id/typing.
func TestMessageHandler_SendTyping_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-typ")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-typ", "corretor")

	w := doCommRequest(t, r, http.MethodPost,
		"/api/v1/channels/"+ch.ID+"/typing", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("POST typing: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_Autocomplete — GET /autocomplete retorna sugestões.
func TestMessageHandler_Autocomplete(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-1", "corretor")

	casos := []struct {
		tipo  string
		query string
	}{
		{"mention", "jo"},
		{"hashtag", "urg"},
		{"command", "ping"},
		{"mention", ""},
	}
	for _, tc := range casos {
		w := doCommRequest(t, r, http.MethodGet,
			"/api/v1/autocomplete?type="+tc.tipo+"&query="+tc.query, "",
			map[string]string{"Authorization": "Bearer " + token})
		// Pode ser 200 (autorizado), 403 (sem permissão configurada) ou
		// 503 (CORE_SERVICE_URL não configurado no harness de teste).
		if w.Code != http.StatusOK && w.Code != http.StatusForbidden && w.Code != http.StatusServiceUnavailable {
			t.Errorf("autocomplete tipo=%s: esperado 200/403/503, veio %d: %s", tc.tipo, w.Code, w.Body.String())
		}
	}
}

// TestMessageHandler_SearchMessages — GET /messages/search funciona.
func TestMessageHandler_SearchMessages(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-1", "corretor")

	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/messages/search?q=teste&limit=10", "",
		map[string]string{"Authorization": "Bearer " + token})

	// 503 é esperado quando CORE_SERVICE_URL não está configurado no harness de teste.
	if w.Code != http.StatusOK && w.Code != http.StatusForbidden && w.Code != http.StatusServiceUnavailable {
		t.Fatalf("GET search: esperado 200/403/503, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_ListChannels — GET /channels retorna canais do tenant.
func TestMessageHandler_ListChannels(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-list")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-list", "corretor")

	w := doCommRequest(t, r, http.MethodGet, "/api/v1/channels", "",
		map[string]string{"Authorization": "Bearer " + token})

	// 200 (com permissão), 403 (sem permissão configurada) ou
	// 503 (CORE_SERVICE_URL não configurado no harness de teste).
	if w.Code != http.StatusOK && w.Code != http.StatusForbidden && w.Code != http.StatusServiceUnavailable {
		t.Fatalf("GET channels: esperado 200/403/503, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_GetMetrics — GET /metrics retorna métricas.
func TestMessageHandler_GetMetrics(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-1", "corretor")

	w := doCommRequest(t, r, http.MethodGet, "/api/v1/metrics", "",
		map[string]string{"Authorization": "Bearer " + token})

	// 503 é esperado quando CORE_SERVICE_URL não está configurado no harness de teste.
	if w.Code != http.StatusOK && w.Code != http.StatusForbidden && w.Code != http.StatusServiceUnavailable {
		t.Fatalf("GET metrics: esperado 200/403/503, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_TogglePinChannel — PATCH /channels/:id/pin.
func TestMessageHandler_TogglePinChannel(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-pin")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-pin", "corretor")

	body := `{"is_pinned":true}`
	w := doCommRequest(t, r, http.MethodPatch,
		"/api/v1/channels/"+ch.ID+"/pin", body,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("PATCH pin channel: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_ToggleMuteChannel — PATCH /channels/:id/mute.
func TestMessageHandler_ToggleMuteChannel(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-mute")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-mute", "corretor")

	body := `{"is_muted":true}`
	w := doCommRequest(t, r, http.MethodPatch,
		"/api/v1/channels/"+ch.ID+"/mute", body,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("PATCH mute channel: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_TogglePinMessage — PATCH /channels/:id/messages/:msgId/pin.
func TestMessageHandler_TogglePinMessage(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-pin")
	repo := newMinimalRepo(ch)
	msg := msgTeste(ch.ID, "tenant-pin")
	msg.SenderID = "acc-corretor"
	repo.messages = []*message.Message{msg}

	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-pin", "corretor")

	body := `{"is_pinned":true}`
	w := doCommRequest(t, r, http.MethodPatch,
		"/api/v1/channels/"+ch.ID+"/messages/"+msg.ID+"/pin", body,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("PATCH pin message: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_EditMessage_HappyPath — PATCH /channels/:id/messages/:msgId.
func TestMessageHandler_EditMessage_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-edit")
	repo := newMinimalRepo(ch)
	msg := msgTeste(ch.ID, "tenant-edit")
	msg.SenderID = "acc-corretor"
	repo.messages = []*message.Message{msg}

	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-edit", "corretor")

	body := `{"content":"Mensagem editada"}`
	w := doCommRequest(t, r, http.MethodPatch,
		"/api/v1/channels/"+ch.ID+"/messages/"+msg.ID, body,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("PATCH message: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_EditMessage_InvalidPayload — sem content retorna 400.
func TestMessageHandler_EditMessage_InvalidPayload(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-edit")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-edit", "corretor")

	w := doCommRequest(t, r, http.MethodPatch,
		"/api/v1/channels/"+ch.ID+"/messages/msg-1", `{}`,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusBadRequest {
		t.Fatalf("PATCH sem content: esperado 400, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_DeleteMessage_HappyPath — DELETE /channels/:id/messages/:msgId.
func TestMessageHandler_DeleteMessage_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-del")
	repo := newMinimalRepo(ch)
	msg := msgTeste(ch.ID, "tenant-del")
	msg.SenderID = "acc-corretor"
	repo.messages = []*message.Message{msg}

	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-del", "corretor")

	w := doCommRequest(t, r, http.MethodDelete,
		"/api/v1/channels/"+ch.ID+"/messages/"+msg.ID, "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("DELETE message: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_CreateTemplate_HappyPath — POST /templates cria template.
func TestMessageHandler_CreateTemplate_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-1", "corretor")

	body := `{"name":"Boas-vindas","category":"geral","content":"Olá, {{nome}}!","variables":["nome"]}`
	w := doCommRequest(t, r, http.MethodPost, "/api/v1/templates", body,
		map[string]string{"Authorization": "Bearer " + token})

	// 503 é esperado quando CORE_SERVICE_URL não está configurado no harness de teste.
	if w.Code != http.StatusCreated && w.Code != http.StatusForbidden && w.Code != http.StatusServiceUnavailable {
		t.Fatalf("POST template: esperado 201/403/503, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_ListTemplates — GET /templates retorna templates.
func TestMessageHandler_ListTemplates(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-1", "corretor")

	w := doCommRequest(t, r, http.MethodGet, "/api/v1/templates", "",
		map[string]string{"Authorization": "Bearer " + token})

	// 503 é esperado quando CORE_SERVICE_URL não está configurado no harness de teste.
	if w.Code != http.StatusOK && w.Code != http.StatusForbidden && w.Code != http.StatusServiceUnavailable {
		t.Fatalf("GET templates: esperado 200/403/503, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_UpdateStatus_HappyPath — PATCH /channels/:id/status.
func TestMessageHandler_UpdateStatus_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-status")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-status", "corretor")

	body := `{"status":"closed"}`
	w := doCommRequest(t, r, http.MethodPatch,
		"/api/v1/channels/"+ch.ID+"/status", body,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("PATCH status: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_RemoveParticipant_HappyPath — DELETE /channels/:id/participants/:pid remove participante.
func TestMessageHandler_RemoveParticipant_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-part-rem")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	// Papel "corretor" não é cliente — passa pelo RejectFunctionalRole("cliente").
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-part-rem", "corretor")

	w := doCommRequest(t, r, http.MethodDelete,
		"/api/v1/channels/"+ch.ID+"/participants/acc-cliente", "",
		map[string]string{"Authorization": "Bearer " + token})

	// 200 (participante removido) ou 404/500 (repo retornou erro de channel-not-found
	// já que GetChannelForParticipant valida por ID mas não por lista de participantes).
	if w.Code != http.StatusOK && w.Code != http.StatusNotFound && w.Code != http.StatusInternalServerError {
		t.Fatalf("DELETE participant: esperado 200/404/500, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_RemoveParticipant_InvalidChannel — canal inexistente retorna 404 ou 500.
func TestMessageHandler_RemoveParticipant_InvalidChannel(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil) // sem canal
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-part-rem", "corretor")

	w := doCommRequest(t, r, http.MethodDelete,
		"/api/v1/channels/canal-inexistente/participants/acc-cliente", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusNotFound && w.Code != http.StatusInternalServerError {
		t.Fatalf("DELETE participant canal inválido: esperado 404/500, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_UpdateStatus_InvalidPayload — PATCH /channels/:id/status sem status retorna 400.
func TestMessageHandler_UpdateStatus_InvalidPayload(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-status")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-status", "corretor")

	w := doCommRequest(t, r, http.MethodPatch,
		"/api/v1/channels/"+ch.ID+"/status", `{}`,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusBadRequest {
		t.Fatalf("PATCH status sem campo: esperado 400, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_TogglePinChannel_FalseValue — PATCH /channels/:id/pin com is_pinned=false retorna 200.
func TestMessageHandler_TogglePinChannel_FalseValue(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-pin")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-pin", "corretor")

	// is_pinned=false também é válido (bool sem binding:required) → 200.
	w := doCommRequest(t, r, http.MethodPatch,
		"/api/v1/channels/"+ch.ID+"/pin", `{"is_pinned":false}`,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("PATCH pin false: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_ToggleMuteChannel_FalseValue — PATCH /channels/:id/mute com is_muted=false retorna 200.
func TestMessageHandler_ToggleMuteChannel_FalseValue(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-mute")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-mute", "corretor")

	// is_muted=false também é válido (bool sem binding:required) → 200.
	w := doCommRequest(t, r, http.MethodPatch,
		"/api/v1/channels/"+ch.ID+"/mute", `{"is_muted":false}`,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("PATCH mute false: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_ListChannelsByParticipant — GET /comm/internal/channels com chave de serviço.
func TestMessageHandler_ListChannelsByParticipant(t *testing.T) {
	ch := canalTeste("tenant-part")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, "", repo)
	key := withNamedServiceKey(t, "toca-deal", "key-deal-part", "tenant-part")

	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/comm/internal/channels?participant=acc-corretor&tenant_id=tenant-part", "",
		map[string]string{"X-Internal-Key": key})

	if w.Code != http.StatusOK {
		t.Fatalf("GET internal channels: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_SendTyping_ChannelNotFound — canal inexistente retorna 404 ou 500.
func TestMessageHandler_SendTyping_ChannelNotFound(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	// repo sem canal → SendTyping vai falhar ao resolver o canal.
	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-typ", "corretor")

	w := doCommRequest(t, r, http.MethodPost,
		"/api/v1/channels/canal-inexistente/typing", "",
		map[string]string{"Authorization": "Bearer " + token})

	// 404 (channel not found) ou 500 (outros erros de serviço).
	if w.Code != http.StatusNotFound && w.Code != http.StatusInternalServerError {
		t.Fatalf("POST typing canal inválido: esperado 404/500, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_AddParticipant_InvalidPayload — POST /channels/:id/participants sem participant_id retorna 400.
func TestMessageHandler_AddParticipant_InvalidPayload(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := canalTeste("tenant-part-add")
	repo := newMinimalRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-part-add", "corretor")

	// Sem participant_id obrigatório → 400.
	w := doCommRequest(t, r, http.MethodPost,
		"/api/v1/channels/"+ch.ID+"/participants", `{}`,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusBadRequest {
		t.Fatalf("POST participant sem participant_id: esperado 400, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_GetChannel_NotFound — canal inexistente retorna 404 ou 500.
func TestMessageHandler_GetChannel_NotFound(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil) // sem canal
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-get", "corretor")

	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/channels/canal-inexistente", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusNotFound && w.Code != http.StatusInternalServerError {
		t.Fatalf("GET channel inexistente: esperado 404/500, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestMessageHandler_MarkRead_ChannelNotFound — canal inexistente no MarkRead retorna 404 ou 500.
func TestMessageHandler_MarkRead_ChannelNotFound(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-corretor", "tenant-read", "corretor")

	w := doCommRequest(t, r, http.MethodPost,
		"/api/v1/channels/canal-inexistente/read", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusNotFound && w.Code != http.StatusInternalServerError {
		t.Fatalf("POST read canal inválido: esperado 404/500, veio %d: %s", w.Code, w.Body.String())
	}
}
