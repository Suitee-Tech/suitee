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
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/portal"
	"github.com/oginoino/toca/toca-deal/internal/repository/mongodb"
	
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type DealService struct {
	repo         *mongodb.DealRepository
	propertyRepo *mongodb.PropertyRepository
	leadRepo     *mongodb.LeadRepository
	eventBus     events.EventBus
	mongoClient  *mongo.Client
	storage      storage.Service
}

func NewDealService(repo *mongodb.DealRepository, propertyRepo *mongodb.PropertyRepository, leadRepo *mongodb.LeadRepository, eventBus events.EventBus, mongoClient *mongo.Client, storageService storage.Service) *DealService {
	return &DealService{
		repo:         repo,
		propertyRepo: propertyRepo,
		leadRepo:     leadRepo,
		eventBus:     eventBus,
		mongoClient:  mongoClient,
		storage:      storageService,
	}
}

func (s *DealService) Create(
	ctx context.Context,
	dealType deal.Type,
	propertyID, ownerID, customerID, brokerID, leadID string,
	value float64,
	tenantID string,
	customerName, customerEmail, customerAccountID, customerRole string,
) (*deal.Deal, error) {
	d, err := deal.New(dealType, propertyID, ownerID, customerID, brokerID, value, tenantID)
	if err != nil {
		return nil, err
	}

	// Override lead ID if explicitly provided (e.g., after lead/customer separation)
	if leadID != "" {
		d.LeadID = leadID
	}

	// Automatically add the customer as a signer if provided
	if customerName != "" && customerEmail != "" {
		role := deal.SignatoryRole(customerRole)
		if role == "" {
			if dealType == deal.TypeSale {
				role = deal.SignatoryRoleComprador
			} else {
				role = deal.SignatoryRoleLocatario
			}
		}
		if err := d.AddSigner(customerName, customerEmail, role); err == nil {
			// Find the newly added signer and set their AccountID
			for i := range d.Signers {
				if d.Signers[i].Email == customerEmail {
					d.Signers[i].AccountID = customerAccountID
					break
				}
			}
		}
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
	d, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}

	// Add missing presigned URLs for checklist items
	s.populateChecklistURLs(ctx, d)

	return d, nil
}

// populateChecklistURLs dynamically populates FileURL with short-lived presigned URLs.
func (s *DealService) populateChecklistURLs(ctx context.Context, d *deal.Deal) {
	if s.storage == nil || d == nil {
		return
	}
	for i := range d.Checklist {
		item := &d.Checklist[i]
		if item.StorageKey != "" {
			url, err := s.storage.GetPresignedURL(ctx, "toca-documents", item.StorageKey, 15*time.Minute)
			if err == nil && url != "" {
				item.FileURL = url
			}
		}
	}
}

func (s *DealService) List(ctx context.Context, tenantID string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return s.repo.List(ctx, tenantID, limit, offset)
}

func (s *DealService) ListBySignerEmail(ctx context.Context, email string) ([]*deal.Deal, error) {
	return s.repo.FindBySignerEmail(ctx, email)
}

func (s *DealService) ListBySignerIdentity(ctx context.Context, accountID, email string) ([]*deal.Deal, error) {
	return s.repo.FindBySignerIdentity(ctx, accountID, email)
}

func (s *DealService) findMyDeal(ctx context.Context, accountID, email, dealID string) (*deal.Deal, error) {
	deals, err := s.repo.FindBySignerIdentity(ctx, accountID, email)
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
	s.populateChecklistURLs(ctx, found)
	return found, nil
}

func (s *DealService) GetMyDealProperty(ctx context.Context, accountID, email, dealID string) (*portal.PropertySummary, error) {
	found, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if s.propertyRepo == nil {
		return nil, errors.New("property repository not configured")
	}
	return s.propertyRepo.GetSummaryByID(ctx, found.TenantID, found.PropertyID, found.Type)
}

func (s *DealService) GetMyDealRecommendations(ctx context.Context, accountID, email, dealID string, limit int64) ([]*portal.PropertySummary, error) {
	found, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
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

type appointmentDoc struct {
	ID          string    `bson:"_id"`
	TenantID    string    `bson:"tenant_id"`
	Title       string    `bson:"title"`
	Date        string    `bson:"date"`
	Time        string    `bson:"time"`
	EndTime     string    `bson:"end_time"`
	Type        string    `bson:"type"`
	Status      string    `bson:"status"`
	Description string    `bson:"description,omitempty"`
	Property    string    `bson:"property"`
	PropertyID  string    `bson:"property_id,omitempty"`
	CreatedAt   time.Time `bson:"created_at"`
}

func (s *DealService) GetMyDealAppointments(ctx context.Context, accountID, email, dealID string) ([]*portal.Appointment, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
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

	var docs []*appointmentDoc
	if err := cursor.All(ctx, &docs); err != nil {
		return nil, err
	}
	
	results := make([]*portal.Appointment, 0, len(docs))
	for _, d := range docs {
		results = append(results, &portal.Appointment{
			ID:          d.ID,
			Title:       d.Title,
			Date:        d.Date,
			Time:        d.Time,
			EndTime:     d.EndTime,
			Type:        d.Type,
			Status:      d.Status,
			Description: d.Description,
			Property:    d.Property,
			CreatedAt:   d.CreatedAt,
		})
	}

	return results, nil
}

type chargeDoc struct {
	ID             string     `bson:"_id"`
	Description    string     `bson:"description"`
	ReferenceMonth string     `bson:"reference_month"`
	Amount         int64      `bson:"amount"`
	TotalAmount    int64      `bson:"total_amount"`
	DueDate        time.Time  `bson:"due_date"`
	Status         string     `bson:"status"`
	PaymentURL     string     `bson:"payment_url,omitempty"`
	PaidAt         *time.Time `bson:"paid_at,omitempty"`
}

func (s *DealService) GetMyDealCharges(ctx context.Context, accountID, email, dealID string) ([]*portal.Charge, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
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

	var docs []*chargeDoc
	if err := cursor.All(ctx, &docs); err != nil {
		return nil, err
	}
	
	results := make([]*portal.Charge, 0, len(docs))
	for _, d := range docs {
		results = append(results, &portal.Charge{
			ID:             d.ID,
			Description:    d.Description,
			ReferenceMonth: d.ReferenceMonth,
			DueDate:        d.DueDate,
			Amount:         float64(d.Amount) / 100.0,
			TotalAmount:    float64(d.TotalAmount) / 100.0,
			Status:         d.Status,
			PaymentURL:     d.PaymentURL,
			PaidAt:         d.PaidAt,
		})
	}

	return results, nil
}

func (s *DealService) SearchMyDealProperties(ctx context.Context, accountID, email, dealID string, params mongodb.SearchParams) ([]*portal.PropertySummary, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if s.propertyRepo == nil {
		return nil, errors.New("property repository not configured")
	}

	if params.Limit <= 0 {
		params.Limit = 20
	}

	return s.propertyRepo.Search(ctx, foundDeal.TenantID, foundDeal.Type, params)
}

type maintenanceTicketDoc struct {
	ID            string     `bson:"_id"`
	TenantID      string     `bson:"tenant_id"`
	Type          string     `bson:"type"`
	Category      string     `bson:"category"`
	PropertyID    string     `bson:"property_id"`
	PropertyTitle string     `bson:"property_title"`
	Requester     string     `bson:"requester"`
	Status        string     `bson:"status"`
	Priority      string     `bson:"priority"`
	Description   string     `bson:"description"`
	CompletedAt   *time.Time `bson:"completed_at,omitempty"`
	CreatedAt     time.Time  `bson:"created_at"`
}

func (s *DealService) GetMyDealMaintenanceTickets(ctx context.Context, accountID, email, dealID string) ([]*portal.MaintenanceTicket, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	coll := s.mongoClient.Database("toca_ops").Collection("maintenance_tickets")
	filter := bson.M{
		"tenant_id":   foundDeal.TenantID,
		"property_id": foundDeal.PropertyID,
	}
	opts := options.Find().SetSort(bson.M{"created_at": -1})

	cursor, err := coll.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var docs []*maintenanceTicketDoc
	if err := cursor.All(ctx, &docs); err != nil {
		return nil, err
	}

	results := make([]*portal.MaintenanceTicket, 0, len(docs))
	for _, d := range docs {
		results = append(results, &portal.MaintenanceTicket{
			ID:            d.ID,
			Type:          d.Type,
			Category:      d.Category,
			Status:        d.Status,
			Priority:      d.Priority,
			Description:   d.Description,
			PropertyTitle: d.PropertyTitle,
			CreatedAt:     d.CreatedAt,
			CompletedAt:   d.CompletedAt,
		})
	}
	return results, nil
}

func (s *DealService) CreateMyDealMaintenanceTicket(ctx context.Context, accountID, email, name, dealID string, req portal.CreateMaintenanceTicketRequest) (*portal.MaintenanceTicket, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	if strings.TrimSpace(req.Description) == "" {
		return nil, errors.New("description is required")
	}

	now := time.Now()
	doc := &maintenanceTicketDoc{
		ID:            uuid.New().String(),
		TenantID:      foundDeal.TenantID,
		Type:          strings.TrimSpace(req.Type),
		Category:      strings.TrimSpace(req.Category),
		PropertyID:    foundDeal.PropertyID,
		PropertyTitle: "",
		Requester:     email,
		Status:        "Em Análise",
		Priority:      strings.TrimSpace(req.Priority),
		Description:   strings.TrimSpace(req.Description),
		CreatedAt:     now,
	}

	if doc.Type == "" {
		doc.Type = "Manutenção"
	}
	if doc.Category == "" {
		doc.Category = "Geral"
	}
	if doc.Priority == "" {
		doc.Priority = "Media"
	}
	if strings.TrimSpace(name) != "" {
		doc.Requester = strings.TrimSpace(name)
	}

	coll := s.mongoClient.Database("toca_ops").Collection("maintenance_tickets")
	if _, err := coll.InsertOne(ctx, doc); err != nil {
		return nil, err
	}

	return &portal.MaintenanceTicket{
		ID:            doc.ID,
		Type:          doc.Type,
		Category:      doc.Category,
		Status:        doc.Status,
		Priority:      doc.Priority,
		Description:   doc.Description,
		PropertyTitle: doc.PropertyTitle,
		CreatedAt:     doc.CreatedAt,
	}, nil
}

func (s *DealService) CreateMyDealAppointment(ctx context.Context, accountID, email, name, dealID string, req portal.CreateAppointmentRequest) (*portal.Appointment, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	if strings.TrimSpace(req.Date) == "" || strings.TrimSpace(req.Time) == "" || strings.TrimSpace(req.EndTime) == "" {
		return nil, errors.New("date, time and end_time are required")
	}

	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = "Visita"
	}
	apptType := strings.TrimSpace(req.Type)
	if apptType == "" {
		apptType = "Visita"
	}

	displayID := ""
	seqName := "appointment"
	if foundDeal.TenantID != "" {
		seqName = foundDeal.TenantID + "_appointment"
	}
	if s.mongoClient != nil {
		if seq, err := database.NextSequence(ctx, s.mongoClient.Database("toca_calendar"), seqName); err == nil {
			displayID = fmt.Sprintf("APT-%04d", seq)
		}
	}

	now := time.Now()
	clientName := strings.TrimSpace(name)
	if clientName == "" {
		clientName = email
	}

	doc := bson.M{
		"_id":         uuid.New().String(),
		"display_id":  displayID,
		"tenant_id":   foundDeal.TenantID,
		"title":       title,
		"date":        strings.TrimSpace(req.Date),
		"time":        strings.TrimSpace(req.Time),
		"end_time":    strings.TrimSpace(req.EndTime),
		"type":        apptType,
		"priority":    "Media",
		"client":      clientName,
		"property":    "",
		"property_id": foundDeal.PropertyID,
		"agent":       "Portal",
		"status":      "Agendado",
		"description": strings.TrimSpace(req.Description),
		"created_at":  now,
		"updated_at":  now,
	}

	coll := s.mongoClient.Database("toca_calendar").Collection("appointments")
	if _, err := coll.InsertOne(ctx, doc); err != nil {
		return nil, err
	}

	return &portal.Appointment{
		ID:          doc["_id"].(string),
		Title:       title,
		Date:        doc["date"].(string),
		Time:        doc["time"].(string),
		EndTime:     doc["end_time"].(string),
		Type:        apptType,
		Status:      "Agendado",
		Description: strings.TrimSpace(req.Description),
		CreatedAt:   now,
	}, nil
}

func (s *DealService) UploadMyChecklistItem(ctx context.Context, accountID, email, name, dealID, itemID, filename, contentType string, size int64, content io.Reader) (*deal.Deal, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	d, err := s.repo.GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	uploadedBy := strings.TrimSpace(name)
	if uploadedBy == "" {
		uploadedBy = email
	}

	fileURL := ""
	var finalStorageKey string
	if content != nil {
		if s.storage == nil {
			return nil, errors.New("storage service not configured")
		}
		ext := filepath.Ext(filename)
		base := strings.TrimSuffix(filename, ext)
		base = strings.ReplaceAll(strings.TrimSpace(base), " ", "_")
		if base == "" {
			base = "document"
		}
		storageKey := fmt.Sprintf("%s/checklist/%s/%s_%s%s", d.TenantID, d.ID, uuid.New().String()[:8], base, ext)
		url, err := s.storage.Upload(ctx, "toca-documents", storageKey, contentType, content)
		if err != nil {
			return nil, err
		}
		fileURL = url
		finalStorageKey = storageKey
	}

	now := time.Now()
	found := false
	for i := range d.Checklist {
		if d.Checklist[i].ID == itemID {
			d.Checklist[i].Status = deal.ChecklistUploaded
			d.Checklist[i].RejectionReason = ""
			d.Checklist[i].UploadedAt = &now
			
			// Always set StorageKey when uploading
			if finalStorageKey != "" {
				d.Checklist[i].StorageKey = finalStorageKey
				d.Checklist[i].FileName = filename
				d.Checklist[i].ContentType = contentType
				d.Checklist[i].FileSize = size
				d.Checklist[i].UploadedBy = uploadedBy
				
				// Set FileURL dynamically (it might be empty on private S3)
			// We'll expose it directly via gateway
			d.Checklist[i].FileURL = fmt.Sprintf("/api/v1/deals/%s/checklist/%s/download", d.ID, itemID)
		} else if fileURL != "" {
				d.Checklist[i].FileURL = fileURL
			}
			
			found = true
			break
		}
	}
	if !found {
		return nil, errors.New("checklist item not found")
	}

	d.AddHistory(d.Status, accountID, "Checklist item uploaded via client portal")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	return d, nil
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

func (s *DealService) AcceptMyDealProposal(ctx context.Context, accountID, email, dealID, proposalID string) (*deal.Deal, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	d, err := s.repo.GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	found := false
	for i := range d.Proposals {
		if d.Proposals[i].ID == proposalID {
			d.Proposals[i].Status = deal.ProposalStatusAccepted
			found = true
			break
		}
	}

	if !found {
		return nil, errors.New("proposal not found")
	}

	d.AddHistory(d.Status, email, "Proposal accepted by client")
	
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	return d, nil
}

func (s *DealService) RejectMyDealProposal(ctx context.Context, accountID, email, dealID, proposalID, reason string) (*deal.Deal, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	d, err := s.repo.GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	found := false
	for i := range d.Proposals {
		if d.Proposals[i].ID == proposalID {
			d.Proposals[i].Status = deal.ProposalStatusRejected
			if reason != "" {
				d.Proposals[i].Notes = reason
			}
			found = true
			break
		}
	}

	if !found {
		return nil, errors.New("proposal not found")
	}

	d.AddHistory(d.Status, email, "Proposal rejected by client")
	
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	return d, nil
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
	s.populateChecklistURLs(ctx, d)
	return d.Checklist, nil
}

// GetChecklistItemDownloadURL returns a presigned URL or public URL for a checklist item.
func (s *DealService) GetChecklistItemDownloadURL(ctx context.Context, tenantID, dealID, itemID string) (string, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return "", err
	}

	var item *deal.ChecklistItem
	for i := range d.Checklist {
		if d.Checklist[i].ID == itemID {
			item = &d.Checklist[i]
			break
		}
	}
	if item == nil {
		return "", errors.New("checklist item not found")
	}

	if item.StorageKey == "" && item.FileURL != "" {
		// Fallback for older items that only have FileURL
		return item.FileURL, nil
	}

	if item.StorageKey == "" {
		return "", errors.New("no file uploaded for this item")
	}

	if s.storage == nil {
		return "", errors.New("storage service not configured")
	}

	return s.storage.GetPresignedURL(ctx, "toca-documents", item.StorageKey, 15*time.Minute)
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
	_ = current
	_ = next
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
