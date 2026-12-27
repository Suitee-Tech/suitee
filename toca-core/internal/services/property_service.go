package services

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math"
	"strings"
	"time"

	"github.com/oginoino/toca-core/internal/addressverification"
	"github.com/oginoino/toca-core/internal/domain/core/address"
	"github.com/oginoino/toca-core/internal/domain/core/property"
	repository "github.com/oginoino/toca-core/internal/repositories"
	"github.com/oginoino/toca/pkg/audit"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/validation"
)

// ErrExclusiveCaptureNotShareable is returned when a save attempts to mark a
// property with an EXCLUSIVE capture as shared in the partnership portfolio.
// The two states are mutually exclusive (see plan Phase 1).
var ErrExclusiveCaptureNotShareable = errors.New("property with exclusive capture cannot be shared in the partnership portfolio")
var ErrInvalidCapturingBroker = errors.New("invalid capturing broker for tenant")
var ErrInvalidOwnerLead = errors.New("invalid owner lead for tenant")

// AmenitiesValidationError marca lista de comodidades fora dos tetos. É erro
// de entrada (400), não de servidor, e a mensagem já vem pronta para o
// operador — o transporte não deve embrulhá-la com prefixo técnico.
type AmenitiesValidationError struct{ Message string }

func (e *AmenitiesValidationError) Error() string { return e.Message }

// GuaranteeValidationError marca modalidades/notas de garantia inválidas (400).
type GuaranteeValidationError struct{ Message string }

func (e *GuaranteeValidationError) Error() string { return e.Message }

var validPropertyGuaranteeTypes = map[string]struct{}{
	"CAUCAO":                {},
	"FIADOR":                {},
	"SEGURO_FIANCA":         {},
	"TITULO_CAPITALIZACAO":  {},
	"GARANTIA_DIGITAL":      {},
	"CARTA_FIANCA_BANCARIA": {},
	"CESSAO_FIDUCIARIA":     {},
	"SEM_GARANTIA":          {},
}

func normalizeAndValidateGuarantees(p *property.Property) error {
	if p == nil {
		return nil
	}
	p.GuaranteeNotes = strings.TrimSpace(p.GuaranteeNotes)
	if len([]rune(p.GuaranteeNotes)) > 500 {
		return &GuaranteeValidationError{Message: "Observações de garantia devem ter no máximo 500 caracteres"}
	}
	if len(p.AcceptedGuarantees) == 0 {
		p.AcceptedGuarantees = nil
		return nil
	}
	seen := make(map[string]struct{}, len(p.AcceptedGuarantees))
	out := make([]string, 0, len(p.AcceptedGuarantees))
	for _, raw := range p.AcceptedGuarantees {
		code := strings.ToUpper(strings.TrimSpace(raw))
		if code == "" {
			continue
		}
		if _, ok := validPropertyGuaranteeTypes[code]; !ok {
			return &GuaranteeValidationError{Message: fmt.Sprintf("Modalidade de garantia inválida: %s", raw)}
		}
		if _, dup := seen[code]; dup {
			continue
		}
		seen[code] = struct{}{}
		out = append(out, code)
	}
	if len(out) == 0 {
		p.AcceptedGuarantees = nil
		return nil
	}
	p.AcceptedGuarantees = out
	return nil
}

// validateSharingConsistency rejects a property that is both shared in the
// partnership portfolio AND has an exclusive capture. Called on create/update.
func validateSharingConsistency(p *property.Property) error {
	if p.PartnershipPortfolio && !p.CanSharePartnershipPortfolio() {
		return ErrExclusiveCaptureNotShareable
	}
	return nil
}

// validateAmenities normaliza a lista e recusa o que passa dos tetos
// compartilhados com o formulário (`pkg/validation/tags.go`). Sem teto, um
// cliente grava milhares de itens no JSONB do imóvel e encarece a leitura de
// todo mundo. A lista normalizada substitui a recebida (sem espaços sobrando,
// sem duplicata e sem caractere de controle).
func validateAmenities(p *property.Property) error {
	if p == nil || len(p.Amenities) == 0 {
		if p != nil {
			p.Amenities = nil
		}
		return nil
	}
	if err := validation.ValidateTags(p.Amenities, "Comodidades"); err != nil {
		return &AmenitiesValidationError{Message: err.Error()}
	}
	normalized := validation.NormalizeTags(p.Amenities)
	if len(normalized) == 0 {
		p.Amenities = nil // lista só com vazios não vira item fantasma
		return nil
	}
	p.Amenities = normalized
	return nil
}

type PropertyService interface {
	Create(ctx context.Context, p *property.Property) error
	GetByID(ctx context.Context, id string) (*property.Property, error)
	// GetByIDForTenant — leitura serviço-a-serviço com tenant explícito,
	// resolvido pela credencial interna (ex.: a DIMOB do financeiro precisa do
	// endereço/CEP do imóvel). Não confia no tenant do contexto.
	GetByIDForTenant(ctx context.Context, tenantID, id string) (*property.Property, error)
	GetAll(ctx context.Context, filter property.PropertyFilter) ([]*property.Property, int64, error)
	Update(ctx context.Context, p *property.Property) error
	// AppendImage persiste uma imagem sem perder uploads concorrentes.
	AppendImage(ctx context.Context, id string, image property.Image) (*property.Property, error)
	Delete(ctx context.Context, id string) error
	UpdateStatus(ctx context.Context, id string, status property.PropertyStatus) error

	// Cross-entity linking — single source of truth
	AddInterestedLead(ctx context.Context, propertyID, leadID, source string) error
	RemoveInterestedLead(ctx context.Context, propertyID, leadID string) error
	AddCapturingBroker(ctx context.Context, propertyID string, broker property.CapturingBrokerRef) error
	AddOwner(ctx context.Context, propertyID string, owner property.OwnerRef) error
	SetActiveDeal(ctx context.Context, propertyID, dealID string) error
	GetHistory(ctx context.Context, propertyID string) (*property.PropertyHistoryResponse, error)
	TransferOwnershipFromDeal(ctx context.Context, tenantID, propertyID string, newOwners []property.OwnerRef, dealID, contractID string, at time.Time) error

	// SetEventBus opts the service into emitting property.updated events
	// for downstream projections (toca-deal contract titles, toca-portal
	// listings, etc.). Nil bus = no-op, preserving the previous behaviour.
	SetEventBus(bus events.EventBus)

	// SetAddressProcessor wires normalization and provider verification before
	// Create/Update persistence. Nil falls back to deterministic normalization.
	SetAddressProcessor(processor AddressProcessor)

	// SetHistoryRepo wires persistence for property price and owner histories.
	SetHistoryRepo(historyRepo repository.PropertyHistoryRepository)
}

// AddressProcessor keeps PropertyService independent from a concrete postal
// provider. addressverification.Processor is the production implementation.
type AddressProcessor interface {
	Process(ctx context.Context, value *address.Address) error
}

type propertyService struct {
	repo             repository.PropertyRepository
	crossRepo        repository.CrossTenantRepository
	historyRepo      repository.PropertyHistoryRepository
	eventBus         events.EventBus
	addressProcessor AddressProcessor
}

func NewPropertyService(repo repository.PropertyRepository) PropertyService {
	return &propertyService{
		repo: repo,
	}
}

// NewPropertyServiceWithCrossRepo wires an additional repo that lets the
// service validate broker/lead IDs against `crm.*` schemas. When the cross
// repo is nil (e.g. in unit tests), the validation is silently skipped — same
// pattern as toca-deal's DealService for nil repos.
func NewPropertyServiceWithCrossRepo(repo repository.PropertyRepository, crossRepo repository.CrossTenantRepository) PropertyService {
	return &propertyService{
		repo:      repo,
		crossRepo: crossRepo,
	}
}

// SetEventBus wires the event bus used to emit property.updated after a
// successful Update. Optional — when nil, the publish call is skipped and
// updates work as before. Kept as a setter (rather than another constructor
// variant) so existing call sites continue to compile.
func (s *propertyService) SetEventBus(bus events.EventBus) {
	s.eventBus = bus
}

func (s *propertyService) SetAddressProcessor(processor AddressProcessor) {
	s.addressProcessor = processor
}

func (s *propertyService) SetHistoryRepo(historyRepo repository.PropertyHistoryRepository) {
	s.historyRepo = historyRepo
}

func (s *propertyService) processAddress(ctx context.Context, value *address.Address) error {
	if s.addressProcessor != nil {
		return s.addressProcessor.Process(ctx, value)
	}
	// Constructor compatibility for tests/secondary entrypoints: even without
	// provider wiring, incoming values are never persisted unnormalized or with
	// a client-forged verification flag.
	if err := addressverification.Normalize(value); err != nil {
		return err
	}
	value.IsVerified = false
	if err := value.Validate(); err != nil {
		return fmt.Errorf("%w: %v", addressverification.ErrInvalidAddress, err)
	}
	return nil
}

// validateBrokerInTenant returns nil when `crossRepo` says the broker exists
// in the given tenant, an error otherwise. Skips when crossRepo is nil.
func (s *propertyService) validateBrokerInTenant(ctx context.Context, tenantID, brokerID string) error {
	if s.crossRepo == nil || brokerID == "" {
		return nil
	}
	ok, err := s.crossRepo.BrokerExists(ctx, tenantID, brokerID)
	if err != nil {
		return fmt.Errorf("validating capturing broker: %w", err)
	}
	if !ok {
		return fmt.Errorf("%w: broker %s not found", ErrInvalidCapturingBroker, brokerID)
	}
	return nil
}

// validateLeadInTenant — same idea as above but for owner-lead ids.
func (s *propertyService) validateLeadInTenant(ctx context.Context, tenantID, leadID string) error {
	if s.crossRepo == nil || leadID == "" {
		return nil
	}
	ok, err := s.crossRepo.LeadExists(ctx, tenantID, leadID)
	if err != nil {
		return fmt.Errorf("validating owner lead: %w", err)
	}
	if !ok {
		return fmt.Errorf("%w: lead %s not found", ErrInvalidOwnerLead, leadID)
	}
	return nil
}

func (s *propertyService) Create(ctx context.Context, p *property.Property) error {
	tenantID, err := appCtx.GetTenantID(ctx)
	if err != nil {
		// Fallback to AccountID if TenantID is not present (e.g. single user mode)
		tenantID, err = appCtx.GetAccountID(ctx)
		if err != nil {
			return fmt.Errorf("tenant identification failed: %w", err)
		}
	}
	p.TenantID = tenantID
	if err := s.processAddress(ctx, &p.Address); err != nil {
		return fmt.Errorf("processing property address: %w", err)
	}

	// An exclusive capture is never shareable in the partnership portfolio —
	// reject the inconsistent payload with a clear error.
	if err := validateSharingConsistency(p); err != nil {
		return err
	}
	if err := validateAmenities(p); err != nil {
		return err
	}
	if err := normalizeAndValidateGuarantees(p); err != nil {
		return err
	}
	normalizeListingPurpose(p)

	// Phase 1 captação gate: when the create payload already includes
	// capturing_brokers/owners, every referenced ID must belong to the same
	// tenant. Without this, a tenant could attach a foreign broker/lead by
	// forging an id at creation time.
	for _, cb := range p.CapturingBrokers {
		if err := s.validateBrokerInTenant(ctx, tenantID, cb.ID); err != nil {
			return err
		}
	}
	for _, ow := range p.Owners {
		if err := s.validateLeadInTenant(ctx, tenantID, ow.ID); err != nil {
			return err
		}
	}

	now := time.Now().UTC()
	normalizeInitialPricingAndOwners(p, now)

	if err := s.repo.Create(ctx, p); err != nil {
		return err
	}

	source := "create"
	if p.Status == property.PropertyStatusProspecting {
		source = "captacao"
	}
	s.recordCreateHistoryAndAudit(ctx, p, source, now)
	// Garante projeção imediata de imóveis recém-criados (ex.: já cadastrados como Anunciado) no site e portal.
	s.emitPropertyUpdated(ctx, p)
	return nil
}

func (s *propertyService) GetByID(ctx context.Context, id string) (*property.Property, error) {
	tenantID, _ := appCtx.GetTenantID(ctx)
	if tenantID == "" {
		tenantID, _ = appCtx.GetAccountID(ctx)
	}
	return s.repo.GetByID(ctx, id, tenantID)
}

func (s *propertyService) GetByIDForTenant(ctx context.Context, tenantID, id string) (*property.Property, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id required")
	}
	return s.repo.GetByID(appCtx.WithTenantID(ctx, tenantID), id, tenantID)
}

func (s *propertyService) GetAll(ctx context.Context, filter property.PropertyFilter) ([]*property.Property, int64, error) {
	tenantID, _ := appCtx.GetTenantID(ctx)
	if tenantID == "" {
		tenantID, _ = appCtx.GetAccountID(ctx)
	}
	filter.TenantID = tenantID
	return s.repo.GetAll(ctx, filter)
}

func (s *propertyService) Update(ctx context.Context, p *property.Property) error {
	tenantID, err := appCtx.GetTenantID(ctx)
	if err != nil {
		tenantID, err = appCtx.GetAccountID(ctx)
		if err != nil {
			return fmt.Errorf("tenant identification failed: %w", err)
		}
	}

	// Ensure we are updating a property that belongs to this tenant
	// Also ensure p.TenantID matches context to prevent moving property to another tenant
	p.TenantID = tenantID
	if err := s.processAddress(ctx, &p.Address); err != nil {
		return fmt.Errorf("processing property address: %w", err)
	}

	// An exclusive capture is never shareable in the partnership portfolio.
	if err := validateSharingConsistency(p); err != nil {
		return err
	}
	if err := validateAmenities(p); err != nil {
		return err
	}
	if err := normalizeAndValidateGuarantees(p); err != nil {
		return err
	}
	normalizeListingPurpose(p)

	for _, cb := range p.CapturingBrokers {
		if err := s.validateBrokerInTenant(ctx, tenantID, cb.ID); err != nil {
			return err
		}
	}
	for _, ow := range p.Owners {
		if err := s.validateLeadInTenant(ctx, tenantID, ow.ID); err != nil {
			return err
		}
	}
	if strings.TrimSpace(p.Owner.ID) != "" {
		if err := s.validateLeadInTenant(ctx, tenantID, p.Owner.ID); err != nil {
			return err
		}
	}

	prev, prevErr := s.repo.GetByID(ctx, p.ID, tenantID)
	if prevErr != nil {
		prev = nil
	}
	now := time.Now().UTC()
	preservePricingAndOwnerMetadata(p, prev, now)

	if err := s.repo.Update(ctx, p); err != nil {
		return err
	}

	s.recordUpdateHistoryAndAudit(ctx, prev, p, now)

	// Emit property.updated so downstream services that snapshot property
	// labels (toca-deal Contract.PropertyTitle, toca-portal listings,
	// toca-financial fiscal records) can refresh their projections. Failure
	// to enqueue is logged but does not block — the canonical state in
	// toca-core is already persisted and consumers can also reconcile via
	// scheduled jobs.
	s.emitPropertyUpdated(ctx, p)
	return nil
}

func (s *propertyService) GetHistory(ctx context.Context, propertyID string) (*property.PropertyHistoryResponse, error) {
	tenantID, _ := appCtx.GetTenantID(ctx)
	if tenantID == "" {
		tenantID, _ = appCtx.GetAccountID(ctx)
	}
	p, err := s.repo.GetByID(ctx, propertyID, tenantID)
	if err != nil || p == nil {
		if err != nil {
			return nil, err
		}
		return nil, errors.New("property not found")
	}

	resp := &property.PropertyHistoryResponse{
		PropertyID:   p.ID,
		PriceHistory: []*property.PriceHistoryEntry{},
		OwnerHistory: []*property.OwnerHistoryEntry{},
	}

	if s.historyRepo != nil {
		prices, priceErr := s.historyRepo.ListPriceHistory(ctx, tenantID, p.ID)
		if priceErr != nil {
			return nil, priceErr
		}
		if len(prices) > 0 {
			resp.PriceHistory = prices
		}
		owners, ownerErr := s.historyRepo.ListOwnerHistory(ctx, tenantID, p.ID)
		if ownerErr != nil {
			return nil, ownerErr
		}
		if len(owners) > 0 {
			resp.OwnerHistory = owners
		}
	}

	resp.PriceHistory = ensurePriceBaselineFallback(p, resp.PriceHistory)
	resp.OwnerHistory = ensureOwnerBaselineFallback(p, resp.OwnerHistory)
	return resp, nil
}

func (s *propertyService) TransferOwnershipFromDeal(
	ctx context.Context,
	tenantID, propertyID string,
	newOwners []property.OwnerRef,
	dealID, contractID string,
	at time.Time,
) error {
	if strings.TrimSpace(tenantID) == "" || strings.TrimSpace(propertyID) == "" || len(newOwners) == 0 {
		return nil
	}
	if at.IsZero() {
		at = time.Now().UTC()
	}
	ctx = appCtx.WithTenantID(ctx, tenantID)
	existing, err := s.repo.GetByID(ctx, propertyID, tenantID)
	if err != nil || existing == nil {
		return err
	}

	updated := clonePropertyShallow(existing)
	nextOwners := make([]property.OwnerRef, 0, len(newOwners))
	for _, ow := range newOwners {
		if strings.TrimSpace(ow.ID) == "" {
			continue
		}
		if ow.Type == "" {
			ow.Type = "person"
		}
		if ow.Since.IsZero() || ow.Since.Year() < 1900 {
			ow.Since = at
		}
		nextOwners = append(nextOwners, ow)
	}
	if len(nextOwners) == 0 {
		return nil
	}
	prevOwners := effectivePropertyOwners(existing)
	if ownersEqual(prevOwners, nextOwners) {
		return nil
	}

	updated.Owners = nextOwners
	updated.Owner = nextOwners[0]

	if err := s.repo.Update(ctx, updated); err != nil {
		return err
	}

	if s.historyRepo != nil {
		if syncErr := s.historyRepo.SyncOwners(ctx, tenantID, propertyID, nextOwners, "purchase", "sold", dealID, contractID, at); syncErr != nil {
			log.Printf("WARN: failed to sync sale ownership history for property=%s: %v", propertyID, syncErr)
		}
	}

	audit.Record(ctx, audit.Entry{
		Action:     "property.ownership_transferred",
		EntityType: "Property",
		EntityID:   propertyID,
		Before:     map[string]any{"owners": prevOwners},
		After:      map[string]any{"owners": nextOwners, "deal_id": dealID, "contract_id": contractID},
	})
	s.emitPropertyUpdated(ctx, updated)
	return nil
}

func (s *propertyService) emitPropertyUpdated(ctx context.Context, p *property.Property) {
	if s.eventBus == nil || p == nil {
		return
	}
	evt := contracts.PropertyUpdatedEvent{
		Data: contracts.PropertyUpdatedEventPayload{
			PropertyID:    p.ID,
			TenantID:      p.TenantID,
			PropertyTitle: propertyTitle(p),
			Status:        string(p.Status),
			ListingType:   propertyListingType(p),
			AvailableFor:  propertyAvailableFor(p),
			Address:       propertyAddress(p),
			ExpectedValue: propertyExpectedValue(p),
			SalePrice:     propertySalePrice(p),
			RentPrice:     propertyRentPrice(p),
			UpdatedAt:     time.Now().UTC().Format(time.RFC3339),
		},
	}
	if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
		log.Printf("WARN: failed to enqueue property.updated event for property=%s: %v", p.ID, err)
	}
}

// propertyTitle / propertyListingType / propertyAddress / propertyExpectedValue
// are deliberate thin getters so the Update handler doesn't need to know the
// internal property struct layout. They fall back to empty values when the
// underlying field is missing — downstream consumers must treat each field as
// optional.
func propertyTitle(p *property.Property) string {
	if p == nil {
		return ""
	}
	return p.Title
}

func propertyListingType(p *property.Property) string {
	if p == nil {
		return ""
	}
	return string(p.ListingType)
}

func propertyAddress(p *property.Property) string {
	if p == nil {
		return ""
	}
	if p.Address.FormattedAddress != "" {
		return p.Address.FormattedAddress
	}
	// Cheap fallback if the formatted_address column was never populated.
	parts := make([]string, 0, 5)
	if p.Address.Street != "" {
		parts = append(parts, p.Address.Street)
	}
	if p.Address.Number != "" {
		parts = append(parts, p.Address.Number)
	}
	if p.Address.Neighborhood != "" {
		parts = append(parts, p.Address.Neighborhood)
	}
	if p.Address.City != "" {
		parts = append(parts, p.Address.City)
	}
	if p.Address.StateCode != "" {
		parts = append(parts, p.Address.StateCode)
	}
	out := ""
	for i, part := range parts {
		if i > 0 {
			out += ", "
		}
		out += part
	}
	return out
}

func hasAvailablePurpose(p *property.Property, target property.ListingType) bool {
	if p == nil {
		return false
	}
	for _, purpose := range p.AvailableFor {
		if purpose == target {
			return true
		}
	}
	return false
}

// normalizeListingPurpose ensures ListingType stays consistent with
// AvailableFor when only one commercial purpose (sale or rent) is active, and
// selects a valid primary ListingType when multiple purposes are enabled.
func normalizeListingPurpose(p *property.Property) {
	if p == nil || len(p.AvailableFor) == 0 {
		return
	}
	hasSale := hasAvailablePurpose(p, property.ListingTypeSale)
	hasRent := hasAvailablePurpose(p, property.ListingTypeRent)
	if hasRent && !hasSale {
		p.ListingType = property.ListingTypeRent
		return
	}
	if hasSale && !hasRent {
		p.ListingType = property.ListingTypeSale
		return
	}
	if hasSale && hasRent {
		if p.ListingType != property.ListingTypeSale && p.ListingType != property.ListingTypeRent {
			p.ListingType = property.ListingTypeSale
		}
	}
}

func propertyAvailableFor(p *property.Property) []string {
	if p == nil || len(p.AvailableFor) == 0 {
		return nil
	}
	out := make([]string, 0, len(p.AvailableFor))
	for _, purpose := range p.AvailableFor {
		out = append(out, string(purpose))
	}
	return out
}

func propertySalePrice(p *property.Property) float64 {
	if p == nil || p.Pricing.SalePrice == nil {
		return 0
	}
	return p.Pricing.SalePrice.CurrentAmount
}

func propertyRentPrice(p *property.Property) float64 {
	if p == nil || p.Pricing.RentPrice == nil {
		return 0
	}
	return p.Pricing.RentPrice.CurrentAmount
}

func propertyExpectedValue(p *property.Property) float64 {
	if p == nil {
		return 0
	}
	sale := propertySalePrice(p)
	rent := propertyRentPrice(p)
	if p.ListingType == property.ListingTypeRent {
		if rent > 0 {
			return rent
		}
		if hasAvailablePurpose(p, property.ListingTypeSale) && sale > 0 {
			return sale
		}
		return rent
	}
	if sale > 0 {
		return sale
	}
	if rent > 0 {
		return rent
	}
	return 0
}

func (s *propertyService) AppendImage(ctx context.Context, id string, image property.Image) (*property.Property, error) {
	tenantID, err := appCtx.GetTenantID(ctx)
	if err != nil {
		tenantID, err = appCtx.GetAccountID(ctx)
		if err != nil {
			return nil, fmt.Errorf("tenant identification failed: %w", err)
		}
	}
	p, err := s.repo.AppendImage(ctx, id, tenantID, image)
	if err != nil {
		return nil, err
	}
	s.emitPropertyUpdated(ctx, p)
	return p, nil
}

func (s *propertyService) Delete(ctx context.Context, id string) error {
	tenantID, _ := appCtx.GetTenantID(ctx)
	if tenantID == "" {
		tenantID, _ = appCtx.GetAccountID(ctx)
	}
	return s.repo.Delete(ctx, id, tenantID)
}

func (s *propertyService) UpdateStatus(ctx context.Context, id string, status property.PropertyStatus) error {
	p, err := s.GetByID(ctx, id)
	if err != nil {
		return err
	}

	if !isValidTransition(p.Status, status) {
		return fmt.Errorf("invalid status transition from %s to %s", p.Status, status)
	}

	next := clonePropertyShallow(p)
	next.Status = status
	return s.Update(ctx, next)
}

// AddInterestedLead adds a lead to the property's interested leads list (idempotent).
func (s *propertyService) AddInterestedLead(ctx context.Context, propertyID, leadID, source string) error {
	p, err := s.GetByID(ctx, propertyID)
	if err != nil {
		return err
	}
	// Check for duplicates
	for _, il := range p.InterestedLeads {
		if il.LeadID == leadID {
			return nil // already registered, idempotent
		}
	}
	next := clonePropertyShallow(p)
	next.InterestedLeads = append(append([]property.InterestedLeadRef(nil), p.InterestedLeads...), property.InterestedLeadRef{
		LeadID:       leadID,
		InterestedAt: time.Now(),
		Source:       source,
	})
	return s.Update(ctx, next)
}

// RemoveInterestedLead removes a lead from the property's interested leads list.
func (s *propertyService) RemoveInterestedLead(ctx context.Context, propertyID, leadID string) error {
	p, err := s.GetByID(ctx, propertyID)
	if err != nil {
		return err
	}
	next := clonePropertyShallow(p)
	filtered := make([]property.InterestedLeadRef, 0, len(p.InterestedLeads))
	for _, il := range p.InterestedLeads {
		if il.LeadID != leadID {
			filtered = append(filtered, il)
		}
	}
	next.InterestedLeads = filtered
	return s.Update(ctx, next)
}

// AddCapturingBroker adds a capturing broker to the property (idempotent by broker ID).
func (s *propertyService) AddCapturingBroker(ctx context.Context, propertyID string, broker property.CapturingBrokerRef) error {
	p, err := s.GetByID(ctx, propertyID)
	if err != nil {
		return err
	}
	// Validate the broker belongs to the same tenant as the property — the
	// property fetch above already verified the property is in this tenant
	// (s.GetByID is tenant-scoped).
	if err := s.validateBrokerInTenant(ctx, p.TenantID, broker.ID); err != nil {
		return err
	}
	for _, cb := range p.CapturingBrokers {
		if cb.ID == broker.ID {
			return nil // already registered, idempotent
		}
	}
	if broker.CapturedAt.IsZero() {
		broker.CapturedAt = time.Now()
	}
	next := clonePropertyShallow(p)
	next.CapturingBrokers = append(append([]property.CapturingBrokerRef(nil), p.CapturingBrokers...), broker)
	return s.Update(ctx, next)
}

// AddOwner adds an owner to the property's owners list (idempotent by owner ID).
func (s *propertyService) AddOwner(ctx context.Context, propertyID string, owner property.OwnerRef) error {
	p, err := s.GetByID(ctx, propertyID)
	if err != nil {
		return err
	}
	if err := s.validateLeadInTenant(ctx, p.TenantID, owner.ID); err != nil {
		return err
	}
	for _, o := range p.Owners {
		if o.ID == owner.ID {
			return nil // already registered, idempotent
		}
	}
	if owner.Since.IsZero() || owner.Since.Year() < 1900 {
		owner.Since = time.Now()
	}
	next := clonePropertyShallow(p)
	next.Owners = append(append([]property.OwnerRef(nil), p.Owners...), owner)
	if strings.TrimSpace(next.Owner.ID) == "" {
		next.Owner = owner
	}
	return s.Update(ctx, next)
}

// SetActiveDeal sets or clears the active deal reference on a property.
func (s *propertyService) SetActiveDeal(ctx context.Context, propertyID, dealID string) error {
	p, err := s.GetByID(ctx, propertyID)
	if err != nil {
		return err
	}
	next := clonePropertyShallow(p)
	next.ActiveDealID = dealID
	return s.Update(ctx, next)
}

func clonePropertyShallow(src *property.Property) *property.Property {
	if src == nil {
		return nil
	}
	cp := *src
	cp.Amenities = append([]string(nil), src.Amenities...)
	cp.Tags = append([]string(nil), src.Tags...)
	cp.AvailableFor = append([]property.ListingType(nil), src.AvailableFor...)
	cp.Owners = append([]property.OwnerRef(nil), src.Owners...)
	cp.CapturingBrokers = append([]property.CapturingBrokerRef(nil), src.CapturingBrokers...)
	cp.InterestedLeads = append([]property.InterestedLeadRef(nil), src.InterestedLeads...)
	if src.Pricing.SalePrice != nil {
		m := *src.Pricing.SalePrice
		cp.Pricing.SalePrice = &m
	}
	if src.Pricing.RentPrice != nil {
		m := *src.Pricing.RentPrice
		cp.Pricing.RentPrice = &m
	}
	if src.Pricing.CondominiumFee != nil {
		m := *src.Pricing.CondominiumFee
		cp.Pricing.CondominiumFee = &m
	}
	if src.Pricing.PropertyTax != nil {
		m := *src.Pricing.PropertyTax
		cp.Pricing.PropertyTax = &m
	}
	return &cp
}

func normalizeInitialPricingAndOwners(p *property.Property, now time.Time) {
	if p == nil {
		return
	}
	if p.Pricing.SalePrice != nil && p.Pricing.SalePrice.CurrentAmount > 0 && p.Pricing.SalePrice.OriginalAmount == 0 {
		p.Pricing.SalePrice.OriginalAmount = p.Pricing.SalePrice.CurrentAmount
	}
	if p.Pricing.RentPrice != nil && p.Pricing.RentPrice.CurrentAmount > 0 && p.Pricing.RentPrice.OriginalAmount == 0 {
		p.Pricing.RentPrice.OriginalAmount = p.Pricing.RentPrice.CurrentAmount
	}
	for i := range p.Owners {
		if p.Owners[i].Since.IsZero() || p.Owners[i].Since.Year() < 1900 {
			p.Owners[i].Since = now
		}
	}
	if len(p.Owners) == 0 && strings.TrimSpace(p.Owner.ID) != "" {
		if p.Owner.Since.IsZero() || p.Owner.Since.Year() < 1900 {
			p.Owner.Since = now
		}
		p.Owners = []property.OwnerRef{p.Owner}
	} else if len(p.Owners) > 0 && strings.TrimSpace(p.Owner.ID) == "" {
		p.Owner = p.Owners[0]
	}
}

func preservePricingAndOwnerMetadata(next, prev *property.Property, now time.Time) {
	if next == nil {
		return
	}
	if prev != nil {
		if next.Pricing.SalePrice != nil && next.Pricing.SalePrice.CurrentAmount > 0 {
			if prev.Pricing.SalePrice != nil && prev.Pricing.SalePrice.OriginalAmount > 0 {
				next.Pricing.SalePrice.OriginalAmount = prev.Pricing.SalePrice.OriginalAmount
			} else if prev.Pricing.SalePrice != nil && prev.Pricing.SalePrice.CurrentAmount > 0 {
				next.Pricing.SalePrice.OriginalAmount = prev.Pricing.SalePrice.CurrentAmount
			} else if next.Pricing.SalePrice.OriginalAmount == 0 {
				next.Pricing.SalePrice.OriginalAmount = next.Pricing.SalePrice.CurrentAmount
			}
		}
		if next.Pricing.RentPrice != nil && next.Pricing.RentPrice.CurrentAmount > 0 {
			if prev.Pricing.RentPrice != nil && prev.Pricing.RentPrice.OriginalAmount > 0 {
				next.Pricing.RentPrice.OriginalAmount = prev.Pricing.RentPrice.OriginalAmount
			} else if prev.Pricing.RentPrice != nil && prev.Pricing.RentPrice.CurrentAmount > 0 {
				next.Pricing.RentPrice.OriginalAmount = prev.Pricing.RentPrice.CurrentAmount
			} else if next.Pricing.RentPrice.OriginalAmount == 0 {
				next.Pricing.RentPrice.OriginalAmount = next.Pricing.RentPrice.CurrentAmount
			}
		}

		prevSinceByID := make(map[string]time.Time, len(prev.Owners)+1)
		for _, ow := range effectivePropertyOwners(prev) {
			if ow.ID != "" && !ow.Since.IsZero() && ow.Since.Year() >= 1900 {
				prevSinceByID[ow.ID] = ow.Since
			}
		}
		for i := range next.Owners {
			if next.Owners[i].Since.IsZero() || next.Owners[i].Since.Year() < 1900 {
				if since, ok := prevSinceByID[next.Owners[i].ID]; ok {
					next.Owners[i].Since = since
				} else {
					next.Owners[i].Since = now
				}
			}
		}
		if len(next.Owners) > 0 && strings.TrimSpace(next.Owner.ID) == "" {
			next.Owner = next.Owners[0]
		}
		if next.DisplayID == "" {
			next.DisplayID = prev.DisplayID
		}
		if next.ActiveDealID == "" {
			next.ActiveDealID = prev.ActiveDealID
		}
		if len(next.InterestedLeads) == 0 && len(prev.InterestedLeads) > 0 {
			next.InterestedLeads = append([]property.InterestedLeadRef(nil), prev.InterestedLeads...)
		}
		if next.IntermediationContractID == "" {
			next.IntermediationContractID = prev.IntermediationContractID
		}
		if next.Company.ID == "" {
			next.Company = prev.Company
		}
	} else {
		normalizeInitialPricingAndOwners(next, now)
	}
}

func moneyAmount(m *property.Money) (float64, string) {
	if m == nil {
		return 0, "BRL"
	}
	curr := strings.TrimSpace(m.Currency)
	if curr == "" {
		curr = "BRL"
	}
	return m.CurrentAmount, curr
}

func effectivePropertyOwners(p *property.Property) []property.OwnerRef {
	if p == nil {
		return nil
	}
	if len(p.Owners) > 0 {
		return p.Owners
	}
	if strings.TrimSpace(p.Owner.ID) != "" {
		return []property.OwnerRef{p.Owner}
	}
	return nil
}

func ownersEqual(a, b []property.OwnerRef) bool {
	if len(a) != len(b) {
		return false
	}
	byID := make(map[string]property.OwnerRef, len(a))
	for _, item := range a {
		byID[strings.TrimSpace(item.ID)] = item
	}
	for _, item := range b {
		prev, ok := byID[strings.TrimSpace(item.ID)]
		if !ok {
			return false
		}
		if prev.Percentage != item.Percentage || strings.TrimSpace(prev.Type) != strings.TrimSpace(item.Type) {
			return false
		}
	}
	return true
}

func roundTwoDecimals(v float64) float64 {
	return math.Round(v*100) / 100
}

func (s *propertyService) recordCreateHistoryAndAudit(ctx context.Context, p *property.Property, source string, now time.Time) {
	if p == nil {
		return
	}
	actorID, _ := appCtx.GetAccountID(ctx)
	if s.historyRepo != nil {
		if saleAmt, saleCurr := moneyAmount(p.Pricing.SalePrice); saleAmt > 0 {
			if err := s.historyRepo.RecordPriceChange(ctx, &property.PriceHistoryEntry{
				TenantID:   p.TenantID,
				PropertyID: p.ID,
				PriceKind:  property.PriceKindSale,
				NewAmount:  saleAmt,
				Currency:   saleCurr,
				Source:     source,
				ChangedBy:  actorID,
				RecordedAt: now,
			}); err != nil {
				log.Printf("WARN: failed to record initial sale price history for property=%s: %v", p.ID, err)
			}
		}
		if rentAmt, rentCurr := moneyAmount(p.Pricing.RentPrice); rentAmt > 0 {
			if err := s.historyRepo.RecordPriceChange(ctx, &property.PriceHistoryEntry{
				TenantID:   p.TenantID,
				PropertyID: p.ID,
				PriceKind:  property.PriceKindRent,
				NewAmount:  rentAmt,
				Currency:   rentCurr,
				Source:     source,
				ChangedBy:  actorID,
				RecordedAt: now,
			}); err != nil {
				log.Printf("WARN: failed to record initial rent price history for property=%s: %v", p.ID, err)
			}
		}
		if owners := effectivePropertyOwners(p); len(owners) > 0 {
			if err := s.historyRepo.SyncOwners(ctx, p.TenantID, p.ID, owners, source, "removed", "", "", now); err != nil {
				log.Printf("WARN: failed to record initial owner history for property=%s: %v", p.ID, err)
			}
		}
	}

	audit.Record(ctx, audit.Entry{
		Action:     "create",
		EntityType: "Property",
		EntityID:   p.ID,
		After: map[string]any{
			"title":      p.Title,
			"status":     p.Status,
			"sale_price": propertySalePrice(p),
			"rent_price": propertyRentPrice(p),
			"owners":     effectivePropertyOwners(p),
		},
		Metadata: map[string]any{"source": source},
	})
}

func (s *propertyService) recordUpdateHistoryAndAudit(ctx context.Context, prev, next *property.Property, now time.Time) {
	if prev == nil || next == nil {
		return
	}
	actorID, _ := appCtx.GetAccountID(ctx)

	recordPriceDiff := func(kind property.PriceKind, prevMoney, nextMoney *property.Money) bool {
		prevAmt, _ := moneyAmount(prevMoney)
		nextAmt, nextCurr := moneyAmount(nextMoney)
		if prevAmt == nextAmt || nextAmt <= 0 {
			return false
		}
		delta := roundTwoDecimals(nextAmt - prevAmt)
		var prevPtr *float64
		var pctPtr *float64
		if prevAmt > 0 {
			pCopy := prevAmt
			prevPtr = &pCopy
			pct := roundTwoDecimals((delta / prevAmt) * 100)
			pctPtr = &pct
		}
		if s.historyRepo != nil {
			if err := s.historyRepo.RecordPriceChange(ctx, &property.PriceHistoryEntry{
				TenantID:       next.TenantID,
				PropertyID:     next.ID,
				PriceKind:      kind,
				PreviousAmount: prevPtr,
				NewAmount:      nextAmt,
				DeltaAmount:    delta,
				DeltaPct:       pctPtr,
				Currency:       nextCurr,
				Source:         "update",
				ChangedBy:      actorID,
				RecordedAt:     now,
			}); err != nil {
				log.Printf("WARN: failed to record %s price history for property=%s: %v", kind, next.ID, err)
			}
		}
		return true
	}

	saleChanged := recordPriceDiff(property.PriceKindSale, prev.Pricing.SalePrice, next.Pricing.SalePrice)
	rentChanged := recordPriceDiff(property.PriceKindRent, prev.Pricing.RentPrice, next.Pricing.RentPrice)

	prevOwners := effectivePropertyOwners(prev)
	nextOwners := effectivePropertyOwners(next)
	ownersChanged := !ownersEqual(prevOwners, nextOwners)
	if ownersChanged && s.historyRepo != nil {
		if err := s.historyRepo.SyncOwners(ctx, next.TenantID, next.ID, nextOwners, "manual_update", "removed", "", "", now); err != nil {
			log.Printf("WARN: failed to sync owner history for property=%s: %v", next.ID, err)
		}
	}

	if saleChanged || rentChanged || ownersChanged || prev.Status != next.Status {
		audit.Record(ctx, audit.Entry{
			Action:     "update",
			EntityType: "Property",
			EntityID:   next.ID,
			Before: map[string]any{
				"status":     prev.Status,
				"sale_price": propertySalePrice(prev),
				"rent_price": propertyRentPrice(prev),
				"owners":     prevOwners,
			},
			After: map[string]any{
				"status":     next.Status,
				"sale_price": propertySalePrice(next),
				"rent_price": propertyRentPrice(next),
				"owners":     nextOwners,
			},
		})
	}
}

func ensurePriceBaselineFallback(p *property.Property, existing []*property.PriceHistoryEntry) []*property.PriceHistoryEntry {
	out := append([]*property.PriceHistoryEntry(nil), existing...)
	hasKind := map[property.PriceKind]bool{}
	for _, item := range out {
		hasKind[item.PriceKind] = true
	}
	addFallback := func(kind property.PriceKind, m *property.Money) {
		if hasKind[kind] || m == nil || m.CurrentAmount <= 0 {
			return
		}
		curr := m.Currency
		if curr == "" {
			curr = "BRL"
		}
		now := time.Now().UTC()
		if m.OriginalAmount > 0 && m.OriginalAmount != m.CurrentAmount {
			orig := m.OriginalAmount
			delta := roundTwoDecimals(m.CurrentAmount - orig)
			pct := roundTwoDecimals((delta / orig) * 100)
			out = append(out,
				&property.PriceHistoryEntry{
					ID:             p.ID + "-" + string(kind) + "-change",
					PropertyID:     p.ID,
					PriceKind:      kind,
					PreviousAmount: &orig,
					NewAmount:      m.CurrentAmount,
					DeltaAmount:    delta,
					DeltaPct:       &pct,
					Currency:       curr,
					Source:         "update",
					RecordedAt:     now,
				},
				&property.PriceHistoryEntry{
					ID:         p.ID + "-" + string(kind) + "-initial",
					PropertyID: p.ID,
					PriceKind:  kind,
					NewAmount:  orig,
					Currency:   curr,
					Source:     "initial",
					RecordedAt: now,
				},
			)
			return
		}
		out = append(out, &property.PriceHistoryEntry{
			ID:         p.ID + "-" + string(kind) + "-initial",
			PropertyID: p.ID,
			PriceKind:  kind,
			NewAmount:  m.CurrentAmount,
			Currency:   curr,
			Source:     "initial",
			RecordedAt: now,
		})
	}
	addFallback(property.PriceKindSale, p.Pricing.SalePrice)
	addFallback(property.PriceKindRent, p.Pricing.RentPrice)
	return out
}

func ensureOwnerBaselineFallback(p *property.Property, existing []*property.OwnerHistoryEntry) []*property.OwnerHistoryEntry {
	if len(existing) > 0 {
		return existing
	}
	owners := effectivePropertyOwners(p)
	out := make([]*property.OwnerHistoryEntry, 0, len(owners))
	for _, ow := range owners {
		if strings.TrimSpace(ow.ID) == "" {
			continue
		}
		startedAt := ow.Since
		if startedAt.IsZero() || startedAt.Year() < 1900 {
			startedAt = time.Now().UTC()
		}
		var pct *float64
		if ow.Percentage > 0 {
			v := ow.Percentage
			pct = &v
		}
		ownerType := ow.Type
		if ownerType == "" {
			ownerType = "person"
		}
		out = append(out, &property.OwnerHistoryEntry{
			ID:         p.ID + "-owner-" + ow.ID,
			TenantID:   p.TenantID,
			PropertyID: p.ID,
			LeadID:     ow.ID,
			OwnerType:  ownerType,
			Percentage: pct,
			StartedAt:  startedAt,
			IsCurrent:  true,
			Reason:     "initial",
			CreatedAt:  startedAt,
		})
	}
	return out
}

func isValidTransition(current, next property.PropertyStatus) bool {
	// If it's the same status, it's valid (idempotency)
	if current == next {
		return true
	}

	// Admin can force inactive from anywhere
	if next == property.PropertyStatusInactive {
		return true
	}

	switch current {
	case property.PropertyStatusProspecting:
		return next == property.PropertyStatusInPortfolio

	case property.PropertyStatusInPortfolio:
		return next == property.PropertyStatusPublished || next == property.PropertyStatusProspecting

	case property.PropertyStatusPublished:
		return next == property.PropertyStatusAttending || next == property.PropertyStatusInPortfolio

	case property.PropertyStatusAttending:
		return next == property.PropertyStatusNegotiating || next == property.PropertyStatusPublished

	case property.PropertyStatusNegotiating:
		return next == property.PropertyStatusProposal || next == property.PropertyStatusAttending

	case property.PropertyStatusProposal:
		return next == property.PropertyStatusAnalysis || next == property.PropertyStatusNegotiating

	case property.PropertyStatusAnalysis:
		return next == property.PropertyStatusContract || next == property.PropertyStatusProposal || next == property.PropertyStatusPublished // Rejected

	case property.PropertyStatusContract:
		return next == property.PropertyStatusRented || next == property.PropertyStatusSold || next == property.PropertyStatusAnalysis

	case property.PropertyStatusRented:
		return next == property.PropertyStatusAdministered

	case property.PropertyStatusAdministered:
		return next == property.PropertyStatusRescission

	case property.PropertyStatusRescission:
		return next == property.PropertyStatusAvailable

	case property.PropertyStatusAvailable:
		return next == property.PropertyStatusInPortfolio || next == property.PropertyStatusPublished

	case property.PropertyStatusSold:
		return false // End state

	case property.PropertyStatusInactive:
		return next == property.PropertyStatusInPortfolio // Reactivation

	default:
		return false
	}
}
