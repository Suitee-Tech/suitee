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

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/logger"
)

// OpenWALeadService — cria leads no CRM a partir de mensagens WhatsApp
// de números desconhecidos. Stateless; thread-safe.
type OpenWALeadService struct {
	crm *clients.CrmClient
}

// NewOpenWALeadService — construtor. crmClient pode ser nil quando o
// CRM_SERVICE_URL não está configurado (modo dev sem CRM), nesse caso
// EnsureLeadForPhone retorna ("", nil) silenciosamente.
func NewOpenWALeadService(crm *clients.CrmClient) *OpenWALeadService {
	return &OpenWALeadService{crm: crm}
}

// EnsureLeadForPhone garante que existe um lead no CRM para o número de
// telefone dado. Busca primeiro; se não achar, cria.
//
// Retorna o leadID (string UUID do CRM). Retorna ("", nil) quando o CRM
// não está configurado — permite ao caller continuar sem lead vinculado
// (mensagem é salva no canal mesmo sem entidade CRM associada).
func (s *OpenWALeadService) EnsureLeadForPhone(ctx context.Context, tenantID, phone string) (string, error) {
	if s.crm == nil {
		logger.WarnContext(ctx, "openwa_lead: crm client not configured, skipping lead creation",
			"tenant_id", tenantID,
			"phone", phone,
		)
		return "", nil
	}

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
		return existing.ID, nil
	}

	// 2. Cria lead novo.
	// Nome sem dígitos (validação do CRM rejeita números no nome).
	// O telefone real é enviado no campo `phone`; o nome é apenas para identificação visual.
	lead, err := s.crm.CreateLead(ctx, clients.CreateLeadRequest{
		Name:     "Contato via WhatsApp",
		Phone:    phone,
		Source:   "whatsapp",
		TenantID: tenantID,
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
		"phone", phone,
		"source", "whatsapp",
	)
	return lead.ID, nil
}

// formatPhoneDisplay formata o número para exibição no nome do lead.
// "5511999990000" → "+55 (11) 99999-0000"
// Sem validação pesada — apenas um nome legível para o operador.
func formatPhoneDisplay(phone string) string {
	phone = strings.TrimSpace(phone)
	phone = strings.TrimSuffix(phone, "@s.whatsapp.net")
	// Remove tudo que não é dígito
	var digits strings.Builder
	for _, r := range phone {
		if r >= '0' && r <= '9' {
			digits.WriteRune(r)
		}
	}
	d := digits.String()
	// Retorna com prefixo + para reconhecimento visual
	if len(d) > 0 {
		return "+" + d
	}
	return phone
}
