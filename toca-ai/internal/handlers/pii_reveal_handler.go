package handlers

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/audit"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-ai/internal/domain"
	"github.com/oginoino/toca/toca-ai/internal/privacy"
)

const revealClientExpiresSeconds = 30

// RevealPII resolves a single TierRevealable token (phone or email) for the
// authenticated user owning the conversation vault, subject to domain read
// permissions, per-user rate limiting, and mandatory audit logging.
func (h *ConversationHandler) RevealPII(c *gin.Context) {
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

	conversationID := strings.TrimSpace(c.Param("id"))
	if conversationID == "" {
		response.ValidationError(c, "conversation id required")
		return
	}

	var req domain.RevealPIIRequest
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Token) == "" {
		response.ValidationError(c, "token is required")
		return
	}

	scope := privacy.Scope{
		TenantID:       tenantID,
		AccountID:      accountID,
		ConversationID: conversationID,
	}
	shield, err := privacy.NewSession(ctx, h.privacyStore(), scope)
	if err != nil {
		logger.Error("Failed to open PII vault for reveal", "error", err.Error(), "tenant_id", tenantID, "conversation_id", conversationID)
		response.InternalServerError(c, "failed to load protected data session")
		return
	}

	// Verify existence and domain read permission BEFORE consuming rate-limit quota.
	entry, err := shield.PeekRevealable(req.Token)
	if err != nil {
		switch {
		case errors.Is(err, privacy.ErrTokenNotFound):
			c.JSON(http.StatusNotFound, gin.H{"error": "dado protegido não encontrado ou expirado para esta conversa"})
		case errors.Is(err, privacy.ErrRevealForbidden):
			c.JSON(http.StatusForbidden, gin.H{"error": "este tipo de dado permanece sempre mascarado no chat; consulte a ficha completa do registro"})
		default:
			response.InternalServerError(c, "failed to reveal protected data")
		}
		return
	}

	if !h.hasDomainReadPermission(ctx, tenantID, entry.TargetEntity) {
		c.JSON(http.StatusForbidden, gin.H{"error": "permissão insuficiente para revelar contato deste domínio"})
		return
	}

	if err := shield.ConsumeRevealQuota(ctx); err != nil {
		if errors.Is(err, privacy.ErrRevealRateLimited) {
			c.JSON(http.StatusTooManyRequests, gin.H{"error": "limite de revelações por minuto atingido; aguarde antes de tentar novamente"})
			return
		}
		response.InternalServerError(c, "failed to reveal protected data")
		return
	}

	entityType := auditEntityTypeForTarget(entry.TargetEntity)
	entityID := strings.TrimSpace(entry.TargetID)
	if entityID == "" {
		entityID = conversationID
	}

	audit.Record(ctx, audit.Entry{
		Action:     "ai.pii.revealed",
		EntityType: entityType,
		EntityID:   entityID,
		Metadata: map[string]any{
			"conversation_id": conversationID,
			"token":           entry.Token,
			"pii_kind":        string(entry.Kind),
			"masked_preview":  entry.Masked,
		},
	})

	c.Header("Cache-Control", "no-store")
	response.Success(c, "ok", domain.RevealPIIResponse{
		Token:            entry.Token,
		Kind:             string(entry.Kind),
		Value:            entry.Raw,
		Masked:           entry.Masked,
		ExpiresInSeconds: revealClientExpiresSeconds,
		TargetEntity:     entry.TargetEntity,
		TargetID:         entry.TargetID,
	})
}

func (h *ConversationHandler) hasDomainReadPermission(ctx context.Context, tenantID, targetEntity string) bool {
	if strings.EqualFold(strings.TrimSpace(targetEntity), "chat") {
		// User-authored input inside the caller's own isolated conversation vault
		// (tenant + account + conversation); unmapped tool entities stay fail-closed.
		return true
	}
	perm, mapped := domainReadPermission(targetEntity)
	if !mapped || h.permissionProvider == nil {
		return false
	}
	userPerm, _ := appCtx.GetUserPermission(ctx)
	if pkgAuth.IsRootProfile(userPerm) {
		return true
	}
	roles, err := h.permissionProvider.GetRolesMap(ctx, tenantID, perm)
	if err != nil {
		logger.Warn("ai.pii.reveal permission lookup failed", "error", err.Error(), "permission", perm, "tenant_id", tenantID)
		return false
	}
	role, _ := appCtx.GetFunctionalRole(ctx)
	role = strings.ToLower(strings.TrimSpace(role))
	return role != "" && roles[role]
}

func domainReadPermission(targetEntity string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(targetEntity)) {
	case "lead":
		return "leads:read", true
	case "deal", "party", "appointment":
		return "deals:read", true
	case "contract", "signer":
		return "contracts:read", true
	case "document":
		return "documents:read", true
	case "property", "owner":
		return "properties:read", true
	case "financial":
		return "finance:read", true
	case "broker":
		return "brokers:read", true
	case "ticket":
		return "tickets:read", true
	default:
		return "", false
	}
}

func auditEntityTypeForTarget(targetEntity string) string {
	switch strings.ToLower(strings.TrimSpace(targetEntity)) {
	case "lead":
		return "Lead"
	case "deal", "party":
		return "Deal"
	case "contract", "signer":
		return "Contract"
	case "document":
		return "Document"
	case "property", "owner":
		return "Property"
	case "financial":
		return "FinancialRecord"
	case "broker":
		return "Broker"
	case "ticket":
		return "Ticket"
	default:
		return "AIConversation"
	}
}
