package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/portal"
	"github.com/oginoino/toca/toca-deal/internal/repository/mongodb"
	
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type DealService struct {
	repo         *mongodb.DealRepository
	propertyRepo *mongodb.PropertyRepository
	leadRepo     *mongodb.LeadRepository
	eventBus     events.EventBus
	mongoClient  *mongo.Client
}

func NewDealService(repo *mongodb.DealRepository, propertyRepo *mongodb.PropertyRepository, leadRepo *mongodb.LeadRepository, eventBus events.EventBus, mongoClient *mongo.Client) *DealService {
	return &DealService{
		repo:         repo,
		propertyRepo: propertyRepo,
		leadRepo:     leadRepo,
		eventBus:     eventBus,
		mongoClient:  mongoClient,
	}
}

func (s *DealService) Create(ctx context.Context, dealType deal.Type, propertyID, ownerID, customerID, brokerID, leadID string, value float64, tenantID string) (*deal.Deal, error) {
	d, err := deal.New(dealType, propertyID, ownerID, customerID, brokerID, value, tenantID)
	if err != nil {
		return nil, err
	}

	// Override lead ID if explicitly provided (e.g., after lead/customer separation)
	if leadID != "" {
		d.LeadID = leadID
	}

	if err := s.repo.Create(ctx, d); err != nil {
		return nil, err
	}

	// Publish DealCreated event
	if s.eventBus != nil {
		evt := DealCreatedEvent{
			DealID:     d.ID,
			PropertyID: d.PropertyID,
			Status:     d.Status,
			Timestamp:  time.Now(),
		}
		_ = s.eventBus.Publish(ctx, evt)
	}

	return d, nil
}

func (s *DealService) GetByID(ctx context.Context, tenantID, id string) (*deal.Deal, error) {
	return s.repo.GetByID(ctx, tenantID, id)
}

func (s *DealService) List(ctx context.Context, tenantID string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return s.repo.List(ctx, tenantID, limit, offset)
}

func (s *DealService) ListBySignerEmail(ctx context.Context, email string) ([]*deal.Deal, error) {
	return s.repo.FindBySignerEmail(ctx, email)
}

func (s *DealService) GetMyDealProperty(ctx context.Context, email, dealID string) (*portal.PropertySummary, error) {
	deals, err := s.repo.FindBySignerEmail(ctx, email)
	if err != nil {
		return nil, err
	}
	var found *deal.Deal
	for _, d := range deals {
		if d.ID == dealID {
			found = d
			break
		}
	}
	if found == nil {
		return nil, errors.New("deal not found or access denied")
	}
	if s.propertyRepo == nil {
		return nil, errors.New("property repository not configured")
	}
	return s.propertyRepo.GetSummaryByID(ctx, found.TenantID, found.PropertyID, found.Type)
}

func (s *DealService) GetMyDealRecommendations(ctx context.Context, email, dealID string, limit int64) ([]*portal.PropertySummary, error) {
	deals, err := s.repo.FindBySignerEmail(ctx, email)
	if err != nil {
		return nil, err
	}
	var found *deal.Deal
	for _, d := range deals {
		if d.ID == dealID {
			found = d
			break
		}
	}
	if found == nil {
		return nil, errors.New("deal not found or access denied")
	}
	if s.propertyRepo == nil {
		return nil, errors.New("property repository not configured")
	}

	var interest *mongodb.LeadInterest
	if s.leadRepo != nil {
		leadID := found.LeadID
		if leadID == "" {
			leadID = found.CustomerID
		}
		if leadID != "" {
			i, err := s.leadRepo.GetInterest(ctx, found.TenantID, leadID)
			if err == nil {
				interest = i
			}
		}
	}

	return s.propertyRepo.ListRecommendations(ctx, found.TenantID, found.Type, found.PropertyID, interest, limit)
}

func (s *DealService) GetMyDealAppointments(ctx context.Context, email, dealID string) ([]bson.M, error) {
	// Verify user is a signer in this deal
	d, err := s.GetMyDealProperty(ctx, email, dealID)
	if err != nil || d == nil {
		return nil, errors.New("deal not found or access denied")
	}

	deals, err := s.repo.FindBySignerEmail(ctx, email)
	if err != nil {
		return nil, err
	}

	var foundDeal *deal.Deal
	for _, deal := range deals {
		if deal.ID == dealID {
			foundDeal = deal
			break
		}
	}

	if foundDeal == nil {
		return nil, errors.New("deal not found or access denied")
	}

	// Query calendar database
	coll := s.mongoClient.Database("toca_calendar").Collection("appointments")
	
	filter := bson.M{
		"tenant_id": foundDeal.TenantID,
		"property_id": foundDeal.PropertyID,
		"$or": []bson.M{
			{"lead_id": foundDeal.CustomerID},
			{"client_id": foundDeal.CustomerID},
			{"client_id": foundDeal.OwnerID},
		},
	}
	
	cursor, err := coll.Find(ctx, filter)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var results []bson.M
	if err := cursor.All(ctx, &results); err != nil {
		return nil, err
	}
	
	if results == nil {
		results = []bson.M{}
	}

	return results, nil
}

func (s *DealService) GetMyDealCharges(ctx context.Context, email, dealID string) ([]bson.M, error) {
	deals, err := s.repo.FindBySignerEmail(ctx, email)
	if err != nil {
		return nil, err
	}

	var foundDeal *deal.Deal
	for _, deal := range deals {
		if deal.ID == dealID {
			foundDeal = deal
			break
		}
	}

	if foundDeal == nil {
		return nil, errors.New("deal not found or access denied")
	}

	// Query financial database
	coll := s.mongoClient.Database("toca_financial").Collection("charges")
	
	filter := bson.M{
		"tenant_id": foundDeal.TenantID,
		"property_id": foundDeal.PropertyID,
		"$or": []bson.M{
			{"tenant_party_id": foundDeal.CustomerID},
			{"owner_id": foundDeal.OwnerID},
			{"tenant_party_id": foundDeal.OwnerID},
		},
	}
	
	cursor, err := coll.Find(ctx, filter)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var results []bson.M
	if err := cursor.All(ctx, &results); err != nil {
		return nil, err
	}
	
	if results == nil {
		results = []bson.M{}
	}

	return results, nil
}

func (s *DealService) GetStats(ctx context.Context, tenantID string) (int64, float64, error) {
	return s.repo.GetStats(ctx, tenantID)
}

func (s *DealService) Delete(ctx context.Context, tenantID, id string) error {
	// Check if deal exists
	d, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}

	if err := s.repo.Delete(ctx, tenantID, id); err != nil {
		return err
	}

	// Publish DealDeleted event
	if s.eventBus != nil {
		// Define event struct locally or use map for simplicity if strict type not needed
		// For consistency, let's assume a generic event or skip payload details if not critical
		// Or define DealDeletedEvent at bottom of file
		evt := DealDeletedEvent{
			DealID:    d.ID,
			Timestamp: time.Now(),
		}
		_ = s.eventBus.Publish(ctx, evt)
	}

	return nil
}

func (s *DealService) UpdateStatus(ctx context.Context, tenantID, id string, status deal.Status, userID string, notes string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}

	oldStatus := d.Status

	// Validate transition (Basic state machine)
	if !isValidTransition(d.Status, status) {
		return nil, errors.New("invalid status transition")
	}

	d.Status = status
	d.AddHistory(status, userID, notes)

	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	// Publish DealStatusChanged event
	if s.eventBus != nil {
		evt := DealStatusChangedEvent{
			DealID:     d.ID,
			PropertyID: d.PropertyID,
			OldStatus:  oldStatus,
			NewStatus:  status,
			Timestamp:  time.Now(),
		}
		_ = s.eventBus.Publish(ctx, evt)

		// If deal is CONVERTED, publish DealConvertedEvent for Financial Service
		if status == deal.StatusConverted {
			convertedEvt := DealConvertedEvent{
				DealID:    d.ID,
				BrokerID:  d.BrokerID,
				Value:     d.Value,
				TenantID:  d.TenantID,
				Timestamp: time.Now(),
			}
			_ = s.eventBus.Publish(ctx, convertedEvt)
		}
	}

	return d, nil
}

func (s *DealService) AddDocument(ctx context.Context, tenantID, dealID string, docType deal.DocumentType, description string) error {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return err
	}

	d.AddDocument(docType, description)
	return s.repo.Update(ctx, d)
}

func (s *DealService) UpdateDocumentURL(ctx context.Context, tenantID, dealID, docID, url, userID string) error {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return err
	}

	d.UpdateDocument(docID, url, userID)
	return s.repo.Update(ctx, d)
}

func (s *DealService) AddProposal(ctx context.Context, tenantID, dealID string, value float64, paymentMethod string, installments int, downPayment float64, createdBy, notes string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	d.AddProposal(value, paymentMethod, installments, downPayment, createdBy, notes)
	d.AddHistory(d.Status, createdBy, "Proposal added")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) UpdateDueDiligence(ctx context.Context, tenantID, dealID string, score *int, cndStatus, legalOpinion, status string, userID string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	d.UpdateDueDiligence(score, cndStatus, legalOpinion, status)
	d.AddHistory(d.Status, userID, "Due Diligence updated")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) AddSigner(ctx context.Context, tenantID, dealID, name, email string, role deal.SignatoryRole, userID string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	if err := d.AddSigner(name, email, role); err != nil {
		return nil, err
	}
	d.AddHistory(d.Status, userID, "Signer added: "+name)
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) UpdateSignerStatus(ctx context.Context, tenantID, dealID, signerID string, status deal.SignerStatus, signatureURL, userID string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	d.UpdateSignerStatus(signerID, status, signatureURL)
	d.AddHistory(d.Status, userID, "Signer status updated")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) RemoveSigner(ctx context.Context, tenantID, dealID, signerID, userID string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}

	d.RemoveSigner(signerID)
	d.AddHistory(d.Status, userID, "Signer removed")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

// AddBrokerParticipation adds a broker with a role to a deal (idempotent by broker+role).
func (s *DealService) AddBrokerParticipation(ctx context.Context, tenantID, dealID, brokerID string, role deal.BrokerParticipationRole, commission, percentage float64) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	d.AddBrokerParticipation(brokerID, role, commission, percentage)
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

// ── Checklist operations ──

func (s *DealService) InitDealChecklist(ctx context.Context, tenantID, dealID string, items []deal.ChecklistItem, userID string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	d.InitChecklist(items)
	d.AddHistory(d.Status, userID, "Checklist initialized")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) AddChecklistItem(ctx context.Context, tenantID, dealID, name string, category deal.ChecklistItemCategory, required bool, description, userID string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	d.AddChecklistItem(name, category, required, description)
	d.AddHistory(d.Status, userID, "Checklist item added: "+name)
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) RemoveChecklistItem(ctx context.Context, tenantID, dealID, itemID, userID string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	d.RemoveChecklistItem(itemID)
	d.AddHistory(d.Status, userID, "Checklist item removed")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) UpdateChecklistItemStatus(ctx context.Context, tenantID, dealID, itemID string, status deal.ChecklistItemStatus, rejectionReason, userID string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	d.UpdateChecklistItemStatus(itemID, status, rejectionReason)
	d.AddHistory(d.Status, userID, "Checklist item status updated to "+string(status))
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) SolicitChecklistItem(ctx context.Context, tenantID, dealID, itemID, userID string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	d.SolicitChecklistItem(itemID)
	d.AddHistory(d.Status, userID, "Checklist item solicited")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

// GetDealChecklist returns checklist items for a deal (used by portal).
func (s *DealService) GetDealChecklist(ctx context.Context, tenantID, dealID string) ([]deal.ChecklistItem, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	return d.Checklist, nil
}

// PortalUploadChecklistItem marks an item as uploaded (used by portal without full auth).
func (s *DealService) PortalUploadChecklistItem(ctx context.Context, tenantID, dealID, itemID string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	d.UpdateChecklistItemStatus(itemID, deal.ChecklistUploaded, "")
	d.AddHistory(d.Status, "portal", "Document uploaded via client portal")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func isValidTransition(current, next deal.Status) bool {
	// Allow any transition for now to support flexible drag and drop in the CRM
	return true
}

// Events

type DealCreatedEvent struct {
	DealID     string      `json:"deal_id"`
	PropertyID string      `json:"property_id"`
	Status     deal.Status `json:"status"`
	Timestamp  time.Time   `json:"timestamp"`
}

func (e DealCreatedEvent) Name() string {
	return "deal.created"
}

func (e DealCreatedEvent) Payload() interface{} {
	return e
}

type DealConvertedEvent struct {
	DealID    string    `json:"deal_id"`
	BrokerID  string    `json:"broker_id"`
	Value     float64   `json:"value"`
	TenantID  string    `json:"tenant_id"`
	Timestamp time.Time `json:"timestamp"`
}

func (e DealConvertedEvent) Name() string {
	return "deal.converted"
}

func (e DealConvertedEvent) Payload() interface{} {
	return e
}

type DealStatusChangedEvent struct {
	DealID     string      `json:"deal_id"`
	PropertyID string      `json:"property_id"`
	OldStatus  deal.Status `json:"old_status"`
	NewStatus  deal.Status `json:"new_status"`
	Timestamp  time.Time   `json:"timestamp"`
}

func (e DealStatusChangedEvent) Name() string {
	return "deal.status_changed"
}

func (e DealStatusChangedEvent) Payload() interface{} {
	return e
}

type DealDeletedEvent struct {
	DealID    string    `json:"deal_id"`
	Timestamp time.Time `json:"timestamp"`
}

func (e DealDeletedEvent) Name() string {
	return "deal.deleted"
}

func (e DealDeletedEvent) Payload() interface{} {
	return e
}

func (e DealDeletedEvent) EventID() string {
	return ""
}

func (e DealStatusChangedEvent) EventID() string {
	return ""
}

func (e DealConvertedEvent) EventID() string {
	return ""
}

func (e DealCreatedEvent) EventID() string {
	return ""
}

// DeleteProposal removes a proposal from a deal
func (s *DealService) DeleteProposal(ctx context.Context, tenantID, dealID, proposalID string) error {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return err
	}
	if d == nil {
		return errors.New("deal not found")
	}

	found := false
	var updatedProposals []deal.Proposal
	for _, p := range d.Proposals {
		if p.ID == proposalID {
			found = true
		} else {
			updatedProposals = append(updatedProposals, p)
		}
	}

	if !found {
		return errors.New("proposal not found")
	}

	d.Proposals = updatedProposals
	d.UpdatedAt = time.Now()

	return s.repo.Update(ctx, d)
}

// ClientInvitedEvent is published when a client is invited to the portal
type ClientInvitedEvent struct {
	Email      string `json:"email"`
	ClientName string `json:"name"`
	Phone      string `json:"phone"`
	AccountID  string `json:"account_id"`
	TenantID   string `json:"tenant_id"`
}

func (e ClientInvitedEvent) EventID() string {
	return fmt.Sprintf("%s-%s-%d", e.Name(), e.Email, time.Now().UnixNano())
}
func (e ClientInvitedEvent) Name() string      { return "auth.client.invited" }
func (e ClientInvitedEvent) Payload() interface{} { return e }

func (s *DealService) InviteSigner(ctx context.Context, tenantID, dealID, signerID string) error {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return err
	}
	if d == nil {
		return errors.New("deal not found")
	}

	var targetSigner *deal.Signer
	for i := range d.Signers {
		if d.Signers[i].ID == signerID {
			targetSigner = &d.Signers[i]
			break
		}
	}

	if targetSigner == nil {
		return errors.New("signer not found")
	}

	if targetSigner.Email == "" {
		return errors.New("signer must have an email to be invited")
	}

	authBaseURL := os.Getenv("AUTH_SERVICE_URL")
	internalKey := os.Getenv("INTERNAL_API_KEY")
	if authBaseURL == "" {
		return errors.New("AUTH_SERVICE_URL not configured")
	}
	if internalKey == "" {
		return errors.New("INTERNAL_API_KEY not configured")
	}
	authURL := authBaseURL + "/api/v1/auth/internal/accounts/ensure-client"

	payload := map[string]string{
		"email":     targetSigner.Email,
		"name":      targetSigner.Name,
		"phone":     "",
		"tenant_id": tenantID,
	}
	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("failed to marshal payload: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, authURL, bytes.NewReader(payloadBytes))
	if err != nil {
		return fmt.Errorf("failed to create request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Key", internalKey)

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("failed to call auth service: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		if len(body) > 0 {
			return fmt.Errorf("auth service returned status: %d: %s", resp.StatusCode, string(body))
		}
		return fmt.Errorf("auth service returned status: %d", resp.StatusCode)
	}

	var authResp struct {
		Success bool   `json:"success"`
		Message string `json:"message"`
		Data    struct {
			AccountID string `json:"account_id"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&authResp); err != nil {
		return fmt.Errorf("failed to decode auth response: %w", err)
	}

	if !authResp.Success {
		if authResp.Message != "" {
			return fmt.Errorf("failed to ensure client account: %s", authResp.Message)
		}
		return fmt.Errorf("failed to ensure client account")
	}

	if authResp.Data.AccountID == "" {
		return fmt.Errorf("auth service did not return an account_id")
	}

	targetSigner.AccountID = authResp.Data.AccountID
	if err := s.repo.Update(ctx, d); err != nil {
		return fmt.Errorf("failed to update deal with account_id: %w", err)
	}

	if s.eventBus != nil {
		evt := ClientInvitedEvent{
			Email:      targetSigner.Email,
			ClientName: targetSigner.Name,
			Phone:      "",
			AccountID:  targetSigner.AccountID,
			TenantID:   tenantID,
		}
		_ = s.eventBus.Publish(ctx, evt)
	}

	return nil
}
