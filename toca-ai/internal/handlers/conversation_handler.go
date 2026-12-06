package handlers

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	pkgauth "github.com/oginoino/toca/pkg/auth"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/pii"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-ai/internal/a2ui"
	"github.com/oginoino/toca/toca-ai/internal/domain"
	"github.com/oginoino/toca/toca-ai/internal/privacy"
	"github.com/oginoino/toca/toca-ai/internal/repositories"
)

type ConversationHandler struct {
	repo               repositories.ConversationRepository
	vaultStore         privacy.VaultStore
	permissionProvider pkgauth.PermissionProvider
}

func NewConversationHandler(repo repositories.ConversationRepository) *ConversationHandler {
	return &ConversationHandler{
		repo:       repo,
		vaultStore: privacy.NewMemoryVaultStore(),
	}
}

// WithPrivacyStore wires the Redis-encrypted PII vault store for cleanup & reveal checks.
func (h *ConversationHandler) WithPrivacyStore(store privacy.VaultStore) *ConversationHandler {
	if store != nil {
		h.vaultStore = store
	}
	return h
}

// WithPermissionProvider enables tenant permission checks when revealing PII fields.
func (h *ConversationHandler) WithPermissionProvider(provider pkgauth.PermissionProvider) *ConversationHandler {
	h.permissionProvider = provider
	return h
}

func (h *ConversationHandler) privacyStore() privacy.VaultStore {
	if h.vaultStore == nil {
		return privacy.NewMemoryVaultStore()
	}
	return h.vaultStore
}

// List godoc
// @Summary      Listar conversas do usuário
// @Description  Retorna as conversas mais recentes do usuário autenticado no tenant.
// @Tags         ai-conversations
// @Produce      json
// @Param        Authorization  header  string  true  "Bearer token"
// @Param        limit          query   int     false "Número máximo de conversas (padrão 20)"
// @Success      200  {object}  map[string]interface{}
// @Failure      401  {object}  map[string]string
// @Failure      500  {object}  map[string]string
// @Router       /ai/conversations [get]
// @Security     BearerAuth
func (h *ConversationHandler) List(c *gin.Context) {
	ctx := c.Request.Context()
	tenantID, err := appCtx.RequireTenantID(ctx)
	if err != nil || strings.TrimSpace(tenantID) == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}
	accountID, err := appCtx.RequireAccountID(ctx)
	if err != nil || strings.TrimSpace(accountID) == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	limit := 20
	if v := c.Query("limit"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			limit = n
		}
	}

	convs, err := h.repo.ListConversations(ctx, tenantID, accountID, limit)
	if err != nil {
		response.InternalServerError(c, "failed to list conversations")
		return
	}
	for i := range convs {
		convs[i].Title = pii.MaskText(convs[i].Title)
	}
	response.Success(c, "ok", convs)
}

// Delete godoc
// @Summary      Excluir conversa por ID
// @Description  Soft-delete de uma conversa específica do usuário autenticado e remove seu vault efêmero de PII.
// @Tags         ai-conversations
// @Produce      json
// @Param        Authorization  header  string  true  "Bearer token"
// @Param        id             path    string  true  "ID da conversa"
// @Success      200  {object}  map[string]interface{}
// @Failure      401  {object}  map[string]string
// @Failure      404  {object}  map[string]string
// @Failure      500  {object}  map[string]string
// @Router       /ai/conversations/{id} [delete]
// @Security     BearerAuth
func (h *ConversationHandler) Delete(c *gin.Context) {
	ctx := c.Request.Context()
	tenantID, err := appCtx.RequireTenantID(ctx)
	if err != nil || strings.TrimSpace(tenantID) == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}
	accountID, err := appCtx.RequireAccountID(ctx)
	if err != nil || strings.TrimSpace(accountID) == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	id := c.Param("id")
	if id == "" {
		response.ValidationError(c, "id required")
		return
	}

	ok, err := h.repo.SoftDeleteConversation(ctx, id, tenantID, accountID)
	if err != nil {
		response.InternalServerError(c, "failed to delete conversation")
		return
	}
	if !ok {
		c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
		return
	}
	_ = h.privacyStore().Delete(ctx, privacy.Scope{
		TenantID:       tenantID,
		AccountID:      accountID,
		ConversationID: id,
	})
	response.Success(c, "ok", gin.H{"deleted": true})
}

// Clear godoc
// @Summary      Excluir todas as conversas do usuário
// @Description  Soft-delete de todas as conversas do usuário autenticado no tenant e limpa vaults efêmeros de PII.
// @Tags         ai-conversations
// @Produce      json
// @Param        Authorization  header  string  true  "Bearer token"
// @Success      200  {object}  map[string]interface{}
// @Failure      401  {object}  map[string]string
// @Failure      500  {object}  map[string]string
// @Router       /ai/conversations [delete]
// @Security     BearerAuth
func (h *ConversationHandler) Clear(c *gin.Context) {
	ctx := c.Request.Context()
	tenantID, err := appCtx.RequireTenantID(ctx)
	if err != nil || strings.TrimSpace(tenantID) == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}
	accountID, err := appCtx.RequireAccountID(ctx)
	if err != nil || strings.TrimSpace(accountID) == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	deleted, err := h.repo.SoftDeleteAllConversations(ctx, tenantID, accountID)
	if err != nil {
		response.InternalServerError(c, "failed to clear conversations")
		return
	}
	_ = h.privacyStore().DeleteAllAccount(ctx, tenantID, accountID)
	response.Success(c, "ok", gin.H{"deleted": deleted})
}

// ListMessages godoc
// @Summary      Listar mensagens de uma conversa
// @Description  Retorna as mensagens mascaradas de uma conversa específica e tokens reveláveis ainda ativos no vault.
// @Tags         ai-conversations
// @Produce      json
// @Param        Authorization  header  string  true  "Bearer token"
// @Param        id             path    string  true  "ID da conversa"
// @Param        limit          query   int     false "Número máximo de mensagens (padrão 200)"
// @Success      200  {object}  map[string]interface{}
// @Failure      401  {object}  map[string]string
// @Failure      500  {object}  map[string]string
// @Router       /ai/conversations/{id}/messages [get]
// @Security     BearerAuth
func (h *ConversationHandler) ListMessages(c *gin.Context) {
	ctx := c.Request.Context()
	tenantID, err := appCtx.RequireTenantID(ctx)
	if err != nil || strings.TrimSpace(tenantID) == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}
	accountID, err := appCtx.RequireAccountID(ctx)
	if err != nil || strings.TrimSpace(accountID) == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	conversationID := c.Param("id")
	if conversationID == "" {
		response.ValidationError(c, "conversation id required")
		return
	}

	limit := 200
	if v := c.Query("limit"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			limit = n
		}
	}

	msgs, err := h.repo.ListMessages(ctx, conversationID, tenantID, accountID, limit)
	if err != nil {
		response.InternalServerError(c, "failed to list messages")
		return
	}

	var activeTokens []privacy.RevealableToken
	if shield, err := privacy.NewSession(ctx, h.privacyStore(), privacy.Scope{
		TenantID:       tenantID,
		AccountID:      accountID,
		ConversationID: conversationID,
	}); err == nil && shield != nil {
		activeTokens = shield.ActiveRevealableTokens()
	}

	for i := range msgs {
		msgs[i].Content = pii.MaskText(msgs[i].Content)
		if msgs[i].Role == domain.RoleAssistant && msgs[i].Content != "" {
			if len(activeTokens) > 0 {
				var matched []domain.RevealablePII
				for _, tok := range activeTokens {
					if tok.Masked != "" && strings.Contains(msgs[i].Content, tok.Masked) {
						matched = append(matched, domain.RevealablePII{
							Token:        tok.Token,
							Kind:         string(tok.Kind),
							Masked:       tok.Masked,
							TargetEntity: tok.TargetEntity,
							TargetID:     tok.TargetID,
						})
					}
				}
				if len(matched) > 0 {
					msgs[i].RevealablePII = matched
				}
			}
			if a2ui.IsEnabled() {
				cleaned, envs := a2ui.ExtractAndBuildSurfaces("hist-"+msgs[i].ID, msgs[i].Content)
				if len(envs) > 0 {
					msgs[i].Content = cleaned
					msgs[i].A2UIEnvelopes = envs
				}
			}
		}
	}
	response.Success(c, "ok", msgs)
}
