// Package handlers — endpoints internos para criação e busca de leads por
// serviços parceiros (toca-comm, toca-financial, etc.) sem JWT de usuário.
//
// Autenticação: X-Internal-Key (InternalOrUserMiddleware). O tenant é
// resolvido por ResolveTenantForInternalRequest — chave de serviço usa o
// ?tenant_id= explícito; JWT de usuário usa o tenant do token.
//
// Rotas registradas em routes.go no grupo /api/v1/crm/internal:
//
//	GET  /leads?phone=&tenant_id=  → FindByPhone (retorna []Lead)
//	POST /leads                     → CreateInternal (payload simplificado)
package handlers

import (
	"errors"
	"strings"

	"github.com/gin-gonic/gin"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/response"
	pkgvalidation "github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-crm/internal/api/v1/dto"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"github.com/oginoino/toca/toca-crm/internal/service"
)

// LeadInternalHandler — subset de operações do LeadHandler expostas para
// serviços internos sem JWT de usuário.
type LeadInternalHandler struct {
	service         *service.LeadService
	rouletteService *service.LeadRouletteService
}

// NewLeadInternalHandler — construtor. rouletteService pode ser nil.
func NewLeadInternalHandler(svc *service.LeadService, rouletteService *service.LeadRouletteService) *LeadInternalHandler {
	return &LeadInternalHandler{service: svc, rouletteService: rouletteService}
}

// FindByPhoneInternal — GET /api/v1/crm/internal/leads?phone=&tenant_id=
//
// Busca lead pelo número de telefone. Retorna array com 0 ou 1 elemento para
// manter compatibilidade com o crm_client.go (que espera []LeadDTO).
// Status 404 quando não encontrado (o cliente trata como "criar novo").
func (h *LeadInternalHandler) FindByPhoneInternal(c *gin.Context) {
	tenantID, err := pkgAuth.ResolveTenantForInternalRequest(c, c.Query("tenant_id"))
	if err != nil {
		switch {
		case errors.Is(err, pkgAuth.ErrInternalCrossTenant):
			response.Forbidden(c, err.Error())
		case errors.Is(err, pkgAuth.ErrInternalTenantRequired):
			response.ValidationError(c, err.Error())
		default:
			response.Unauthorized(c, err.Error())
		}
		return
	}

	phone := strings.TrimSpace(c.Query("phone"))
	if phone == "" {
		response.ValidationError(c, "phone query param is required")
		return
	}

	l, err := h.service.GetByPhone(c.Request.Context(), tenantID, phone)
	if err != nil || l == nil {
		response.NotFound(c, "lead not found")
		return
	}

	// Retorna array para compatibilidade com crm_client.FindLeadByPhone
	// (que decodifica response.Data como []LeadDTO).
	response.Success(c, "Lead retrieved", []interface{}{dto.MapLeadToDTO(l)})
}

// CreateInternalRequest — payload simplificado aceito pela rota interna.
// Campos mínimos: o serviço chamador (toca-comm) não tem email do contato.
type CreateInternalRequest struct {
	Name     string `json:"name"     binding:"required"`
	Phone    string `json:"phone"    binding:"required"`
	Email    string `json:"email"`    // opcional — serviço externo pode não ter
	Source   string `json:"source"`   // ex.: "whatsapp" — default quando vazio
	TenantID string `json:"tenant_id"` // override de tenant via body (ignorado — usa header/key)
}

// CreateInternal — POST /api/v1/crm/internal/leads
//
// Cria lead com payload mínimo. Sem email obrigatório (canal WhatsApp não tem).
// Injeta roulette quando AssignedBrokerID está vazio (igual ao Create público).
func (h *LeadInternalHandler) CreateInternal(c *gin.Context) {
	// O tenant pode vir do ?tenant_id= (GET-style) ou do header X-Tenant-Id
	// (padrão do BaseClient.DoWithTenant). Aceita ambos para interoperabilidade.
	requested := c.Query("tenant_id")
	if requested == "" {
		requested = strings.TrimSpace(c.GetHeader("X-Tenant-Id"))
	}
	tenantID, err := pkgAuth.ResolveTenantForInternalRequest(c, requested)
	if err != nil {
		switch {
		case errors.Is(err, pkgAuth.ErrInternalCrossTenant):
			response.Forbidden(c, err.Error())
		case errors.Is(err, pkgAuth.ErrInternalTenantRequired):
			response.ValidationError(c, err.Error())
		default:
			response.Unauthorized(c, err.Error())
		}
		return
	}

	var req CreateInternalRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	src := lead.LeadSource(strings.TrimSpace(req.Source))
	if src == "" {
		src = lead.LeadSourceWebsite // fallback seguro — evita violação de constraint
	}

	// Email: se o caller não forneceu, geramos um placeholder único baseado
	// no telefone (evita duplicatas para números que mandam mensagem duas vezes).
	// O formato `whatsapp+<phone>@noreply.toca.internal` é inválido externamente
	// (domínio .internal não envia nem recebe email), mas passa na tag "email"
	// do validator (formato syntático válido). O operador pode editar depois.
	rawPhone := strings.TrimSpace(req.Phone)
	rawPhone = strings.TrimSuffix(rawPhone, "@s.whatsapp.net")
	rawPhone = strings.TrimSuffix(rawPhone, "@c.us")
	if strings.EqualFold(string(src), "whatsapp") {
		if normPhone, normErr := pkgvalidation.NormalizeWhatsAppPhone(rawPhone); normErr == nil {
			rawPhone = normPhone
		}
	} else if normPhone, normErr := pkgvalidation.NormalizeBRPhone(rawPhone); normErr == nil {
		rawPhone = normPhone
	}
	email := strings.TrimSpace(req.Email)
	if email == "" && rawPhone != "" {
		email = "whatsapp+" + rawPhone + "@noreply.toca.internal"
	}

	l, err := lead.NewLeadWithOptionalTenant(
		req.Name,
		email,
		rawPhone,
		"",   // avatar — não disponível em criação interna
		src,
		"",   // status — NewLead define padrão
		nil,  // propertyInterest
		"",   // assignedBrokerID — roulette decide
		tenantID,
	)
	if err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	// Injeta tenantID no contexto para o service (CreateLead lê via pkgcontext).
	ctx := pkgcontext.WithTenantID(c.Request.Context(), tenantID)

	if err := h.service.Create(ctx, l); err != nil {
		respondLeadMutationError(c, err)
		return
	}

	// Roulette: atribuição automática quando broker não definido.
	if h.rouletteService != nil && strings.TrimSpace(l.AssignedBrokerID) == "" {
		_, _ = h.rouletteService.AssignByRoulette(ctx, l, "")
	}

	logger.InfoContext(ctx, "lead_internal: created lead via internal API",
		"tenant_id", tenantID,
		"lead_id", l.ID,
		"phone", req.Phone,
		"source", string(src),
	)

	response.Created(c, "Lead created successfully", dto.MapLeadToDTO(l))
}

// UpdateStatusInternal — PATCH /api/v1/crm/internal/leads/:id/status
//
// Atualiza o status de um lead via serviços internos (ex: toca-comm ao
// enviar primeira resposta outbound em canal WhatsApp).
// Não atualiza se o status atual já for CONTACTED ou superior na pipeline.
func (h *LeadInternalHandler) UpdateStatusInternal(c *gin.Context) {
	tenantID, err := pkgAuth.ResolveTenantForInternalRequest(c, c.Query("tenant_id"))
	if err != nil {
		switch {
		case errors.Is(err, pkgAuth.ErrInternalCrossTenant):
			response.Forbidden(c, err.Error())
		case errors.Is(err, pkgAuth.ErrInternalTenantRequired):
			response.ValidationError(c, err.Error())
		default:
			response.Unauthorized(c, err.Error())
		}
		return
	}

	leadID := strings.TrimSpace(c.Param("id"))
	if leadID == "" {
		response.ValidationError(c, "lead id is required")
		return
	}

	var req struct {
		Status string `json:"status" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, "status is required")
		return
	}

	ctx := pkgcontext.WithTenantID(c.Request.Context(), tenantID)
	l, err := h.service.GetByID(ctx, leadID)
	if err != nil || l == nil {
		response.NotFound(c, "lead not found")
		return
	}

	// Não regride status — só avança se for NEW ou PENDING_ACCEPTANCE
	if req.Status == "CONTACTED" && l.Status != "NEW" && l.Status != "PENDING_ACCEPTANCE" {
		// Status já foi avançado anteriormente — retorna o lead atual sem erro
		response.Success(c, "Lead status unchanged (already advanced)", dto.MapLeadToDTO(l))
		return
	}

	// Usa Patch para atualizar apenas o status, sem alterar outros campos.
	// nil expected = sem verificação de versão (operação interna segura).
	if _, _, err := h.service.Patch(ctx, leadID, tenantID, nil, map[string]interface{}{
		"Status": req.Status,
	}); err != nil {
		response.InternalError(c, err)
		return
	}

	logger.InfoContext(ctx, "lead_internal: status updated via internal API",
		"tenant_id", tenantID,
		"lead_id", leadID,
		"new_status", req.Status,
	)
	response.Success(c, "Lead status updated", nil)
}
