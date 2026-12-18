package services

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	"github.com/oginoino/toca/toca-portal/internal/domain/lead"
)

// Sentinela do webhook público (C5). O handler traduz cada um para o status
// HTTP correto; o detalhe do erro nunca vai para o chamador anônimo.
var (
	// ErrSignatureRequired: nenhum mecanismo de autenticação presente → 401.
	ErrSignatureRequired = errors.New("webhook signature header is required")
	// ErrSignatureInvalid: assinatura presente e inválida → 401.
	ErrSignatureInvalid = errors.New("invalid webhook signature")
	// ErrWebhookSecretMissing: integração sem webhook_secret configurado.
	// Falha FECHADO: sem segredo não existe requisição válida → 500.
	ErrWebhookSecretMissing = errors.New("integration has no webhook secret configured")
	// ErrIntegrationInactive: integração desconectada/em erro não ingere lead → 403.
	ErrIntegrationInactive = errors.New("integration is not active")
	// ErrWebhookRateLimited: rajada acima do limite por integração → 429.
	ErrWebhookRateLimited = errors.New("webhook rate limit exceeded for integration")
	// ErrInvalidPayload: corpo não é JSON do payload de lead, ou sem
	// email e telefone → 400.
	ErrInvalidPayload = errors.New("invalid webhook payload")
	// ErrCRMUpstreamFailed: falha ao encaminhar o lead para o toca-crm → 502.
	// Propagar o erro permite que o portal externo tente reenvio automático em
	// vez de silenciar falhas com HTTP 2xx.
	ErrCRMUpstreamFailed = errors.New("failed to forward lead to CRM")
)

// defaultWebhookRatePerMin é o limite por integração (eventos/minuto).
const defaultWebhookRatePerMin = 60.0

type WebhookService struct {
	leadRepo        lead.Repository
	integRepo       integration.Repository
	eventBus        events.EventBus
	crmServiceURL   string
	internalKey     string
	httpClient      *http.Client
	limiter         *webhookRateLimiter
	financialClient *clients.FinancialClient
}

func NewWebhookService(leadRepo lead.Repository, integRepo integration.Repository, eventBus events.EventBus, crmServiceURL, internalKey string) *WebhookService {
	return &WebhookService{
		leadRepo:      leadRepo,
		integRepo:     integRepo,
		eventBus:      eventBus,
		crmServiceURL: crmServiceURL,
		internalKey:   internalKey,
		httpClient: &http.Client{
			Timeout: 15 * time.Second,
		},
		limiter: newWebhookRateLimiter(),
	}
}

// WithFinancialClient injeta o client de planos para impedir ingestão de leads de
// portais após downgrade ou encerramento da assinatura.
func (s *WebhookService) WithFinancialClient(c *clients.FinancialClient) *WebhookService {
	s.financialClient = c
	return s
}

// webhookRateLimiter é um token bucket por integração, em processo (mesmo
// desenho do adminRateLimiter de pkg/auth). O limite é defesa em profundidade
// sobre a assinatura HMAC: protege o Postgres e o toca-crm de rajadas com
// assinatura válida. Default 60/min por integração, ajustável por
// PORTAL_WEBHOOK_RATE_LIMIT_PER_MIN.
type webhookRateLimiter struct {
	mu       sync.Mutex
	buckets  map[string]*webhookBucket
	capacity float64
	refill   float64 // tokens por segundo
}

type webhookBucket struct {
	tokens     float64
	lastRefill time.Time
}

func newWebhookRateLimiter() *webhookRateLimiter {
	perMin := defaultWebhookRatePerMin
	if v := strings.TrimSpace(os.Getenv("PORTAL_WEBHOOK_RATE_LIMIT_PER_MIN")); v != "" {
		if n, err := strconv.ParseFloat(v, 64); err == nil && n > 0 {
			perMin = n
		}
	}
	return &webhookRateLimiter{
		buckets:  map[string]*webhookBucket{},
		capacity: perMin,
		refill:   perMin / 60.0,
	}
}

// allow devolve true enquanto a integração tiver tokens.
func (r *webhookRateLimiter) allow(key string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now()
	b, ok := r.buckets[key]
	if !ok {
		b = &webhookBucket{tokens: r.capacity, lastRefill: now}
		r.buckets[key] = b
	}
	if elapsed := now.Sub(b.lastRefill).Seconds(); elapsed > 0 {
		b.tokens += elapsed * r.refill
		if b.tokens > r.capacity {
			b.tokens = r.capacity
		}
		b.lastRefill = now
	}
	if b.tokens >= 1 {
		b.tokens--
		return true
	}
	return false
}

// WebhookLeadPayload accepts both the legacy generic payload and the official
// Grupo OLX lead shape. Provider-specific authentication remains separate from
// normalization so Chaves na Mão/ImovelWeb can add their own contracts later.
type WebhookLeadPayload struct {
	Name            string         `json:"name"`
	ClientName      string         `json:"clientName,omitempty"`
	Email           string         `json:"email"`
	ClientEmail     string         `json:"clientEmail,omitempty"`
	Phone           string         `json:"phone"`
	ClientPhone     string         `json:"clientPhone,omitempty"`
	PhoneNumber     string         `json:"phoneNumber,omitempty"`
	DDD             string         `json:"ddd,omitempty"`
	Message         string         `json:"message,omitempty"`
	ListingID       string         `json:"listing_id,omitempty"`
	PropertyID      string         `json:"property_id,omitempty"`
	PortalListingID string         `json:"portal_listing_id,omitempty"`
	OriginLeadID    string         `json:"originLeadId,omitempty"`
	OriginListingID string         `json:"originListingId,omitempty"`
	ClientListingID string         `json:"clientListingId,omitempty"`
	LeadOrigin      string         `json:"leadOrigin,omitempty"`
	TransactionType string         `json:"transactionType,omitempty"`
	Temperature     string         `json:"temperature,omitempty"`
	ExtraData       map[string]any `json:"extraData,omitempty"`
}

func (p *WebhookLeadPayload) normalize() {
	if strings.TrimSpace(p.Name) == "" {
		p.Name = strings.TrimSpace(p.ClientName)
	}
	if strings.TrimSpace(p.Email) == "" {
		p.Email = strings.TrimSpace(p.ClientEmail)
	}
	if strings.TrimSpace(p.Phone) == "" {
		p.Phone = strings.TrimSpace(p.ClientPhone)
	}
	if strings.TrimSpace(p.Phone) == "" {
		p.Phone = strings.TrimSpace(p.PhoneNumber)
	}
	if p.DDD != "" && p.Phone != "" && !strings.HasPrefix(p.Phone, p.DDD) {
		p.Phone = p.DDD + p.Phone
	}
	if p.PortalListingID == "" {
		p.PortalListingID = p.OriginListingID
	}
	if p.PropertyID == "" {
		p.PropertyID = p.ClientListingID
	}
	if p.PropertyID == "" {
		p.PropertyID = p.ListingID
	}
}

// ValidateHMAC validates the webhook HMAC signature
func ValidateHMAC(body []byte, signature, secret string) bool {
	if strings.TrimSpace(signature) == "" || strings.TrimSpace(secret) == "" {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	expectedMAC := hex.EncodeToString(mac.Sum(nil))
	expectedSig := "sha256=" + expectedMAC
	return hmac.Equal([]byte(expectedSig), []byte(signature))
}

// ValidateBasicAuth validates the Grupo OLX webhook contract. The provider
// identifies the CRM in the username and sends its SECRET_KEY as the password;
// the username is intentionally not used as tenant identity.
func ValidateBasicAuth(header, secret string) bool {
	if strings.TrimSpace(header) == "" || strings.TrimSpace(secret) == "" {
		return false
	}
	parts := strings.Fields(header)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Basic") {
		return false
	}
	decoded, err := base64.StdEncoding.DecodeString(parts[1])
	if err != nil {
		return false
	}
	credentials := string(decoded)
	separator := strings.IndexByte(credentials, ':')
	if separator <= 0 || separator == len(credentials)-1 {
		return false
	}
	return hmac.Equal([]byte(credentials[separator+1:]), []byte(secret))
}

// ProcessWebhook keeps the legacy HMAC-only signature for internal callers and
// tests. HTTP handlers should call ProcessWebhookWithHeaders so a provider can
// use its documented Authorization scheme.
func (s *WebhookService) ProcessWebhook(ctx context.Context, integrationID string, rawBody []byte, signature string) (*lead.PortalLead, error) {
	return s.ProcessWebhookWithHeaders(ctx, integrationID, rawBody, signature, "")
}

// ProcessWebhookWithHeaders handles an incoming lead from a portal webhook.
// Endpoint público (sem JWT): cada provedor escolhe seu esquema de
// autenticação. Grupo OLX usa Authorization: Basic; o modo HMAC permanece para
// integrações legadas e contratos que o definirem explicitamente.
func (s *WebhookService) ProcessWebhookWithHeaders(ctx context.Context, integrationID string, rawBody []byte, signature, authorization string) (*lead.PortalLead, error) {
	if strings.TrimSpace(integrationID) == "" || len(integrationID) > 128 {
		return nil, integration.ErrNotFound
	}
	// 1. Pelo menos um mecanismo de autenticação deve estar presente antes de
	// consultar o banco. O contrato específico é resolvido após carregar a
	// integração, pois cada provedor pode escolher HMAC ou Basic Auth.
	if strings.TrimSpace(signature) == "" && strings.TrimSpace(authorization) == "" {
		return nil, ErrSignatureRequired
	}

	// 2. Get integration — caminho público, sem tenant no contexto: o tenant
	// sai do próprio registro (escotilha explícita GetByIDAnyTenant).
	integ, err := s.integRepo.GetByIDAnyTenant(ctx, integrationID)
	if err != nil {
		if errors.Is(err, integration.ErrNotFound) {
			return nil, integration.ErrNotFound
		}
		return nil, fmt.Errorf("load integration: %w", err)
	}

	// 3. Segredo ausente falha FECHADO: sem segredo não existe assinatura
	// válida. (Antes, segredo vazio + assinatura vazia aceitava tudo; e uma
	// assinatura calculada com chave vazia é trivial de forjar.)
	if strings.TrimSpace(integ.WebhookSecret) == "" {
		log.Printf("[WebhookService] SECURITY: integration %s (tenant %s) has no webhook_secret; rejecting lead (fail-closed)", integ.ID, integ.TenantID)
		return nil, ErrWebhookSecretMissing
	}

	// 4. Valida o esquema contratado. Integrações antigas sem WebhookAuth
	// continuam aceitando HMAC; novas integrações Grupo OLX usam Basic Auth.
	validAuth := false
	switch integ.WebhookAuth {
	case integration.WebhookAuthBasic:
		validAuth = ValidateBasicAuth(authorization, integ.WebhookSecret)
	case integration.WebhookAuthLegacyHMAC:
		validAuth = ValidateHMAC(rawBody, signature, integ.WebhookSecret)
	default:
		validAuth = ValidateHMAC(rawBody, signature, integ.WebhookSecret)
		if !validAuth && strings.TrimSpace(authorization) != "" {
			validAuth = ValidateBasicAuth(authorization, integ.WebhookSecret)
		}
	}
	if !validAuth {
		return nil, ErrSignatureInvalid
	}

	// 5. Integração precisa estar ativa para ingerir lead.
	if integ.Status != integration.IntegrationActive {
		return nil, fmt.Errorf("%w (status=%s)", ErrIntegrationInactive, integ.Status)
	}
	if s.financialClient != nil {
		if err := s.financialClient.EnsureFeature(ctx, integ.TenantID, "portals"); err != nil {
			if _, denied := clients.AsPlanDeniedError(err); denied {
				return nil, fmt.Errorf("%w (plan does not include portals)", ErrIntegrationInactive)
			}
		}
	}

	// 6. Limite por integração, depois da assinatura: rajada anônima não
	// consome o bucket (não dá para derrubar o portal legítimo) e rajada
	// autenticada não chega ao Postgres/CRM.
	if s.limiter != nil && !s.limiter.allow(integ.ID) {
		return nil, ErrWebhookRateLimited
	}

	// 7. Parse payload
	var payload WebhookLeadPayload
	if err := json.Unmarshal(rawBody, &payload); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrInvalidPayload, err)
	}
	payload.normalize()

	if payload.Email == "" && payload.Phone == "" {
		return nil, fmt.Errorf("%w: lead must have at least email or phone", ErrInvalidPayload)
	}
	if integ.WebhookAuth == integration.WebhookAuthBasic && payload.LeadOrigin != "MCMV_OLX" && payload.ClientListingID == "" && payload.OriginListingID == "" {
		return nil, fmt.Errorf("%w: clientListingId is required for an advertisement lead", ErrInvalidPayload)
	}

	// Propagate resolved tenant_id to DB context so RLS claims match on app pool.
	ctx = appCtx.WithTenantID(ctx, integ.TenantID)

	// 8. Idempotency from the provider's stable identifier. Grupo OLX retries
	// the same originLeadId; return a duplicate result without creating a CRM
	// record twice, EXCEPT when the previous attempt failed to reach the CRM.
	var portalLead *lead.PortalLead
	if payload.OriginLeadID != "" {
		existing, err := s.leadRepo.FindByOriginLeadID(ctx, integ.TenantID, integ.ID, payload.OriginLeadID)
		if err != nil {
			return nil, fmt.Errorf("failed to check origin lead id: %w", err)
		}
		if existing != nil {
			if existing.Status != lead.PortalLeadFailed {
				duplicate := *existing
				duplicate.MarkDuplicate()
				return &duplicate, nil
			}
			portalLead = existing
		}
	}

	if portalLead == nil {
		// 9. Create portal lead record
		portalLead = lead.NewPortalLead(
			integ.TenantID,
			integ.ID,
			integ.Portal,
			string(rawBody),
			payload.Name,
			payload.Email,
			payload.Phone,
			payload.Message,
			payload.PortalListingID,
		)

		portalLead.OriginLeadID = payload.OriginLeadID
		portalLead.OriginListingID = payload.OriginListingID
		portalLead.ClientListingID = payload.ClientListingID
		portalLead.LeadOrigin = payload.LeadOrigin
		portalLead.TransactionType = payload.TransactionType
		portalLead.Temperature = payload.Temperature
		portalLead.ExtraData = payload.ExtraData
		portalLead.PropertyID = payload.PropertyID

		if err := s.leadRepo.Create(ctx, portalLead); err != nil {
			// A concurrent retry may win the unique originLeadId insert. Re-read
			// before returning 500 so the provider receives a 2xx idempotent result.
			if payload.OriginLeadID != "" {
				if existing, findErr := s.leadRepo.FindByOriginLeadID(ctx, integ.TenantID, integ.ID, payload.OriginLeadID); findErr == nil && existing != nil {
					if existing.Status != lead.PortalLeadFailed {
						duplicate := *existing
						duplicate.MarkDuplicate()
						return &duplicate, nil
					}
					portalLead = existing
				}
			}
			if portalLead.ID == "" || portalLead.Status != lead.PortalLeadFailed {
				return nil, fmt.Errorf("failed to store portal lead: %w", err)
			}
		}

		// 10. Fallback duplicate detection for providers without a stable lead ID
		if payload.Email != "" || payload.Phone != "" {
			existing, err := s.leadRepo.FindDuplicate(ctx, integ.TenantID, integ.ID, payload.Email, payload.Phone, portalLead.PropertyID)
			if err == nil && existing != nil && existing.ID != portalLead.ID {
				portalLead.MarkDuplicate()
				_ = s.leadRepo.Update(ctx, portalLead)
				log.Printf("[WebhookService] Duplicate lead detected for email %s, tenant %s", payload.Email, integ.TenantID)
				return portalLead, nil
			}
		}
	}

	// 11. Create lead in toca-crm via HTTP
	crmLeadID, err := s.createCRMLead(ctx, integ, payload)
	if err != nil {
		portalLead.MarkFailed(err.Error())
		_ = s.leadRepo.Update(ctx, portalLead)
		log.Printf("[WebhookService] Failed to create CRM lead: %v", err)
		return nil, err
	}

	portalLead.MarkProcessed(crmLeadID)
	_ = s.leadRepo.Update(ctx, portalLead)

	// 12. Publish portal.lead_received event for real-time notification
	if s.eventBus != nil {
		evt := PortalLeadReceivedEvent{
			PortalLeadID: portalLead.ID,
			CRMLeadID:    crmLeadID,
			TenantID:     integ.TenantID,
			Portal:       string(integ.Portal),
			LeadName:     payload.Name,
			LeadEmail:    payload.Email,
			LeadPhone:    payload.Phone,
			PropertyID:   portalLead.PropertyID,
			Timestamp:    time.Now(),
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("[WebhookService] Failed to publish portal.lead_received event: %v", err)
		}
	}

	log.Printf("[WebhookService] Successfully processed portal lead %s -> CRM lead %s", portalLead.ID, crmLeadID)
	return portalLead, nil
}

// createCRMLead calls toca-crm to create a lead
func (s *WebhookService) createCRMLead(ctx context.Context, integ *integration.PortalIntegration, payload WebhookLeadPayload) (string, error) {
	// Map portal type to lead source
	source := mapPortalToLeadSource(integ.Portal)

	crmPayload := map[string]interface{}{
		"name":              payload.Name,
		"email":             payload.Email,
		"phone":             payload.Phone,
		"source":            source,
		"property_id":       payload.PropertyID,
		"origin_lead_id":    payload.OriginLeadID,
		"origin_listing_id": payload.OriginListingID,
		"message":           payload.Message,
		"transaction_type":  payload.TransactionType,
	}

	body, err := json.Marshal(crmPayload)
	if err != nil {
		return "", err
	}

	if strings.TrimSpace(s.crmServiceURL) == "" {
		return "", fmt.Errorf("%w: CRM_SERVICE_URL not configured", ErrCRMUpstreamFailed)
	}

	url := fmt.Sprintf("%s/api/v1/leads", strings.TrimRight(s.crmServiceURL, "/"))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrCRMUpstreamFailed, err)
	}

	req.Header.Set("X-Internal-Key", s.internalKey)
	req.Header.Set("X-Tenant-Id", integ.TenantID)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrCRMUpstreamFailed, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusConflict {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		var result struct {
			ID   string `json:"id"`
			Data *struct {
				ID string `json:"id"`
			} `json:"data"`
			Error string `json:"error"`
		}
		if decErr := json.Unmarshal(raw, &result); decErr == nil {
			if result.Data != nil && strings.TrimSpace(result.Data.ID) != "" {
				return strings.TrimSpace(result.Data.ID), nil
			}
			if strings.TrimSpace(result.ID) != "" {
				return strings.TrimSpace(result.ID), nil
			}
		}
		return "", fmt.Errorf("%w: crm 409 conflict without existing lead id: %s", ErrCRMUpstreamFailed, strings.TrimSpace(string(raw)))
	}

	if resp.StatusCode != http.StatusCreated && resp.StatusCode != http.StatusOK {
		respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return "", fmt.Errorf("%w: status %d: %s", ErrCRMUpstreamFailed, resp.StatusCode, string(respBody))
	}

	var result struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}

	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return "", fmt.Errorf("%w: decode CRM response: %v", ErrCRMUpstreamFailed, err)
	}

	return result.Data.ID, nil
}

func mapPortalToLeadSource(portal integration.PortalType) string {
	switch portal {
	case integration.PortalZAP:
		return "ZAP_IMOVEIS"
	case integration.PortalOLX:
		return "OLX_GRUPO_ZAP"
	case integration.PortalVivaReal:
		return "VIVAREAL"
	case integration.PortalChavesNaMao:
		return "CHAVES_NA_MAO"
	case integration.PortalImovelWeb:
		return "IMOVELWEB"
	default:
		return "OTHER"
	}
}
