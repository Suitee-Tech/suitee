package services

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/domain"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/portal"
	repository "github.com/oginoino/toca/toca-deal/internal/repositories"
)

type LeadRepository interface {
	GetInterest(ctx context.Context, tenantID, id string) (interface{}, error)
	// Exists returns true when a lead with the given id exists in the tenant
	// and is not soft-deleted. Used by Create to prevent cross-tenant leak via
	// forged lead IDs.
	Exists(ctx context.Context, tenantID, id string) (bool, error)
}

type PropertyRepository interface {
	GetSummaryByID(ctx context.Context, tenantID, id string, dealType deal.Type) (*portal.PropertySummary, error)
	ListRecommendations(ctx context.Context, tenantID string, dealType deal.Type, excludePropertyID string, interest interface{}, limit int64) ([]*portal.PropertySummary, error)
	Search(ctx context.Context, tenantID string, dealType deal.Type, params repository.SearchParams) ([]*portal.PropertySummary, error)
}

// PartyLeadHydrator fetches lead profile fields (name/email/phone/document/account_id)
// for parties that were created with only LeadID — used to backfill Party data
// captured at deal creation, when handlers don't always pass the owner's full
// profile. Production wires *clients.CrmClient; tests can inject a fake.
type PartyLeadHydrator interface {
	GetLead(ctx context.Context, tenantID, leadID string) (*clients.LeadDTO, error)
}

// DealSignerSyncer lets MoveDealStatus auto-heal when the deal.Signers
// projection is stale relative to the contract. ContractService implements
// this; wiring is optional so tests don't need to mock it.
type DealSignerSyncer interface {
	SyncDealSignersFromActiveContract(ctx context.Context, tenantID, dealID string) error
}

// Erros tipados retornados por UpdateStatus quando o deal não satisfaz
// as pré-condições de transição (#412, #416). Handlers HTTP usam
// errors.Is para mapear cada um para HTTP status corretos (409 Conflict,
// 422 Unprocessable, 403 Forbidden):
//
//   - ErrProposalNotApproved: tentar avançar para ANALYSIS/CONTRACT antes
//     de qualquer proposal ser aceita por todas as partes requeridas
//   - ErrPartiesPending: parties obrigatórias sem dados completos
//     (email/document vazio) — assinatura Clicksign falha downstream
//   - ErrSpouseMissing: principal casado sem cônjuge cadastrado
//     (e sem flag NoSpouseDeclared)
//   - ErrApprovalRequired: deal de alto valor exige aprovação por perfil
//     com permission `deals:approve` (admin/gestor/operações);
//     corretor não pode mover sozinho — protege contra fechamento
//     fraudulento ou erro de digitação sem revisão
//
// Mensagens em inglês para uso interno; frontend faz i18n.
var (
	ErrProposalNotApproved = errors.New("proposal must be accepted by all required parties before advancing")
	ErrPartiesPending      = errors.New("required parties have incomplete data (name, email or document missing)")
	ErrSpouseMissing       = errors.New("spouse required before advancing")
	ErrApprovalRequired    = errors.New("deal value exceeds approval threshold — requires deals:approve permission")

	// ErrCrossTenantResourceDenied is returned by Create/CreateWithParties
	// when a deal references a property or lead owned by ANOTHER tenant and
	// the co-brokering pre-conditions are not met: no active partnership, the
	// partnership does not grant the relevant shared scope, or its
	// SharingConfig.AllowCoBrokering is false. The handler maps it to 403.
	ErrCrossTenantResourceDenied = errors.New("cross-tenant resource not operable: no active co-brokering partnership grants access")

	// ErrSharedContentOperateDenied is returned when the cross-tenant branch
	// is taken but the caller lacks the `shared_content:operate` permission.
	// The handler maps it to 403.
	ErrSharedContentOperateDenied = errors.New("permission denied: shared_content:operate required to start a deal with a partner-shared resource")
)

// approvalThresholdBRL é lido uma única vez no init() para evitar parsing
// repetido. Default R$ 500k reflete o que a auditoria E2E J02 #416
// especifica. Tenants que queiram outro valor podem setar
// TOCA_DEAL_APPROVAL_THRESHOLD_BRL no env. Quando ≤ 0 desativa o gate
// (útil para tenants pequenos onde a regra não faz sentido).
//
// TODO(approval-gate): mover para tenant_settings (toca-auth) quando o
// client estiver disponível em toca-deal — env var é fallback global.
var approvalThresholdBRL = readApprovalThreshold()

const defaultApprovalThresholdBRL = 500_000.0

func readApprovalThreshold() float64 {
	raw := os.Getenv("TOCA_DEAL_APPROVAL_THRESHOLD_BRL")
	if raw == "" {
		return defaultApprovalThresholdBRL
	}
	v, err := strconv.ParseFloat(raw, 64)
	if err != nil || v < 0 {
		return defaultApprovalThresholdBRL
	}
	return v
}

// RequiresApproval reporta se um movimento para o status alvo exige a
// permission `deals:approve`. Regra: deals com valor estritamente maior
// que approvalThresholdBRL precisam de aprovação ao entrar em ANALYSIS ou
// CONTRACT (etapas onde a negociação já foi aceita e o próximo passo é
// jurídico/financeiro). Função pura — fácil de testar e usada também
// pelo handler para resposta informativa antes de chamar UpdateStatus.
func RequiresApproval(d *deal.Deal, target deal.Status) bool {
	if d == nil || approvalThresholdBRL <= 0 {
		return false
	}
	if target != deal.StatusAnalysis && target != deal.StatusContract {
		return false
	}
	return d.Value > approvalThresholdBRL
}

type DealService struct {
	repo            deal.Repository
	propertyRepo    PropertyRepository
	leadRepo        LeadRepository
	eventBus        events.EventBus
	storage         storage.Service
	financialClient *clients.FinancialClient
	opsClient       *clients.OpsClient
	calendarClient  *clients.CalendarClient
	commClient      *clients.CommClient
	leadHydrator    PartyLeadHydrator
	signerSyncer    DealSignerSyncer
	crossRepo       CrossTenantLookup
}

// CrossTenantLookup is the subset of repository.CrossTenantRepository the deal
// service needs to authorize a co-brokering deal against a partner-shared
// resource. Declared as an interface here so tests can inject a fake without
// importing the repository package.
type CrossTenantLookup interface {
	PropertyOwnerTenant(ctx context.Context, propertyID string) (string, error)
	LeadOwnerTenant(ctx context.Context, leadID string) (string, error)
	ActivePartnershipBetween(ctx context.Context, companyA, companyB string) (*repository.CrossPartnership, error)
}

// WithCrossRepo wires the cross-schema lookup used to authorize co-brokering
// deals (a deal opened against a property/lead owned by a partner company).
// Optional — when nil, Create rejects any cross-tenant resource exactly as it
// did before this feature (the pre-existing "invalid X for tenant" path).
func (s *DealService) WithCrossRepo(c CrossTenantLookup) *DealService {
	s.crossRepo = c
	return s
}

func NewDealService(repo deal.Repository, propertyRepo PropertyRepository, leadRepo LeadRepository, eventBus events.EventBus, storageService storage.Service) *DealService {
	return &DealService{
		repo:            repo,
		propertyRepo:    propertyRepo,
		leadRepo:        leadRepo,
		eventBus:        eventBus,
		storage:         storageService,
		financialClient: clients.NewFinancialClient(),
		opsClient:       clients.NewOpsClient(),
		calendarClient:  clients.NewCalendarClient(),
		commClient:      clients.NewCommClient(),
		leadHydrator:    clients.NewCrmClient(),
	}
}

// WithLeadHydrator overrides the default CrmClient with a custom hydrator,
// primarily for tests.
func (s *DealService) WithLeadHydrator(h PartyLeadHydrator) *DealService {
	s.leadHydrator = h
	return s
}

// WithSignerSyncer wires the contract-driven re-sync used by MoveDealStatus
// to auto-heal a stale Signers projection before failing the "all required
// signers must sign" gate. Wired in routes.go from ContractService; tests
// that don't need this can leave it nil.
func (s *DealService) WithSignerSyncer(syncer DealSignerSyncer) *DealService {
	s.signerSyncer = syncer
	return s
}

// ReconcileSigners is the operator-triggered recovery for a single deal
// whose Deal.Signers projection drifted from the contract. Exposed as
// POST /api/v1/deals/:id/reconcile-signers so the Esteira "Reconciliar"
// button can force the sync without depending on event redelivery from
// toca-signature. Idempotent.
func (s *DealService) ReconcileSigners(ctx context.Context, tenantID, dealID string) error {
	if s == nil {
		return errors.New("deal service not configured")
	}
	if s.signerSyncer == nil {
		return errors.New("signer syncer not wired")
	}
	if strings.TrimSpace(tenantID) == "" || strings.TrimSpace(dealID) == "" {
		return errors.New("tenant_id and deal_id are required")
	}
	if err := s.signerSyncer.SyncDealSignersFromActiveContract(ctx, tenantID, dealID); err != nil {
		return fmt.Errorf("reconcile signers for deal %s: %w", dealID, err)
	}
	return nil
}

// signersStaleAgainstContract decides whether MoveDealStatus(→CONVERTED)
// should attempt a contract-driven resync before validating. We only resync
// when at least one required signer is still PENDING — happy paths skip the
// extra repo round-trip entirely.
func (s *DealService) signersStaleAgainstContract(d *deal.Deal) bool {
	if s == nil || s.signerSyncer == nil || d == nil {
		return false
	}
	for i := range d.Signers {
		sig := &d.Signers[i]
		if !sig.IsSignerRequired() {
			continue
		}
		if sig.Status != deal.SignerStatusSigned {
			return true
		}
	}
	return false
}

// hydratePartiesFromLeads fills Name/Email/Phone/Document/AccountID for parties
// that were added with only a LeadID. This is the bridge between deal creation
// (which receives bare lead IDs for the owner from the property link, and for
// the customer when the handler doesn't pre-fetch the lead) and the parties
// panel UI, which renders "Cadastro pendente" when Name+Email are empty.
//
// Errors per-party are logged and skipped — a CRM outage must not block deal
// creation; the owner can still be edited manually in the UI later.
func (s *DealService) hydratePartiesFromLeads(ctx context.Context, d *deal.Deal) {
	if s == nil || s.leadHydrator == nil || d == nil {
		return
	}
	for i := range d.Parties {
		p := &d.Parties[i]
		if strings.TrimSpace(p.LeadID) == "" {
			continue
		}
		// Only hydrate parties that are missing the basic identifying fields;
		// fields the caller explicitly set must be preserved.
		hasName := strings.TrimSpace(p.Name) != ""
		hasEmail := strings.TrimSpace(p.Email) != ""
		hasPhone := strings.TrimSpace(p.Phone) != ""
		hasDoc := strings.TrimSpace(p.Document) != ""
		hasAccount := strings.TrimSpace(p.AccountID) != ""
		if hasName && hasEmail && hasPhone && hasDoc && hasAccount {
			continue
		}
		lead, err := s.leadHydrator.GetLead(ctx, d.TenantID, p.LeadID)
		if err != nil || lead == nil {
			continue
		}
		if !hasName && strings.TrimSpace(lead.Name) != "" {
			p.Name = lead.Name
		}
		if !hasEmail && strings.TrimSpace(lead.Email) != "" {
			p.Email = lead.Email
		}
		if !hasPhone && strings.TrimSpace(lead.Phone) != "" {
			p.Phone = lead.Phone
		}
		if !hasDoc && strings.TrimSpace(lead.Documentation) != "" {
			p.Document = lead.Documentation
		}
		if !hasAccount && strings.TrimSpace(lead.AccountID) != "" {
			p.AccountID = lead.AccountID
		}
	}
}

type ClientLeadResponse struct {
	DealID     string `json:"deal_id"`
	TenantID   string `json:"tenant_id"`
	LeadID     string `json:"lead_id,omitempty"`
	AccountID  string `json:"account_id,omitempty"`
	Role       string `json:"role,omitempty"`
	PropertyID string `json:"property_id,omitempty"`
}

func (s *DealService) GetMyLeads(ctx context.Context, accountID string) ([]ClientLeadResponse, error) {
	deals, err := s.repo.FindByPartyAccountID(ctx, accountID)
	if err != nil {
		return nil, err
	}
	out := make([]ClientLeadResponse, 0)
	for _, d := range deals {
		leadID := ""
		role := ""
		for _, p := range d.Parties {
			if p.AccountID == accountID {
				leadID = p.LeadID
				role = string(p.Role)
				break
			}
		}
		if leadID == "" {
			leadID = d.CustomerID
		}
		out = append(out, ClientLeadResponse{
			DealID:     d.ID,
			TenantID:   d.TenantID,
			LeadID:     leadID,
			AccountID:  accountID,
			Role:       role,
			PropertyID: d.PropertyID,
		})
	}
	return out, nil
}

// PartyProfileHints bundles caller-supplied profile data so the service can
// populate Party.Name/Email/Phone/Document/AccountID up front instead of
// relying on the CRM hydration fallback (which can silently no-op if
// INTERNAL_API_KEY / CRM_SERVICE_URL aren't configured, or if the CRM call
// times out). Empty fields are ignored — they don't overwrite values supplied
// by other sources.
type PartyProfileHints struct {
	Name      string
	Email     string
	Phone     string
	Document  string
	AccountID string
}

// coBrokeringDecision is the outcome of the cross-tenant resource check.
type coBrokeringDecision struct {
	coBrokering     bool
	sourceCompanyID string
}

// errCrossRepoUnavailable is an INTERNAL sentinel: the cross-schema repo is
// not wired (tests, or a deployment without the feature). Callers treat it as
// "cannot authorize cross-tenant" and fall back to the pre-existing
// "invalid X for tenant" rejection — preserving the original security gate.
var errCrossRepoUnavailable = errors.New("cross-tenant lookup not configured")

// authorizeCrossTenantProperty checks a property that does not belong to the
// caller tenant. It returns a decision with coBrokering=true when an active
// partnership between the two companies grants the shared_portfolio scope and
// AllowCoBrokering is on; otherwise it returns ErrCrossTenantResourceDenied.
//
// allowOperate carries the caller's `shared_content:operate` permission — when
// the cross-tenant branch is genuinely taken but allowOperate is false, the
// call is rejected with ErrSharedContentOperateDenied.
func (s *DealService) authorizeCrossTenantProperty(ctx context.Context, propertyID, callerTenantID string, allowOperate bool) (coBrokeringDecision, error) {
	if s.crossRepo == nil {
		return coBrokeringDecision{}, errCrossRepoUnavailable
	}
	ownerTenant, err := s.crossRepo.PropertyOwnerTenant(ctx, propertyID)
	if err != nil || ownerTenant == "" {
		// Property genuinely does not exist anywhere — fall back to the
		// legacy "invalid property_id" rejection.
		return coBrokeringDecision{}, errCrossRepoUnavailable
	}
	if ownerTenant == callerTenantID {
		// Same tenant after all (property repo just didn't surface it) —
		// not a cross-company deal.
		return coBrokeringDecision{}, nil
	}
	p, err := s.crossRepo.ActivePartnershipBetween(ctx, callerTenantID, ownerTenant)
	if err != nil {
		return coBrokeringDecision{}, err
	}
	if p == nil || !p.GrantsScope("shared_portfolio") || !p.Sharing.AllowCoBrokering {
		return coBrokeringDecision{}, ErrCrossTenantResourceDenied
	}
	if !allowOperate {
		return coBrokeringDecision{}, ErrSharedContentOperateDenied
	}
	return coBrokeringDecision{coBrokering: true, sourceCompanyID: ownerTenant}, nil
}

// authorizeCrossTenantLead is the lead-shared counterpart of
// authorizeCrossTenantProperty: it requires the partnership to grant the
// `leads` scope (instead of shared_portfolio).
func (s *DealService) authorizeCrossTenantLead(ctx context.Context, leadID, callerTenantID string, allowOperate bool) (coBrokeringDecision, error) {
	if s.crossRepo == nil {
		return coBrokeringDecision{}, errCrossRepoUnavailable
	}
	ownerTenant, err := s.crossRepo.LeadOwnerTenant(ctx, leadID)
	if err != nil || ownerTenant == "" {
		return coBrokeringDecision{}, errCrossRepoUnavailable
	}
	if ownerTenant == callerTenantID {
		return coBrokeringDecision{}, nil
	}
	p, err := s.crossRepo.ActivePartnershipBetween(ctx, callerTenantID, ownerTenant)
	if err != nil {
		return coBrokeringDecision{}, err
	}
	if p == nil || !p.GrantsScope("leads") || !p.Sharing.AllowCoBrokering {
		return coBrokeringDecision{}, ErrCrossTenantResourceDenied
	}
	if !allowOperate {
		return coBrokeringDecision{}, ErrSharedContentOperateDenied
	}
	return coBrokeringDecision{coBrokering: true, sourceCompanyID: ownerTenant}, nil
}

func (s *DealService) Create(
	ctx context.Context,
	dealType deal.Type,
	propertyID, ownerID, customerID, brokerID, leadID string,
	value float64,
	tenantID string,
	customerName, customerEmail, customerAccountID, customerRole string,
	ownerHints PartyProfileHints,
	allowCrossTenantOperate bool,
) (*deal.Deal, error) {
	// Cross-tenant validation gate. Without this, a tenant could create a deal
	// referencing a property or lead that belongs to a different tenant by
	// passing a forged ID — a real risk because Deal stores foreign IDs as
	// plain strings (not FKs to a single shared schema).
	//
	// When a property/lead does NOT belong to the caller tenant the deal is
	// rejected UNLESS an active co-brokering partnership grants access — in
	// which case the deal is flagged CoBrokering and SourceCompanyID is set.
	//
	// We validate eagerly (before deal.New) so domain validation errors only
	// surface for genuinely well-formed requests. Repos may be nil in tests;
	// when nil we skip — production wiring always passes them.
	coBrokering := false
	sourceCompanyID := ""
	if s.propertyRepo != nil && strings.TrimSpace(propertyID) != "" {
		if _, err := s.propertyRepo.GetSummaryByID(ctx, tenantID, propertyID, dealType); err != nil {
			// Property is not in the caller tenant — allow only if a
			// co-brokering partnership authorizes it.
			decision, authErr := s.authorizeCrossTenantProperty(ctx, strings.TrimSpace(propertyID), tenantID, allowCrossTenantOperate)
			if authErr != nil {
				if errors.Is(authErr, ErrCrossTenantResourceDenied) || errors.Is(authErr, ErrSharedContentOperateDenied) {
					return nil, authErr
				}
				return nil, fmt.Errorf("invalid property_id for tenant: %w", err)
			}
			if decision.coBrokering {
				coBrokering = true
				sourceCompanyID = decision.sourceCompanyID
			}
		}
	}
	if s.leadRepo != nil {
		// De-duplicate lookups: ownerID, customerID and leadID often coincide.
		seen := map[string]struct{}{}
		check := func(label, id string) error {
			id = strings.TrimSpace(id)
			if id == "" {
				return nil
			}
			if _, ok := seen[id]; ok {
				return nil
			}
			seen[id] = struct{}{}
			ok, err := s.leadRepo.Exists(ctx, tenantID, id)
			if err != nil {
				return fmt.Errorf("validating %s: %w", label, err)
			}
			if !ok {
				// Lead is not in the caller tenant. The lead-shared
				// co-brokering path applies only to the lead_id itself —
				// owner/customer leads are deal-local and must belong to
				// the caller. So only lead_id gets the partnership check.
				if label == "lead_id" {
					decision, authErr := s.authorizeCrossTenantLead(ctx, id, tenantID, allowCrossTenantOperate)
					if authErr != nil {
						if errors.Is(authErr, ErrCrossTenantResourceDenied) || errors.Is(authErr, ErrSharedContentOperateDenied) {
							return authErr
						}
						return fmt.Errorf("invalid %s for tenant: lead %s not found", label, id)
					}
					if decision.coBrokering {
						coBrokering = true
						if sourceCompanyID == "" {
							sourceCompanyID = decision.sourceCompanyID
						}
					}
					return nil
				}
				return fmt.Errorf("invalid %s for tenant: lead %s not found", label, id)
			}
			return nil
		}
		if err := check("owner_id", ownerID); err != nil {
			return nil, err
		}
		if err := check("customer_id", customerID); err != nil {
			return nil, err
		}
		if err := check("lead_id", leadID); err != nil {
			return nil, err
		}
	}

	d, err := deal.New(dealType, propertyID, ownerID, customerID, brokerID, value, tenantID)
	if err != nil {
		return nil, err
	}
	if coBrokering {
		d.CoBrokering = true
		d.SourceCompanyID = sourceCompanyID
	}

	// Override lead ID if explicitly provided (e.g., after lead/customer separation)
	if leadID != "" {
		d.LeadID = leadID
	}

	_ = d.AddParty(deal.Party{
		LeadID:    ownerID,
		Role:      deal.PartyRoleOwner,
		IsPrimary: true,
		Name:      ownerHints.Name,
		Email:     ownerHints.Email,
		Phone:     ownerHints.Phone,
		Document:  ownerHints.Document,
		AccountID: ownerHints.AccountID,
	})

	customerPartyRole := deal.PartyRoleTenant
	if dealType == deal.TypeSale {
		customerPartyRole = deal.PartyRoleBuyer
	}
	customerPartyLeadID := d.LeadID
	if customerPartyLeadID == "" {
		customerPartyLeadID = customerID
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
			for i := range d.Signers {
				if d.Signers[i].Email == customerEmail {
					d.Signers[i].AccountID = customerAccountID
					if partyIdx := findPartyIndexByID(d.Parties, d.Signers[i].ID); partyIdx != -1 {
						d.Parties[partyIdx].AccountID = customerAccountID
						d.Parties[partyIdx].LeadID = customerPartyLeadID
					}
					break
				}
			}
		}
	} else {
		_ = d.AddParty(deal.Party{
			LeadID:    customerPartyLeadID,
			Role:      customerPartyRole,
			IsPrimary: true,
		})
	}

	// Backfill Name/Email/Phone/Document/AccountID on parties that were added
	// with bare LeadIDs (owner pulled from property.owners, and the customer
	// when no name/email was supplied). Without this, the parties panel
	// renders "Cadastro pendente" even though the lead profile is known.
	s.hydratePartiesFromLeads(ctx, d)
	ensureSignersFromParties(d)

	if err := s.repo.Create(ctx, d); err != nil {
		return nil, err
	}

	// Publish DealCreated event
	if s.eventBus != nil {
		customerAccountID := ""
		for _, signer := range d.Signers {
			if signer.AccountID != "" {
				customerAccountID = signer.AccountID
				break
			}
		}
		evt := DealCreatedEvent{
			DealID:            d.ID,
			TenantID:          d.TenantID,
			PropertyID:        d.PropertyID,
			Status:            d.Status,
			CustomerAccountID: customerAccountID,
			BrokerID:          d.BrokerID,
			Timestamp:         time.Now(),
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue deal.created event for deal=%s: %v", d.ID, err)
		}
	}
	// Cross-company co-brokering deal — notify the resource owner company.
	s.publishPartnerDealInitiated(ctx, d, leadID)
	audit.Record(ctx, audit.Entry{
		Action:     "create",
		EntityType: "Deal",
		EntityID:   d.ID,
		After: map[string]any{
			"status":      string(d.Status),
			"type":        string(d.Type),
			"property_id": d.PropertyID,
			"broker_id":   d.BrokerID,
			"value":       d.Value,
		},
	})

	return d, nil
}

// publishPartnerDealInitiated emits partner.deal_initiated when a deal was
// opened against a partner-shared resource (CoBrokering=true). Best-effort —
// a publish failure is logged but never fails deal creation. resourceLeadID is
// the lead_id supplied to Create; when it differs from the deal's own
// owner/customer leads it identifies the shared lead the deal started from.
func (s *DealService) publishPartnerDealInitiated(ctx context.Context, d *deal.Deal, resourceLeadID string) {
	if s.eventBus == nil || d == nil || !d.CoBrokering {
		return
	}
	// The shared resource is the property when the deal carries one,
	// otherwise the shared lead.
	resourceType := "property"
	resourceID := d.PropertyID
	if strings.TrimSpace(resourceID) == "" {
		resourceType = "lead"
		resourceID = strings.TrimSpace(resourceLeadID)
		if resourceID == "" {
			resourceID = d.LeadID
		}
	}
	evt := contracts.PartnerDealInitiatedEvent{
		Data: contracts.PartnerDealInitiatedEventPayload{
			DealID:            d.ID,
			ResourceType:      resourceType,
			ResourceID:        resourceID,
			InitiatorTenantID: d.TenantID,
			OwnerTenantID:     d.SourceCompanyID,
			CreatedAt:         time.Now().UTC().Format(time.RFC3339),
		},
	}
	if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
		log.Printf("WARN: failed to enqueue partner.deal_initiated event for deal=%s: %v", d.ID, err)
	}
}

func findPartyIndexByID(parties []deal.Party, partyID string) int {
	for i := range parties {
		if parties[i].ID == partyID {
			return i
		}
	}
	return -1
}

func signatoryRoleFromPartyRole(dealType deal.Type, role deal.PartyRole) (deal.SignatoryRole, bool) {
	switch role {
	case deal.PartyRoleSpouse:
		return deal.SignatoryRoleConjuge, true
	case deal.PartyRoleAttorney:
		return deal.SignatoryRoleProcurador, true
	case deal.PartyRoleLegalRep:
		return deal.SignatoryRoleRepLegal, true
	case deal.PartyRoleGuardian:
		return deal.SignatoryRoleTutor, true
	case deal.PartyRoleCurator:
		return deal.SignatoryRoleCurador, true
	}
	switch dealType {
	case deal.TypeSale:
		switch role {
		case deal.PartyRoleBuyer:
			return deal.SignatoryRoleComprador, true
		case deal.PartyRoleOwner:
			return deal.SignatoryRoleVendedor, true
		case deal.PartyRoleGuarantor:
			return deal.SignatoryRoleAvalista, true
		case deal.PartyRoleWitness:
			return deal.SignatoryRoleTestemunha, true
		default:
			return "", false
		}
	case deal.TypeRent:
		switch role {
		case deal.PartyRoleTenant:
			return deal.SignatoryRoleLocatario, true
		case deal.PartyRoleOwner:
			return deal.SignatoryRoleLocador, true
		case deal.PartyRoleGuarantor:
			return deal.SignatoryRoleFiador, true
		case deal.PartyRoleWitness:
			return deal.SignatoryRoleTestemunha, true
		default:
			return "", false
		}
	default:
		return "", false
	}
}

func ensureSignersFromParties(d *deal.Deal) {
	if d == nil {
		return
	}
	for _, p := range d.Parties {
		if strings.TrimSpace(p.Name) == "" || strings.TrimSpace(p.Email) == "" {
			continue
		}
		if p.ID != "" {
			exists := false
			for i := range d.Signers {
				if d.Signers[i].ID == p.ID {
					exists = true
					break
				}
			}
			if exists {
				continue
			}
		}
		sr, ok := signatoryRoleFromPartyRole(d.Type, p.Role)
		if !ok {
			continue
		}
		_ = d.AddSigner(p.Name, p.Email, sr)
		if p.AccountID != "" {
			for i := range d.Signers {
				if d.Signers[i].Email == p.Email {
					d.Signers[i].AccountID = p.AccountID
					if partyIdx := findPartyIndexByID(d.Parties, d.Signers[i].ID); partyIdx != -1 {
						d.Parties[partyIdx].AccountID = p.AccountID
						if d.Parties[partyIdx].LeadID == "" && p.LeadID != "" {
							d.Parties[partyIdx].LeadID = p.LeadID
						}
					}
					break
				}
			}
		}
	}
}

func (s *DealService) CreateWithParties(
	ctx context.Context,
	dealType deal.Type,
	propertyID, ownerID, customerID, brokerID, leadID string,
	value float64,
	tenantID string,
	parties []deal.Party,
	ownerHints PartyProfileHints,
	allowCrossTenantOperate bool,
) (*deal.Deal, error) {
	// Cross-company co-brokering check for the property the deal carries.
	// CreateWithParties historically skipped the cross-tenant property gate;
	// here we only ACT on it when the property is genuinely owned by another
	// tenant — same-tenant deals are unaffected. crossRepo nil → skip (tests).
	coBrokering := false
	sourceCompanyID := ""
	if s.crossRepo != nil && strings.TrimSpace(propertyID) != "" {
		ownerTenant, lookupErr := s.crossRepo.PropertyOwnerTenant(ctx, strings.TrimSpace(propertyID))
		if lookupErr == nil && ownerTenant != "" && ownerTenant != tenantID {
			decision, authErr := s.authorizeCrossTenantProperty(ctx, strings.TrimSpace(propertyID), tenantID, allowCrossTenantOperate)
			if authErr != nil {
				return nil, authErr
			}
			if decision.coBrokering {
				coBrokering = true
				sourceCompanyID = decision.sourceCompanyID
			}
		}
	}

	d, err := deal.New(dealType, propertyID, ownerID, customerID, brokerID, value, tenantID)
	if err != nil {
		return nil, err
	}
	if coBrokering {
		d.CoBrokering = true
		d.SourceCompanyID = sourceCompanyID
	}

	if leadID != "" {
		d.LeadID = leadID
	}

	for _, p := range parties {
		if err := d.AddParty(p); err != nil {
			return nil, err
		}
	}

	if d.PrimaryByRole(deal.PartyRoleOwner) == nil && ownerID != "" {
		_ = d.AddParty(deal.Party{
			LeadID:    ownerID,
			Role:      deal.PartyRoleOwner,
			IsPrimary: true,
			Name:      ownerHints.Name,
			Email:     ownerHints.Email,
			Phone:     ownerHints.Phone,
			Document:  ownerHints.Document,
			AccountID: ownerHints.AccountID,
		})
	}

	customerPartyRole := deal.PartyRoleTenant
	if dealType == deal.TypeSale {
		customerPartyRole = deal.PartyRoleBuyer
	}
	customerPartyLeadID := d.LeadID
	if customerPartyLeadID == "" {
		customerPartyLeadID = customerID
	}
	if d.PrimaryByRole(customerPartyRole) == nil && customerPartyLeadID != "" {
		_ = d.AddParty(deal.Party{LeadID: customerPartyLeadID, Role: customerPartyRole, IsPrimary: true})
	}

	// Hydrate any party that was supplied with only a LeadID so the parties
	// panel renders the lead profile instead of "Cadastro pendente".
	s.hydratePartiesFromLeads(ctx, d)

	for _, p := range d.Parties {
		if strings.TrimSpace(p.Name) == "" || strings.TrimSpace(p.Email) == "" {
			continue
		}
		sr, ok := signatoryRoleFromPartyRole(dealType, p.Role)
		if !ok {
			continue
		}
		if err := d.AddSigner(p.Name, p.Email, sr); err != nil {
			return nil, err
		}
		if p.AccountID != "" {
			for i := range d.Signers {
				if d.Signers[i].Email == p.Email {
					d.Signers[i].AccountID = p.AccountID
					if partyIdx := findPartyIndexByID(d.Parties, d.Signers[i].ID); partyIdx != -1 {
						d.Parties[partyIdx].AccountID = p.AccountID
						if d.Parties[partyIdx].LeadID == "" && p.LeadID != "" {
							d.Parties[partyIdx].LeadID = p.LeadID
						}
					}
					break
				}
			}
		}
	}

	d.SyncLegacyIDsFromParties()

	if err := s.repo.Create(ctx, d); err != nil {
		return nil, err
	}

	if s.eventBus != nil {
		customerAccountID := ""
		for _, signer := range d.Signers {
			if signer.AccountID != "" {
				customerAccountID = signer.AccountID
				break
			}
		}
		evt := DealCreatedEvent{
			DealID:            d.ID,
			TenantID:          d.TenantID,
			PropertyID:        d.PropertyID,
			Status:            d.Status,
			CustomerAccountID: customerAccountID,
			BrokerID:          d.BrokerID,
			Timestamp:         time.Now(),
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue deal.created event for deal=%s: %v", d.ID, err)
		}
	}
	// Cross-company co-brokering deal — notify the resource owner company.
	s.publishPartnerDealInitiated(ctx, d, leadID)
	audit.Record(ctx, audit.Entry{
		Action:     "create",
		EntityType: "Deal",
		EntityID:   d.ID,
		After: map[string]any{
			"status":      string(d.Status),
			"type":        string(d.Type),
			"property_id": d.PropertyID,
			"broker_id":   d.BrokerID,
			"value":       d.Value,
		},
		Metadata: map[string]any{"path": "CreateWithParties"},
	})

	return d, nil
}

func (s *DealService) getDealByScope(ctx context.Context, tenantID, id, brokerID string) (*deal.Deal, error) {
	if brokerID != "" {
		return s.repo.GetByIDScoped(ctx, tenantID, id, brokerID)
	}
	return s.repo.GetByID(ctx, tenantID, id)
}

func (s *DealService) GetByID(ctx context.Context, tenantID, id, brokerID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, id, brokerID)
	if err != nil {
		return nil, err
	}

	d.EnsurePartiesFromLegacy()
	ensureSignersFromParties(d)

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
			url, err := s.storage.GetPresignedURL(ctx, "toca-documents", item.StorageKey, presignedURLTTL)
			if err == nil && url != "" {
				item.FileURL = url
			}
		}
	}
}

func (s *DealService) List(ctx context.Context, tenantID string, limit, offset int64, brokerID string) ([]*deal.Deal, int64, error) {
	if brokerID != "" {
		return s.repo.ListScoped(ctx, tenantID, brokerID, limit, offset)
	}
	return s.repo.List(ctx, tenantID, limit, offset)
}

func (s *DealService) ListByCustomerIDs(ctx context.Context, tenantID string, customerIDs []string, limit, offset int64, brokerID string) ([]*deal.Deal, int64, error) {
	if brokerID != "" {
		return s.repo.ListByCustomerIDsScoped(ctx, tenantID, brokerID, customerIDs, limit, offset)
	}
	return s.repo.ListByCustomerIDs(ctx, tenantID, customerIDs, limit, offset)
}

func (s *DealService) Search(ctx context.Context, tenantID string, filter deal.DealFilter, brokerScopeID string) ([]*deal.Deal, int64, error) {
	filter.BrokerScopeID = brokerScopeID
	return s.repo.Search(ctx, tenantID, filter)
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

	var interest interface{}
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

func (s *DealService) ListMyChannels(ctx context.Context, accountID string) ([]*clients.ChannelResponse, error) {
	return s.commClient.ListChannelsByParticipant(ctx, accountID)
}

func (s *DealService) GetMyDealChannel(ctx context.Context, accountID, email, dealID string) (*clients.ChannelResponse, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	var participants []string
	participants = append(participants, accountID)

	tenantID, err := domain.NewTenantID(foundDeal.TenantID)
	if err != nil {
		return nil, fmt.Errorf("deal %s has invalid tenant_id: %w", foundDeal.ID, err)
	}

	req := clients.EnsureChannelRequest{
		TenantID:     tenantID,
		DealID:       foundDeal.ID,
		Participants: participants,
	}

	return s.commClient.EnsureChannelForDeal(ctx, req)
}

func (s *DealService) GetMyDealAppointments(ctx context.Context, accountID, email, dealID string) ([]*clients.Appointment, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	// Use internal client without forcing tenant logic if calendar supports it
	return s.calendarClient.ListAppointmentsByDeal(ctx, foundDeal.ID)
}

func (s *DealService) GetMyDealCharges(ctx context.Context, accountID, email, dealID string) ([]*clients.Charge, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	role := string(deal.SignatoryRoleLocatario)
	// Find customer role
	for _, signer := range foundDeal.Signers {
		if signer.AccountID == accountID || signer.Email == email {
			role = string(signer.Role)
			break
		}
	}

	return s.financialClient.ListChargesByCustomer(ctx, foundDeal.ID, accountID, role)
}

func (s *DealService) ListMyDealFavorites(ctx context.Context, accountID, email, dealID string) ([]string, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	d, err := s.repo.GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	var out []string
	for _, f := range d.Favorites {
		if f.AccountID == accountID {
			out = append(out, f.PropertyID)
		}
	}
	return out, nil
}

func (s *DealService) AddMyDealFavorite(ctx context.Context, accountID, email, dealID, propertyID string) (*deal.Deal, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(propertyID) == "" {
		return nil, errors.New("property_id is required")
	}

	d, err := s.repo.GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	for _, f := range d.Favorites {
		if f.AccountID == accountID && f.PropertyID == propertyID {
			return d, nil
		}
	}

	d.Favorites = append(d.Favorites, deal.Favorite{
		PropertyID: propertyID,
		AccountID:  accountID,
		CreatedAt:  time.Now(),
	})
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) RemoveMyDealFavorite(ctx context.Context, accountID, email, dealID, propertyID string) (*deal.Deal, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(propertyID) == "" {
		return nil, errors.New("property_id is required")
	}

	d, err := s.repo.GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	var filtered []deal.Favorite
	for _, f := range d.Favorites {
		if f.AccountID == accountID && f.PropertyID == propertyID {
			continue
		}
		filtered = append(filtered, f)
	}
	d.Favorites = filtered
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) SearchMyDealProperties(ctx context.Context, accountID, email, dealID string, params repository.SearchParams) ([]*portal.PropertySummary, error) {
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

func (s *DealService) GetMyDealMaintenanceTickets(ctx context.Context, accountID, email, dealID string) ([]*portal.MaintenanceTicket, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	tickets, err := s.opsClient.ListMaintenanceTicketsByProperty(ctx, foundDeal.PropertyID)
	if err != nil {
		return nil, err
	}

	out := make([]*portal.MaintenanceTicket, 0, len(tickets))
	for _, t := range tickets {
		if t == nil {
			continue
		}
		attachments, err := s.presignAttachmentKeys(ctx, "toca-documents", t.Attachments)
		if err != nil {
			return nil, err
		}
		out = append(out, &portal.MaintenanceTicket{
			ID:            t.ID,
			Type:          t.Type,
			Category:      t.Category,
			Status:        t.Status,
			Priority:      t.Priority,
			Description:   t.Description,
			Attachments:   attachments,
			PropertyTitle: t.PropertyTitle,
			CreatedAt:     t.CreatedAt,
			CompletedAt:   t.CompletedAt,
		})
	}
	return out, nil
}

func (s *DealService) CreateMyDealMaintenanceTicket(ctx context.Context, accountID, email, name, dealID string, req portal.CreateMaintenanceTicketRequest) (*portal.MaintenanceTicket, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	if strings.TrimSpace(req.Description) == "" {
		return nil, errors.New("description is required")
	}

	clientReq := clients.CreateMaintenanceTicketRequest{
		TenantID:      foundDeal.TenantID,
		Type:          strings.TrimSpace(req.Type),
		Category:      strings.TrimSpace(req.Category),
		PropertyID:    foundDeal.PropertyID,
		PropertyTitle: "",
		Requester:     name,
		Status:        "Em Análise",
		Priority:      strings.TrimSpace(req.Priority),
		Description:   strings.TrimSpace(req.Description),
		Attachments:   req.Attachments,
	}

	if clientReq.Type == "" {
		clientReq.Type = "Manutenção"
	}
	if clientReq.Category == "" {
		clientReq.Category = "Geral"
	}
	if clientReq.Priority == "" {
		clientReq.Priority = "Media"
	}
	if strings.TrimSpace(name) == "" {
		clientReq.Requester = email
	}

	ticket, err := s.opsClient.CreateMaintenanceTicket(ctx, clientReq)
	if err != nil {
		return nil, err
	}

	if s.eventBus != nil {
		evt := ClientTicketCreatedEvent{
			TicketID:          ticket.ID,
			DealID:            foundDeal.ID,
			TenantID:          foundDeal.TenantID,
			PropertyID:        foundDeal.PropertyID,
			CustomerAccountID: accountID,
			Priority:          ticket.Priority,
			Category:          ticket.Category,
			Timestamp:         time.Now(),
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue client.ticket.created event for ticket=%s: %v", ticket.ID, err)
		}
	}

	attachments, err := s.presignAttachmentKeys(ctx, "toca-documents", ticket.Attachments)
	if err != nil {
		return nil, err
	}
	return &portal.MaintenanceTicket{
		ID:            ticket.ID,
		Type:          ticket.Type,
		Category:      ticket.Category,
		Status:        ticket.Status,
		Priority:      ticket.Priority,
		Description:   ticket.Description,
		Attachments:   attachments,
		PropertyTitle: ticket.PropertyTitle,
		CreatedAt:     ticket.CreatedAt,
		CompletedAt:   ticket.CompletedAt,
	}, nil
}

func (s *DealService) presignAttachmentKeys(ctx context.Context, bucket string, keys []string) ([]string, error) {
	if len(keys) == 0 {
		return nil, nil
	}
	if s.storage == nil {
		return keys, nil
	}
	out := make([]string, 0, len(keys))
	for _, k := range keys {
		k = strings.TrimSpace(k)
		if k == "" {
			continue
		}
		url, err := s.storage.GetPresignedURL(ctx, bucket, k, presignedURLTTL)
		if err != nil {
			return nil, err
		}
		out = append(out, url)
	}
	return out, nil
}

func (s *DealService) presignTicketCommentAttachments(ctx context.Context, t *clients.Ticket) error {
	if t == nil || len(t.Comments) == 0 {
		return nil
	}
	for i := range t.Comments {
		attachments, err := s.presignAttachmentKeys(ctx, "toca-documents", t.Comments[i].Attachments)
		if err != nil {
			return err
		}
		t.Comments[i].Attachments = attachments
	}
	return nil
}

func (s *DealService) GetMyDealTickets(ctx context.Context, accountID, email, dealID string) ([]*clients.Ticket, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	tickets, err := s.opsClient.ListTicketsByRequester(ctx, foundDeal.TenantID, accountID)
	if err != nil {
		return nil, err
	}

	filtered := []*clients.Ticket{}
	for _, t := range tickets {
		if t != nil && t.DealID == foundDeal.ID {
			// Privacy guard idem GetMyTicket: striping notas internas antes
			// de presignar attachments (evita gerar URL de anexo interno).
			t.Comments = filterPublicTicketComments(t.Comments)
			if err := s.presignTicketCommentAttachments(ctx, t); err != nil {
				return nil, err
			}
			filtered = append(filtered, t)
		}
	}
	return filtered, nil
}

func (s *DealService) CreateMyDealTicket(ctx context.Context, accountID, email, name, dealID string, req portal.CreateTicketRequest) (*clients.Ticket, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	if strings.TrimSpace(req.Subject) == "" {
		return nil, errors.New("subject is required")
	}
	if strings.TrimSpace(req.Description) == "" {
		return nil, errors.New("description is required")
	}

	tType := strings.TrimSpace(req.Type)
	if tType == "" {
		tType = "support"
	}
	category := strings.TrimSpace(req.Category)
	if category == "" {
		category = "general"
	}
	priority := strings.TrimSpace(req.Priority)
	if priority == "" {
		priority = "medium"
	}

	t, err := s.opsClient.CreateTicket(ctx, foundDeal.TenantID, clients.CreateTicketRequest{
		DealID:             foundDeal.ID,
		PropertyID:         foundDeal.PropertyID,
		Type:               tType,
		Category:           category,
		Subject:            strings.TrimSpace(req.Subject),
		Description:        strings.TrimSpace(req.Description),
		Priority:           priority,
		RequesterAccountID: accountID,
		RequesterName:      name,
		RequesterEmail:     email,
	})
	if err != nil {
		return nil, err
	}
	return t, nil
}

func (s *DealService) GetMyTicket(ctx context.Context, accountID, email, ticketID string) (*clients.Ticket, error) {
	deals, err := s.repo.FindBySignerIdentity(ctx, accountID, email)
	if err != nil {
		return nil, err
	}

	seen := map[string]bool{}
	for _, d := range deals {
		if d == nil || d.TenantID == "" {
			continue
		}
		if seen[d.TenantID] {
			continue
		}
		seen[d.TenantID] = true
		t, err := s.opsClient.GetTicketByID(ctx, d.TenantID, ticketID)
		if err != nil {
			continue
		}
		if t != nil && t.RequesterAccountID == accountID {
			// Privacy guard: o portal cliente nunca deve enxergar notas
			// internas (operadores comentam questões privadas — ex.: "ligar
			// para o jurídico antes de responder"). Stripamos antes de
			// presignar attachments para evitar gerar URLs de arquivos
			// anexados em notas internas.
			t.Comments = filterPublicTicketComments(t.Comments)
			if err := s.presignTicketCommentAttachments(ctx, t); err != nil {
				return nil, err
			}
			return t, nil
		}
	}
	return nil, errors.New("ticket not found or access denied")
}

// filterPublicTicketComments retorna apenas comentários com visibilidade
// pública (ou vazia, considerada pública por backward-compat com comentários
// legacy criados antes da feature). Usado pelas rotas /client-portal/* para
// nunca vazar notas internas do operador para o requester.
func filterPublicTicketComments(comments []clients.TicketComment) []clients.TicketComment {
	out := make([]clients.TicketComment, 0, len(comments))
	for _, c := range comments {
		// Vazio = legacy = public (preserva comentários antigos)
		if c.Visibility == "" || c.Visibility == "public" {
			out = append(out, c)
		}
	}
	return out
}

func (s *DealService) AddMyTicketComment(ctx context.Context, accountID, email, name, ticketID string, req portal.AddTicketCommentRequest) (*clients.TicketComment, error) {
	t, err := s.GetMyTicket(ctx, accountID, email, ticketID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.Content) == "" {
		return nil, errors.New("content is required")
	}

	comment, err := s.opsClient.AddTicketComment(ctx, t.TenantID, t.ID, clients.AddTicketCommentRequest{
		AuthorID:   accountID,
		AuthorName: name,
		AuthorType: "client",
		// Forçamos "public" — o portal cliente nunca pode marcar uma nota
		// como interna, mesmo se o frontend tentar enviar visibility=internal.
		Visibility:  "public",
		Content:     strings.TrimSpace(req.Content),
		Attachments: req.Attachments,
		// Issue #453: idempotency token propaga do portal para o ops.
		// Frontend gera UUID v4 por clique no botão "Enviar"; retry de
		// rede com o mesmo crid retorna o existing em vez de duplicar.
		ClientRequestID: strings.TrimSpace(req.ClientRequestID),
	})
	if err != nil {
		return nil, err
	}
	if comment != nil {
		attachments, err := s.presignAttachmentKeys(ctx, "toca-documents", comment.Attachments)
		if err != nil {
			return nil, err
		}
		comment.Attachments = attachments
	}
	return comment, nil
}

func (s *DealService) CreateMyDealAppointment(ctx context.Context, accountID, email, name, dealID string, req portal.CreateAppointmentRequest) (*clients.Appointment, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	if strings.TrimSpace(req.Date) == "" || strings.TrimSpace(req.Time) == "" || strings.TrimSpace(req.EndTime) == "" {
		return nil, errors.New("date, time and end_time are required")
	}

	normalizeAppointmentType := func(raw string) string {
		v := strings.TrimSpace(raw)
		if v == "" {
			return ""
		}
		switch strings.ToUpper(v) {
		case "VISIT", "VISITA":
			return "Visita"
		case "MEETING", "REUNIAO", "REUNIÃO":
			return "Reuniao"
		case "INSPECTION", "VISTORIA":
			return "Vistoria"
		case "SIGNATURE", "ASSINATURA":
			return "Assinatura"
		case "CALL", "LIGACAO", "LIGAÇÃO":
			return "Ligacao"
		case "REMINDER", "LEMBRETE":
			return "Lembrete"
		case "OTHER", "OUTRO":
			return "Outro"
		default:
			return v
		}
	}

	formatPropertyLabel := func(p *portal.PropertySummary) string {
		if p == nil {
			return ""
		}
		parts := make([]string, 0, 3)
		title := strings.TrimSpace(p.Title)
		if title != "" {
			parts = append(parts, title)
		}
		address := strings.TrimSpace(p.Address)
		if address != "" {
			parts = append(parts, address)
		}
		location := make([]string, 0, 3)
		if strings.TrimSpace(p.Neighborhood) != "" {
			location = append(location, strings.TrimSpace(p.Neighborhood))
		}
		if strings.TrimSpace(p.City) != "" {
			location = append(location, strings.TrimSpace(p.City))
		}
		if strings.TrimSpace(p.State) != "" {
			location = append(location, strings.TrimSpace(p.State))
		}
		if len(location) > 0 {
			parts = append(parts, strings.Join(location, ", "))
		}
		return strings.Join(parts, " · ")
	}

	tenantID, err := domain.NewTenantID(foundDeal.TenantID)
	if err != nil {
		return nil, fmt.Errorf("deal %s has invalid tenant_id: %w", foundDeal.ID, err)
	}

	propertyLabel := ""
	if s.propertyRepo != nil && foundDeal.PropertyID != "" {
		if summary, err := s.propertyRepo.GetSummaryByID(ctx, foundDeal.TenantID, foundDeal.PropertyID, foundDeal.Type); err == nil && summary != nil {
			propertyLabel = formatPropertyLabel(summary)
		}
	}

	clientReq := clients.CreateAppointmentRequest{
		TenantID:          tenantID,
		Title:             strings.TrimSpace(req.Title),
		Date:              strings.TrimSpace(req.Date),
		Time:              strings.TrimSpace(req.Time),
		EndTime:           strings.TrimSpace(req.EndTime),
		Type:              normalizeAppointmentType(req.Type),
		Priority:          "Media",
		Client:            strings.TrimSpace(name),
		LeadID:            foundDeal.CustomerID,
		CustomerAccountID: accountID,
		DealID:            foundDeal.ID,
		PropertyID:        foundDeal.PropertyID,
		Property:          propertyLabel,
		Agent:             "Portal",
		AgentID:           foundDeal.BrokerID,
		Status:            "Agendado",
		Description:       strings.TrimSpace(req.Description),
	}

	if clientReq.Title == "" {
		clientReq.Title = "Visita"
	}
	if clientReq.Type == "" {
		clientReq.Type = "Visita"
	}
	if clientReq.Client == "" {
		clientReq.Client = email
	}

	appt, err := s.calendarClient.CreateAppointment(ctx, clientReq)
	if err != nil {
		return nil, err
	}

	if s.eventBus != nil {
		evt := ClientAppointmentRequestedEvent{
			AppointmentID:     appt.ID,
			DealID:            foundDeal.ID,
			TenantID:          foundDeal.TenantID,
			Date:              clientReq.Date,
			PropertyID:        foundDeal.PropertyID,
			CustomerAccountID: accountID,
			BrokerID:          foundDeal.BrokerID,
			Timestamp:         time.Now(),
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue client.appointment.requested event for appointment=%s: %v", appt.ID, err)
		}
	}

	return appt, nil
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
		base := storage.SanitizeFilenameBase(strings.TrimSuffix(filename, ext))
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

	audit.Record(ctx, audit.Entry{
		Action:     "checklist.uploaded",
		EntityType: "ChecklistItem",
		EntityID:   itemID,
		After:      map[string]any{"status": string(deal.ChecklistUploaded)},
		Metadata: map[string]any{
			"deal_id":      d.ID,
			"file_name":    filename,
			"content_type": contentType,
			"file_size":    size,
			"source":       "client_portal",
			"uploaded_by":  uploadedBy,
		},
	})

	if s.eventBus != nil {
		evt := ClientDocumentUploadedEvent{
			DealID:            d.ID,
			ItemID:            itemID,
			FileName:          filename,
			TenantID:          d.TenantID,
			CustomerAccountID: accountID,
			Timestamp:         time.Now(),
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue client.document.uploaded event for deal=%s item=%s: %v", d.ID, itemID, err)
		}
	}

	return d, nil
}

func (s *DealService) UpdateMyChecklistPartyFields(ctx context.Context, accountID, email, dealID, itemID string, name string, document string, birthDate string, customFields map[string]string) (*deal.Deal, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	d, err := s.repo.GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	resolveMyPartyID := func() string {
		if accountID != "" {
			for i := range d.Parties {
				if d.Parties[i].AccountID == accountID {
					return d.Parties[i].ID
				}
			}
		}
		if email != "" {
			for i := range d.Parties {
				if strings.EqualFold(d.Parties[i].Email, email) {
					return d.Parties[i].ID
				}
			}
		}
		if accountID != "" || email != "" {
			for _, s := range d.Signers {
				if accountID != "" && s.AccountID == accountID {
					return s.ID
				}
				if email != "" && strings.EqualFold(s.Email, email) {
					return s.ID
				}
			}
		}
		return ""
	}

	myPartyID := resolveMyPartyID()
	if myPartyID == "" {
		return nil, errors.New("party not found or access denied")
	}

	var item *deal.ChecklistItem
	for i := range d.Checklist {
		if d.Checklist[i].ID == itemID {
			item = &d.Checklist[i]
			break
		}
	}
	if item == nil {
		return nil, errors.New("checklist item not found")
	}
	if item.PartyID == "" || item.PartyID != myPartyID {
		return nil, errors.New("access denied")
	}

	partyIdx := -1
	for i := range d.Parties {
		if d.Parties[i].ID == myPartyID {
			partyIdx = i
			break
		}
	}
	if partyIdx == -1 {
		return nil, errors.New("party not found")
	}

	if strings.TrimSpace(name) != "" {
		d.Parties[partyIdx].Name = strings.TrimSpace(name)
	}
	if strings.TrimSpace(document) != "" {
		d.Parties[partyIdx].Document = strings.TrimSpace(document)
	}
	if strings.TrimSpace(birthDate) != "" {
		d.Parties[partyIdx].BirthDate = strings.TrimSpace(birthDate)
	}
	if customFields != nil && len(customFields) > 0 {
		if d.Parties[partyIdx].CustomFields == nil {
			d.Parties[partyIdx].CustomFields = map[string]string{}
		}
		for k, v := range customFields {
			key := strings.TrimSpace(k)
			val := strings.TrimSpace(v)
			if key == "" {
				continue
			}
			d.Parties[partyIdx].CustomFields[key] = val
		}
	}

	hasField := func(key string) bool {
		switch key {
		case "full_name":
			return strings.TrimSpace(d.Parties[partyIdx].Name) != ""
		case "cpf":
			return strings.TrimSpace(d.Parties[partyIdx].Document) != ""
		case "birth_date":
			return strings.TrimSpace(d.Parties[partyIdx].BirthDate) != ""
		default:
			if d.Parties[partyIdx].CustomFields == nil {
				return false
			}
			return strings.TrimSpace(d.Parties[partyIdx].CustomFields[key]) != ""
		}
	}

	for _, f := range item.RequestedFields {
		if f.Required && strings.TrimSpace(f.Key) != "" && !hasField(strings.TrimSpace(f.Key)) {
			return nil, fmt.Errorf("field '%s' is required", f.Key)
		}
	}

	d.UpdatedAt = time.Now()
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "party.fields_updated",
		EntityType: "ChecklistItem",
		EntityID:   itemID,
		Metadata: map[string]any{
			"deal_id":  d.ID,
			"party_id": myPartyID,
			"source":   "client_portal",
		},
	})

	return d, nil
}

type ChecklistItemUploadURL struct {
	UploadURL   string    `json:"upload_url"`
	Bucket      string    `json:"bucket"`
	StorageKey  string    `json:"storage_key"`
	ExpiresAt   time.Time `json:"expires_at"`
	ContentType string    `json:"content_type"`
	FileName    string    `json:"file_name"`
	FileSize    int64     `json:"file_size"`
}

type AttachmentUploadURL struct {
	UploadURL   string    `json:"upload_url"`
	Bucket      string    `json:"bucket"`
	StorageKey  string    `json:"storage_key"`
	ExpiresAt   time.Time `json:"expires_at"`
	ContentType string    `json:"content_type"`
	FileName    string    `json:"file_name"`
	FileSize    int64     `json:"file_size"`
}

type AttachmentUploadComplete struct {
	StorageKey string `json:"storage_key"`
}

func (s *DealService) GetMyDealMaintenanceAttachmentUploadURL(ctx context.Context, accountID, email, dealID, filename, contentType string, size int64) (*AttachmentUploadURL, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if s.storage == nil {
		return nil, errors.New("storage service not configured")
	}

	ext := filepath.Ext(filename)
	base := storage.SanitizeFilenameBase(strings.TrimSuffix(filename, ext))

	bucket := "toca-documents"
	storageKey := fmt.Sprintf("%s/maintenance/%s/%s_%s%s", foundDeal.TenantID, foundDeal.ID, uuid.New().String()[:8], base, ext)

	expiry := 15 * time.Minute
	uploadURL, err := s.storage.GetPresignedPutURL(ctx, bucket, storageKey, expiry)
	if err != nil {
		return nil, err
	}

	return &AttachmentUploadURL{
		UploadURL:   uploadURL,
		Bucket:      bucket,
		StorageKey:  storageKey,
		ExpiresAt:   time.Now().Add(expiry),
		ContentType: contentType,
		FileName:    filename,
		FileSize:    size,
	}, nil
}

func (s *DealService) CompleteMyDealMaintenanceAttachmentUpload(ctx context.Context, accountID, email, dealID, storageKey string) (*AttachmentUploadComplete, error) {
	_, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	return &AttachmentUploadComplete{StorageKey: storageKey}, nil
}

func (s *DealService) GetMyTicketAttachmentUploadURL(ctx context.Context, accountID, email, ticketID, filename, contentType string, size int64) (*AttachmentUploadURL, error) {
	t, err := s.GetMyTicket(ctx, accountID, email, ticketID)
	if err != nil {
		return nil, err
	}
	if s.storage == nil {
		return nil, errors.New("storage service not configured")
	}

	ext := filepath.Ext(filename)
	base := storage.SanitizeFilenameBase(strings.TrimSuffix(filename, ext))

	bucket := "toca-documents"
	storageKey := fmt.Sprintf("%s/tickets/%s/%s_%s%s", t.TenantID, ticketID, uuid.New().String()[:8], base, ext)

	expiry := 15 * time.Minute
	uploadURL, err := s.storage.GetPresignedPutURL(ctx, bucket, storageKey, expiry)
	if err != nil {
		return nil, err
	}

	return &AttachmentUploadURL{
		UploadURL:   uploadURL,
		Bucket:      bucket,
		StorageKey:  storageKey,
		ExpiresAt:   time.Now().Add(expiry),
		ContentType: contentType,
		FileName:    filename,
		FileSize:    size,
	}, nil
}

func (s *DealService) CompleteMyTicketAttachmentUpload(ctx context.Context, accountID, email, ticketID, storageKey string) (*AttachmentUploadComplete, error) {
	_, err := s.GetMyTicket(ctx, accountID, email, ticketID)
	if err != nil {
		return nil, err
	}
	return &AttachmentUploadComplete{StorageKey: storageKey}, nil
}

func (s *DealService) GetMyChecklistItemUploadURL(ctx context.Context, accountID, email, dealID, itemID, filename, contentType string, size int64) (*ChecklistItemUploadURL, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	d, err := s.repo.GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	found := false
	for i := range d.Checklist {
		if d.Checklist[i].ID == itemID {
			found = true
			break
		}
	}
	if !found {
		return nil, errors.New("checklist item not found")
	}

	if s.storage == nil {
		return nil, errors.New("storage service not configured")
	}

	ext := filepath.Ext(filename)
	base := storage.SanitizeFilenameBase(strings.TrimSuffix(filename, ext))

	bucket := "toca-documents"
	storageKey := fmt.Sprintf("%s/checklist/%s/%s_%s%s", d.TenantID, d.ID, uuid.New().String()[:8], base, ext)

	expiry := 15 * time.Minute
	uploadURL, err := s.storage.GetPresignedPutURL(ctx, bucket, storageKey, expiry)
	if err != nil {
		return nil, err
	}

	return &ChecklistItemUploadURL{
		UploadURL:   uploadURL,
		Bucket:      bucket,
		StorageKey:  storageKey,
		ExpiresAt:   time.Now().Add(expiry),
		ContentType: contentType,
		FileName:    filename,
		FileSize:    size,
	}, nil
}

func (s *DealService) CompleteMyChecklistItemUpload(ctx context.Context, accountID, email, name, dealID, itemID, storageKey, filename, contentType string, size int64) (*deal.Deal, error) {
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

	now := time.Now()
	found := false
	for i := range d.Checklist {
		if d.Checklist[i].ID == itemID {
			d.Checklist[i].Status = deal.ChecklistUploaded
			d.Checklist[i].RejectionReason = ""
			d.Checklist[i].UploadedAt = &now
			d.Checklist[i].StorageKey = storageKey
			d.Checklist[i].FileName = filename
			d.Checklist[i].ContentType = contentType
			d.Checklist[i].FileSize = size
			d.Checklist[i].UploadedBy = uploadedBy
			d.Checklist[i].FileURL = fmt.Sprintf("/api/v1/deals/%s/checklist/%s/download", d.ID, itemID)
			found = true
			break
		}
	}
	if !found {
		return nil, errors.New("checklist item not found")
	}

	d.AddHistory(d.Status, accountID, "Checklist item uploaded via client portal (presigned)")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	if s.eventBus != nil {
		evt := ClientDocumentUploadedEvent{
			DealID:            d.ID,
			ItemID:            itemID,
			FileName:          filename,
			TenantID:          d.TenantID,
			CustomerAccountID: accountID,
			Timestamp:         time.Now(),
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue client.document.uploaded event (presigned) for deal=%s item=%s: %v", d.ID, itemID, err)
		}
	}

	return d, nil
}

func (s *DealService) GetStats(ctx context.Context, tenantID, brokerID string) (int64, float64, error) {
	if brokerID != "" {
		return s.repo.GetStatsScoped(ctx, tenantID, brokerID)
	}
	return s.repo.GetStats(ctx, tenantID)
}

func (s *DealService) Delete(ctx context.Context, tenantID, id, brokerID string) error {
	// Check if deal exists
	d, err := s.getDealByScope(ctx, tenantID, id, brokerID)
	if err != nil {
		return err
	}

	if brokerID != "" {
		if err := s.repo.DeleteScoped(ctx, tenantID, id, brokerID); err != nil {
			return err
		}
	} else if err := s.repo.Delete(ctx, tenantID, id); err != nil {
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
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue deal.deleted event for deal=%s: %v", d.ID, err)
		}
	}
	audit.Record(ctx, audit.Entry{
		Action:     "delete",
		EntityType: "Deal",
		EntityID:   d.ID,
		Before: map[string]any{
			"status":      string(d.Status),
			"type":        string(d.Type),
			"property_id": d.PropertyID,
		},
	})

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

	d.EnsurePartiesFromLegacy()

	myParty := (*deal.Party)(nil)
	if accountID != "" {
		for i := range d.Parties {
			if d.Parties[i].AccountID == accountID {
				myParty = &d.Parties[i]
				break
			}
		}
	}
	if myParty == nil && email != "" {
		for i := range d.Parties {
			if strings.EqualFold(d.Parties[i].Email, email) {
				myParty = &d.Parties[i]
				break
			}
		}
	}
	if myParty == nil {
		return nil, errors.New("party not found")
	}
	acceptingParty := myParty
	if myParty.Role == deal.PartyRoleAttorney || myParty.Role == deal.PartyRoleLegalRep || myParty.Role == deal.PartyRoleGuardian || myParty.Role == deal.PartyRoleCurator {
		principal := (*deal.Party)(nil)
		for i := range d.Parties {
			p := &d.Parties[i]
			if p.Representation == nil {
				continue
			}
			if p.Representation.RepresentativePartyID != myParty.ID {
				continue
			}
			if !p.Representation.AllowRepresentativeProposal {
				continue
			}
			if p.Role != deal.PartyRoleTenant && p.Role != deal.PartyRoleBuyer && p.Role != deal.PartyRoleOwner {
				continue
			}
			if !p.IsPrimary {
				continue
			}
			principal = p
			break
		}
		if principal == nil {
			return nil, errors.New("party role cannot accept proposals")
		}
		acceptingParty = principal
	}

	if acceptingParty.Role != deal.PartyRoleTenant && acceptingParty.Role != deal.PartyRoleBuyer && acceptingParty.Role != deal.PartyRoleOwner {
		return nil, errors.New("party role cannot accept proposals")
	}
	if !acceptingParty.IsSignatureRequired() {
		return nil, errors.New("only required parties can accept proposals")
	}

	found := false
	var acceptedProposal *deal.Proposal
	for i := range d.Proposals {
		if d.Proposals[i].ID == proposalID {
			already := false
			for _, a := range d.Proposals[i].AcceptedBy {
				if a.PartyID == acceptingParty.ID {
					already = true
					break
				}
			}
			if !already {
				d.Proposals[i].AcceptedBy = append(d.Proposals[i].AcceptedBy, deal.ProposalAcceptance{
					PartyID:    acceptingParty.ID,
					Role:       acceptingParty.Role,
					AcceptedAt: time.Now(),
				})
			}
			acceptedProposal = &d.Proposals[i]
			found = true
			break
		}
	}

	if !found {
		return nil, errors.New("proposal not found")
	}

	customerRole := deal.PartyRoleTenant
	if d.Type == deal.TypeSale {
		customerRole = deal.PartyRoleBuyer
	}
	required := []string{}
	for i := range d.Parties {
		p := &d.Parties[i]
		if !p.IsSignatureRequired() {
			continue
		}
		if p.Role != customerRole && p.Role != deal.PartyRoleOwner {
			continue
		}
		required = append(required, p.ID)
	}

	hasAcceptance := func(partyID string) bool {
		if acceptedProposal == nil {
			return false
		}
		for _, a := range acceptedProposal.AcceptedBy {
			if a.PartyID == partyID {
				return true
			}
		}
		return false
	}

	allAccepted := len(required) > 0
	for _, id := range required {
		if id == "" || !hasAcceptance(id) {
			allAccepted = false
			break
		}
	}

	if allAccepted {
		acceptedProposal.Status = deal.ProposalStatusAccepted
	}

	// Before snapshot — #471. Captura status do proposal antes da aceitação
	// para o audit.events ter o diff completo (pending → accepted) e
	// preservar o accepted_by anterior (caso seja o último aceite que
	// transiciona o status do proposal).
	var beforeProposalStatus deal.ProposalStatus
	var beforeAcceptedByCount int
	if acceptedProposal != nil {
		// acceptedProposal aponta para o slice mutável; captura snapshot
		// PRÉ mutação ler a posição original no slice (mas como acima já
		// mutamos d.Proposals[i].AcceptedBy, precisamos contabilizar a
		// nova entrada como pós). Aqui o "before" é construído a partir
		// dos dados antes do append — len-1 desfaz o crescimento.
		beforeProposalStatus = acceptedProposal.Status
		beforeAcceptedByCount = len(acceptedProposal.AcceptedBy) - 1
		if beforeAcceptedByCount < 0 {
			beforeAcceptedByCount = 0
		}
	}

	d.AddHistory(d.Status, email, "Proposal accepted by client")

	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	if s.eventBus != nil {
		evt := contracts.ProposalRespondedEvent{
			Data: contracts.ProposalRespondedEventPayload{
				DealID:            d.ID,
				TenantID:          d.TenantID,
				ProposalID:        proposalID,
				Action:            "accepted",
				CustomerAccountID: accountID,
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue proposal.responded (accepted) for deal=%s proposal=%s: %v", d.ID, proposalID, err)
		}
	}

	// Audit trail (#471) — proposal acceptance é juridicamente importante
	// (acordo de vontade). Before/after compactos: status do proposal +
	// count de aceites, sem expor PII das parties. allAccepted no metadata
	// permite filtrar rapidamente proposals que efetivamente fecharam.
	if acceptedProposal != nil {
		audit.Record(ctx, audit.Entry{
			Action:     "proposal.accepted",
			EntityType: "Deal",
			EntityID:   d.ID,
			Before: map[string]any{
				"proposal_status":   string(beforeProposalStatus),
				"accepted_by_count": beforeAcceptedByCount,
			},
			After: map[string]any{
				"proposal_status":   string(acceptedProposal.Status),
				"accepted_by_count": len(acceptedProposal.AcceptedBy),
			},
			Metadata: map[string]any{
				"proposal_id":   proposalID,
				"party_id":      acceptingParty.ID,
				"party_role":    string(acceptingParty.Role),
				"all_accepted":  allAccepted,
				"actor_account": accountID,
				"source":        "client_portal",
			},
		})
	}

	return d, nil
}

func (s *DealService) RejectMyDealProposal(ctx context.Context, accountID, email, dealID, proposalID, reason string, counterValue *float64) (*deal.Deal, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	d, err := s.repo.GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	// Snapshot do proposal antes da mutação para o audit (#471).
	var beforeProposalStatus deal.ProposalStatus
	var beforeCounterValue *float64
	for i := range d.Proposals {
		if d.Proposals[i].ID == proposalID {
			beforeProposalStatus = d.Proposals[i].Status
			beforeCounterValue = d.Proposals[i].CounterValue
			break
		}
	}

	found := false
	action := "rejected"
	for i := range d.Proposals {
		if d.Proposals[i].ID == proposalID {
			if counterValue != nil {
				d.Proposals[i].Status = deal.ProposalStatusCounter
				d.Proposals[i].CounterValue = counterValue
				action = "counter_offer"
			} else {
				d.Proposals[i].Status = deal.ProposalStatusRejected
			}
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

	if s.eventBus != nil {
		evt := contracts.ProposalRespondedEvent{
			Data: contracts.ProposalRespondedEventPayload{
				DealID:            d.ID,
				TenantID:          d.TenantID,
				ProposalID:        proposalID,
				Action:            action,
				CustomerAccountID: accountID,
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue proposal.responded (%s) for deal=%s proposal=%s: %v", action, d.ID, proposalID, err)
		}
	}

	// Audit trail (#471). Rejection / counter-offer são juridicamente
	// importantes (contraproposta vincula intenção de negociar). reason
	// fica em Metadata (não em After) — texto livre pode ter PII.
	var afterProposalStatus deal.ProposalStatus
	var afterCounterValue *float64
	for i := range d.Proposals {
		if d.Proposals[i].ID == proposalID {
			afterProposalStatus = d.Proposals[i].Status
			afterCounterValue = d.Proposals[i].CounterValue
			break
		}
	}
	auditEntry := audit.Entry{
		Action:     "proposal." + action,
		EntityType: "Deal",
		EntityID:   d.ID,
		Before: map[string]any{
			"proposal_status": string(beforeProposalStatus),
			"counter_value":   beforeCounterValue,
		},
		After: map[string]any{
			"proposal_status": string(afterProposalStatus),
			"counter_value":   afterCounterValue,
		},
		Metadata: map[string]any{
			"proposal_id":   proposalID,
			"actor_account": accountID,
			"source":        "client_portal",
			"has_reason":    reason != "",
		},
	}
	audit.Record(ctx, auditEntry)

	return d, nil
}

// ErrProposalNotInCounterOffer indica que o caller pediu accept-counter-offer
// numa proposal que NÃO está em status COUNTER_OFFER — fluxo legacy
// ainda usaria AcceptMyDealProposal. Mantém o endpoint dedicado claro
// (admin só usa quando há contraproposta pendente). Mensagem em inglês.
var ErrProposalNotInCounterOffer = errors.New("proposal is not in COUNTER_OFFER status")

// AcceptCounterOffer é o endpoint admin/operador dedicado (#424) para
// aceitar uma contraproposta enviada pelo cliente. Diferente de
// AcceptMyDealProposal (que é o lado do cliente aceitando), este é
// chamado pelo gestor/admin para fechar a negociação ao valor da
// contraproposta — fluxo típico do J02 etapa contraproposta.
//
// Comportamento:
//
//   - Valida proposal existe e status == COUNTER_OFFER
//   - Atualiza Deal.Value para CounterValue (valor agora aceito)
//   - Marca proposal.Status = ACCEPTED
//   - Audit "proposal.counter_offer_accepted" com before/after + diff de
//     valor (transparência forense — quem aceitou, quando, por quanto)
//   - Publica ProposalRespondedEvent para downstream (toca-comm notifica
//     cliente, toca-financial inicia comissão, etc.)
//
// actorID/actorEmail vêm do JWT do gestor — usado para audit. dealID +
// proposalID identificam a linha exata.
func (s *DealService) AcceptCounterOffer(ctx context.Context, tenantID, dealID, proposalID, actorID, actorEmail string) (*deal.Deal, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	if d == nil {
		return nil, errors.New("deal not found")
	}

	// Snapshot antes da mutação para audit diff (#471 pattern).
	var beforeProposalStatus deal.ProposalStatus
	var beforeCounterValue *float64
	beforeDealValue := d.Value
	proposalIdx := -1
	for i := range d.Proposals {
		if d.Proposals[i].ID == proposalID {
			proposalIdx = i
			beforeProposalStatus = d.Proposals[i].Status
			beforeCounterValue = d.Proposals[i].CounterValue
			break
		}
	}
	if proposalIdx < 0 {
		return nil, errors.New("proposal not found")
	}

	if beforeProposalStatus != deal.ProposalStatusCounter {
		return nil, fmt.Errorf("%w: proposal_id=%s current_status=%s",
			ErrProposalNotInCounterOffer, proposalID, beforeProposalStatus)
	}

	// Aceitar contraproposta → status ACCEPTED, novo valor do deal vem
	// do CounterValue (cliente disse "eu pago X"; agora vendedor concorda).
	// Não populamos AcceptedBy aqui — esse slice é para parties (tenant/
	// buyer/owner) assinando o aceite; admin aceitando em nome da
	// imobiliária é gravado no audit + history, não como party.
	d.Proposals[proposalIdx].Status = deal.ProposalStatusAccepted
	if beforeCounterValue != nil && *beforeCounterValue > 0 {
		d.Value = *beforeCounterValue
	}

	d.AddHistory(d.Status, actorID, fmt.Sprintf("Counter-offer accepted (proposal=%s, new value=%.2f)",
		proposalID, d.Value))

	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	// Audit dedicado — distinto de proposal.accepted para que o /audit-trail
	// possa filtrar especificamente aceites de contrapropostas e analisar
	// margem de negociação (delta entre Value original e contraproposta).
	audit.Record(ctx, audit.Entry{
		Action:     "proposal.counter_offer_accepted",
		EntityType: "Deal",
		EntityID:   d.ID,
		Before: map[string]any{
			"proposal_status": string(beforeProposalStatus),
			"deal_value":      beforeDealValue,
			"counter_value":   beforeCounterValue,
		},
		After: map[string]any{
			"proposal_status": string(d.Proposals[proposalIdx].Status),
			"deal_value":      d.Value,
		},
		Metadata: map[string]any{
			"proposal_id":   proposalID,
			"actor_account": actorID,
			"actor_email":   actorEmail,
			"source":        "admin_endpoint",
			"value_delta":   d.Value - beforeDealValue,
		},
	})

	if s.eventBus != nil {
		evt := contracts.ProposalRespondedEvent{
			Data: contracts.ProposalRespondedEventPayload{
				DealID:            d.ID,
				TenantID:          d.TenantID,
				ProposalID:        proposalID,
				Action:            "counter_offer_accepted",
				CustomerAccountID: "",
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue proposal.responded (counter_offer_accepted) for deal=%s proposal=%s: %v",
				d.ID, proposalID, err)
		}
	}

	return d, nil
}

// UpdateStatus é o caminho público de transição — preserva o contrato
// histórico (sem flag de aprovação). Equivalente a chamar
// UpdateStatusAuthorized com actorCanApprove=true (caller assumido
// como autorizado, ex.: workers e subscribers internos). Handlers HTTP
// devem usar UpdateStatusAuthorized para passar a permission real do JWT.
func (s *DealService) UpdateStatus(ctx context.Context, tenantID, id, brokerID string, status deal.Status, userID string, notes string) (*deal.Deal, error) {
	return s.UpdateStatusAuthorized(ctx, tenantID, id, brokerID, status, userID, notes, true)
}

// UpdateStatusAuthorized é a variante consciente da permissão do caller.
// actorCanApprove deve ser true quando o JWT do caller satisfaz
// permission `deals:approve` (admin/gestor/operações). Quando o deal
// excede o approval threshold (#416) e actorCanApprove=false, retorna
// ErrApprovalRequired e a transição é abortada antes do persist.
func (s *DealService) UpdateStatusAuthorized(ctx context.Context, tenantID, id, brokerID string, status deal.Status, userID string, notes string, actorCanApprove bool) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, id, brokerID)
	if err != nil {
		return nil, err
	}

	oldStatus := d.Status

	// Validate transition (Basic state machine)
	if !isValidTransition(d.Status, status) {
		return nil, errors.New("invalid status transition")
	}

	// Approval gate (#416): deals acima do threshold só avançam se o
	// caller tem permission `deals:approve`. Centralizar a checagem aqui
	// (e não só no handler) garante defense-in-depth: workers, scripts
	// internos e qualquer caller que use UpdateStatus genérico ficam
	// protegidos. RequiresApproval é função pura, fácil de testar.
	if !actorCanApprove && RequiresApproval(d, status) {
		return nil, fmt.Errorf("%w: deal_value=%.2f threshold=%.2f target=%s",
			ErrApprovalRequired, d.Value, approvalThresholdBRL, status)
	}

	if status == deal.StatusAnalysis || status == deal.StatusContract {
		// proposal_not_approved (#412): bloqueia avanço sem proposal aceita.
		if len(d.Proposals) == 0 {
			return nil, ErrProposalNotApproved
		}
		latest := d.Proposals[len(d.Proposals)-1]
		if latest.Status != deal.ProposalStatusAccepted {
			return nil, ErrProposalNotApproved
		}

		d.EnsurePartiesFromLegacy()

		customerRole := deal.PartyRoleTenant
		if d.Type == deal.TypeSale {
			customerRole = deal.PartyRoleBuyer
		}

		// parties_pending (#412): parties obrigatórias precisam de Name +
		// Email já na entrada em ANALYSIS — são o que identifica a parte e
		// vêm do cadastro do lead. O Document (CPF/CNPJ) só é exigido na
		// transição para CONTRACT: é na própria etapa "Análise (Doc)" que
		// ele é coletado/conferido, e o Clicksign só precisa dele na hora
		// de gerar o envelope. Exigir o documento para *entrar* na análise
		// travava o funil sem caminho de correção — o documento da Party
		// só é editável pelo painel de partes da Esteira.
		for i := range d.Parties {
			p := &d.Parties[i]
			if !p.IsSignatureRequired() {
				continue
			}
			// Spouse role tem regras próprias (validadas abaixo).
			if p.Role == deal.PartyRoleSpouse {
				continue
			}
			if strings.TrimSpace(p.Name) == "" || strings.TrimSpace(p.Email) == "" {
				return nil, fmt.Errorf("%w: party_id=%s role=%s missing=name/email",
					ErrPartiesPending, p.ID, p.Role)
			}
			if status == deal.StatusContract && strings.TrimSpace(p.Document) == "" {
				return nil, fmt.Errorf("%w: party_id=%s role=%s missing=document",
					ErrPartiesPending, p.ID, p.Role)
			}
		}

		hasSpouse := func(partyID string) bool {
			for _, p := range d.Parties {
				if p.Role == deal.PartyRoleSpouse && p.SpouseOfPartyID == partyID {
					return true
				}
			}
			return false
		}

		for i := range d.Parties {
			principal := &d.Parties[i]
			if !principal.IsSignatureRequired() {
				continue
			}
			if principal.Role != customerRole && principal.Role != deal.PartyRoleOwner {
				continue
			}
			if principal.NoSpouseDeclared {
				continue
			}
			if !hasSpouse(principal.ID) {
				return nil, fmt.Errorf("%w: principal_party_id=%s",
					ErrSpouseMissing, principal.ID)
			}
		}

		// Phase 4/W3 — checklist gate. Off by default; when
		// `TOCA_REQUIRE_CHECKLIST_GATE_ALL=true` or the tenant is in
		// the explicit `TOCA_REQUIRE_CHECKLIST_GATE_TENANTS` list, every
		// required checklist item must be APPROVED before the deal can
		// advance to CONTRACT. Enforced at the CONTRACT entry point
		// only (not on ANALYSIS) so operators can still move into
		// ANALYSIS to *work on* the docs.
		if status == deal.StatusContract && IsChecklistGateEnabled(tenantID) {
			if !d.RequiredChecklistComplete() {
				return nil, errors.New("required checklist items must be approved before moving to CONTRACT (tenant gate enabled)")
			}
		}
	}

	if status == deal.StatusConverted {
		if s.signersStaleAgainstContract(d) {
			// Stale projection — re-sync from the contract and reload the
			// deal before failing the gate. This recovers from the case where
			// a Clicksign envelope_finished event landed before the signer
			// sync code was hardened, leaving d.Signers permanently PENDING
			// even though the contract is SIGNED.
			//
			// Log every step so operators have a forensic trail when the
			// "Concluído" gate fails despite the auto-heal — without this,
			// a sync error silently dropped through the if-syncErr-==-nil
			// guard left no clue why the projection didn't refresh.
			if syncErr := s.signerSyncer.SyncDealSignersFromActiveContract(ctx, tenantID, d.ID); syncErr != nil {
				log.Printf("MoveDealStatus auto-heal: SyncDealSignersFromActiveContract failed for deal=%s tenant=%s: %v", d.ID, tenantID, syncErr)
			} else {
				if refreshed, refreshErr := s.repo.GetByID(ctx, tenantID, d.ID); refreshErr != nil {
					log.Printf("MoveDealStatus auto-heal: deal reload after sync failed for deal=%s tenant=%s: %v", d.ID, tenantID, refreshErr)
				} else if refreshed != nil {
					d = refreshed
				}
			}
		}
		for i := range d.Signers {
			sig := &d.Signers[i]
			if !sig.IsSignerRequired() {
				continue
			}
			if sig.Status != deal.SignerStatusSigned {
				log.Printf("MoveDealStatus gate: required signer still not SIGNED after auto-heal — deal=%s tenant=%s signer_id=%s signer_email=%s status=%s (contract may also be stale; check contract.signatories vs signature.envelopes)",
					d.ID, tenantID, sig.ID, sig.Email, sig.Status)
				return nil, errors.New("all required signers must sign before completing")
			}
		}
	}

	d.Status = status
	d.AddHistory(status, userID, notes)

	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	// Forensic trail — every deal status change is auditable for 5 years.
	// before/after carry only the status fields so the audit row stays
	// compact (no PII risk here since both are enum values, not user data).
	audit.Record(ctx, audit.Entry{
		Action:     "deal.status_changed",
		EntityType: "Deal",
		EntityID:   d.ID,
		Before:     map[string]any{"status": string(oldStatus)},
		After:      map[string]any{"status": string(status)},
		Metadata:   map[string]any{"actor_notes": notes},
	})

	// Business metric: every deal status transition feeds the funnel
	// dashboards. Time-to-* histograms emit at the moments the deal
	// crosses the relevant stage so PMs can chart team speed.
	metrics.IncDealConversion(string(oldStatus), string(status))
	if status == deal.StatusContract && !d.CreatedAt.IsZero() {
		metrics.ObserveTimeToContract(time.Since(d.CreatedAt))
	}
	if status == deal.StatusConverted && !d.CreatedAt.IsZero() {
		metrics.ObserveTimeToConversion(time.Since(d.CreatedAt))
	}

	// Publish DealStatusChanged event
	if s.eventBus != nil {
		customerAccountIDs := []string{}
		seen := map[string]bool{}
		for _, signer := range d.Signers {
			if signer.AccountID == "" {
				continue
			}
			if seen[signer.AccountID] {
				continue
			}
			seen[signer.AccountID] = true
			customerAccountIDs = append(customerAccountIDs, signer.AccountID)
		}
		evt := DealStatusChangedEvent{
			DealID:             d.ID,
			TenantID:           d.TenantID,
			PropertyID:         d.PropertyID,
			OldStatus:          oldStatus,
			NewStatus:          status,
			DealType:           string(d.Type),
			CustomerAccountIDs: customerAccountIDs,
			ActorUserID:        userID,
			Timestamp:          time.Now(),
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue deal.status_changed event for deal=%s: %v", d.ID, err)
		}

		// If deal is CONVERTED, publish DealConvertedEvent for Financial Service
		if status == deal.StatusConverted {
			convertedEvt := DealConvertedEvent{
				DealID:    d.ID,
				BrokerID:  d.BrokerID,
				Value:     d.Value,
				TenantID:  d.TenantID,
				Timestamp: time.Now(),
			}
			if err := s.eventBus.PublishReliable(ctx, convertedEvt); err != nil {
				log.Printf("WARN: failed to enqueue deal.converted event for deal=%s: %v", d.ID, err)
			}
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

func (s *DealService) AddProposal(ctx context.Context, tenantID, dealID, brokerID string, value float64, paymentMethod string, installments int, downPayment float64, createdBy, notes string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}
	d.AddProposal(value, paymentMethod, installments, downPayment, createdBy, notes)
	if d.Status == deal.StatusNegotiation {
		d.Status = deal.StatusProposal
		d.AddHistory(deal.StatusProposal, createdBy, "Deal advanced to Proposal stage")
	}
	d.AddHistory(d.Status, createdBy, "Proposal added")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	if s.eventBus != nil && len(d.Proposals) > 0 {
		customerAccountIDs := []string{}
		seen := map[string]bool{}
		for _, signer := range d.Signers {
			if signer.AccountID == "" {
				continue
			}
			if seen[signer.AccountID] {
				continue
			}
			seen[signer.AccountID] = true
			customerAccountIDs = append(customerAccountIDs, signer.AccountID)
		}

		proposalID := d.Proposals[len(d.Proposals)-1].ID
		evt := contracts.ProposalSentEvent{
			Data: contracts.ProposalSentEventPayload{
				DealID:             d.ID,
				TenantID:           d.TenantID,
				ProposalID:         proposalID,
				Value:              value,
				CustomerAccountIDs: customerAccountIDs,
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue proposal.sent event for deal=%s proposal=%s: %v", d.ID, proposalID, err)
		}
	}

	return d, nil
}

func (s *DealService) UpdateDueDiligence(ctx context.Context, tenantID, dealID, brokerID string, score *int, cndStatus, legalOpinion, status string, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}

	customerRole := deal.PartyRoleTenant
	if d.Type == deal.TypeSale {
		customerRole = deal.PartyRoleBuyer
	}
	primary := d.PrimaryByRole(customerRole)
	if primary == nil {
		return nil, errors.New("primary party not found")
	}

	oldStatus, newStatus, err := d.UpdatePartyDueDiligence(primary.ID, score, cndStatus, legalOpinion, status)
	if err != nil {
		return nil, err
	}

	d.DueDiligence = d.AggregatedDueDiligence()
	d.AddHistory(d.Status, userID, "Due Diligence updated")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	if s.eventBus != nil {
		accountID := ""
		if p := d.PrimaryByRole(customerRole); p != nil {
			accountID = p.AccountID
		}
		evt := contracts.DealPartyDueDiligenceUpdatedEvent{
			Data: contracts.DealPartyDueDiligenceUpdatedEventPayload{
				DealID:    d.ID,
				PartyID:   primary.ID,
				TenantID:  d.TenantID,
				AccountID: accountID,
				OldStatus: oldStatus,
				NewStatus: newStatus,
				UpdatedAt: time.Now().Format(time.RFC3339),
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue deal.party.due_diligence.updated (primary) for deal=%s party=%s: %v", d.ID, primary.ID, err)
		}
	}
	return d, nil
}

func (s *DealService) UpdatePartyDueDiligence(ctx context.Context, tenantID, dealID, brokerID, partyID string, score *int, cndStatus, legalOpinion, status string, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}

	oldStatus, newStatus, err := d.UpdatePartyDueDiligence(partyID, score, cndStatus, legalOpinion, status)
	if err != nil {
		return nil, err
	}

	d.DueDiligence = d.AggregatedDueDiligence()
	d.AddHistory(d.Status, userID, "Party due diligence updated")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	if s.eventBus != nil {
		accountID := ""
		if idx := findPartyIndexByID(d.Parties, partyID); idx != -1 {
			accountID = d.Parties[idx].AccountID
		}
		evt := contracts.DealPartyDueDiligenceUpdatedEvent{
			Data: contracts.DealPartyDueDiligenceUpdatedEventPayload{
				DealID:    d.ID,
				PartyID:   partyID,
				TenantID:  d.TenantID,
				AccountID: accountID,
				OldStatus: oldStatus,
				NewStatus: newStatus,
				UpdatedAt: time.Now().Format(time.RFC3339),
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue deal.party.due_diligence.updated for deal=%s party=%s: %v", d.ID, partyID, err)
		}
	}

	return d, nil
}

func (s *DealService) AddSigner(ctx context.Context, tenantID, dealID, brokerID, name, email string, role deal.SignatoryRole, isRequired *bool, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}
	if err := d.AddSigner(name, email, role); err != nil {
		return nil, err
	}
	if isRequired != nil {
		// AddSigner appends; the new signer is the last entry. Apply the
		// caller's explicit choice; if nil, IsSignerRequired() defaults to true.
		val := *isRequired
		d.Signers[len(d.Signers)-1].IsRequired = &val
	}
	d.AddHistory(d.Status, userID, "Signer added: "+name)
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

// SignerUpdate carries optional fields for partial signer updates. Use pointer
// fields so unspecified values are not overwritten.
type SignerUpdate struct {
	IsRequired *bool
	Name       *string
	Email      *string
	Role       *deal.SignatoryRole
}

func (s *DealService) UpdateSigner(ctx context.Context, tenantID, dealID, brokerID, signerID string, patch SignerUpdate, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}

	idx := -1
	for i := range d.Signers {
		if d.Signers[i].ID == signerID {
			idx = i
			break
		}
	}
	if idx == -1 {
		return nil, errors.New("signer not found")
	}

	if patch.IsRequired != nil {
		val := *patch.IsRequired
		d.Signers[idx].IsRequired = &val
	}
	if patch.Name != nil {
		d.Signers[idx].Name = *patch.Name
	}
	if patch.Email != nil {
		d.Signers[idx].Email = *patch.Email
	}
	if patch.Role != nil {
		d.Signers[idx].Role = *patch.Role
	}
	d.UpdatedAt = time.Now()

	d.AddHistory(d.Status, userID, "Signer updated")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) UpdateSignerStatus(ctx context.Context, tenantID, dealID, brokerID, signerID string, status deal.SignerStatus, signatureURL, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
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

func (s *DealService) RemoveSigner(ctx context.Context, tenantID, dealID, brokerID, signerID, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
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

func (s *DealService) ListDealParties(ctx context.Context, tenantID, dealID, brokerID string) ([]deal.Party, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}
	return d.Parties, nil
}

func (s *DealService) AddParty(ctx context.Context, tenantID, dealID, brokerID string, p deal.Party, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}
	if p.ID == "" {
		p.ID = uuid.New().String()
	}
	if err := d.AddParty(p); err != nil {
		return nil, err
	}
	// If the caller supplied a LeadID without the lead profile fields, pull them
	// from the CRM so the new party renders correctly in the parties panel.
	s.hydratePartiesFromLeads(ctx, d)
	if idx := findPartyIndexByID(d.Parties, p.ID); idx != -1 {
		p = d.Parties[idx]
	}
	if p.Name != "" && p.Email != "" {
		exists := false
		for i := range d.Signers {
			if d.Signers[i].ID == p.ID {
				exists = true
				break
			}
		}
		if !exists {
			if sr, ok := signatoryRoleFromPartyRole(d.Type, p.Role); ok {
				_ = d.AddSigner(p.Name, p.Email, sr)
				if p.AccountID != "" {
					for i := range d.Signers {
						if d.Signers[i].Email == p.Email {
							d.Signers[i].AccountID = p.AccountID
							if partyIdx := findPartyIndexByID(d.Parties, d.Signers[i].ID); partyIdx != -1 {
								d.Parties[partyIdx].AccountID = p.AccountID
								if d.Parties[partyIdx].LeadID == "" && p.LeadID != "" {
									d.Parties[partyIdx].LeadID = p.LeadID
								}
							}
							break
						}
					}
				}
			}
		}
	}
	d.SyncLegacyIDsFromParties()
	d.AddHistory(d.Status, userID, "Party added")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) RemoveParty(ctx context.Context, tenantID, dealID, brokerID, partyID, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}
	if err := d.RemoveParty(partyID); err != nil {
		return nil, err
	}
	if len(d.Signers) > 0 {
		filtered := make([]deal.Signer, 0, len(d.Signers))
		for _, sgn := range d.Signers {
			if sgn.ID == partyID {
				continue
			}
			filtered = append(filtered, sgn)
		}
		d.Signers = filtered
	}
	d.SyncLegacyIDsFromParties()
	d.AddHistory(d.Status, userID, "Party removed")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) UpdatePartyRole(ctx context.Context, tenantID, dealID, brokerID, partyID string, role deal.PartyRole, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}
	if err := d.UpdatePartyRole(partyID, role); err != nil {
		return nil, err
	}
	for i := range d.Signers {
		if d.Signers[i].ID != partyID {
			continue
		}
		sr, ok := signatoryRoleFromPartyRole(d.Type, role)
		if ok {
			d.Signers[i].Role = sr
		}
		break
	}
	d.SyncLegacyIDsFromParties()
	d.AddHistory(d.Status, userID, "Party role updated")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

// PartyIdentityPatch carrega os campos identificadores editáveis de uma
// Party. Cada campo nil é deixado como está; non-nil sobrescreve (após
// TrimSpace). Permite ao operador completar o cadastro de uma parte — em
// especial o Document (CPF/CNPJ) — direto pelo painel de partes da
// Esteira, que antes não tinha caminho de edição para esses campos.
type PartyIdentityPatch struct {
	Name     *string
	Email    *string
	Phone    *string
	Document *string
}

func (s *DealService) UpdateParty(ctx context.Context, tenantID, dealID, brokerID, partyID string, role *deal.PartyRole, noSpouseDeclared *bool, representation *deal.PartyRepresentation, signatureRequired *bool, identity *PartyIdentityPatch, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}

	if role != nil {
		if err := d.UpdatePartyRole(partyID, *role); err != nil {
			return nil, err
		}
		for i := range d.Signers {
			if d.Signers[i].ID != partyID {
				continue
			}
			sr, ok := signatoryRoleFromPartyRole(d.Type, *role)
			if ok {
				d.Signers[i].Role = sr
			}
			break
		}
	}

	if idx := findPartyIndexByID(d.Parties, partyID); idx != -1 {
		if noSpouseDeclared != nil {
			d.Parties[idx].NoSpouseDeclared = *noSpouseDeclared
		}
		if representation != nil {
			d.Parties[idx].Representation = representation
		}
		if signatureRequired != nil {
			val := *signatureRequired
			d.Parties[idx].SignatureRequired = &val
		}
		if identity != nil {
			if identity.Name != nil {
				d.Parties[idx].Name = strings.TrimSpace(*identity.Name)
			}
			if identity.Email != nil {
				d.Parties[idx].Email = strings.TrimSpace(*identity.Email)
			}
			if identity.Phone != nil {
				d.Parties[idx].Phone = strings.TrimSpace(*identity.Phone)
			}
			if identity.Document != nil {
				d.Parties[idx].Document = strings.TrimSpace(*identity.Document)
			}
		}
		d.Parties[idx].UpdatedAt = time.Now()
	}

	// Parties e Signers compartilham o mesmo ID (ver EnsurePartiesFromLegacy)
	// e o envelope Clicksign é gerado a partir dos Signers — então uma
	// correção de nome/e-mail na Party precisa refletir no Signer para os
	// dois não divergirem.
	if identity != nil && (identity.Name != nil || identity.Email != nil) {
		for i := range d.Signers {
			if d.Signers[i].ID != partyID {
				continue
			}
			if identity.Name != nil {
				d.Signers[i].Name = strings.TrimSpace(*identity.Name)
			}
			if identity.Email != nil {
				d.Signers[i].Email = strings.TrimSpace(*identity.Email)
			}
			break
		}
	}

	d.SyncLegacyIDsFromParties()
	d.AddHistory(d.Status, userID, "Party updated")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

// ExtractedFieldApply é um campo a gravar numa party — vindo da IA (auto-apply de
// alta confiança) ou da validação do operador.
type ExtractedFieldApply struct {
	Name       string
	Target     string
	Value      string
	Confidence float64
}

// ApplyExtractedFields grava os campos identificados na party (party.* direto ou
// custom_fields.*) e registra a origem em Party.FieldProvenance. `source` é
// deal.ProvenanceAI (auto-aplicado) ou deal.ProvenanceValidated (operador).
// brokerID="" carrega em escopo de sistema (usado pelo subscriber de extração);
// não-vazio aplica o escopo do corretor (endpoint do operador).
func (s *DealService) ApplyExtractedFields(ctx context.Context, tenantID, dealID, brokerID, partyID string, fields []ExtractedFieldApply, source, documentID, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}
	idx := findPartyIndexByID(d.Parties, partyID)
	if idx == -1 {
		return nil, fmt.Errorf("party %s not found in deal %s", partyID, dealID)
	}

	now := time.Now()
	p := &d.Parties[idx]
	if p.FieldProvenance == nil {
		p.FieldProvenance = map[string]deal.FieldProvenance{}
	}
	if p.CustomFields == nil {
		p.CustomFields = map[string]string{}
	}
	validated := source == deal.ProvenanceValidated

	applied := 0
	for _, f := range fields {
		val := strings.TrimSpace(f.Value)
		if val == "" {
			continue
		}
		applyPartyTargetValue(p, f.Name, f.Target, val)
		prov := deal.FieldProvenance{
			Source:     source,
			Confidence: f.Confidence,
			DocumentID: documentID,
			UpdatedAt:  now,
		}
		if validated {
			prov.ValidatedBy = userID
			prov.ValidatedAt = &now
		}
		p.FieldProvenance[f.Name] = prov
		applied++
	}
	if applied == 0 {
		return d, nil
	}
	p.UpdatedAt = now

	// Mantém o Signer correspondente em sincronia (nome/e-mail) — mesmo motivo
	// de UpdateParty: o envelope Clicksign é gerado a partir dos Signers.
	for i := range d.Signers {
		if d.Signers[i].ID != partyID {
			continue
		}
		if p.Name != "" {
			d.Signers[i].Name = p.Name
		}
		if p.Email != "" {
			d.Signers[i].Email = p.Email
		}
		break
	}

	d.SyncLegacyIDsFromParties()
	d.AddHistory(d.Status, userID, "Campos da parte aplicados a partir da extração ("+source+")")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "apply_extraction",
		EntityType: "Party",
		EntityID:   partyID,
		After: map[string]any{
			"deal_id":     dealID,
			"source":      source,
			"document_id": documentID,
			"fields":      applied,
		},
	})
	return d, nil
}

// applyPartyTargetValue grava um valor no destino correto da party (campo direto
// ou custom_fields.*). Target vazio cai em "party.<name>".
func applyPartyTargetValue(p *deal.Party, name, target, value string) {
	t := target
	if t == "" {
		t = "party." + name
	}
	switch t {
	case "party.name":
		p.Name = value
	case "party.email":
		p.Email = value
	case "party.phone":
		p.Phone = value
	case "party.document":
		p.Document = value
	case "party.birth_date":
		p.BirthDate = value
	default:
		const pfx = "party.custom_fields."
		key := name
		if strings.HasPrefix(t, pfx) {
			key = strings.TrimPrefix(t, pfx)
		}
		if key != "" {
			p.CustomFields[key] = value
		}
	}
}

func (s *DealService) SetPrimaryParty(ctx context.Context, tenantID, dealID, brokerID, partyID, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}
	if err := d.SetPrimaryParty(partyID); err != nil {
		return nil, err
	}
	d.SyncLegacyIDsFromParties()
	d.AddHistory(d.Status, userID, "Primary party updated")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

// AddBrokerParticipation adds a broker with a role to a deal (idempotent by broker+role).
func (s *DealService) AddBrokerParticipation(ctx context.Context, tenantID, dealID, scopeBrokerID, brokerID string, role deal.BrokerParticipationRole, commission, percentage float64) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, scopeBrokerID)
	if err != nil {
		return nil, err
	}
	d.AddBrokerParticipation(brokerID, role, commission, percentage)
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

// ErrInvalidSplitSum indica que a soma dos percentuais informados não fecha
// em 100% (tolerância de ±0.01 absorve arredondamento). Mapeada para HTTP
// 422 no handler. Issue #420 — quando admin/gestor ajusta a distribuição
// 40/60 (ou 30/20/50, etc.) o backend valida antes de persistir para o
// frontend nunca conseguir gravar um split inconsistente.
var ErrInvalidSplitSum = errors.New("broker_participations percentages must sum to 100% (±0.01)")

// ErrSplitLockedAfterSigned indica que o contrato relacionado já foi
// assinado e a distribuição de comissão está congelada. Issue #420 — o
// frontend mostra a trava como badge, mas o backend é a fonte de verdade
// porque o evento contract.signed já gerou Commission entities baseadas no
// split anterior (alterar depois descasaria UI da realidade financeira).
var ErrSplitLockedAfterSigned = errors.New("broker_participations are locked because the contract is SIGNED")

// SetBrokerParticipations replaces the entire BrokerParticipations array on
// a deal in one atomic update. Issue #420 — used by the admin/gestor UI
// when ajustando a distribuição de comissão (captador / visitador /
// fechamento) antes da assinatura.
//
// Validações:
//   - len(participations) ≥ 1 (não dá pra zerar quem recebe comissão)
//   - Soma de percentages == 100% (±0.01) — protege contra UI bug ou
//     payload manual quebrado
//   - Status do deal não pode estar em CONTRACT já assinado — ver
//     d.IsBrokerSplitLocked(). Backend é a fonte de verdade porque o
//     evento contract.signed já consumiu o split anterior.
//
// O caller passa scopeBrokerID quando a chamada vem de um corretor (a
// permissão `deals:write` já foi validada no handler — aqui só fazemos
// scope-by-broker para impedir corretor mexer em deal alheio). Para
// admin/gestor passa string vazia e o getDealByScope retorna sem filtro.
func (s *DealService) SetBrokerParticipations(ctx context.Context, tenantID, dealID, scopeBrokerID, actorID, actorEmail string, participations []deal.BrokerParticipation) (*deal.Deal, error) {
	if len(participations) == 0 {
		return nil, fmt.Errorf("%w: at least one participation is required", ErrInvalidSplitSum)
	}
	// Sum check com tolerância para arredondamento. 0.01 = 1 centésimo
	// de percentual — folga suficiente pra somar 33.33 + 33.33 + 33.34
	// sem disparar erro, mas tight o bastante pra pegar UI bug que envia
	// 50 + 49 = 99.
	var sum float64
	for _, p := range participations {
		if p.BrokerID == "" {
			return nil, fmt.Errorf("%w: broker_id is required for every participation", ErrInvalidSplitSum)
		}
		if p.Percentage < 0 || p.Percentage > 100 {
			return nil, fmt.Errorf("%w: percentage must be between 0 and 100 (got %.2f for broker %s)", ErrInvalidSplitSum, p.Percentage, p.BrokerID)
		}
		sum += p.Percentage
	}
	if sum < 100-0.01 || sum > 100+0.01 {
		return nil, fmt.Errorf("%w: got %.2f", ErrInvalidSplitSum, sum)
	}

	d, err := s.getDealByScope(ctx, tenantID, dealID, scopeBrokerID)
	if err != nil {
		return nil, err
	}
	// Trava após assinatura — pos-signed o split já gerou Commission
	// entities em toca-financial (via contract.signed handler #414). Mexer
	// aqui desincronizaria UI (mostra novo split) da realidade financeira
	// (Commission entities têm o split antigo). Solução correta seria
	// emitir um evento de "split adjusted" + recriar Commissions, fora
	// de escopo desta primeira rodada.
	if d.IsBrokerSplitLocked() {
		return nil, ErrSplitLockedAfterSigned
	}

	beforeSnapshot := audit.Snapshot(d.BrokerParticipations)
	d.BrokerParticipations = append([]deal.BrokerParticipation{}, participations...) // defensive copy
	d.UpdatedAt = time.Now()
	d.AddHistory(d.Status, actorID, "Broker participations updated")

	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "deal.broker_participations.updated",
		EntityType: "Deal",
		EntityID:   d.ID,
		Before:     map[string]any{"broker_participations": beforeSnapshot},
		After:      map[string]any{"broker_participations": audit.Snapshot(d.BrokerParticipations)},
		Metadata: map[string]any{
			"actor_id":    actorID,
			"actor_email": actorEmail,
			"tenant_id":   tenantID,
			"deal_id":     d.ID,
			"sum":         sum,
		},
	})

	return d, nil
}

// ── Checklist operations ──

func (s *DealService) InitDealChecklist(ctx context.Context, tenantID, dealID, brokerID string, items []deal.ChecklistItem, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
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

func (s *DealService) AddChecklistItem(ctx context.Context, tenantID, dealID, brokerID, name string, category deal.ChecklistItemCategory, required bool, description, partyID, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}
	d.AddChecklistItem(name, category, required, description)
	if partyID != "" && len(d.Checklist) > 0 {
		d.Checklist[len(d.Checklist)-1].PartyID = partyID
	}
	d.AddHistory(d.Status, userID, "Checklist item added: "+name)
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) RemoveChecklistItem(ctx context.Context, tenantID, dealID, brokerID, itemID, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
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

func (s *DealService) UpdateChecklistItemStatus(ctx context.Context, tenantID, dealID, brokerID, itemID string, status deal.ChecklistItemStatus, rejectionReason, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}

	// Capture the snapshot the audit row needs *before* mutating —
	// d.UpdateChecklistItemStatus rewrites in place. Item name keeps
	// the audit row readable months later when the operator has long
	// forgotten the UUID.
	var (
		oldStatus deal.ChecklistItemStatus
		itemName  string
		isReq     bool
	)
	for _, it := range d.Checklist {
		if it.ID == itemID {
			oldStatus = it.Status
			itemName = it.Name
			isReq = it.Required
			break
		}
	}

	d.UpdateChecklistItemStatus(itemID, status, rejectionReason)
	d.AddHistory(d.Status, userID, "Checklist item status updated to "+string(status))
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	// One audit action per transition so dashboards can count approvals
	// and rejections separately. The generic "checklist.status_changed"
	// is the catch-all.
	action := "checklist.status_changed"
	switch status {
	case deal.ChecklistApproved:
		action = "checklist.approved"
	case deal.ChecklistRejected:
		action = "checklist.rejected"
	case deal.ChecklistUploaded:
		action = "checklist.uploaded"
	}
	audit.Record(ctx, audit.Entry{
		Action:     action,
		EntityType: "ChecklistItem",
		EntityID:   itemID,
		Before:     map[string]any{"status": string(oldStatus)},
		After:      map[string]any{"status": string(status)},
		Metadata: map[string]any{
			"deal_id":          d.ID,
			"item_name":        itemName,
			"required":         isReq,
			"rejection_reason": rejectionReason,
		},
	})

	return d, nil
}

func (s *DealService) SolicitChecklistItem(ctx context.Context, tenantID, dealID, brokerID, itemID, partyID string, requestedFields []deal.ChecklistRequestedField, userID string) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}

	var itemName string
	for _, it := range d.Checklist {
		if it.ID == itemID {
			itemName = it.Name
			break
		}
	}

	if requestedFields != nil && len(requestedFields) > 0 && partyID == "" {
		return nil, errors.New("party_id is required when requesting fields")
	}
	d.SolicitChecklistItemScoped(itemID, partyID, requestedFields)
	d.AddHistory(d.Status, userID, "Checklist item solicited")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "checklist.solicited",
		EntityType: "ChecklistItem",
		EntityID:   itemID,
		Metadata: map[string]any{
			"deal_id":   d.ID,
			"party_id":  partyID,
			"item_name": itemName,
		},
	})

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
func (s *DealService) GetChecklistItemDownloadURL(ctx context.Context, tenantID, dealID, brokerID, itemID string) (string, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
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

	return s.storage.GetPresignedURL(ctx, "toca-documents", item.StorageKey, presignedURLTTL)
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
	DealID            string      `json:"deal_id"`
	TenantID          string      `json:"tenant_id"`
	PropertyID        string      `json:"property_id"`
	Status            deal.Status `json:"status"`
	CustomerAccountID string      `json:"customer_account_id"`
	BrokerID          string      `json:"broker_id"`
	Timestamp         time.Time   `json:"timestamp"`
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
	DealID             string      `json:"deal_id"`
	TenantID           string      `json:"tenant_id"`
	PropertyID         string      `json:"property_id"`
	OldStatus          deal.Status `json:"old_status"`
	NewStatus          deal.Status `json:"new_status"`
	DealType           string      `json:"deal_type,omitempty"`
	CustomerAccountIDs []string    `json:"customer_account_ids,omitempty"`
	// ActorUserID is the user who triggered the transition. The Esteira's
	// realtime hook uses it to skip the "X moveu para Y" toast on the
	// originating browser (no self-notifications).
	ActorUserID string    `json:"actor_user_id,omitempty"`
	Timestamp   time.Time `json:"timestamp"`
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

// Portal client events

type ClientTicketCreatedEvent struct {
	TicketID          string    `json:"ticket_id"`
	DealID            string    `json:"deal_id"`
	TenantID          string    `json:"tenant_id"`
	PropertyID        string    `json:"property_id"`
	CustomerAccountID string    `json:"customer_account_id"`
	Priority          string    `json:"priority"`
	Category          string    `json:"category"`
	Timestamp         time.Time `json:"timestamp"`
}

func (e ClientTicketCreatedEvent) Name() string         { return "client.ticket.created" }
func (e ClientTicketCreatedEvent) Payload() interface{} { return e }
func (e ClientTicketCreatedEvent) EventID() string      { return "" }

type ClientAppointmentRequestedEvent struct {
	AppointmentID     string    `json:"appointment_id"`
	DealID            string    `json:"deal_id"`
	TenantID          string    `json:"tenant_id"`
	Date              string    `json:"date"`
	PropertyID        string    `json:"property_id"`
	CustomerAccountID string    `json:"customer_account_id"`
	BrokerID          string    `json:"broker_id"`
	Timestamp         time.Time `json:"timestamp"`
}

func (e ClientAppointmentRequestedEvent) Name() string         { return "client.appointment.requested" }
func (e ClientAppointmentRequestedEvent) Payload() interface{} { return e }
func (e ClientAppointmentRequestedEvent) EventID() string      { return "" }

type ClientDocumentUploadedEvent struct {
	DealID            string    `json:"deal_id"`
	ItemID            string    `json:"item_id"`
	FileName          string    `json:"file_name"`
	TenantID          string    `json:"tenant_id"`
	CustomerAccountID string    `json:"customer_account_id"`
	Timestamp         time.Time `json:"timestamp"`
}

func (e ClientDocumentUploadedEvent) Name() string         { return "client.document.uploaded" }
func (e ClientDocumentUploadedEvent) Payload() interface{} { return e }
func (e ClientDocumentUploadedEvent) EventID() string      { return "" }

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
func (e ClientInvitedEvent) Name() string         { return "auth.client.invited" }
func (e ClientInvitedEvent) Payload() interface{} { return e }

func (s *DealService) InviteSigner(ctx context.Context, tenantID, dealID, brokerID, signerID string) error {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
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
	if partyIdx := findPartyIndexByID(d.Parties, targetSigner.ID); partyIdx != -1 {
		d.Parties[partyIdx].AccountID = authResp.Data.AccountID
	}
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
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue client.invited event for account=%s: %v", targetSigner.AccountID, err)
		}
	}

	return nil
}
