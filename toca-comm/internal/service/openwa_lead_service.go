// Package service — OpenWALeadService cuida de criar leads automaticamente
// no CRM quando uma mensagem WhatsApp chega de um número desconhecido.
//
// Fluxo:
//  1. Webhook OpenWA recebe mensagem de número X do tenant T
//  2. GetChannelByExternalPhone(T, X) → não encontrado
//  3. OpenWALeadService.EnsureLeadForPhone(T, X):
//     a. FindLeadByPhone → se existe, retorna ID
//     b. CreateLead → {"name": "WhatsApp +X", "phone": X, "source": "whatsapp"}
//  4. Canal novo criado com EntityType="lead", EntityID=leadID
//  5. Mensagem persistida no canal + broadcast Hub

package service

import (
	"context"
	"fmt"
	"strings"
	"sync"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/logger"
	pkgvalidation "github.com/oginoino/toca/pkg/validation"
)

const defaultWhatsAppLeadName = "Contato via WhatsApp"

// LeadContactInfo reúne os metadados do contato obtidos do webhook/API OpenWA
// para criar ou enriquecer o lead no CRM de forma descritiva.
type LeadContactInfo struct {
	Name         string
	PushName     string
	ShortName    string
	VerifiedName string
	IsBusiness   bool
	IsEnterprise bool
	AvatarURL    string
	MessageBody  string
	MessageType  string
}

// BestDisplayName escolhe o melhor nome disponível do contato WhatsApp.
// Prioriza nome verificado (conta comercial), nome salvo, pushName e shortName.
func (c LeadContactInfo) BestDisplayName() string {
	for _, raw := range []string{c.VerifiedName, c.Name, c.PushName, c.ShortName} {
		clean := strings.Join(strings.Fields(raw), " ")
		if len([]rune(clean)) < 2 {
			continue
		}
		if strings.EqualFold(clean, defaultWhatsAppLeadName) {
			continue
		}
		if isDigitsOrPunctOnly(clean) {
			continue
		}
		return clean
	}
	return ""
}

// CompanyName retorna o nome comercial quando o contato é conta Business/Enterprise.
func (c LeadContactInfo) CompanyName() string {
	if !c.IsBusiness && !c.IsEnterprise && strings.TrimSpace(c.VerifiedName) == "" {
		return ""
	}
	return c.BestDisplayName()
}

// EnrichmentNote monta a nota descritiva inicial para o histórico do lead no CRM.
func (c LeadContactInfo) EnrichmentNote(phone string) string {
	var parts []string
	parts = append(parts, "Origem: WhatsApp (OpenWA)")
	displayName := c.BestDisplayName()
	switch {
	case strings.TrimSpace(c.VerifiedName) != "":
		parts = append(parts, fmt.Sprintf("Conta comercial verificada: %s", strings.Join(strings.Fields(c.VerifiedName), " ")))
	case c.IsEnterprise:
		if displayName != "" {
			parts = append(parts, fmt.Sprintf("Conta corporativa: %s", displayName))
		} else {
			parts = append(parts, "Conta corporativa")
		}
	case c.IsBusiness:
		if displayName != "" {
			parts = append(parts, fmt.Sprintf("Conta comercial: %s", displayName))
		} else {
			parts = append(parts, "Conta comercial")
		}
	case displayName != "":
		parts = append(parts, fmt.Sprintf("Nome no WhatsApp: %s", displayName))
	}
	cleanPhone := strings.TrimSpace(phone)
	if cleanPhone != "" {
		if !strings.HasPrefix(cleanPhone, "+") {
			cleanPhone = "+" + cleanPhone
		}
		parts = append(parts, fmt.Sprintf("Telefone: %s", cleanPhone))
	}
	preview := strings.Join(strings.Fields(c.MessageBody), " ")
	if preview == "" && strings.TrimSpace(c.MessageType) != "" && c.MessageType != "text" {
		preview = "[" + strings.TrimSpace(c.MessageType) + "]"
	}
	if preview != "" {
		if r := []rune(preview); len(r) > 240 {
			preview = string(r[:237]) + "..."
		}
		parts = append(parts, fmt.Sprintf("1ª mensagem: %s", preview))
	}
	return strings.Join(parts, "\n")
}

func isDigitsOrPunctOnly(s string) bool {
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || r > 127 {
			return false
		}
	}
	return true
}

// OpenWALeadService — cria leads no CRM a partir de mensagens WhatsApp
// de números desconhecidos. Thread-safe; serializa criações concorrentes por
// (tenantID, telefone canônico) dentro do processo para evitar duplicatas.
type OpenWALeadService struct {
	crm   *clients.CrmClient
	mu    sync.Mutex
	locks map[string]*keyedMutex
}

type keyedMutex struct {
	mu   sync.Mutex
	refs int
}

func (s *OpenWALeadService) lockPhone(tenantID, phone string) func() {
	key := tenantID + ":" + canonicalPhoneKey(phone)
	s.mu.Lock()
	if s.locks == nil {
		s.locks = make(map[string]*keyedMutex)
	}
	entry, ok := s.locks[key]
	if !ok {
		entry = &keyedMutex{}
		s.locks[key] = entry
	}
	entry.refs++
	s.mu.Unlock()

	entry.mu.Lock()
	return func() {
		entry.mu.Unlock()
		s.mu.Lock()
		entry.refs--
		if entry.refs == 0 {
			delete(s.locks, key)
		}
		s.mu.Unlock()
	}
}

func canonicalPhoneKey(raw string) string {
	if norm, err := pkgvalidation.NormalizeWhatsAppPhone(raw); err == nil {
		return norm
	}
	var b strings.Builder
	for _, r := range raw {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	if b.Len() > 0 {
		return "+" + b.String()
	}
	return strings.TrimSpace(raw)
}

// NewOpenWALeadService — construtor. crmClient pode ser nil quando o
// CRM_SERVICE_URL não está configurado (modo dev sem CRM), nesse caso
// EnsureLeadForPhone retorna ("", nil) silenciosamente.
func NewOpenWALeadService(crm *clients.CrmClient) *OpenWALeadService {
	return &OpenWALeadService{crm: crm}
}

// EnsureLeadForPhone garante que existe um lead no CRM para o número de
// telefone dado (wrapper retrocompatível sem metadados extras).
func (s *OpenWALeadService) EnsureLeadForPhone(ctx context.Context, tenantID, phone string) (string, error) {
	return s.EnsureLeadForContact(ctx, tenantID, phone, LeadContactInfo{})
}

// EnsureLeadForContact garante que existe um lead no CRM para o telefone dado,
// criando-o com nome/empresa/avatar/nota inicial do WhatsApp ou enriquecendo
// um lead existente que ainda esteja com o nome genérico "Contato via WhatsApp".
func (s *OpenWALeadService) EnsureLeadForContact(ctx context.Context, tenantID, phone string, info LeadContactInfo) (string, error) {
	if s.crm == nil {
		logger.WarnContext(ctx, "openwa_lead: crm client not configured, skipping lead creation",
			"tenant_id", tenantID,
			"phone", phone,
		)
		return "", nil
	}

	// Serializa buscas/criações concorrentes para o mesmo (tenant, telefone canônico).
	unlock := s.lockPhone(tenantID, phone)
	defer unlock()

	// 1. Busca lead existente pelo telefone.
	existing, err := s.crm.FindLeadByPhone(ctx, tenantID, phone)
	if err != nil {
		// Falha na busca: logar e tentar criar mesmo assim.
		logger.WarnContext(ctx, "openwa_lead: FindLeadByPhone failed, will try create",
			"tenant_id", tenantID,
			"phone", phone,
			"error", err.Error(),
		)
	} else if existing != nil {
		logger.InfoContext(ctx, "openwa_lead: found existing lead",
			"tenant_id", tenantID,
			"lead_id", existing.ID,
			"phone", phone,
		)
		s.EnrichLeadIfPlaceholder(ctx, tenantID, existing, phone, info)
		return existing.ID, nil
	}

	// 2. Cria lead novo com os melhores dados disponíveis do OpenWA.
	displayName := info.BestDisplayName()
	if displayName == "" {
		displayName = defaultWhatsAppLeadName
	}
	lead, err := s.crm.CreateLead(ctx, clients.CreateLeadRequest{
		Name:        displayName,
		Phone:       phone,
		Source:      "WHATSAPP",
		CompanyName: info.CompanyName(),
		Avatar:      strings.TrimSpace(info.AvatarURL),
		InitialNote: info.EnrichmentNote(phone),
		TenantID:    tenantID,
	})
	if err != nil {
		return "", fmt.Errorf("openwa_lead: CreateLead (tenant=%s phone=%s): %w", tenantID, phone, err)
	}
	if lead == nil {
		// CRM retornou 409 mas FindLeadByPhone também falhou — improvável,
		// mas evita nil dereference.
		return "", fmt.Errorf("openwa_lead: lead creation returned nil after conflict (tenant=%s phone=%s)", tenantID, phone)
	}

	logger.InfoContext(ctx, "openwa_lead: created new lead",
		"tenant_id", tenantID,
		"lead_id", lead.ID,
		"name", displayName,
		"phone", phone,
		"source", "WHATSAPP",
	)
	return lead.ID, nil
}

// EnrichLeadIfPlaceholder atualiza campos ainda vazios ou genéricos de um lead
// existente (best-effort) sem sobrescrever edições manuais do operador.
func (s *OpenWALeadService) EnrichLeadIfPlaceholder(ctx context.Context, tenantID string, existing *clients.LeadDTO, phone string, info LeadContactInfo) *clients.LeadDTO {
	if s.crm == nil || existing == nil || existing.ID == "" {
		return existing
	}
	displayName := info.BestDisplayName()
	company := info.CompanyName()
	avatar := strings.TrimSpace(info.AvatarURL)

	needsName := displayName != "" && (strings.TrimSpace(existing.Name) == "" || strings.EqualFold(existing.Name, defaultWhatsAppLeadName))
	needsCompany := company != "" && strings.TrimSpace(existing.CompanyName) == ""
	needsAvatar := avatar != "" && strings.TrimSpace(existing.Avatar) == ""
	needsSource := strings.EqualFold(existing.Source, "whatsapp") && existing.Source != "WHATSAPP"
	if !needsName && !needsCompany && !needsAvatar && !needsSource {
		return existing
	}

	req := clients.UpdateLeadProfileRequest{}
	if needsName {
		req.Name = displayName
	}
	if needsCompany {
		req.CompanyName = company
	}
	if needsAvatar {
		req.Avatar = avatar
	}
	if needsSource {
		req.Source = "WHATSAPP"
	}
	if needsName || needsCompany {
		req.Note = info.EnrichmentNote(phone)
	}

	updated, err := s.crm.UpdateLeadProfile(ctx, tenantID, existing.ID, req)
	if err != nil {
		logger.WarnContext(ctx, "openwa_lead: UpdateLeadProfile failed (non-blocking)",
			"tenant_id", tenantID,
			"lead_id", existing.ID,
			"error", err.Error(),
		)
		return existing
	}
	if updated != nil && updated.ID != "" {
		return updated
	}
	return existing
}
