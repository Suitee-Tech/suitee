package service

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	"github.com/oginoino/toca/toca-portal/internal/domain/lead"
	"github.com/oginoino/toca/toca-portal/internal/repository/mongodb"
)

type WebhookService struct {
	leadRepo       *mongodb.PortalLeadRepository
	integRepo      *mongodb.IntegrationRepository
	eventBus       events.EventBus
	crmServiceURL  string
	jwtSecret      string
	httpClient     *http.Client
}

func NewWebhookService(leadRepo *mongodb.PortalLeadRepository, integRepo *mongodb.IntegrationRepository, eventBus events.EventBus, crmServiceURL, jwtSecret string) *WebhookService {
	return &WebhookService{
		leadRepo:      leadRepo,
		integRepo:     integRepo,
		eventBus:      eventBus,
		crmServiceURL: crmServiceURL,
		jwtSecret:     jwtSecret,
		httpClient: &http.Client{
			Timeout: 15 * time.Second,
		},
	}
}

// WebhookLeadPayload represents the expected payload from portal webhooks
type WebhookLeadPayload struct {
	Name            string `json:"name"`
	Email           string `json:"email"`
	Phone           string `json:"phone"`
	Message         string `json:"message,omitempty"`
	ListingID       string `json:"listing_id,omitempty"`
	PropertyID      string `json:"property_id,omitempty"`
	PortalListingID string `json:"portal_listing_id,omitempty"`
}

// ValidateHMAC validates the webhook HMAC signature
func ValidateHMAC(body []byte, signature, secret string) bool {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	expectedMAC := hex.EncodeToString(mac.Sum(nil))
	expectedSig := "sha256=" + expectedMAC
	return hmac.Equal([]byte(expectedSig), []byte(signature))
}

// ProcessWebhook handles an incoming lead from a portal webhook
func (s *WebhookService) ProcessWebhook(ctx context.Context, integrationID string, rawBody []byte, signature string) (*lead.PortalLead, error) {
	// 1. Get integration
	integ, err := s.integRepo.GetByID(ctx, integrationID)
	if err != nil {
		return nil, fmt.Errorf("integration not found: %w", err)
	}

	// 2. Validate HMAC signature
	if signature != "" && !ValidateHMAC(rawBody, signature, integ.WebhookSecret) {
		return nil, fmt.Errorf("invalid webhook signature")
	}

	// 3. Parse payload
	var payload WebhookLeadPayload
	if err := json.Unmarshal(rawBody, &payload); err != nil {
		return nil, fmt.Errorf("invalid payload: %w", err)
	}

	if payload.Email == "" && payload.Phone == "" {
		return nil, fmt.Errorf("lead must have at least email or phone")
	}

	// 4. Create portal lead record
	portalLead := lead.NewPortalLead(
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

	// Set property ID from listing ID or property_id
	if payload.PropertyID != "" {
		portalLead.PropertyID = payload.PropertyID
	} else if payload.ListingID != "" {
		portalLead.PropertyID = payload.ListingID
	}

	if err := s.leadRepo.Create(ctx, portalLead); err != nil {
		return nil, fmt.Errorf("failed to store portal lead: %w", err)
	}

	// 5. Check for duplicates
	if payload.Email != "" {
		existing, err := s.leadRepo.FindDuplicate(ctx, integ.TenantID, payload.Email)
		if err == nil && existing != nil && existing.ID != portalLead.ID {
			portalLead.MarkDuplicate()
			_ = s.leadRepo.Update(ctx, portalLead)
			log.Printf("[WebhookService] Duplicate lead detected for email %s, tenant %s", payload.Email, integ.TenantID)
			return portalLead, nil
		}
	}

	// 6. Create lead in toca-crm via HTTP
	crmLeadID, err := s.createCRMLead(ctx, integ, payload)
	if err != nil {
		portalLead.MarkFailed(err.Error())
		_ = s.leadRepo.Update(ctx, portalLead)
		log.Printf("[WebhookService] Failed to create CRM lead: %v", err)
		return portalLead, nil // Don't return error, lead is stored
	}

	portalLead.MarkProcessed(crmLeadID)
	_ = s.leadRepo.Update(ctx, portalLead)

	// 7. Publish portal.lead_received event for real-time notification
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
		if err := s.eventBus.Publish(ctx, evt); err != nil {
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
		"name":   payload.Name,
		"email":  payload.Email,
		"phone":  payload.Phone,
		"source": source,
	}

	body, err := json.Marshal(crmPayload)
	if err != nil {
		return "", err
	}

	url := fmt.Sprintf("%s/api/v1/leads", s.crmServiceURL)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return "", err
	}

	// Generate service JWT
	serviceToken, err := generateServiceJWT(integ.TenantID, s.jwtSecret)
	if err != nil {
		return "", fmt.Errorf("failed to generate service token: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+serviceToken)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("failed to call toca-crm: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusCreated && resp.StatusCode != http.StatusOK {
		respBody, _ := io.ReadAll(resp.Body)
		return "", fmt.Errorf("toca-crm returned status %d: %s", resp.StatusCode, string(respBody))
	}

	var result struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}

	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return "", fmt.Errorf("failed to decode CRM response: %w", err)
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
	default:
		return "OTHER"
	}
}
