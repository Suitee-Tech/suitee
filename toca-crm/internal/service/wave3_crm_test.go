package service

import (
	"context"
	"strings"
	"testing"
	"time"

	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

func TestLeadService_CreateAndPatch_InternationalPlusPhoneAllowed(t *testing.T) {
	repo := newAcceptRepo()
	svc := newCreateService(repo, &capturingEventBus{})

	intlLead := &lead.Lead{
		ID:       "lead-intl-1",
		TenantID: "tenant-intl",
		Name:     "Maria Oliveira",
		Email:    "maria@example.com",
		Phone:    "+1 415 555 1234",
		Source:   lead.LeadSourceWebsite,
		Status:   lead.LeadStatusNew,
	}
	if err := svc.Create(context.Background(), intlLead); err != nil {
		t.Fatalf("Create() failed for explicit +international phone: %v", err)
	}
	if intlLead.Phone != "+14155551234" {
		t.Fatalf("normalized intl phone = %q, want +14155551234", intlLead.Phone)
	}

	patched, ok, err := svc.Patch(context.Background(), intlLead.ID, "tenant-intl", nil, map[string]interface{}{
		"Phone": "+351 912 345 678",
	})
	if err != nil || !ok || patched == nil {
		t.Fatalf("Patch() failed for explicit +international phone: ok=%v err=%v", ok, err)
	}
	if patched.Phone != "+351912345678" {
		t.Fatalf("patched phone = %q, want +351912345678", patched.Phone)
	}
}

func TestAcceptAndRejectAssignment_CASConflict(t *testing.T) {
	ctx := pkgcontext.WithTenantID(context.Background(), "tenant-cas")
	l := pendingLead("lead-cas-1", "tenant-cas", "broker-1")
	repo := newAcceptRepo(l)
	svc := newAcceptTestService(repo)

	// Simulate concurrent SLA bump updating UpdatedSeq between read and write.
	staleRepo := &wave3StaleCASRepo{inMemoryAcceptLeadRepo: repo}
	svc.repo = staleRepo

	if _, err := svc.AcceptAssignment(ctx, l.ID, "broker-1"); err == nil || !strings.HasPrefix(err.Error(), "lead status") {
		t.Fatalf("AcceptAssignment() err = %v, want 'lead status ...' conflict", err)
	}
	if _, err := svc.RejectAssignment(ctx, l.ID, "broker-1", "sem agenda"); err == nil || !strings.HasPrefix(err.Error(), "lead status") {
		t.Fatalf("RejectAssignment() err = %v, want 'lead status ...' conflict", err)
	}
}

type wave3StaleCASRepo struct {
	*inMemoryAcceptLeadRepo
}

func (r *wave3StaleCASRepo) Patch(_ context.Context, _ string, _ string, _ *lead.LeadExpectedVersion, _ map[string]interface{}) (*lead.Lead, bool, error) {
	// Return ok=false to simulate concurrent mutation failing CAS.
	return nil, false, nil
}

type wave3PagedSLARepo struct {
	slaCheckLeadRepo
	pageCalls []int64
}

func (r *wave3PagedSLARepo) ListForSLARedirectPage(_ context.Context, _ string, _ []string, maxRetries int, cutoff time.Time, limit, offset int64) ([]*lead.Lead, error) {
	r.pageCalls = append(r.pageCalls, offset)
	filtered := make([]*lead.Lead, 0, len(r.pending))
	for _, l := range r.pending {
		if l.RouletteRetries < maxRetries && !l.AssignedAt.After(cutoff) {
			clone := *l
			filtered = append(filtered, &clone)
		}
	}
	if offset >= int64(len(filtered)) {
		return nil, nil
	}
	end := offset + limit
	if end > int64(len(filtered)) {
		end = int64(len(filtered))
	}
	return filtered[offset:end], nil
}

func TestCheckSLAViolations_PaginatesBeyond50Leads(t *testing.T) {
	now := time.Now()
	pending := make([]*lead.Lead, 0, 55)
	for i := 0; i < 55; i++ {
		src := lead.LeadSourceWebsite
		exp := now.Add(10 * time.Minute)
		// First 50 match Referral tier (longer 30m deadline, not yet expired); #51..54 match standard tier & ARE expired.
		if i < 50 {
			src = lead.LeadSourceReferral
		} else {
			exp = now.Add(-1 * time.Minute)
		}
		pending = append(pending, &lead.Lead{
			ID:               "lead-sla-" + string(rune('0'+i/10)) + string(rune('0'+i%10)),
			TenantID:         "t-sla",
			Source:           src,
			Status:           lead.LeadStatusPendingAcceptance,
			AssignedBrokerID: "broker-1",
			AssignedAt:       now.Add(-10 * time.Minute),
			ExpiresAt:        exp,
		})
	}

	repo := &wave3PagedSLARepo{slaCheckLeadRepo: slaCheckLeadRepo{pending: pending}}
	rouletteRepo := &slaCheckRouletteRepo{
		tenants: []string{"t-sla"},
		cfg: &lead.RouletteConfig{
			Enabled: true,
			SLATiers: []lead.SLATier{
				{ID: "sla-standard", Name: "Padrão", TimeLimitMin: 5, MaxRetries: 2, AppliesTo: nil},
				{ID: "sla-vip", Name: "VIP", TimeLimitMin: 30, MaxRetries: 2, AppliesTo: []string{"REFERRAL"}},
			},
		},
	}

	svc := NewLeadSLAService(repo, rouletteRepo, &wave3StubBrokerRepo{}, nil, nil)
	if err := svc.CheckSLAViolations(context.Background()); err != nil {
		t.Fatalf("CheckSLAViolations() error = %v", err)
	}
	if len(repo.pageCalls) < 2 {
		t.Fatalf("expected pagination past 50 leads (offset 0 and offset 50), got calls %v", repo.pageCalls)
	}
	if len(repo.patchCalls) == 0 {
		t.Fatal("expected expired standard leads at index >= 50 to be patched")
	}
}

type wave3StubBrokerRepo struct {
	broker.Repository
	brokers map[string]*broker.Broker
}

func (r *wave3StubBrokerRepo) GetByIDs(_ context.Context, _ string, ids []string) (map[string]*broker.Broker, error) {
	out := map[string]*broker.Broker{}
	for _, id := range ids {
		if b, ok := r.brokers[id]; ok {
			out[id] = b
		}
	}
	return out, nil
}

type wave3RouletteCASRepo struct {
	lead.RouletteRepository
	cfg     *lead.RouletteConfig
	casLog  [][2]int
	lastIdx int
}

func (r *wave3RouletteCASRepo) GetConfig(_ context.Context, _ string) (*lead.RouletteConfig, error) {
	clone := *r.cfg
	clone.LastIndex = r.lastIdx
	if r.cfg.StageLastIndex != nil {
		clone.StageLastIndex = make(map[string]int, len(r.cfg.StageLastIndex))
		for k, v := range r.cfg.StageLastIndex {
			clone.StageLastIndex[k] = v
		}
	}
	return &clone, nil
}

func (r *wave3RouletteCASRepo) SetIndexCAS(_ context.Context, _ string, stage string, expected, next int) (bool, error) {
	if stage != "" && r.cfg.StageLastIndex != nil {
		cur, ok := r.cfg.StageLastIndex[stage]
		if !ok {
			cur = r.lastIdx
		}
		if cur != expected {
			return false, nil
		}
		r.cfg.StageLastIndex[stage] = next
		r.casLog = append(r.casLog, [2]int{expected, next})
		return true, nil
	}
	if r.lastIdx != expected {
		return false, nil
	}
	r.lastIdx = next
	r.casLog = append(r.casLog, [2]int{expected, next})
	return true, nil
}

type wave3RaceAssignLeadRepo struct {
	*inMemoryAcceptLeadRepo
	alreadyAssigned bool
}

func (r *wave3RaceAssignLeadRepo) AssignBrokerIfUnassigned(_ context.Context, _, _, _, _ string) (bool, error) {
	if r.alreadyAssigned {
		return false, nil
	}
	return true, nil
}

func (r *wave3RaceAssignLeadRepo) GetActiveLeadCountsByBroker(_ context.Context, _ string, _ []string) (map[string]int, error) {
	return map[string]int{}, nil
}

func TestAssignByRoulette_RollsBackPointerWhenLeadAlreadyAssigned(t *testing.T) {
	l := &lead.Lead{
		ID:       "lead-race-1",
		TenantID: "t-race",
		Source:   lead.LeadSourceWebsite,
		Status:   lead.LeadStatusNew,
	}
	leadRepo := &wave3RaceAssignLeadRepo{
		inMemoryAcceptLeadRepo: newAcceptRepo(),
		alreadyAssigned:        true,
	}
	rRepo := &wave3RouletteCASRepo{
		lastIdx: -1,
		cfg: &lead.RouletteConfig{
			TenantID:      "t-race",
			Enabled:       true,
			ActiveBrokers: []string{"b1", "b2"},
			DistMethod:    lead.DistMethodSequential,
		},
	}
	bRepo := &wave3StubBrokerRepo{
		brokers: map[string]*broker.Broker{
			"b1": {ID: "b1", Active: true},
			"b2": {ID: "b2", Active: true},
		},
	}

	svc := NewLeadRouletteService(leadRepo, rRepo, nil, bRepo, nil, nil)
	ok, err := svc.AssignByRoulette(context.Background(), l, "")
	if err != nil || ok {
		t.Fatalf("AssignByRoulette() = (%v, %v), want (false, nil)", ok, err)
	}
	if rRepo.lastIdx != -1 {
		t.Fatalf("expected roulette pointer rollback to -1 after failed/duplicate AssignBrokerIfUnassigned, got %d (log=%v)", rRepo.lastIdx, rRepo.casLog)
	}
}

type wave3PagedUnassignedRepo struct {
	*inMemoryAcceptLeadRepo
	all      []*lead.Lead
	offsets  []int64
	assigned []string
}

func (r *wave3PagedUnassignedRepo) ListUnassignedPage(_ context.Context, _ string, limit, offset int64) ([]*lead.Lead, error) {
	r.offsets = append(r.offsets, offset)
	if offset >= int64(len(r.all)) {
		return nil, nil
	}
	end := offset + limit
	if end > int64(len(r.all)) {
		end = int64(len(r.all))
	}
	out := make([]*lead.Lead, 0, end-offset)
	for _, l := range r.all[offset:end] {
		clone := *l
		out = append(out, &clone)
	}
	return out, nil
}

func (r *wave3PagedUnassignedRepo) AssignBrokerIfUnassigned(_ context.Context, leadID, _, brokerID, _ string) (bool, error) {
	r.assigned = append(r.assigned, leadID+"->"+brokerID)
	return true, nil
}

func (r *wave3PagedUnassignedRepo) GetActiveLeadCountsByBroker(_ context.Context, _ string, _ []string) (map[string]int, error) {
	return map[string]int{}, nil
}

func TestAssignUnassignedLeads_PaginatesPastIneligibleFrontLeads(t *testing.T) {
	leads := make([]*lead.Lead, 0, 202)
	for i := 0; i < 200; i++ {
		leads = append(leads, &lead.Lead{
			ID:       "ineligible-" + time.Now().Format("150405") + "-" + string(rune('a'+i%26)),
			TenantID: "t-page",
			Status:   lead.LeadStatusLost, // stage LOST uses empty pool? configure StageBrokerPools below
		})
		leads[i].ID = "ineligible-" + string(rune('0'+i/100)) + string(rune('0'+(i/10)%10)) + string(rune('0'+i%10))
	}
	leads = append(leads, &lead.Lead{
		ID:       "eligible-201",
		TenantID: "t-page",
		Status:   lead.LeadStatusNew,
	})

	leadRepo := &wave3PagedUnassignedRepo{
		inMemoryAcceptLeadRepo: newAcceptRepo(),
		all:                    leads,
	}
	rRepo := &wave3RouletteCASRepo{
		lastIdx: -1,
		cfg: &lead.RouletteConfig{
			TenantID: "t-page",
			Enabled:  true,
			StageBrokerPools: map[string][]string{
				"NEW":  {"b-new"},
				"LOST": {"b-inactive"},
			},
			StageLastIndex: map[string]int{
				"NEW":  -1,
				"LOST": -1,
			},
			DistMethod: lead.DistMethodSequential,
		},
	}
	bRepo := &wave3StubBrokerRepo{
		brokers: map[string]*broker.Broker{
			"b-new":      {ID: "b-new", Active: true},
			"b-inactive": {ID: "b-inactive", Active: false},
		},
	}

	svc := NewLeadRouletteService(leadRepo, rRepo, nil, bRepo, nil, nil)
	got, err := svc.AssignUnassignedLeads(context.Background(), "t-page", 10)
	if err != nil {
		t.Fatalf("AssignUnassignedLeads() error = %v", err)
	}
	if got != 1 {
		t.Fatalf("assigned = %d, want 1 (offsets=%v, assigned=%v)", got, leadRepo.offsets, leadRepo.assigned)
	}
	if len(leadRepo.offsets) < 2 || leadRepo.offsets[1] != 200 {
		t.Fatalf("expected offset 200 on page 2, got offsets %v", leadRepo.offsets)
	}
}
