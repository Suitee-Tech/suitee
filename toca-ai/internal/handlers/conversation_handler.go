package handlers

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-ai/internal/repositories"
)

type ConversationHandler struct {
	repo repositories.ConversationRepository
}

func NewConversationHandler(repo repositories.ConversationRepository) *ConversationHandler {
	return &ConversationHandler{repo: repo}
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
	response.Success(c, "ok", convs)
}

// Delete godoc
// @Summary      Excluir conversa por ID
// @Description  Soft-delete de uma conversa específica do usuário autenticado.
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
	response.Success(c, "ok", gin.H{"deleted": true})
}

// Clear godoc
// @Summary      Excluir todas as conversas do usuário
// @Description  Soft-delete de todas as conversas do usuário autenticado no tenant.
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
	response.Success(c, "ok", gin.H{"deleted": deleted})
}

// ListMessages godoc
// @Summary      Listar mensagens de uma conversa
// @Description  Retorna as mensagens de uma conversa específica do usuário autenticado.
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
	response.Success(c, "ok", msgs)
}
