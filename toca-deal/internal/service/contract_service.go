package service

import (
	"context"
	"errors"
	"log"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	pkgevents "github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

// ErrContractLockedForSignature is returned by UpdateContract when the contract
// has been sent for external signature. The operator must cancel the envelope
// via the signature service before edits are allowed again.
var ErrContractLockedForSignature = errors.New("contract is locked for signature")

type ContractService struct {
	contractRepo contract.Repository
	dealRepo     deal.Repository
	eventBus     events.EventBus
	db           *database.PostgresDB
	signature    SignatureEnvelopeCreator
}

type SignatureEnvelopeCreator interface {
	CreateForContract(ctx context.Context, tenantID, contractID string, req clients.CreateSignatureEnvelopeRequest) (*clients.SignatureEnvelopeDTO, error)
}

func NewContractService(contractRepo contract.Repository, dealRepo deal.Repository, eventBus events.EventBus, db *database.PostgresDB, signature ...SignatureEnvelopeCreator) *ContractService {
	var signatureClient SignatureEnvelopeCreator
	if len(signature) > 0 {
		signatureClient = signature[0]
	}
	return &ContractService{
		contractRepo: contractRepo,
		dealRepo:     dealRepo,
		eventBus:     eventBus,
		db:           db,
		signature:    signatureClient,
	}
}

func (s *ContractService) CreateContract(ctx context.Context, tenantID string, req *contract.CreateContractRequest) (*contract.Contract, error) {
	// 1. Verify Deal exists
	d, err := s.dealRepo.GetByID(ctx, tenantID, req.DealID)
	if err != nil {
		return nil, err
	}
	if d == nil {
		return nil, errors.New("deal not found")
	}

	// 1.5 Validate signatories
	if err := contract.ValidateSignatories(req.Type, req.Signatories); err != nil {
		return nil, err
	}

	// 2. Create Contract
	c, err := contract.New(
		req.DealID,
		req.Content,
		req.Signatories,
		req.StartDate,
		req.EndDate,
		tenantID,
		req.Type,
	)
	if err != nil {
		return nil, err
	}

	if err := s.contractRepo.Create(ctx, c); err != nil {
		return nil, err
	}

	return c, nil
}

func (s *ContractService) GetContract(ctx context.Context, tenantID, id string) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}
	return c, nil
}

func (s *ContractService) SignContract(ctx context.Context, tenantID, contractID, signatoryID, signature string) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}

	// Find Signatory
	found := false
	allSigned := true
	now := time.Now()

	for i, sig := range c.Signatories {
		if sig.ID == signatoryID {
			c.Signatories[i].Signature = signature
			c.Signatories[i].SignedAt = &now
			found = true
		}
		if c.Signatories[i].SignedAt == nil {
			allSigned = false
		}
	}

	if !found {
		return nil, errors.New("signatory not found in contract")
	}

	// Update Status if all signed
	if allSigned {
		c.Status = contract.StatusSigned
	} else {
		c.Status = contract.StatusPending
	}

	// Dummy Postgres transaction fallback
	if err := s.contractRepo.Update(ctx, c); err != nil {
		return nil, err
	}

	if allSigned {
		d, _ := s.dealRepo.GetByID(ctx, tenantID, c.DealID)

		var event contract.ContractSignedEvent
		event.Data.ContractID = c.ID
		event.Data.DealID = c.DealID
		event.Data.TenantID = c.TenantID
		event.Data.SignedAt = now.Format(time.RFC3339)
		event.Data.StartDate = c.StartDate.Format(time.RFC3339)
		if c.EndDate != nil {
			event.Data.EndDate = c.EndDate.Format(time.RFC3339)
		}

		if d != nil {
			event.Data.Type = string(d.Type)
			event.Data.Value = d.Value
			event.Data.CommissionPct = d.Commission
			event.Data.CustomerID = d.CustomerID
			event.Data.OwnerID = d.OwnerID
			event.Data.PropertyID = d.PropertyID

			var bps []contract.BrokerParticipationPayload
			for _, bp := range d.BrokerParticipations {
				bps = append(bps, contract.BrokerParticipationPayload{
					BrokerID:   bp.BrokerID,
					Role:       string(bp.Role),
					Percentage: bp.Percentage,
				})
			}
			event.Data.BrokerParticipations = bps

			var parties []contract.PartyPayload
			for _, p := range d.Parties {
				parties = append(parties, contract.PartyPayload{
					PartyID:   p.ID,
					LeadID:    p.LeadID,
					AccountID: p.AccountID,
					Email:     p.Email,
					Role:      string(p.Role),
					IsPrimary: p.IsPrimary,
					SharePct:  p.SharePct,
				})
			}
			event.Data.Parties = parties
		}

		_ = s.eventBus.Publish(ctx, event)
	}

	return c, nil
}

func (s *ContractService) ListContractsByDeal(ctx context.Context, tenantID, dealID string) ([]*contract.Contract, error) {
	return s.contractRepo.GetByDealID(ctx, tenantID, dealID)
}

func (s *ContractService) ListContracts(ctx context.Context, tenantID string, status *contract.Status) ([]*contract.Contract, error) {
	return s.contractRepo.List(ctx, tenantID, status)
}

func (s *ContractService) UpdateContract(ctx context.Context, tenantID, id string, req *contract.CreateContractRequest) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}

	// Block edits while a signature envelope is in flight. Once the contract
	// has been refused (envelope_refused webhook clears the lock) or canceled,
	// it becomes editable again. SIGNED contracts stay locked permanently.
	if c.SignatureLockedAt != nil && c.Status != contract.StatusDraft {
		return nil, ErrContractLockedForSignature
	}

	if req.Status != "" {
		c.Status = req.Status
	}
	if req.Type != "" {
		c.Type = req.Type
	}
	if req.PropertyID != "" {
		c.PropertyID = req.PropertyID
	}
	if req.PropertyTitle != "" {
		c.PropertyTitle = req.PropertyTitle
	}
	if req.Client != "" {
		c.Client = req.Client
	}
	if req.Value > 0 {
		c.Value = req.Value
	}
	if req.CommissionPct > 0 {
		c.CommissionPct = req.CommissionPct
	}
	if req.AdjustIndex != "" {
		c.AdjustIndex = req.AdjustIndex
	}
	c.AutoAdjust = req.AutoAdjust
	if req.NextAdjustment != "" {
		c.NextAdjustment = req.NextAdjustment
	}
	if req.Content != "" {
		c.Content = req.Content
	}
	if req.Signatories != nil {
		contractType := c.Type
		if req.Type != "" {
			contractType = req.Type
		}
		if err := contract.ValidateSignatories(contractType, req.Signatories); err != nil {
			return nil, err
		}
		c.Signatories = req.Signatories
	}
	if !req.StartDate.IsZero() {
		c.StartDate = req.StartDate
	}
	if req.EndDate != nil {
		c.EndDate = req.EndDate
	}

	if err := s.contractRepo.Update(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}

func (s *ContractService) DeleteContract(ctx context.Context, tenantID, id string) error {
	return s.contractRepo.Delete(ctx, id, tenantID)
}

// SendForSignatureRequest is the operator-supplied configuration for kicking
// off an external signature flow. SignerAuth maps Contract.Signatory.ID to
// the list of auth methods to enforce on Clicksign (email, whatsapp, sms,
// selfie, etc.).
type SendForSignatureRequest struct {
	SignerAuth map[string][]string `json:"signer_auth"`
	Deadline   *time.Time          `json:"deadline,omitempty"`
	Locale     string              `json:"locale,omitempty"`
}

// SendForSignature publishes a SignatureRequestedEvent on the bus — the
// signature service picks it up, creates the envelope on Clicksign, and
// reports back via the signature.signer_signed / signature.envelope_finished
// events handled by MarkSignerSignedExternally / MarkSignedExternally.
//
// On success the contract is marked PENDING_SIGNATURE and locked for edits.
// The operator can cancel via the signature service to unlock + retry with
// different signers/auth methods.
func (s *ContractService) SendForSignature(ctx context.Context, tenantID, contractID string, req SendForSignatureRequest) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}
	if len(c.Signatories) == 0 {
		return nil, errors.New("contract has no signatories")
	}
	// If the contract has already been sent and the envelope is in flight,
	// don't republish. Operator must cancel first via signature service.
	if c.SignatureLockedAt != nil && c.Status == contract.StatusPending {
		return nil, ErrContractLockedForSignature
	}

	now := time.Now()
	c.Status = contract.StatusPending
	c.SignatureProvider = "clicksign"
	c.SentForSignatureAt = &now
	c.SignatureLockedAt = &now
	c.UpdatedAt = now

	// Persist auth methods on each signatory so they survive across retries.
	for i := range c.Signatories {
		if methods, ok := req.SignerAuth[c.Signatories[i].ID]; ok {
			c.Signatories[i].AuthMethods = methods
		}
	}

	if err := s.contractRepo.Update(ctx, c); err != nil {
		return nil, err
	}

	if s.signature != nil {
		if _, err := s.signature.CreateForContract(ctx, tenantID, c.ID, clients.CreateSignatureEnvelopeRequest{
			SignerAuth: req.SignerAuth,
			Locale:     req.Locale,
			Deadline:   formatOptionalTime(req.Deadline),
		}); err != nil {
			c.Status = contract.StatusDraft
			c.SignatureLockedAt = nil
			c.UpdatedAt = time.Now()
			_ = s.contractRepo.Update(ctx, c)
			return c, err
		}
	}
	if s.eventBus != nil {
		evt := buildSignatureRequestedEvent(c, req, now)
		if err := s.eventBus.Publish(ctx, evt); err != nil {
			if s.signature == nil {
				// Legacy async-only path: without direct signature service
				// creation, the event is the only way to create the envelope.
				return c, err
			}
			log.Printf("signature.requested publish failed after synchronous envelope creation: %v", err)
		}
	}

	return c, nil
}

// MarkSignerSignedExternally is invoked by the signature.signer_signed
// subscriber when one signer completes their signature. It updates that
// signer's Status/SignedAt/Signature/EvidenceURL and promotes the contract
// to PARTIALLY_SIGNED if there are still pending signers. MarkSignedExternally
// handles the final FINISHED transition on auto_close.
func (s *ContractService) MarkSignerSignedExternally(ctx context.Context, tenantID, contractID, signerID string, signedAt time.Time, evidenceURL string) error {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return err
	}
	if c == nil {
		return errors.New("contract not found")
	}
	found := false
	for i := range c.Signatories {
		if c.Signatories[i].ID == signerID {
			ts := signedAt
			c.Signatories[i].SignedAt = &ts
			c.Signatories[i].Status = contract.SignatoryStatusSigned
			c.Signatories[i].Signature = "external:" + signerID
			if evidenceURL != "" {
				c.Signatories[i].EvidenceURL = evidenceURL
			}
			found = true
			break
		}
	}
	if !found {
		// Signer might be a witness we don't track, or a stale event for
		// a contract whose signatories list was rewritten. Don't error
		// (would re-queue) — just log via UpdatedAt bump.
		return nil
	}
	// Promote to PARTIALLY_SIGNED if not all signers have signed yet. Don't
	// regress from SIGNED/ACTIVE if a stale signer event arrives after the
	// envelope_finished has already landed.
	if c.Status == contract.StatusDraft || c.Status == contract.StatusPending {
		allSigned := true
		for _, sig := range c.Signatories {
			if sig.SignedAt == nil {
				allSigned = false
				break
			}
		}
		if !allSigned {
			c.Status = contract.StatusPartiallySigned
		}
	}
	c.UpdatedAt = time.Now()
	return s.contractRepo.Update(ctx, c)
}

// MarkEnvelopeStartedExternally is invoked by the signature.envelope_started
// subscriber when the envelope transitions to RUNNING on Clicksign (signers
// are receiving the first notifications). Moves the contract out of DRAFT so
// the UI/portal can reflect "Aguardando assinatura" without waiting for the
// first signer to actually sign.
func (s *ContractService) MarkEnvelopeStartedExternally(ctx context.Context, tenantID, contractID, externalEnvelopeID string) error {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return err
	}
	if c == nil {
		return errors.New("contract not found")
	}
	// Idempotent: don't overwrite later states like PARTIALLY_SIGNED/SIGNED.
	if c.Status != contract.StatusDraft {
		return nil
	}
	c.Status = contract.StatusPending
	if externalEnvelopeID != "" {
		c.ExternalEnvelopeID = externalEnvelopeID
	}
	c.UpdatedAt = time.Now()
	return s.contractRepo.Update(ctx, c)
}

// MarkSignerViewedExternally is invoked by the signature.signer_viewed
// subscriber. Sets the signer's Status to VIEWED and stamps ViewedAt — only
// if the signer hasn't signed yet (don't regress).
func (s *ContractService) MarkSignerViewedExternally(ctx context.Context, tenantID, contractID, signerID string, viewedAt time.Time) error {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return err
	}
	if c == nil {
		return errors.New("contract not found")
	}
	for i := range c.Signatories {
		if c.Signatories[i].ID != signerID {
			continue
		}
		if c.Signatories[i].Status == contract.SignatoryStatusSigned ||
			c.Signatories[i].Status == contract.SignatoryStatusRefused {
			return nil // don't regress
		}
		ts := viewedAt
		c.Signatories[i].Status = contract.SignatoryStatusViewed
		c.Signatories[i].ViewedAt = &ts
		c.UpdatedAt = time.Now()
		return s.contractRepo.Update(ctx, c)
	}
	return nil
}

// MarkSignedExternally is invoked by the signature.envelope_finished subscriber
// when ALL signers have signed. It flips the contract to SIGNED and re-emits
// the existing ContractSignedEvent — preserving the downstream pipeline
// (toca-financial creates the Rental aggregate from this same event).
func (s *ContractService) MarkSignedExternally(ctx context.Context, tenantID, contractID, externalEnvelopeID string, finishedAt time.Time, signedDocURL string) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}
	// Idempotent: if already signed for this envelope, return.
	if c.Status == contract.StatusSigned && c.ExternalEnvelopeID == externalEnvelopeID {
		return c, nil
	}

	now := time.Now()
	for i := range c.Signatories {
		if c.Signatories[i].SignedAt == nil {
			ts := finishedAt
			c.Signatories[i].SignedAt = &ts
			if c.Signatories[i].Signature == "" {
				c.Signatories[i].Signature = "external:autoclose"
			}
		}
	}
	c.Status = contract.StatusSigned
	c.ExternalEnvelopeID = externalEnvelopeID
	if signedDocURL != "" {
		c.SignedDocumentURL = signedDocURL
	}
	c.UpdatedAt = now

	if err := s.contractRepo.Update(ctx, c); err != nil {
		return nil, err
	}

	// Re-emit the existing ContractSignedEvent so toca-financial creates the
	// Rental aggregate exactly the way it always has — keeps the downstream
	// pipeline ignorant of where the signature came from.
	if s.eventBus != nil {
		d, _ := s.dealRepo.GetByID(ctx, tenantID, c.DealID)
		evt := buildContractSignedEvent(c, d, now)
		_ = s.eventBus.Publish(ctx, evt)
	}
	return c, nil
}

// HandleSignatureRefused is invoked by the signature.refused subscriber. The
// contract goes back to DRAFT with the lock cleared so the operator can fix
// it (wrong signer, wrong document, etc.) and resend.
func (s *ContractService) HandleSignatureRefused(ctx context.Context, tenantID, contractID, signerID, reason string) error {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return err
	}
	if c == nil {
		return errors.New("contract not found")
	}
	c.Status = contract.StatusDraft
	c.SignatureLockedAt = nil
	c.UpdatedAt = time.Now()
	return s.contractRepo.Update(ctx, c)
}

// buildSignatureRequestedEvent maps a Contract + send options into the event
// payload consumed by toca-signature.
func buildSignatureRequestedEvent(c *contract.Contract, req SendForSignatureRequest, now time.Time) pkgevents.SignatureRequestedEvent {
	signers := make([]pkgevents.SignatureRequestedSigner, 0, len(c.Signatories))
	for _, sig := range c.Signatories {
		auth := req.SignerAuth[sig.ID]
		if len(auth) == 0 {
			auth = sig.AuthMethods
		}
		if len(auth) == 0 {
			auth = []string{"email"}
		}
		signers = append(signers, pkgevents.SignatureRequestedSigner{
			SignerID:      sig.ID,
			Name:          sig.Name,
			Email:         sig.Email,
			PhoneNumber:   sig.PhoneNumber,
			Documentation: sig.Documentation,
			Birthday:      sig.Birthday,
			Role:          string(sig.Role),
			Auth:          auth,
		})
	}
	deadline := ""
	if req.Deadline != nil {
		deadline = req.Deadline.UTC().Format(time.RFC3339)
	}
	return pkgevents.SignatureRequestedEvent{
		Data: pkgevents.SignatureRequestedEventPayload{
			TenantID:    c.TenantID,
			ContractID:  c.ID,
			DealID:      c.DealID,
			DisplayID:   c.DisplayID,
			Signers:     signers,
			DocumentURL: c.Content,
			Locale:      req.Locale,
			Deadline:    deadline,
			Timestamp:   now.UTC().Format(time.RFC3339),
		},
	}
}

func formatOptionalTime(t *time.Time) string {
	if t == nil {
		return ""
	}
	return t.UTC().Format(time.RFC3339)
}

// buildContractSignedEvent mirrors the existing SignContract() logic so the
// downstream consumer (toca-financial) receives the same payload regardless of
// whether the signature came from an internal flow or from Clicksign.
func buildContractSignedEvent(c *contract.Contract, d *deal.Deal, now time.Time) contract.ContractSignedEvent {
	var event contract.ContractSignedEvent
	event.Data.ContractID = c.ID
	event.Data.DealID = c.DealID
	event.Data.TenantID = c.TenantID
	event.Data.SignedAt = now.Format(time.RFC3339)
	event.Data.StartDate = c.StartDate.Format(time.RFC3339)
	if c.EndDate != nil {
		event.Data.EndDate = c.EndDate.Format(time.RFC3339)
	}
	if d != nil {
		event.Data.Type = string(d.Type)
		event.Data.Value = d.Value
		event.Data.CommissionPct = d.Commission
		event.Data.CustomerID = d.CustomerID
		event.Data.OwnerID = d.OwnerID
		event.Data.PropertyID = d.PropertyID

		var bps []contract.BrokerParticipationPayload
		for _, bp := range d.BrokerParticipations {
			bps = append(bps, contract.BrokerParticipationPayload{
				BrokerID:   bp.BrokerID,
				Role:       string(bp.Role),
				Percentage: bp.Percentage,
			})
		}
		event.Data.BrokerParticipations = bps

		var parties []contract.PartyPayload
		for _, p := range d.Parties {
			parties = append(parties, contract.PartyPayload{
				PartyID:   p.ID,
				LeadID:    p.LeadID,
				AccountID: p.AccountID,
				Email:     p.Email,
				Role:      string(p.Role),
				IsPrimary: p.IsPrimary,
				SharePct:  p.SharePct,
			})
		}
		event.Data.Parties = parties
	}
	return event
}
