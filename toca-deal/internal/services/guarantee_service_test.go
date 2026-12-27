package services

import (
	"context"
	"fmt"
	"sort"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/guarantee"
	"github.com/oginoino/toca/toca-deal/internal/guarantee/bureau"
	"github.com/oginoino/toca/toca-deal/internal/guarantee/provider"
	"github.com/stretchr/testify/require"
)

type memoryGuaranteeRepo struct {
	rows []*guarantee.Guarantee
}

func cloneGuarantee(g *guarantee.Guarantee) *guarantee.Guarantee {
	if g == nil {
		return nil
	}
	cp := *g
	return &cp
}

func (m *memoryGuaranteeRepo) GetActiveByDeal(_ context.Context, tenantID, dealID string) (*guarantee.Guarantee, error) {
	for _, r := range m.rows {
		if r.TenantID == tenantID && r.DealID == dealID && r.IsActive {
			return cloneGuarantee(r), nil
		}
	}
	return nil, nil
}
func (m *memoryGuaranteeRepo) GetActiveByDealService(ctx context.Context, tenantID, dealID string) (*guarantee.Guarantee, error) {
	return m.GetActiveByDeal(ctx, tenantID, dealID)
}
func (m *memoryGuaranteeRepo) GetActiveByContract(_ context.Context, tenantID, contractID string) (*guarantee.Guarantee, error) {
	for _, r := range m.rows {
		if r.TenantID == tenantID && r.ContractID == contractID && r.IsActive {
			return cloneGuarantee(r), nil
		}
	}
	return nil, nil
}
func (m *memoryGuaranteeRepo) ListHistoryByDeal(_ context.Context, tenantID, dealID string) ([]*guarantee.Guarantee, error) {
	out := make([]*guarantee.Guarantee, 0)
	for _, r := range m.rows {
		if r.TenantID == tenantID && r.DealID == dealID {
			out = append(out, cloneGuarantee(r))
		}
	}
	return out, nil
}
func (m *memoryGuaranteeRepo) ReplaceActive(_ context.Context, g *guarantee.Guarantee, reason string) error {
	now := time.Now().UTC()
	for _, r := range m.rows {
		if r.TenantID == g.TenantID && r.DealID == g.DealID && r.IsActive {
			r.IsActive = false
			r.InactivatedAt = &now
			r.InactivatedReason = reason
		}
	}
	cp := cloneGuarantee(g)
	cp.IsActive = true
	cp.Version = 1
	m.rows = append(m.rows, cp)
	return nil
}
func (m *memoryGuaranteeRepo) UpdateActive(_ context.Context, g *guarantee.Guarantee, expectedVersion int) error {
	for i, r := range m.rows {
		if r.ID == g.ID && r.TenantID == g.TenantID && r.IsActive {
			if r.Version != expectedVersion {
				return guarantee.ErrConflict
			}
			cp := cloneGuarantee(g)
			cp.Version = expectedVersion + 1
			m.rows[i] = cp
			g.Version = cp.Version
			return nil
		}
	}
	return guarantee.ErrNotFound
}
func (m *memoryGuaranteeRepo) BindContract(_ context.Context, tenantID, guaranteeID, contractID string, newStatus guarantee.WorkflowStatus) error {
	for _, r := range m.rows {
		if r.ID == guaranteeID && r.TenantID == tenantID && r.IsActive {
			r.ContractID = contractID
			r.WorkflowStatus = newStatus
			r.Version++
			return nil
		}
	}
	return guarantee.ErrNotFound
}
func (m *memoryGuaranteeRepo) RepointContract(_ context.Context, tenantID, guaranteeID, newContractID string) error {
	for _, r := range m.rows {
		if r.ID == guaranteeID && r.TenantID == tenantID && r.IsActive {
			r.ContractID = newContractID
			r.Version++
			return nil
		}
	}
	return guarantee.ErrNotFound
}
func (m *memoryGuaranteeRepo) SupersedeForContract(_ context.Context, tenantID, contractID, reason string) error {
	now := time.Now().UTC()
	for _, r := range m.rows {
		if r.TenantID == tenantID && r.ContractID == contractID && r.IsActive {
			r.IsActive = false
			r.InactivatedAt = &now
			r.InactivatedReason = reason
		}
	}
	return nil
}
func (m *memoryGuaranteeRepo) ListExpiringService(_ context.Context, maxValidUntil, afterValidUntil, afterID string, limit int) ([]*guarantee.Guarantee, error) {
	out := make([]*guarantee.Guarantee, 0)
	for _, r := range m.rows {
		if !r.IsActive || r.WorkflowStatus != guarantee.StatusGarantiaAtiva || r.ValidUntil == "" || r.ValidUntil > maxValidUntil {
			continue
		}
		if afterValidUntil != "" {
			if r.ValidUntil < afterValidUntil || (r.ValidUntil == afterValidUntil && r.ID <= afterID) {
				continue
			}
		}
		out = append(out, cloneGuarantee(r))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].ValidUntil != out[j].ValidUntil {
			return out[i].ValidUntil < out[j].ValidUntil
		}
		return out[i].ID < out[j].ID
	})
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}
func (m *memoryGuaranteeRepo) UpdateExpiryStateService(_ context.Context, g *guarantee.Guarantee, expectedVersion int) error {
	for i, r := range m.rows {
		if r.ID == g.ID && r.TenantID == g.TenantID && r.IsActive && r.Version == expectedVersion {
			cp := cloneGuarantee(g)
			cp.Version = expectedVersion + 1
			m.rows[i] = cp
			g.Version = cp.Version
			return nil
		}
	}
	return guarantee.ErrConflict
}

type fakeDealRepoForGuarantee struct {
	deal.Repository
	deals map[string]*deal.Deal
}

func (f *fakeDealRepoForGuarantee) GetByID(_ context.Context, tenantID, id string) (*deal.Deal, error) {
	d := f.deals[id]
	if d == nil || d.TenantID != tenantID {
		return nil, nil
	}
	return d, nil
}

type recordingEventBus struct {
	events.EventBus
	published []events.Event
}

func (b *recordingEventBus) Publish(_ context.Context, e events.Event) error {
	b.published = append(b.published, e)
	return nil
}

func (b *recordingEventBus) PublishReliable(_ context.Context, e events.Event) error {
	b.published = append(b.published, e)
	return nil
}

type fakePropGuaranteeProvider struct {
	accepted map[string][]guarantee.Type
}

func (f *fakePropGuaranteeProvider) GetAcceptedGuarantees(_ context.Context, _, propertyID string) ([]guarantee.Type, error) {
	return f.accepted[propertyID], nil
}

func TestGuaranteeService_InheritanceAndExpirySweep(t *testing.T) {
	ctx := context.Background()
	repo := &memoryGuaranteeRepo{}
	bus := &recordingEventBus{}
	deals := &fakeDealRepoForGuarantee{deals: map[string]*deal.Deal{
		"d-inh": {ID: "d-inh", TenantID: "t-1", PropertyID: "prop-1", Type: deal.TypeRent, Value: 3000},
	}}
	svc := NewGuaranteeService(repo, deals, bus, provider.NewRegistry(), bureau.NewRegistry()).
		WithPropertyGuaranteeProvider(&fakePropGuaranteeProvider{
			accepted: map[string][]guarantee.Type{
				"prop-1": {guarantee.TypeSeguroFianca, guarantee.TypeFiador},
			},
		})

	view, err := svc.GetForDeal(ctx, "t-1", "d-inh")
	require.NoError(t, err)
	require.Equal(t, []guarantee.Type{guarantee.TypeFiador, guarantee.TypeSeguroFianca}, view.AcceptedOptions)

	_, err = svc.SelectForDeal(ctx, "t-1", "d-inh", "u-1", SelectGuaranteeRequest{
		Type: guarantee.TypeCaucao, Subtype: guarantee.SubtypeDinheiro, TotalAmountCents: 300000,
	})
	require.ErrorIs(t, err, guarantee.ErrNotAllowed)

	view, err = svc.SelectForDeal(ctx, "t-1", "d-inh", "u-1", SelectGuaranteeRequest{Type: guarantee.TypeSeguroFianca})
	require.NoError(t, err)
	_, err = svc.Transition(ctx, "t-1", "d-inh", TransitionGuaranteeRequest{Status: guarantee.StatusEmAnaliseRisco}, false)
	require.NoError(t, err)
	_, err = svc.Transition(ctx, "t-1", "d-inh", TransitionGuaranteeRequest{Status: guarantee.StatusAprovada}, true)
	require.NoError(t, err)
	// Activate with valid_until 45 days from base date.
	base := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)
	_, err = svc.Activate(ctx, "t-1", "d-inh", ActivateGuaranteeRequest{
		PolicyOrRef: "AP-1", ValidFrom: "2026-01-01", ValidUntil: base.AddDate(0, 0, 45).Format("2006-01-02"),
	})
	require.NoError(t, err)

	// Sweep at D-45 -> D-60 threshold alert emitted once; second run at D-40 is deduplicated.
	exp, unc, err := svc.SweepExpiringGuarantees(ctx, base)
	require.NoError(t, err)
	require.Equal(t, 1, exp)
	require.Equal(t, 0, unc)
	require.Equal(t, "deal.guarantee.expiring", bus.published[len(bus.published)-1].Name())

	exp, unc, err = svc.SweepExpiringGuarantees(ctx, base.AddDate(0, 0, 5))
	require.NoError(t, err)
	require.Equal(t, 0, exp)
	require.Equal(t, 0, unc)

	// Sweep at D-25 -> D-30 threshold alert emitted.
	exp, unc, err = svc.SweepExpiringGuarantees(ctx, base.AddDate(0, 0, 20))
	require.NoError(t, err)
	require.Equal(t, 1, exp)
	require.Equal(t, 0, unc)

	// Sweep at D-0 -> valid_until is inclusive through end of day (America/Sao_Paulo),
	// so it remains covered on the last day of validity.
	exp, unc, err = svc.SweepExpiringGuarantees(ctx, base.AddDate(0, 0, 45))
	require.NoError(t, err)
	require.Equal(t, 0, exp)
	require.Equal(t, 0, unc)

	// Sweep at D+1 -> transitions to GARANTIA_DESCOBERTA and emits deal.guarantee.uncovered.
	exp, unc, err = svc.SweepExpiringGuarantees(ctx, base.AddDate(0, 0, 46))
	require.NoError(t, err)
	require.Equal(t, 0, exp)
	require.Equal(t, 1, unc)
	require.Equal(t, "deal.guarantee.uncovered", bus.published[len(bus.published)-1].Name())
	active, err := repo.GetActiveByDeal(ctx, "t-1", "d-inh")
	require.NoError(t, err)
	require.Equal(t, guarantee.StatusGarantiaDescoberta, active.WorkflowStatus)
}

func TestGuaranteeService_ExpirySweepKeysetPagination(t *testing.T) {
	ctx := context.Background()
	repo := &memoryGuaranteeRepo{}
	bus := &recordingEventBus{}
	svc := NewGuaranteeService(repo, &fakeDealRepoForGuarantee{deals: map[string]*deal.Deal{}}, bus, provider.NewRegistry(), bureau.NewRegistry())

	base := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)
	validUntil := base.AddDate(0, 0, 20).Format("2006-01-02")
	const total = 505
	for i := 0; i < total; i++ {
		repo.rows = append(repo.rows, &guarantee.Guarantee{
			ID:             fmt.Sprintf("g-%04d", i),
			TenantID:       "t-1",
			DealID:         fmt.Sprintf("d-%04d", i),
			Type:           guarantee.TypeSeguroFianca,
			WorkflowStatus: guarantee.StatusGarantiaAtiva,
			ValidUntil:     validUntil,
			IsActive:       true,
			Version:        1,
		})
	}

	exp, unc, err := svc.SweepExpiringGuarantees(ctx, base)
	require.NoError(t, err)
	require.Equal(t, total, exp)
	require.Equal(t, 0, unc)
}

func TestGuaranteeServiceLifecycleSwitchPortalAndContractEvent(t *testing.T) {
	ctx := context.Background()
	repo := &memoryGuaranteeRepo{}
	bus := &recordingEventBus{}
	deals := &fakeDealRepoForGuarantee{deals: map[string]*deal.Deal{
		"deal-1": {ID: "deal-1", TenantID: "t-1", Type: deal.TypeRent, Value: 3000},
		"sale-1": {ID: "sale-1", TenantID: "t-1", Type: deal.TypeSale, Value: 500000},
	}}
	svc := NewGuaranteeService(repo, deals, bus, provider.NewRegistry(), bureau.NewRegistry())

	// Sale deals cannot select rental guarantees.
	_, err := svc.SelectForDeal(ctx, "t-1", "sale-1", "u-1", SelectGuaranteeRequest{Type: guarantee.TypeFiador})
	require.ErrorIs(t, err, guarantee.ErrValidation)

	// Select cash deposit within 3x pure rent cap.
	view, err := svc.SelectForDeal(ctx, "t-1", "deal-1", "u-1", SelectGuaranteeRequest{
		Type:             guarantee.TypeCaucao,
		Subtype:          guarantee.SubtypeDinheiro,
		TotalAmountCents: 600000,
		CondominiumCents: 50000,
		IPTUMonthlyCents: 15000,
	})
	require.NoError(t, err)
	require.Equal(t, guarantee.LegalCaucao, view.Active.LegalCategory)
	require.Equal(t, int64(365000), view.Active.PackageCents)
	firstID := view.Active.ID

	// Switching to SEGURO_FIANCA deactivates CAUCAO preserving history (Art. 37).
	view, err = svc.SelectForDeal(ctx, "t-1", "deal-1", "u-1", SelectGuaranteeRequest{
		Type:              guarantee.TypeSeguroFianca,
		Installments:      12,
		InstallmentCents:  32000,
		BillingChannel:    guarantee.BillingBoleto,
		CondominiumCents:  50000,
		IPTUMonthlyCents:  15000,
		InactivatedReason: "cliente preferiu seguro",
		Details:           map[string]any{"provider_name": "Porto Seguro"},
	})
	require.NoError(t, err)
	require.NotEqual(t, firstID, view.Active.ID)
	require.Len(t, view.History, 2)
	require.Equal(t, guarantee.PayoutGuaranteed, view.Active.PayoutMode)
	require.True(t, view.Active.ChargeMonthly)

	// Submit to manual provider -> moves to EM_ANALISE_RISCO.
	res, g, err := svc.SubmitToProvider(ctx, "t-1", "deal-1")
	require.NoError(t, err)
	require.True(t, res.PendingManual)
	require.Equal(t, guarantee.StatusEmAnaliseRisco, g.WorkflowStatus)

	// Run manual bureau check.
	bres, _, err := svc.RunBureauCheck(ctx, "t-1", "deal-1", BureauCheckRequest{PartyID: "p-1"})
	require.NoError(t, err)
	require.Equal(t, bureau.OutcomePending, bres.Outcome)

	// Approving requires approver permission.
	_, err = svc.Transition(ctx, "t-1", "deal-1", TransitionGuaranteeRequest{Status: guarantee.StatusAprovada}, false)
	require.ErrorIs(t, err, guarantee.ErrForbiddenStep)

	// Reject keeps internal reason hidden from portal view.
	_, err = svc.Transition(ctx, "t-1", "deal-1", TransitionGuaranteeRequest{
		Status:            guarantee.StatusRecusada,
		RejectionInternal: "score 250 protesto",
	}, true)
	require.NoError(t, err)
	portal, err := svc.GetPortalView(ctx, "t-1", "deal-1")
	require.NoError(t, err)
	require.Equal(t, guarantee.GenericRejectionPortalMessage, portal.PublicMessage)

	// Re-analyze and approve -> snapshot clears legacy SecurityDeposit and populates deal.contract.signed.
	_, err = svc.Transition(ctx, "t-1", "deal-1", TransitionGuaranteeRequest{Status: guarantee.StatusEmAnaliseRisco}, false)
	require.NoError(t, err)
	_, err = svc.Transition(ctx, "t-1", "deal-1", TransitionGuaranteeRequest{Status: guarantee.StatusAprovada}, true)
	require.NoError(t, err)

	snap, syncedDep, err := svc.ValidateAndSnapshotForContract(ctx, "t-1", "deal-1", 3000, []contract.Signatory{{Role: contract.RoleInquilino}}, 0)
	require.NoError(t, err)
	require.Zero(t, syncedDep)
	require.Equal(t, guarantee.TypeSeguroFianca, snap.Type)

	// Signing with RoleFiador alongside SEGURO_FIANCA is rejected (Art. 37).
	err = svc.ValidateForSignature(ctx, "t-1", "deal-1", []contract.Signatory{{Role: contract.RoleFiador}}, 0)
	require.ErrorIs(t, err, guarantee.ErrArt37)

	// Contract signed event carries Guarantee snapshot.
	c := &contract.Contract{ID: "c-1", DealID: "deal-1", TenantID: "t-1", Type: contract.TypeLocacao, StartDate: time.Now(), Guarantee: snap}
	evt := buildContractSignedEvent(c, deals.deals["deal-1"], time.Now())
	require.NotNil(t, evt.Data.Guarantee)
	require.Equal(t, "SEGURO_FIANCA", evt.Data.Guarantee.Type)
	require.Equal(t, "BOLETO", evt.Data.Guarantee.BillingChannel)

	// Activate publishes deal.guarantee.activated.
	act, err := svc.Activate(ctx, "t-1", "deal-1", ActivateGuaranteeRequest{
		PolicyOrRef: "AP-999",
		ValidFrom:   "2027-01-01",
		ValidUntil:  "2027-12-31",
	})
	require.NoError(t, err)
	require.Equal(t, guarantee.StatusGarantiaAtiva, act.WorkflowStatus)
	require.Equal(t, "deal.guarantee.activated", bus.published[len(bus.published)-1].Name())
}

func TestGuaranteeService_SyncOnAmendmentSignedRepointsOrSupersedes(t *testing.T) {
	ctx := context.Background()
	tenantID := "t-amend"
	dealID := "d-amend"
	repo := &memoryGuaranteeRepo{
		rows: []*guarantee.Guarantee{
			{
				ID:             "g-active",
				TenantID:       tenantID,
				DealID:         dealID,
				ContractID:     "ctr-orig",
				Type:           guarantee.TypeSeguroFianca,
				LegalCategory:  guarantee.LegalSeguroFianca,
				WorkflowStatus: guarantee.StatusGarantiaAtiva,
				IsActive:       true,
				Version:        3,
			},
		},
	}
	svc := NewGuaranteeService(repo, nil, nil, nil, nil)

	// Keeping the same guarantee repoints the active row to the signed amendment.
	err := svc.SyncOnAmendmentSigned(ctx, tenantID, "ctr-orig", "ctr-amend", &guarantee.Snapshot{
		ID:   "g-active",
		Type: guarantee.TypeSeguroFianca,
	})
	require.NoError(t, err)
	active, err := repo.GetActiveByContract(ctx, tenantID, "ctr-amend")
	require.NoError(t, err)
	require.NotNil(t, active)
	require.Equal(t, "g-active", active.ID)
	require.Equal(t, guarantee.StatusGarantiaAtiva, active.WorkflowStatus)

	// Clearing the guarantee supersedes the row.
	err = svc.SyncOnAmendmentSigned(ctx, tenantID, "ctr-amend", "ctr-amend-2", nil)
	require.NoError(t, err)
	active, err = repo.GetActiveByContract(ctx, tenantID, "ctr-amend")
	require.NoError(t, err)
	require.Nil(t, active)
}
