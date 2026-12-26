package services

import (
	"context"
	"fmt"
	"log"
	"math"
	"os"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/audit"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	pkgevents "github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/guarantee"
	"github.com/oginoino/toca/toca-deal/internal/guarantee/bureau"
	"github.com/oginoino/toca/toca-deal/internal/guarantee/provider"
)

// GuaranteePolicyProvider resolves tenant-scoped guarantee rules (future: toca-auth).
type GuaranteePolicyProvider interface {
	GetGuaranteePolicy(ctx context.Context, tenantID string) (guarantee.Policy, error)
}

type GuaranteeService struct {
	repo       guarantee.Repository
	dealRepo   deal.Repository
	eventBus   events.EventBus
	policies   GuaranteePolicyProvider
	properties PropertyGuaranteeProvider
	providers  *provider.Registry
	bureaus    *bureau.Registry
}

func NewGuaranteeService(
	repo guarantee.Repository,
	dealRepo deal.Repository,
	eventBus events.EventBus,
	providers *provider.Registry,
	bureaus *bureau.Registry,
) *GuaranteeService {
	if providers == nil {
		providers = provider.NewRegistry()
	}
	if bureaus == nil {
		bureaus = bureau.NewRegistry()
	}
	return &GuaranteeService{
		repo:      repo,
		dealRepo:  dealRepo,
		eventBus:  eventBus,
		providers: providers,
		bureaus:   bureaus,
	}
}

func (s *GuaranteeService) WithPolicyProvider(p GuaranteePolicyProvider) *GuaranteeService {
	s.policies = p
	return s
}

func (s *GuaranteeService) WithPropertyGuaranteeProvider(p PropertyGuaranteeProvider) *GuaranteeService {
	s.properties = p
	return s
}

func (s *GuaranteeService) effectiveAcceptedTypes(ctx context.Context, tenantID, propertyID string, pol guarantee.Policy) []guarantee.Type {
	base := pol.EnabledTypes
	if len(base) == 0 {
		base = guarantee.AllTypes
	}
	if s.properties == nil || strings.TrimSpace(propertyID) == "" {
		return base
	}
	propTypes, err := s.properties.GetAcceptedGuarantees(ctx, tenantID, propertyID)
	if err != nil {
		log.Printf("[GuaranteeService] fallback to tenant policy: failed loading property guarantees tenant=%s property=%s: %v", tenantID, propertyID, err)
		return base
	}
	if len(propTypes) == 0 {
		return base
	}
	allowed := make(map[guarantee.Type]struct{}, len(propTypes))
	for _, t := range propTypes {
		allowed[t] = struct{}{}
	}
	out := make([]guarantee.Type, 0, len(base))
	for _, t := range base {
		if _, ok := allowed[t]; ok {
			out = append(out, t)
		}
	}
	return out
}

func containsGuaranteeType(list []guarantee.Type, target guarantee.Type) bool {
	for _, item := range list {
		if item == target {
			return true
		}
	}
	return false
}

func sanitizePolicyForView(pol guarantee.Policy) guarantee.Policy {
	pol.BureauBinding.SecretRef = ""
	if len(pol.ProviderBindings) > 0 {
		clean := make(map[guarantee.Type]guarantee.ProviderBinding, len(pol.ProviderBindings))
		for k, v := range pol.ProviderBindings {
			v.SecretRef = ""
			clean[k] = v
		}
		pol.ProviderBindings = clean
	}
	return pol
}

func (s *GuaranteeService) effectivePolicy(ctx context.Context, tenantID string) guarantee.Policy {
	if s.policies != nil {
		pol, err := s.policies.GetGuaranteePolicy(ctx, tenantID)
		if err == nil {
			if pol.DefaultIncomeMultiple <= 0 {
				pol.DefaultIncomeMultiple = guarantee.DefaultIncomeMultiple
			}
			return pol
		}
		log.Printf("[GuaranteeService] WARN: failed loading guarantee policy tenant=%s: %v", tenantID, err)
	}
	return guarantee.DefaultPolicy()
}

// effectivePolicyStrict fails closed on mutative/enforcement paths when a
// policy provider is wired and unavailable, preventing silent re-enablement of
// disallowed modalities such as SEM_GARANTIA.
func (s *GuaranteeService) effectivePolicyStrict(ctx context.Context, tenantID string) (guarantee.Policy, error) {
	if s.policies == nil {
		return guarantee.DefaultPolicy(), nil
	}
	pol, err := s.policies.GetGuaranteePolicy(ctx, tenantID)
	if err != nil {
		return guarantee.Policy{}, fmt.Errorf("política de garantias indisponível: %w", err)
	}
	if pol.DefaultIncomeMultiple <= 0 {
		pol.DefaultIncomeMultiple = guarantee.DefaultIncomeMultiple
	}
	return pol, nil
}

func resetExpiryAlertMarkers(g *guarantee.Guarantee) {
	if g == nil || g.ProviderState == nil {
		return
	}
	delete(g.ProviderState, "last_expiry_alert_days")
	delete(g.ProviderState, "last_expiry_alert_at")
}

// requireGuaranteeForSignatureFlag allows operators to turn strict "must have
// an active guarantee before sending a rental contract for signature" on via env
// while legacy in-flight deals migrate. Defaults to false until PR 4/5 ship UI.
func requireGuaranteeForSignatureFlag() bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv("TOCA_REQUIRE_GUARANTEE_FOR_SIGNATURE")))
	return v == "true" || v == "1" || v == "yes"
}

type GuaranteeView struct {
	Active          *guarantee.Guarantee   `json:"active"`
	History         []*guarantee.Guarantee `json:"history"`
	Policy          guarantee.Policy       `json:"policy"`
	AcceptedOptions []guarantee.Type       `json:"accepted_options"`
	Warnings        []string               `json:"warnings,omitempty"`
}

type SelectGuaranteeRequest struct {
	Type                guarantee.Type           `json:"type" binding:"required"`
	Subtype             guarantee.Subtype        `json:"subtype"`
	PayoutMode          guarantee.PayoutMode     `json:"payout_mode"`
	ProviderCode        string                   `json:"provider_code"`
	BureauCode          string                   `json:"bureau_code"`
	PolicyOrRef         string                   `json:"policy_or_ref"`
	TotalAmountCents    int64                    `json:"total_amount_cents"`
	Installments        int                      `json:"installments"`
	InstallmentCents    int64                    `json:"installment_cents"`
	BillingChannel      guarantee.BillingChannel `json:"billing_channel"`
	ChargeMonthly       bool                     `json:"charge_monthly"`
	ValidFrom           string                   `json:"valid_from"`
	ValidUntil          string                   `json:"valid_until"`
	CondominiumCents    int64                    `json:"condominium_cents"`
	IPTUMonthlyCents    int64                    `json:"iptu_monthly_cents"`
	FireInsuranceCents  int64                    `json:"fire_insurance_cents"`
	VerifiedIncomeCents int64                    `json:"verified_income_cents"`
	IncomeMultiple      float64                  `json:"income_multiple"`
	CommissionKind      guarantee.CommissionKind `json:"commission_kind"`
	CommissionCents     int64                    `json:"commission_cents"`
	RestrictionNote     string                   `json:"restriction_note"`
	Coverages           []string                 `json:"coverages"`
	Details             map[string]any           `json:"details"`
	InactivatedReason   string                   `json:"inactivated_reason"`
	ExpectedVersion     int                      `json:"expected_version"`
}

type TransitionGuaranteeRequest struct {
	Status            guarantee.WorkflowStatus `json:"status" binding:"required"`
	RestrictionNote   string                   `json:"restriction_note"`
	RejectionInternal string                   `json:"rejection_internal"`
	ExpectedVersion   int                      `json:"expected_version"`
}

type ActivateGuaranteeRequest struct {
	PolicyOrRef     string `json:"policy_or_ref"`
	ValidFrom       string `json:"valid_from"`
	ValidUntil      string `json:"valid_until"`
	ExpectedVersion int    `json:"expected_version"`
}

type BureauCheckRequest struct {
	PartyID  string `json:"party_id"`
	Document string `json:"document"`
}

func (s *GuaranteeService) GetForDeal(ctx context.Context, tenantID, dealID string) (*GuaranteeView, error) {
	d, err := s.dealRepo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	if d == nil {
		return nil, fmt.Errorf("%w: negócio não encontrado", guarantee.ErrNotFound)
	}
	active, err := s.repo.GetActiveByDeal(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	history, err := s.repo.ListHistoryByDeal(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	pol := s.effectivePolicy(ctx, tenantID)
	accepted := s.effectiveAcceptedTypes(ctx, tenantID, d.PropertyID, pol)
	return &GuaranteeView{
		Active:          active,
		History:         history,
		Policy:          sanitizePolicyForView(pol),
		AcceptedOptions: accepted,
		Warnings:        active.Warnings(),
	}, nil
}

func (s *GuaranteeService) SelectForDeal(ctx context.Context, tenantID, dealID, actorID string, req SelectGuaranteeRequest) (*GuaranteeView, error) {
	d, err := s.dealRepo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	if d == nil {
		return nil, fmt.Errorf("%w: negócio não encontrado", guarantee.ErrNotFound)
	}
	if d.Type != deal.TypeRent {
		return nil, fmt.Errorf("%w: garantias locatícias aplicam-se apenas a negócios de locação", guarantee.ErrValidation)
	}
	pol, err := s.effectivePolicyStrict(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	accepted := s.effectiveAcceptedTypes(ctx, tenantID, d.PropertyID, pol)
	if !pol.IsTypeEnabled(req.Type) || !containsGuaranteeType(accepted, req.Type) {
		return nil, fmt.Errorf("%w: %s", guarantee.ErrNotAllowed, req.Type)
	}

	baseRentCents := int64(math.Round(d.Value * 100))
	incomeMult := req.IncomeMultiple
	if incomeMult <= 0 {
		incomeMult = pol.DefaultIncomeMultiple
	}
	provCode := guarantee.NormalizeCode(req.ProviderCode)
	if binding, ok := pol.ProviderBindings[req.Type]; ok && strings.TrimSpace(req.ProviderCode) == "" {
		provCode = guarantee.NormalizeCode(binding.Code)
	}
	bureauCode := guarantee.NormalizeCode(req.BureauCode)
	if strings.TrimSpace(req.BureauCode) == "" && pol.BureauBinding.Code != "" {
		bureauCode = guarantee.NormalizeCode(pol.BureauBinding.Code)
	}

	existing, err := s.repo.GetActiveByDeal(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	if existing != nil && existing.ContractID != "" {
		switch existing.WorkflowStatus {
		case guarantee.StatusAssinada, guarantee.StatusPendingPostSign, guarantee.StatusGarantiaAtiva, guarantee.StatusGarantiaDescoberta:
			return nil, fmt.Errorf("%w: garantia vinculada a contrato assinado exige aditivo contratual", guarantee.ErrTransition)
		}
	}

	candidate := &guarantee.Guarantee{
		TenantID:            tenantID,
		DealID:              dealID,
		Type:                req.Type,
		Subtype:             req.Subtype,
		WorkflowStatus:      guarantee.StatusRascunho,
		PayoutMode:          req.PayoutMode,
		ProviderCode:        provCode,
		BureauCode:          bureauCode,
		PolicyOrRef:         strings.TrimSpace(req.PolicyOrRef),
		TotalAmountCents:    req.TotalAmountCents,
		Installments:        req.Installments,
		InstallmentCents:    req.InstallmentCents,
		BillingChannel:      req.BillingChannel,
		ChargeMonthly:       req.ChargeMonthly,
		ValidFrom:           strings.TrimSpace(req.ValidFrom),
		ValidUntil:          strings.TrimSpace(req.ValidUntil),
		BaseRentCents:       baseRentCents,
		CondominiumCents:    req.CondominiumCents,
		IPTUMonthlyCents:    req.IPTUMonthlyCents,
		FireInsuranceCents:  req.FireInsuranceCents,
		VerifiedIncomeCents: req.VerifiedIncomeCents,
		IncomeMultiple:      incomeMult,
		CommissionKind:      req.CommissionKind,
		CommissionCents:     req.CommissionCents,
		RestrictionNote:     strings.TrimSpace(req.RestrictionNote),
		Coverages:           req.Coverages,
		Details:             req.Details,
		CreatedBy:           actorID,
	}
	if err := guarantee.ValidateSelection(candidate, baseRentCents); err != nil {
		return nil, err
	}
	candidate.ComputePricingSnapshot()

	action := "guarantee.selected"
	prevStatus := ""
	if existing != nil && existing.Type == candidate.Type && existing.Subtype == candidate.Subtype {
		expectedVer := req.ExpectedVersion
		if expectedVer <= 0 {
			expectedVer = existing.Version
		}
		candidate.ID = existing.ID
		candidate.ContractID = existing.ContractID
		candidate.WorkflowStatus = existing.WorkflowStatus
		candidate.ProviderRef = existing.ProviderRef
		candidate.BureauRef = existing.BureauRef
		candidate.RejectionInternal = existing.RejectionInternal
		candidate.ProviderState = existing.ProviderState
		if candidate.ValidUntil != existing.ValidUntil {
			resetExpiryAlertMarkers(candidate)
		}
		candidate.ActivatedAt = existing.ActivatedAt
		candidate.CreatedBy = existing.CreatedBy
		candidate.CreatedAt = existing.CreatedAt
		if err := s.repo.UpdateActive(ctx, candidate, expectedVer); err != nil {
			return nil, err
		}
		action = "guarantee.updated"
		prevStatus = string(existing.WorkflowStatus)
	} else {
		candidate.ID = uuid.NewString()
		if existing != nil {
			prevStatus = string(existing.WorkflowStatus)
		}
		if err := s.repo.ReplaceActive(ctx, candidate, req.InactivatedReason); err != nil {
			return nil, err
		}
	}

	audit.Record(ctx, audit.Entry{
		Action:     action,
		EntityType: "DealGuarantee",
		EntityID:   candidate.ID,
		After: map[string]any{
			"deal_id":         dealID,
			"type":            string(candidate.Type),
			"legal_category":  string(candidate.LegalCategory),
			"subtype":         string(candidate.Subtype),
			"workflow_status": string(candidate.WorkflowStatus),
			"billing_channel": string(candidate.BillingChannel),
			"payout_mode":     string(candidate.PayoutMode),
		},
	})
	s.publishUpdated(ctx, candidate, prevStatus)
	return s.GetForDeal(ctx, tenantID, dealID)
}

func (s *GuaranteeService) Transition(ctx context.Context, tenantID, dealID string, req TransitionGuaranteeRequest, canApprove bool) (*guarantee.Guarantee, error) {
	if !guarantee.ValidWorkflowStatus(req.Status) {
		return nil, fmt.Errorf("%w: status %q inválido", guarantee.ErrValidation, req.Status)
	}
	if guarantee.RequiresApprover(req.Status) && !canApprove {
		return nil, guarantee.ErrForbiddenStep
	}
	active, err := s.repo.GetActiveByDeal(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	if active == nil {
		return nil, guarantee.ErrNotFound
	}
	if !guarantee.CanTransition(active.WorkflowStatus, req.Status) {
		return nil, fmt.Errorf("%w: %s -> %s", guarantee.ErrTransition, active.WorkflowStatus, req.Status)
	}
	prev := active.WorkflowStatus
	expectedVer := req.ExpectedVersion
	if expectedVer <= 0 {
		expectedVer = active.Version
	}
	active.WorkflowStatus = req.Status
	if strings.TrimSpace(req.RestrictionNote) != "" {
		active.RestrictionNote = strings.TrimSpace(req.RestrictionNote)
	}
	if req.Status == guarantee.StatusRecusada {
		active.RejectionInternal = strings.TrimSpace(req.RejectionInternal)
	}
	if req.Status == guarantee.StatusGarantiaAtiva && active.ActivatedAt == nil {
		now := time.Now().UTC()
		active.ActivatedAt = &now
	}
	if err := s.repo.UpdateActive(ctx, active, expectedVer); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "guarantee.transition",
		EntityType: "DealGuarantee",
		EntityID:   active.ID,
		Before:     map[string]any{"workflow_status": string(prev)},
		After:      map[string]any{"workflow_status": string(active.WorkflowStatus)},
	})
	if active.WorkflowStatus == guarantee.StatusGarantiaAtiva && prev != guarantee.StatusGarantiaAtiva {
		s.publishActivated(ctx, active, string(prev))
	} else {
		s.publishUpdated(ctx, active, string(prev))
	}
	return active, nil
}

func (s *GuaranteeService) SubmitToProvider(ctx context.Context, tenantID, dealID string) (*provider.ApplicationResult, *guarantee.Guarantee, error) {
	active, err := s.repo.GetActiveByDeal(ctx, tenantID, dealID)
	if err != nil {
		return nil, nil, err
	}
	if active == nil {
		return nil, nil, guarantee.ErrNotFound
	}
	pol := s.effectivePolicy(ctx, tenantID)
	binding := pol.ProviderBindings[active.Type]
	adapter := s.providers.Resolve(active.ProviderCode)
	secretRef := ""
	if adapter.Code() == guarantee.NormalizeCode(binding.Code) {
		secretRef = binding.SecretRef
	}
	idempotencyKey := fmt.Sprintf("%s:%s:submit:%d", dealID, active.ID, active.Version)
	res, err := adapter.SubmitApplication(ctx, provider.ApplicationRequest{
		IdempotencyKey: idempotencyKey,
		TenantID:       tenantID,
		DealID:         dealID,
		Guarantee:      *active,
		SecretRef:      secretRef,
	})
	if err != nil {
		return nil, nil, err
	}
	prev := string(active.WorkflowStatus)
	expectedVer := active.Version
	active.ProviderCode = adapter.Code()
	if res.ExternalRef != "" {
		active.ProviderRef = res.ExternalRef
	}
	if res.PolicyOrRef != "" {
		active.PolicyOrRef = res.PolicyOrRef
	}
	if res.RawState != nil {
		if active.ProviderState == nil {
			active.ProviderState = map[string]any{}
		}
		for k, v := range res.RawState {
			active.ProviderState[k] = v
		}
	}
	if res.Status != "" && guarantee.CanTransition(active.WorkflowStatus, res.Status) {
		active.WorkflowStatus = res.Status
	}
	if err := s.repo.UpdateActive(ctx, active, expectedVer); err != nil {
		return nil, nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "guarantee.submitted_to_provider",
		EntityType: "DealGuarantee",
		EntityID:   active.ID,
		Metadata:   map[string]any{"provider_code": adapter.Code(), "pending_manual": res.PendingManual},
	})
	s.publishUpdated(ctx, active, prev)
	return &res, active, nil
}

func (s *GuaranteeService) RunBureauCheck(ctx context.Context, tenantID, dealID string, req BureauCheckRequest) (*bureau.BureauResult, *guarantee.Guarantee, error) {
	active, err := s.repo.GetActiveByDeal(ctx, tenantID, dealID)
	if err != nil {
		return nil, nil, err
	}
	if active == nil {
		return nil, nil, guarantee.ErrNotFound
	}
	pol := s.effectivePolicy(ctx, tenantID)
	adapter := s.bureaus.Resolve(active.BureauCode)
	secretRef := ""
	if adapter.Code() == guarantee.NormalizeCode(pol.BureauBinding.Code) {
		secretRef = pol.BureauBinding.SecretRef
	}
	res, err := adapter.Query(ctx, bureau.QueryRequest{
		IdempotencyKey: fmt.Sprintf("%s:%s:bureau:%d", dealID, active.ID, active.Version),
		TenantID:       tenantID,
		DealID:         dealID,
		PartyID:        strings.TrimSpace(req.PartyID),
		Document:       strings.TrimSpace(req.Document),
		SecretRef:      secretRef,
	})
	if err != nil {
		return nil, nil, err
	}
	expectedVer := active.Version
	active.BureauCode = adapter.Code()
	if res.ExternalRef != "" {
		active.BureauRef = res.ExternalRef
	}
	if active.ProviderState == nil {
		active.ProviderState = map[string]any{}
	}
	active.ProviderState["last_bureau_outcome"] = string(res.Outcome)
	active.ProviderState["last_bureau_at"] = time.Now().UTC().Format(time.RFC3339)
	if err := s.repo.UpdateActive(ctx, active, expectedVer); err != nil {
		return nil, nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "guarantee.bureau_checked",
		EntityType: "DealGuarantee",
		EntityID:   active.ID,
		Metadata:   map[string]any{"bureau_code": adapter.Code(), "outcome": string(res.Outcome)},
	})
	return &res, active, nil
}

func (s *GuaranteeService) Activate(ctx context.Context, tenantID, dealID string, req ActivateGuaranteeRequest) (*guarantee.Guarantee, error) {
	active, err := s.repo.GetActiveByDeal(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	if active == nil {
		return nil, guarantee.ErrNotFound
	}
	if active.WorkflowStatus == guarantee.StatusGarantiaAtiva {
		return nil, fmt.Errorf("%w: garantia já está ativa", guarantee.ErrTransition)
	}
	prevValidUntil := active.ValidUntil
	if strings.TrimSpace(req.PolicyOrRef) != "" {
		active.PolicyOrRef = strings.TrimSpace(req.PolicyOrRef)
	}
	if strings.TrimSpace(req.ValidFrom) != "" {
		active.ValidFrom = strings.TrimSpace(req.ValidFrom)
	}
	if strings.TrimSpace(req.ValidUntil) != "" {
		active.ValidUntil = strings.TrimSpace(req.ValidUntil)
	}
	if active.ValidUntil != prevValidUntil {
		resetExpiryAlertMarkers(active)
	}
	if err := guarantee.ValidateSelection(active, active.BaseRentCents); err != nil {
		return nil, err
	}
	if !guarantee.CanTransition(active.WorkflowStatus, guarantee.StatusGarantiaAtiva) {
		return nil, fmt.Errorf("%w: %s -> %s", guarantee.ErrTransition, active.WorkflowStatus, guarantee.StatusGarantiaAtiva)
	}
	prev := string(active.WorkflowStatus)
	expectedVer := req.ExpectedVersion
	if expectedVer <= 0 {
		expectedVer = active.Version
	}
	now := time.Now().UTC()
	active.WorkflowStatus = guarantee.StatusGarantiaAtiva
	active.ActivatedAt = &now
	if err := s.repo.UpdateActive(ctx, active, expectedVer); err != nil {
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "guarantee.activated",
		EntityType: "DealGuarantee",
		EntityID:   active.ID,
		After:      map[string]any{"workflow_status": string(active.WorkflowStatus), "policy_or_ref": active.PolicyOrRef},
	})
	s.publishActivated(ctx, active, prev)
	return active, nil
}

// GetPortalView returns the strictly sanitized client-portal projection via the
// BYPASSRLS service pool. Callers MUST verify deal ownership before invoking.
func (s *GuaranteeService) GetPortalView(ctx context.Context, tenantID, dealID string) (*guarantee.PortalView, error) {
	if s.repo == nil {
		return nil, nil
	}
	g, err := s.repo.GetActiveByDealService(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	return g.ToPortalView(), nil
}

// ValidateAndSnapshotForContract checks Art. 37 exclusivity for rental contract
// creation/regeneration and returns the immutable snapshot + synced cash deposit.
// Returns (nil, 0, nil) when no active guarantee row exists (legacy compatibility).
func (s *GuaranteeService) ValidateAndSnapshotForContract(ctx context.Context, tenantID, dealID string, baseRent float64, signatories []contract.Signatory, explicitDeposit float64) (*guarantee.Snapshot, float64, error) {
	g, err := s.repo.GetActiveByDeal(ctx, tenantID, dealID)
	if err != nil {
		return nil, 0, err
	}
	if g == nil {
		return nil, explicitDeposit, nil
	}
	hasFiador := hasFiadorSignatory(signatories)
	if err := guarantee.ValidateSignatoryConsistency(g, hasFiador, explicitDeposit); err != nil {
		return nil, 0, err
	}
	baseRentCents := int64(math.Round(baseRent * 100))
	if err := guarantee.ValidateSelection(g, baseRentCents); err != nil {
		return nil, 0, err
	}
	return g.ToSnapshot(), g.SecurityDepositAmount(), nil
}

func (s *GuaranteeService) BindAndMarkDraft(ctx context.Context, tenantID, guaranteeID, contractID string) error {
	if guaranteeID == "" || contractID == "" {
		return nil
	}
	return s.repo.BindContract(ctx, tenantID, guaranteeID, contractID, guarantee.StatusMinutaGerada)
}

func (s *GuaranteeService) ValidateForSignature(ctx context.Context, tenantID, dealID string, signatories []contract.Signatory, explicitDeposit float64) error {
	g, err := s.repo.GetActiveByDeal(ctx, tenantID, dealID)
	if err != nil {
		return err
	}
	if g == nil {
		if requireGuaranteeForSignatureFlag() {
			return fmt.Errorf("%w: selecione e aprove uma garantia locatícia antes de enviar para assinatura", guarantee.ErrArt37)
		}
		return nil
	}
	if err := guarantee.ValidateSignatoryConsistency(g, hasFiadorSignatory(signatories), explicitDeposit); err != nil {
		return err
	}
	pol, err := s.effectivePolicyStrict(ctx, tenantID)
	if err != nil {
		return err
	}
	if pol.BlockSignatureWithout && !guarantee.IsReadyForSignature(g, pol) {
		return fmt.Errorf("%w: garantia em status %s não está pronta para assinatura", guarantee.ErrTransition, g.WorkflowStatus)
	}
	return nil
}

func (s *GuaranteeService) HandleContractSigned(ctx context.Context, tenantID, contractID string) error {
	g, err := s.repo.GetActiveByContract(ctx, tenantID, contractID)
	if err != nil || g == nil {
		return err
	}
	if g.WorkflowStatus == guarantee.StatusGarantiaAtiva || g.WorkflowStatus == guarantee.StatusAssinada || g.WorkflowStatus == guarantee.StatusPendingPostSign {
		return nil
	}
	pol := s.effectivePolicy(ctx, tenantID)
	next := guarantee.StatusAssinada
	if pol.AllowsPendingPostSign(g.Type, g.Subtype) && g.PolicyOrRef == "" {
		next = guarantee.StatusPendingPostSign
	}
	prev := string(g.WorkflowStatus)
	g.WorkflowStatus = next
	if err := s.repo.UpdateActive(ctx, g, g.Version); err != nil {
		return err
	}
	s.publishUpdated(ctx, g, prev)
	return nil
}

func (s *GuaranteeService) SupersedeForContract(ctx context.Context, tenantID, contractID, reason string) error {
	return s.repo.SupersedeForContract(ctx, tenantID, contractID, reason)
}

// SyncOnAmendmentSigned preserves an active deal_guarantees row across a
// signed rental amendment instead of leaving the deal orphaned. When the
// amendment explicitly clears the guarantee, the original row is superseded.
func (s *GuaranteeService) SyncOnAmendmentSigned(ctx context.Context, tenantID, originalContractID, signedContractID string, snap *guarantee.Snapshot) error {
	if snap == nil {
		return s.repo.SupersedeForContract(ctx, tenantID, originalContractID, "superseded_by_amendment")
	}
	orig, err := s.repo.GetActiveByContract(ctx, tenantID, originalContractID)
	if err != nil {
		return err
	}
	if orig == nil {
		return nil
	}
	if snap.ID != "" && snap.ID != orig.ID {
		return s.repo.SupersedeForContract(ctx, tenantID, originalContractID, "superseded_by_amendment")
	}
	return s.repo.RepointContract(ctx, tenantID, orig.ID, signedContractID)
}

func hasFiadorSignatory(signatories []contract.Signatory) bool {
	for _, sig := range signatories {
		if sig.Role == contract.RoleFiador {
			return true
		}
	}
	return false
}

const guaranteeExpiryLockKey = "toca-deal.guarantee-expiry.tick"
const guaranteeExpiryPageSize = 500

// SweepExpiringGuarantees scans active guarantees with valid_until approaching
// or past today using keyset pagination (valid_until, id), emitting
// deal.guarantee.expiring at configured thresholds (e.g. D-60, D-30) and
// transitioning overdue rows to GARANTIA_DESCOBERTA (emitting
// deal.guarantee.uncovered).
func (s *GuaranteeService) SweepExpiringGuarantees(ctx context.Context, now time.Time) (expiringCount, uncoveredCount int, err error) {
	if s == nil || s.repo == nil {
		return 0, 0, nil
	}
	saoPaulo, locErr := time.LoadLocation("America/Sao_Paulo")
	if locErr != nil {
		saoPaulo = time.FixedZone("BRT", -3*60*60)
	}
	localNow := now.In(saoPaulo)
	today := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, saoPaulo)
	// Query up to the maximum possible configured renewal window (180d).
	maxDate := today.AddDate(0, 0, 180).Format("2006-01-02")
	policyByTenant := make(map[string]guarantee.Policy)
	afterValidUntil := ""
	afterID := ""

	for {
		rows, listErr := s.repo.ListExpiringService(ctx, maxDate, afterValidUntil, afterID, guaranteeExpiryPageSize)
		if listErr != nil {
			return expiringCount, uncoveredCount, listErr
		}
		if len(rows) == 0 {
			break
		}
		last := rows[len(rows)-1]
		nextValidUntil := ""
		nextID := ""
		if last != nil {
			nextValidUntil = last.ValidUntil
			nextID = last.ID
		}

		for _, g := range rows {
			if g == nil || g.ValidUntil == "" || g.WorkflowStatus != guarantee.StatusGarantiaAtiva {
				continue
			}
			validUntil, parseErr := time.ParseInLocation("2006-01-02", g.ValidUntil, saoPaulo)
			if parseErr != nil {
				continue
			}
			daysLeft := int(validUntil.Sub(today).Hours() / 24)
			pol, cached := policyByTenant[g.TenantID]
			if !cached {
				pol = s.effectivePolicy(ctx, g.TenantID)
				policyByTenant[g.TenantID] = pol
			}
			thresholds := append([]int(nil), pol.RenewalAlertDays...)
			if len(thresholds) == 0 {
				thresholds = []int{60, 30}
			}
			sort.Sort(sort.Reverse(sort.IntSlice(thresholds)))

			if daysLeft < 0 {
				prev := string(g.WorkflowStatus)
				g.WorkflowStatus = guarantee.StatusGarantiaDescoberta
				if g.ProviderState == nil {
					g.ProviderState = map[string]any{}
				}
				g.ProviderState["uncovered_at"] = now.UTC().Format(time.RFC3339)
				if uErr := s.repo.UpdateExpiryStateService(ctx, g, g.Version); uErr != nil {
					log.Printf("[GuaranteeExpiry] mark uncovered failed id=%s: %v", g.ID, uErr)
					continue
				}
				s.publishUncovered(ctx, g, prev, daysLeft)
				uncoveredCount++
				continue
			}

			// Pick the smallest threshold >= daysLeft (e.g. 45d → 60, 25d → 30).
			matchedThreshold := 0
			for _, th := range thresholds {
				if daysLeft <= th {
					matchedThreshold = th
				}
			}
			if matchedThreshold == 0 {
				continue
			}
			lastAlert := 0
			if g.ProviderState != nil {
				switch v := g.ProviderState["last_expiry_alert_days"].(type) {
				case float64:
					lastAlert = int(v)
				case int:
					lastAlert = v
				}
			}
			if lastAlert > 0 && lastAlert <= matchedThreshold {
				continue
			}
			if g.ProviderState == nil {
				g.ProviderState = map[string]any{}
			}
			g.ProviderState["last_expiry_alert_days"] = matchedThreshold
			g.ProviderState["last_expiry_alert_at"] = now.UTC().Format(time.RFC3339)
			if uErr := s.repo.UpdateExpiryStateService(ctx, g, g.Version); uErr != nil {
				log.Printf("[GuaranteeExpiry] record alert failed id=%s: %v", g.ID, uErr)
				continue
			}
			s.publishExpiring(ctx, g, daysLeft, matchedThreshold)
			expiringCount++
		}

		if len(rows) < guaranteeExpiryPageSize || (nextValidUntil == afterValidUntil && nextID == afterID) {
			break
		}
		afterValidUntil = nextValidUntil
		afterID = nextID
	}
	return expiringCount, uncoveredCount, nil
}

// RunGuaranteeExpiryLoop schedules SweepExpiringGuarantees periodically with an
// advisory lock so multi-pod deployments execute only one sweep per interval.
func (s *GuaranteeService) RunGuaranteeExpiryLoop(ctx context.Context, interval time.Duration, db *database.PostgresDB) {
	if s == nil || interval <= 0 {
		return
	}
	runTick := func() {
		exec := func(workCtx context.Context) {
			exp, unc, err := s.SweepExpiringGuarantees(workCtx, time.Now().UTC())
			if err != nil {
				log.Printf("[GuaranteeExpiry] sweep failed: %v", err)
				return
			}
			log.Printf("[GuaranteeExpiry] sweep done: expiring=%d uncovered=%d", exp, unc)
		}
		if db == nil || !db.CanHoldSessionLockDuringWork() {
			exec(ctx)
			return
		}
		lockRes, releaser, err := db.TryAdvisoryLock(ctx, guaranteeExpiryLockKey)
		if err != nil {
			log.Printf("[GuaranteeExpiry] advisory lock error: %v", err)
			return
		}
		defer func() {
			if relErr := releaser.Release(ctx); relErr != nil {
				log.Printf("[GuaranteeExpiry] advisory unlock error: %v", relErr)
			}
		}()
		if !lockRes.Acquired {
			return
		}
		exec(ctx)
	}
	go func() {
		startup := time.NewTimer(90 * time.Second)
		defer startup.Stop()
		select {
		case <-ctx.Done():
			return
		case <-startup.C:
			runTick()
		}
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				runTick()
			}
		}
	}()
}

func (s *GuaranteeService) publishGuaranteeEvent(ctx context.Context, tenantID string, evt events.Event) {
	if s.eventBus == nil {
		return
	}
	pubCtx := pkgctx.WithTenantID(ctx, tenantID)
	if err := s.eventBus.PublishReliable(pubCtx, evt); err != nil {
		log.Printf("[GuaranteeService] PublishReliable %s failed (%v); falling back to Publish", evt.Name(), err)
		_ = s.eventBus.Publish(pubCtx, evt)
	}
}

func buildGuaranteeEventPayload(g *guarantee.Guarantee, prev string, daysRemaining int) pkgevents.GuaranteeEventPayload {
	return pkgevents.GuaranteeEventPayload{
		GuaranteeID:    g.ID,
		DealID:         g.DealID,
		ContractID:     g.ContractID,
		TenantID:       g.TenantID,
		Type:           string(g.Type),
		LegalCategory:  string(g.LegalCategory),
		Subtype:        string(g.Subtype),
		PreviousStatus: prev,
		Status:         string(g.WorkflowStatus),
		PayoutMode:     string(g.PayoutMode),
		ProviderCode:   g.ProviderCode,
		PolicyOrRef:    g.PolicyOrRef,
		ValidFrom:      g.ValidFrom,
		ValidUntil:     g.ValidUntil,
		DaysRemaining:  daysRemaining,
		OccurredAt:     time.Now().UTC().Format(time.RFC3339),
	}
}

func (s *GuaranteeService) publishUpdated(ctx context.Context, g *guarantee.Guarantee, prev string) {
	if g == nil {
		return
	}
	s.publishGuaranteeEvent(ctx, g.TenantID, pkgevents.GuaranteeUpdatedEvent{
		EventIDVal: uuid.NewString(),
		Data:       buildGuaranteeEventPayload(g, prev, 0),
	})
}

func (s *GuaranteeService) publishActivated(ctx context.Context, g *guarantee.Guarantee, prev string) {
	if g == nil {
		return
	}
	s.publishGuaranteeEvent(ctx, g.TenantID, pkgevents.GuaranteeActivatedEvent{
		EventIDVal: uuid.NewString(),
		Data:       buildGuaranteeEventPayload(g, prev, 0),
	})
}

func (s *GuaranteeService) publishExpiring(ctx context.Context, g *guarantee.Guarantee, daysLeft, threshold int) {
	if g == nil {
		return
	}
	s.publishGuaranteeEvent(ctx, g.TenantID, pkgevents.GuaranteeExpiringEvent{
		EventIDVal: fmt.Sprintf("guarantee-expiring-%s-%s-%d", g.ID, g.ValidUntil, threshold),
		Data:       buildGuaranteeEventPayload(g, string(g.WorkflowStatus), daysLeft),
	})
}

func (s *GuaranteeService) publishUncovered(ctx context.Context, g *guarantee.Guarantee, prev string, daysLeft int) {
	if g == nil {
		return
	}
	s.publishGuaranteeEvent(ctx, g.TenantID, pkgevents.GuaranteeUncoveredEvent{
		EventIDVal: fmt.Sprintf("guarantee-uncovered-%s-%s", g.ID, g.ValidUntil),
		Data:       buildGuaranteeEventPayload(g, prev, daysLeft),
	})
}
