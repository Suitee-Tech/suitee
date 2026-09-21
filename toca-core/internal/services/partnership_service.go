package services

import (
	"context"
	"errors"
	"log"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca-core/internal/domain/core/partnership"
	"github.com/oginoino/toca-core/internal/domain/core/property"
	repository "github.com/oginoino/toca-core/internal/repositories"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
)

// ErrSharedPortfolioUnavailable is returned by SharedPortfolioForPartnership
// when the partnership exists but is not active or does not grant the
// shared_portfolio view permission.
var ErrSharedPortfolioUnavailable = errors.New("shared portfolio not available for this partnership")

type PartnershipService struct {
	repo         repository.PartnershipRepository
	propertyRepo repository.PropertyRepository
	eventBus     events.EventBus
}

func NewPartnershipService(repo repository.PartnershipRepository) *PartnershipService {
	return &PartnershipService{
		repo: repo,
	}
}

// SetPropertyRepository wires the property repository the shared-portfolio
// endpoint needs to list the counterpart company's properties. Optional —
// mirroring SetEventBus so existing call sites keep compiling; when nil,
// SharedPortfolioForPartnership returns an error instead of panicking.
func (s *PartnershipService) SetPropertyRepository(repo repository.PropertyRepository) {
	s.propertyRepo = repo
}

// SetEventBus wires the event bus used to publish partnership.invited /
// partnership.accepted events for downstream services (toca-comm notifies the
// involved companies). Optional — when nil, publish calls are skipped and the
// partnership lifecycle works as before. Kept as a setter (mirroring
// propertyService.SetEventBus) so existing call sites keep compiling.
func (s *PartnershipService) SetEventBus(bus events.EventBus) {
	s.eventBus = bus
}

func (s *PartnershipService) CreatePartnership(ctx context.Context, p *partnership.Partnership) error {
	if err := p.Validate(); err != nil {
		return err
	}
	// core.partnerships.id is a UUID PRIMARY KEY with no DB default, and the
	// request DTO does not carry an ID — generate one here, otherwise the
	// INSERT fails with "invalid input syntax for type uuid" and every
	// POST /partnerships returns 500.
	if p.ID == "" {
		p.ID = uuid.New().String()
	}
	p.Status = partnership.PartnershipStatusPending
	p.CreatedAt = time.Now()
	p.UpdatedAt = time.Now()

	// Add initial audit log
	p.AuditLogs = append(p.AuditLogs, partnership.AuditLog{
		Action:    "created",
		UserID:    p.RequesterID,
		Timestamp: time.Now(),
		Details:   "Partnership created",
	})

	if err := s.repo.Create(ctx, p); err != nil {
		return err
	}

	// Emit partnership.invited so toca-comm can notify the target company's
	// administrator. Failure to enqueue is logged but does not fail the
	// request — the partnership is already persisted and the target company
	// can still see the pending invite via the API.
	if s.eventBus != nil {
		evt := contracts.PartnershipInvitedEvent{
			Data: contracts.PartnershipInvitedEventPayload{
				PartnershipID: p.ID,
				RequesterID:   p.RequesterID,
				TargetID:      p.TargetID,
				Type:          string(p.Type),
				CreatedAt:     p.CreatedAt.UTC().Format(time.RFC3339),
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue partnership.invited event for partnership=%s: %v", p.ID, err)
		}
	}

	return nil
}

func (s *PartnershipService) GetPartnership(ctx context.Context, id string) (*partnership.Partnership, error) {
	return s.repo.GetByID(ctx, id)
}

func (s *PartnershipService) ListPartnerships(ctx context.Context, filter map[string]interface{}) ([]*partnership.Partnership, error) {
	return s.repo.List(ctx, filter)
}

// AcceptPartnership transitions a pending partnership to active. Only the
// TARGET company (the invited party) may accept. On success it publishes
// partnership.accepted so toca-comm notifies the requester company.
func (s *PartnershipService) AcceptPartnership(ctx context.Context, id, actorTenantID, userID string) (*partnership.Partnership, error) {
	p, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, errors.New("partnership not found")
	}
	if actorTenantID == "" || actorTenantID != p.TargetID {
		return nil, errors.New("access denied")
	}
	if p.Status != partnership.PartnershipStatusPending {
		return nil, errors.New("partnership is not pending")
	}

	now := time.Now()
	p.Status = partnership.PartnershipStatusActive
	p.UpdatedAt = now
	p.AuditLogs = append(p.AuditLogs, partnership.AuditLog{
		Action:    "accepted",
		UserID:    userID,
		Timestamp: now,
		Details:   "Partnership invitation accepted",
	})

	if err := s.repo.Update(ctx, actorTenantID, p); err != nil {
		return nil, err
	}

	// Notify the requester company that the invite was accepted. Best-effort:
	// a publish failure is logged but does not fail the accept.
	if s.eventBus != nil {
		evt := contracts.PartnershipAcceptedEvent{
			Data: contracts.PartnershipAcceptedEventPayload{
				PartnershipID: p.ID,
				RequesterID:   p.RequesterID,
				TargetID:      p.TargetID,
				Type:          string(p.Type),
				AcceptedAt:    now.UTC().Format(time.RFC3339),
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue partnership.accepted event for partnership=%s: %v", p.ID, err)
		}
	}

	return p, nil
}

// RejectPartnership transitions a pending partnership to inactive. Only the
// TARGET company (the invited party) may reject. No event is published on
// reject.
func (s *PartnershipService) RejectPartnership(ctx context.Context, id, actorTenantID, userID string) (*partnership.Partnership, error) {
	p, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, errors.New("partnership not found")
	}
	if actorTenantID == "" || actorTenantID != p.TargetID {
		return nil, errors.New("access denied")
	}
	if p.Status != partnership.PartnershipStatusPending {
		return nil, errors.New("partnership is not pending")
	}

	now := time.Now()
	p.Status = partnership.PartnershipStatusInactive
	p.UpdatedAt = now
	p.AuditLogs = append(p.AuditLogs, partnership.AuditLog{
		Action:    "rejected",
		UserID:    userID,
		Timestamp: now,
		Details:   "Partnership invitation rejected",
	})

	if err := s.repo.Update(ctx, actorTenantID, p); err != nil {
		return nil, err
	}

	return p, nil
}

func (s *PartnershipService) UpdateFinancialConfig(ctx context.Context, id string, config partnership.FinancialConfig, userID, actorTenantID string) error {
	p, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	if p == nil {
		return errors.New("partnership not found")
	}
	if actorTenantID == "" || (p.RequesterID != actorTenantID && p.TargetID != actorTenantID) {
		return errors.New("access denied")
	}

	p.FinancialConfig = config
	p.UpdatedAt = time.Now()

	log := partnership.AuditLog{
		Action:    "updated_financial_config",
		UserID:    userID,
		Timestamp: time.Now(),
		Details:   "Financial configuration updated",
	}
	if err := s.repo.AddAuditLog(ctx, actorTenantID, id, log); err != nil {
		return err
	}

	return s.repo.Update(ctx, actorTenantID, p)
}

// UpdateSharingConfig replaces the partnership's shared-portfolio rules.
// Either participant company may update it.
func (s *PartnershipService) UpdateSharingConfig(ctx context.Context, id string, config partnership.SharingConfig, userID, actorTenantID string) error {
	p, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	if p == nil {
		return errors.New("partnership not found")
	}
	if actorTenantID == "" || !p.IsParticipant(actorTenantID) {
		return errors.New("access denied")
	}

	p.SharingConfig = config
	p.UpdatedAt = time.Now()

	logEntry := partnership.AuditLog{
		Action:    "updated_sharing_config",
		UserID:    userID,
		Timestamp: time.Now(),
		Details:   "Sharing configuration updated",
	}
	if err := s.repo.AddAuditLog(ctx, actorTenantID, id, logEntry); err != nil {
		return err
	}

	return s.repo.Update(ctx, actorTenantID, p)
}

func (s *PartnershipService) UpdatePermissions(ctx context.Context, id string, permissions []partnership.Permission, userID, actorTenantID string) error {
	p, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	if p == nil {
		return errors.New("partnership not found")
	}
	if actorTenantID == "" || (p.RequesterID != actorTenantID && p.TargetID != actorTenantID) {
		return errors.New("access denied")
	}

	p.Permissions = permissions
	p.UpdatedAt = time.Now()

	log := partnership.AuditLog{
		Action:    "updated_permissions",
		UserID:    userID,
		Timestamp: time.Now(),
		Details:   "Permissions updated",
	}
	if err := s.repo.AddAuditLog(ctx, actorTenantID, id, log); err != nil {
		return err
	}

	return s.repo.Update(ctx, actorTenantID, p)
}

// SharedPortfolioForPartnership returns the COUNTERPART company's shared
// properties for a partnership the caller belongs to, with each property
// privacy-projected for partner consumption.
//
// The method enforces, in order:
//  1. the partnership exists (else "partnership not found");
//  2. the caller is a participant (else "access denied" → 403);
//  3. the partnership is active (else ErrSharedPortfolioUnavailable);
//  4. the partnership grants shared_portfolio view (else ErrSharedPortfolioUnavailable).
//
// Only after all checks pass does it cross tenant isolation to list the
// counterpart's properties. A shared-portfolio access audit log is appended
// to the partnership (best-effort — a logging failure does not fail the read).
func (s *PartnershipService) SharedPortfolioForPartnership(ctx context.Context, partnershipID, callerTenantID string) ([]*property.Property, error) {
	p, err := s.repo.GetByID(ctx, partnershipID)
	if err != nil {
		return nil, errors.New("partnership not found")
	}
	if p == nil {
		return nil, errors.New("partnership not found")
	}

	if !p.IsParticipant(callerTenantID) {
		return nil, errors.New("access denied")
	}

	if p.Status != partnership.PartnershipStatusActive {
		return nil, ErrSharedPortfolioUnavailable
	}

	if !p.HasPermission(partnership.PermissionScopeSharedPortfolio, partnership.AccessLevelView) {
		return nil, ErrSharedPortfolioUnavailable
	}

	if s.propertyRepo == nil {
		return nil, errors.New("property repository not configured")
	}

	ownerTenantID := p.Counterpart(callerTenantID)
	if ownerTenantID == "" {
		// Defensive: IsParticipant already guarantees this, but guard so a
		// bug never leaks an empty-tenant cross-schema query.
		return nil, errors.New("access denied")
	}

	// The owner company's SharingConfig narrows what it exposes — its
	// autonomy over the shared portfolio (property types and regions).
	props, err := s.propertyRepo.ListSharedForPartner(
		ctx,
		ownerTenantID,
		p.SharingConfig.SharedPropertyTypes,
		p.SharingConfig.SharedRegions,
	)
	if err != nil {
		return nil, err
	}

	projected := make([]*property.Property, 0, len(props))
	for _, prop := range props {
		projected = append(projected, property.ProjectForPartner(prop, p.SharingConfig.ShareOwnerContact))
	}

	// Audit the cross-tenant access. Best-effort — the read already
	// succeeded and the partnership state is canonical.
	auditLog := partnership.AuditLog{
		Action:    "shared_portfolio_accessed",
		UserID:    callerTenantID,
		Timestamp: time.Now(),
		Details:   "Shared portfolio of partner company accessed",
	}
	if err := s.repo.AddAuditLog(ctx, callerTenantID, partnershipID, auditLog); err != nil {
		log.Printf("WARN: failed to append shared_portfolio_accessed audit log for partnership=%s: %v", partnershipID, err)
	}

	return projected, nil
}

// SharedProperty wraps a privacy-projected property exposed through the
// shared portfolio with the partnership it came from. SourceCompanyID is the
// counterpart (owner) tenant; SourceCompanyName is best-effort — toca-core has
// no cross-company name lookup, so it is left empty (the frontend resolves the
// label from the company directory it already loads).
type SharedProperty struct {
	Property          *property.Property `json:"property"`
	PartnershipID     string             `json:"partnership_id"`
	SourceCompanyID   string             `json:"source_company_id"`
	SourceCompanyName string             `json:"source_company_name,omitempty"`
}

// AllSharedPropertiesForCompany aggregates the shared portfolio across EVERY
// active partnership the caller participates in. For each active partnership
// that grants shared_portfolio view, it lists the counterpart company's
// shared properties (narrowed by that partnership's SharingConfig) and
// projects each for partner consumption. Every cross-tenant access is audited
// on the originating partnership (best-effort).
//
// Unlike SharedPortfolioForPartnership this never fails the whole request for
// a single inactive/unpermitted partnership — it simply skips it. A repository
// error on one partnership's listing aborts the call (the caller gets a 500).
func (s *PartnershipService) AllSharedPropertiesForCompany(ctx context.Context, callerTenantID string) ([]SharedProperty, error) {
	if callerTenantID == "" {
		return nil, errors.New("access denied")
	}
	if s.propertyRepo == nil {
		return nil, errors.New("property repository not configured")
	}

	// Every partnership the caller belongs to, in either direction.
	asRequester, err := s.repo.List(ctx, map[string]interface{}{
		"requester_id": callerTenantID,
		"status":       partnership.PartnershipStatusActive,
	})
	if err != nil {
		return nil, err
	}
	asTarget, err := s.repo.List(ctx, map[string]interface{}{
		"target_id": callerTenantID,
		"status":    partnership.PartnershipStatusActive,
	})
	if err != nil {
		return nil, err
	}

	seen := make(map[string]struct{})
	out := make([]SharedProperty, 0)

	collect := func(partnerships []*partnership.Partnership) error {
		for _, p := range partnerships {
			if p == nil {
				continue
			}
			if _, dup := seen[p.ID]; dup {
				continue
			}
			seen[p.ID] = struct{}{}

			if p.Status != partnership.PartnershipStatusActive {
				continue
			}
			if !p.IsParticipant(callerTenantID) {
				continue
			}
			if !p.HasPermission(partnership.PermissionScopeSharedPortfolio, partnership.AccessLevelView) {
				continue
			}
			ownerTenantID := p.Counterpart(callerTenantID)
			if ownerTenantID == "" {
				continue
			}

			props, err := s.propertyRepo.ListSharedForPartner(
				ctx,
				ownerTenantID,
				p.SharingConfig.SharedPropertyTypes,
				p.SharingConfig.SharedRegions,
			)
			if err != nil {
				return err
			}
			for _, prop := range props {
				out = append(out, SharedProperty{
					Property:        property.ProjectForPartner(prop, p.SharingConfig.ShareOwnerContact),
					PartnershipID:   p.ID,
					SourceCompanyID: ownerTenantID,
					// SourceCompanyName intentionally empty — see type doc.
				})
			}

			// Audit the cross-tenant access. Best-effort.
			auditLog := partnership.AuditLog{
				Action:    "shared_portfolio_accessed",
				UserID:    callerTenantID,
				Timestamp: time.Now(),
				Details:   "Shared portfolio of partner company accessed (aggregate)",
			}
			if err := s.repo.AddAuditLog(ctx, callerTenantID, p.ID, auditLog); err != nil {
				log.Printf("WARN: failed to append shared_portfolio_accessed audit log for partnership=%s: %v", p.ID, err)
			}
		}
		return nil
	}

	if err := collect(asRequester); err != nil {
		return nil, err
	}
	if err := collect(asTarget); err != nil {
		return nil, err
	}

	return out, nil
}

// CheckPermission verifies if a partnership allows a specific action
func (s *PartnershipService) CheckPermission(ctx context.Context, requesterID, targetID string, scope partnership.PermissionScope, access partnership.AccessLevel) (bool, error) {
	// Find active partnership
	partnerships, err := s.repo.List(ctx, map[string]interface{}{
		"requester_id": requesterID,
		"target_id":    targetID,
		"status":       partnership.PartnershipStatusActive,
	})
	if err != nil {
		return false, err
	}

	if len(partnerships) == 0 {
		return false, nil
	}

	// Check if any partnership grants the permission
	for _, p := range partnerships {
		for _, perm := range p.Permissions {
			if perm.Scope == scope && perm.AccessLevel == access {
				return true, nil
			}
		}
	}

	return false, nil
}
