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
	"github.com/oginoino/toca/pkg/clients"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
	pkgmw "github.com/oginoino/toca/pkg/middleware"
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
	financialClient *clients.FinancialClient
}

// NewLeadInternalHandler — construtor. rouletteService pode ser nil.
func NewLeadInternalHandler(svc *service.LeadService, rouletteService *service.LeadRouletteService) *LeadInternalHandler {
	return &LeadInternalHandler{service: svc, rouletteService: rouletteService}
}

// WithFinancialClient injeta o client de assinatura/planos para validar cota de leads
// e feature WhatsApp também na criação interna (OpenWA).
func (h *LeadInternalHandler) WithFinancialClient(c *clients.FinancialClient) *LeadInternalHandler {
	h.financialClient = c
	return h
}

// resolveInternalTenantID resolves tenant_id from ?tenant_id= or X-Tenant-Id
// header via auth.ResolveTenantForInternalRequest and writes HTTP error on failure.
func resolveInternalTenantID(c *gin.Context) (string, bool) {
	requested := strings.TrimSpace(c.Query("tenant_id"))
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
		return "", false
	}
	return tenantID, true
}

func maskPhoneForLog(raw string) string {
	clean := strings.TrimSpace(raw)
	if len(clean) <= 4 {
		return "****"
	}
	return strings.Repeat("*", len(clean)-4) + clean[len(clean)-4:]
}

// FindByPhoneInternal — GET /api/v1/crm/internal/leads?phone=&tenant_id=
//
// Busca lead pelo número de telefone. Retorna array com 0 ou 1 elemento para
// manter compatibilidade com o crm_client.go (que espera []LeadDTO).
// Status 404 quando não encontrado (o cliente trata como "criar novo").
func (h *LeadInternalHandler) FindByPhoneInternal(c *gin.Context) {
	tenantID, ok := resolveInternalTenantID(c)
	if !ok {
		return
	}

	phone := strings.TrimSpace(c.Query("phone"))
	if phone == "" {
		response.ValidationError(c, "phone query param is required")
		return
	}

	ctx := pkgcontext.WithTenantID(c.Request.Context(), tenantID)
	l, err := h.service.GetByPhoneService(ctx, tenantID, phone)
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
	Name        string `json:"name"         binding:"required"`
	Phone       string `json:"phone"        binding:"required"`
	Email       string `json:"email"`        // opcional — serviço externo pode não ter
	Source      string `json:"source"`       // ex.: "WHATSAPP" — default quando vazio
	CompanyName string `json:"company_name"` // opcional — conta comercial/empresa
	Avatar      string `json:"avatar"`       // opcional — URL http/https da foto de perfil
	InitialNote string `json:"initial_note"` // opcional — nota inicial no histórico do lead
	TenantID    string `json:"tenant_id"`    // override de tenant via body (ignorado — usa header/key)
}

// CreateInternal — POST /api/v1/crm/internal/leads
//
// Cria lead com payload mínimo. Sem email obrigatório (canal WhatsApp não tem).
// Injeta roulette quando AssignedBrokerID está vazio (igual ao Create público).
func (h *LeadInternalHandler) CreateInternal(c *gin.Context) {
	tenantID, ok := resolveInternalTenantID(c)
	if !ok {
		return
	}

	var req CreateInternalRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	rawSource := strings.TrimSpace(req.Source)
	var src lead.LeadSource
	switch {
	case rawSource == "":
		src = lead.LeadSourceWebsite // fallback seguro — evita violação de constraint
	case strings.EqualFold(rawSource, "whatsapp"):
		src = lead.LeadSourceWhatsApp
	default:
		src = lead.LeadSource(rawSource)
	}
	if src == lead.LeadSourceWhatsApp && h.financialClient != nil {
		if err := h.financialClient.EnsureFeature(c.Request.Context(), tenantID, "whatsapp"); err != nil {
			if response.RespondIfPlanDenied(c, err) {
				return
			}
		}
	}
	if !pkgmw.CheckPlanQuota(c, h.financialClient, tenantID, "leads", "Não foi possível confirmar o limite de leads do seu plano.") {
		return
	}

	// Email: se o caller não forneceu, geramos um placeholder único baseado
	// no telefone (evita duplicatas para números que mandam mensagem duas vezes).
	// O formato `whatsapp+<phone>@noreply.toca.internal` é inválido externamente
	// (domínio .internal não envia nem recebe email), mas passa na tag "email"
	// do validator (formato syntático válido). O operador pode editar depois.
	rawPhone := strings.TrimSpace(req.Phone)
	rawPhone = strings.TrimSuffix(rawPhone, "@s.whatsapp.net")
	rawPhone = strings.TrimSuffix(rawPhone, "@c.us")
	if src == lead.LeadSourceWhatsApp {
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

	avatar := sanitizeInternalAvatarURL(req.Avatar)
	l, err := lead.NewLeadWithOptionalTenant(
		req.Name,
		email,
		rawPhone,
		avatar,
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
	if company := strings.TrimSpace(req.CompanyName); company != "" {
		l.CompanyName = company
	}
	if note := strings.TrimSpace(req.InitialNote); note != "" {
		l.AddHistory(lead.LeadActionNote, "system", note, nil, nil)
	}

	// Injeta tenantID no contexto para o service (CreateLead lê via pkgcontext).
	ctx := pkgcontext.WithTenantID(c.Request.Context(), tenantID)

	if err := h.service.Create(ctx, l); err != nil {
		respondLeadMutationError(c, err)
		return
	}

	// Roulette: atribuição automática quando broker não definido.
	if h.rouletteService != nil && strings.TrimSpace(l.AssignedBrokerID) == "" {
		if _, rerr := h.rouletteService.AssignByRoulette(ctx, l, ""); rerr != nil {
			logger.Warn("lead_internal: roulette assignment failed",
				"tenant_id", tenantID,
				"lead_id", l.ID,
				"error", rerr.Error(),
			)
		}
	}

	logger.InfoContext(ctx, "lead_internal: created lead via internal API",
		"tenant_id", tenantID,
		"lead_id", l.ID,
		"phone", maskPhoneForLog(rawPhone),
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
	tenantID, ok := resolveInternalTenantID(c)
	if !ok {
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
	l, changed, err := h.service.UpdateInternalStatus(ctx, tenantID, leadID, req.Status)
	if err != nil {
		switch {
		case errors.Is(err, service.ErrInvalidLeadStatus):
			response.ValidationError(c, err.Error())
		case strings.Contains(err.Error(), "lead not found"):
			response.NotFound(c, "lead not found")
		default:
			response.InternalError(c, err)
		}
		return
	}
	if !changed && l != nil {
		response.Success(c, "Lead status unchanged (already advanced)", dto.MapLeadToDTO(l))
		return
	}

	logger.InfoContext(ctx, "lead_internal: status updated via internal API",
		"tenant_id", tenantID,
		"lead_id", leadID,
		"new_status", req.Status,
	)
	response.Success(c, "Lead status updated", nil)
}

// UpdateProfileInternal — PATCH /api/v1/crm/internal/leads/:id/profile
//
// Enriquece apenas campos vazios ou genéricos ("Contato via WhatsApp") de um lead
// existente via serviços internos (ex.: toca-comm ao receber metadados mais ricos
// do OpenWA). Nunca sobrescreve valores editados manualmente pelo operador.
func (h *LeadInternalHandler) UpdateProfileInternal(c *gin.Context) {
	tenantID, ok := resolveInternalTenantID(c)
	if !ok {
		return
	}

	leadID := strings.TrimSpace(c.Param("id"))
	if leadID == "" {
		response.ValidationError(c, "lead id is required")
		return
	}

	var req struct {
		Name        string `json:"name"`
		CompanyName string `json:"company_name"`
		Avatar      string `json:"avatar"`
		Source      string `json:"source"`
		Note        string `json:"note"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	ctx := pkgcontext.WithTenantID(c.Request.Context(), tenantID)
	l, changed, err := h.service.EnrichInternalProfile(ctx, tenantID, leadID, service.InternalLeadProfilePatch{
		Name:        req.Name,
		CompanyName: req.CompanyName,
		Avatar:      sanitizeInternalAvatarURL(req.Avatar),
		Source:      req.Source,
		Note:        req.Note,
	})
	if err != nil {
		if strings.Contains(err.Error(), "lead not found") {
			response.NotFound(c, "lead not found")
			return
		}
		response.InternalError(c, err)
		return
	}
	if changed {
		logger.InfoContext(ctx, "lead_internal: profile enriched via internal API",
			"tenant_id", tenantID,
			"lead_id", leadID,
		)
	}
	response.Success(c, "Lead profile updated", dto.MapLeadToDTO(l))
}

func sanitizeInternalAvatarURL(raw string) string {
	u := strings.TrimSpace(raw)
	if u == "" {
		return ""
	}
	lower := strings.ToLower(u)
	if strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "http://") {
		return u
	}
	return ""
}
