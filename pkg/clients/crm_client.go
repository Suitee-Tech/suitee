package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
)

// LeadDTO is the lean projection of a CRM lead used by other services.
// We deliberately keep this narrow — service-to-service callers don't need
// the full lead document, only enough to render names, send messages, or
// link back to the lead detail page.
type LeadDTO struct {
	ID            string `json:"id"`
	DisplayID     string `json:"display_id,omitempty"`
	Name          string `json:"name"`
	Email         string `json:"email,omitempty"`
	Phone         string `json:"phone,omitempty"`
	CompanyName   string `json:"company_name,omitempty"`
	Avatar        string `json:"avatar,omitempty"`
	Documentation string `json:"documentation,omitempty"` // CPF/CNPJ
	Source        string `json:"source,omitempty"`        // ex: "WEBSITE", "MANUAL", "REFERRAL", "WHATSAPP"
	Role          string `json:"role,omitempty"`
	Status        string `json:"status,omitempty"` // ex: "NEW", "CONTACTED", "QUALIFIED"
	// AccountID is the Supabase user id when the lead has been onboarded
	// to the client portal. Required by the comm service to push in-app
	// notifications.
	AccountID string `json:"account_id,omitempty"`
	// AssignedBrokerID é o ID do operador/broker responsável pelo lead.
	// Usado pelo comm para adicionar o operador como participante do canal
	// WhatsApp e enviar notificações in-app ao receber mensagens inbound.
	AssignedBrokerID string `json:"assigned_broker_id,omitempty"`
}

// CreateLeadRequest — payload para criar um lead via rota interna do CRM.
// Fonte pode ser "WHATSAPP", "WEBSITE", "MANUAL", etc.
type CreateLeadRequest struct {
	Name        string `json:"name"`
	Phone       string `json:"phone"`
	Email       string `json:"email,omitempty"`
	Source      string `json:"source"`                 // ex.: "WHATSAPP"
	CompanyName string `json:"company_name,omitempty"` // nome comercial/empresa quando disponível
	Avatar      string `json:"avatar,omitempty"`       // URL pública da foto de perfil (http/https)
	InitialNote string `json:"initial_note,omitempty"` // nota inicial no histórico do lead
	TenantID    string `json:"tenant_id"`              // tenant isolamento
}

// UpdateLeadProfileRequest — payload para enriquecer dados ainda vazios ou
// genéricos ("Contato via WhatsApp") de um lead existente via rota interna.
// Nunca sobrescreve campos já editados pelo operador.
type UpdateLeadProfileRequest struct {
	Name        string `json:"name,omitempty"`
	CompanyName string `json:"company_name,omitempty"`
	Avatar      string `json:"avatar,omitempty"`
	Source      string `json:"source,omitempty"`
	Note        string `json:"note,omitempty"`
}

type CrmClient struct {
	BaseClient *BaseClient
}

func NewCrmClient() *CrmClient {
	return &CrmClient{
		BaseClient: NewBaseClient(os.Getenv("CRM_SERVICE_URL")),
	}
}

// GetLead fetches a single lead by id from the CRM service via the dedicated
// internal route (X-Internal-Key auth). Other consumers that already have a
// JWT should hit /api/v1/leads/:id directly instead.
func (c *CrmClient) GetLead(ctx context.Context, tenantID, leadID string) (*LeadDTO, error) {
	if leadID == "" {
		return nil, fmt.Errorf("lead_id is required")
	}
	path := fmt.Sprintf("/api/v1/crm/internal/leads/%s?tenant_id=%s", leadID, tenantID)
	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("crm service returned status: %d", resp.StatusCode)
	}
	var response struct {
		Data LeadDTO `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}
	return &response.Data, nil
}

// FindLeadByPhone busca um lead pelo número de telefone dentro de um tenant.
// Retorna (nil, nil) quando não encontrado (não é erro — significa que o
// número é novo e deve virar lead novo).
// O número é normalizado para incluir o prefixo "+" se ausente, pois o CRM
// armazena telefones no formato E.164 (+5511999990000).
func (c *CrmClient) FindLeadByPhone(ctx context.Context, tenantID, phone string) (*LeadDTO, error) {
	if phone == "" {
		return nil, fmt.Errorf("phone is required")
	}
	// Normaliza: o CRM salva como "+5511...", mas o toca-comm extrai sem "+".
	normalizedPhone := phone
	if !strings.HasPrefix(normalizedPhone, "+") {
		normalizedPhone = "+" + normalizedPhone
	}
	path := fmt.Sprintf("/api/v1/crm/internal/leads?tenant_id=%s&phone=%s&limit=1", tenantID, url.QueryEscape(normalizedPhone))
	resp, err := c.BaseClient.DoWithTenant(ctx, http.MethodGet, path, nil, tenantID)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return nil, nil
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("crm service returned status: %d", resp.StatusCode)
	}
	var response struct {
		Data []LeadDTO `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}
	if len(response.Data) == 0 {
		return nil, nil
	}
	return &response.Data[0], nil
}

// CreateLead cria um novo lead no CRM via rota interna.
// Retorna o lead criado (com ID populado pelo CRM).
func (c *CrmClient) CreateLead(ctx context.Context, req CreateLeadRequest) (*LeadDTO, error) {
	resp, err := c.BaseClient.DoWithTenant(ctx, http.MethodPost, "/api/v1/crm/internal/leads", req, req.TenantID)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusConflict {
		// O CRM retorna 409 com o lead existente em `data` — reaproveita direto
		// para evitar round-trip extra e janela de corrida; fallback para busca por phone.
		var conflictResp struct {
			Data LeadDTO `json:"data"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&conflictResp); err == nil && conflictResp.Data.ID != "" {
			return &conflictResp.Data, nil
		}
		return c.FindLeadByPhone(ctx, req.TenantID, req.Phone)
	}
	if resp.StatusCode != http.StatusCreated && resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("crm create lead returned status: %d", resp.StatusCode)
	}
	var response struct {
		Data LeadDTO `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}
	return &response.Data, nil
}

// UpdateLeadStatus atualiza o status de um lead no CRM via rota interna.
// Usada pelo toca-comm para marcar o lead como "CONTACTED" quando um operador
// responde pela primeira vez a uma mensagem WhatsApp inbound.
// Falha silenciosa recomendada pelo caller — a mensagem já foi enviada ao WhatsApp.
func (c *CrmClient) UpdateLeadStatus(ctx context.Context, tenantID, leadID, status string) error {
	if leadID == "" || status == "" {
		return fmt.Errorf("lead_id and status are required")
	}
	path := fmt.Sprintf("/api/v1/crm/internal/leads/%s/status", leadID)
	payload := struct {
		Status   string `json:"status"`
		TenantID string `json:"tenant_id"`
	}{Status: status, TenantID: tenantID}
	resp, err := c.BaseClient.DoWithTenant(ctx, http.MethodPatch, path, payload, tenantID)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		return fmt.Errorf("crm update lead status returned: %d", resp.StatusCode)
	}
	return nil
}

// UpdateLeadProfile enriquece campos vazios ou genéricos ("Contato via WhatsApp")
// de um lead existente via rota interna sem sobrescrever edições manuais.
func (c *CrmClient) UpdateLeadProfile(ctx context.Context, tenantID, leadID string, req UpdateLeadProfileRequest) (*LeadDTO, error) {
	if leadID == "" {
		return nil, fmt.Errorf("lead_id is required")
	}
	path := fmt.Sprintf("/api/v1/crm/internal/leads/%s/profile", leadID)
	resp, err := c.BaseClient.DoWithTenant(ctx, http.MethodPatch, path, req, tenantID)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("crm update lead profile returned status: %d", resp.StatusCode)
	}
	var response struct {
		Data LeadDTO `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}
	return &response.Data, nil
}

// BrokerDTO é a projeção enxuta de um broker usada por serviços internos.
// Inclui os campos necessários para resolver telefone/e-mail para notificações WhatsApp.
type BrokerDTO struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Email    string `json:"email,omitempty"`
	Phone    string `json:"phone,omitempty"`
	CRECI    string `json:"creci,omitempty"`
	Avatar   string `json:"avatar,omitempty"`
	Role     string `json:"role,omitempty"`
	Active   bool   `json:"active"`
	TenantID string `json:"tenant_id"`
	// AccountID é o ID Supabase do broker (account vinculado à conta).
	AccountID string `json:"account_id,omitempty"`
}

// FindBrokerByID busca um broker pelo seu ID (uuid) dentro de um tenant.
// Usa a rota interna GET /api/v1/crm/internal/brokers/:id que não exige JWT de usuário.
// Retorna (nil, nil) quando o broker não for encontrado (404).
func (c *CrmClient) FindBrokerByID(ctx context.Context, tenantID, brokerID string) (*BrokerDTO, error) {
	if brokerID == "" {
		return nil, fmt.Errorf("brokerID is required")
	}
	path := fmt.Sprintf("/api/v1/crm/internal/brokers/%s", brokerID)
	resp, err := c.BaseClient.DoWithTenant(ctx, http.MethodGet, path, nil, tenantID)
	if err != nil {
		return nil, fmt.Errorf("crm FindBrokerByID: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return nil, nil
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("crm FindBrokerByID returned: %d", resp.StatusCode)
	}
	var body struct {
		Data BrokerDTO `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		return nil, fmt.Errorf("crm FindBrokerByID decode: %w", err)
	}
	return &body.Data, nil
}

