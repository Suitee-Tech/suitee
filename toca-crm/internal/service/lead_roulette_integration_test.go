//go:build integration

package service

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"github.com/oginoino/toca/toca-crm/internal/repository"
)

func TestRoulette_StagePoolsSequentialOrder(t *testing.T) {
	ctx := context.Background()
	db := connectTestDB(t, ctx)
	defer db.Close()

	tenantID := uuid.NewString()

	leadRepo := repository.NewLeadPostgresRepository(db)
	rouletteRepo := repository.NewRoulettePostgresRepository(db)
	historyRepo := repository.NewRouletteHistoryPostgresRepository(db)
	brokerRepo := repository.NewBrokerPostgresRepository(db)

	svc := NewLeadRouletteService(leadRepo, rouletteRepo, historyRepo, brokerRepo, nil, nil)

	brokerIDs := createBrokers(t, ctx, brokerRepo, tenantID, 5)

	cfg := &lead.RouletteConfig{
		TenantID:         tenantID,
		Enabled:          true,
		ActiveBrokers:    []string{brokerIDs[0], brokerIDs[1]},
		LastIndex:        -1,
		StageBrokerPools: map[string][]string{"NEW": brokerIDs},
		StageLastIndex:   map[string]int{},
		DistMethod:       lead.DistMethodSequential,
		AutoCapLimit:     false,
		RespectSpecialty: false,
		RespectRegion:    false,
		RespectSchedule:  false,
	}
	if err := rouletteRepo.UpdateConfig(ctx, cfg); err != nil {
		t.Fatalf("init config: %v", err)
	}

	assignments := make([]string, 0, 10)
	for i := 0; i < 10; i++ {
		l := newTestLead(t, tenantID)
		if err := leadRepo.Create(ctx, l); err != nil {
			t.Fatalf("create lead: %v", err)
		}
		ok, err := svc.AssignByRoulette(ctx, l, "")
		if err != nil {
			t.Fatalf("assign: %v", err)
		}
		if !ok {
			t.Fatalf("expected assigned=true, got false")
		}

		updated, err := leadRepo.GetByID(ctx, l.ID)
		if err != nil {
			t.Fatalf("get lead: %v", err)
		}
		assignments = append(assignments, updated.AssignedBrokerID)
	}

	for i := 0; i < len(assignments); i++ {
		want := brokerIDs[i%len(brokerIDs)]
		if assignments[i] != want {
			t.Fatalf("assignment[%d] expected %s, got %s (all=%v)", i, want, assignments[i], assignments)
		}
	}
}

func TestRoulette_StagePoolsNormalizesStatusCase(t *testing.T) {
	ctx := context.Background()
	db := connectTestDB(t, ctx)
	defer db.Close()

	tenantID := uuid.NewString()

	leadRepo := repository.NewLeadPostgresRepository(db)
	rouletteRepo := repository.NewRoulettePostgresRepository(db)
	historyRepo := repository.NewRouletteHistoryPostgresRepository(db)
	brokerRepo := repository.NewBrokerPostgresRepository(db)

	svc := NewLeadRouletteService(leadRepo, rouletteRepo, historyRepo, brokerRepo, nil, nil)

	brokerIDs := createBrokers(t, ctx, brokerRepo, tenantID, 5)

	cfg := &lead.RouletteConfig{
		TenantID:         tenantID,
		Enabled:          true,
		ActiveBrokers:    []string{brokerIDs[0], brokerIDs[1]},
		LastIndex:        -1,
		StageBrokerPools: map[string][]string{"NEW": brokerIDs},
		StageLastIndex:   map[string]int{},
		DistMethod:       lead.DistMethodSequential,
		AutoCapLimit:     false,
		RespectSpecialty: false,
		RespectRegion:    false,
		RespectSchedule:  false,
	}
	if err := rouletteRepo.UpdateConfig(ctx, cfg); err != nil {
		t.Fatalf("init config: %v", err)
	}

	l := newTestLead(t, tenantID)
	l.Status = lead.LeadStatus("new")
	if err := leadRepo.Create(ctx, l); err != nil {
		t.Fatalf("create lead: %v", err)
	}
	ok, err := svc.AssignByRoulette(ctx, l, "")
	if err != nil {
		t.Fatalf("assign: %v", err)
	}
	if !ok {
		t.Fatalf("expected assigned=true, got false")
	}

	updated, err := leadRepo.GetByID(ctx, l.ID)
	if err != nil {
		t.Fatalf("get lead: %v", err)
	}
	if updated.AssignedBrokerID != brokerIDs[0] {
		t.Fatalf("expected broker %s, got %s", brokerIDs[0], updated.AssignedBrokerID)
	}
}

func TestRoulette_RespectSpecialtyDoesNotBlockWhenBrokerHasNoSpecialties(t *testing.T) {
	ctx := context.Background()
	db := connectTestDB(t, ctx)
	defer db.Close()

	tenantID := uuid.NewString()

	leadRepo := repository.NewLeadPostgresRepository(db)
	rouletteRepo := repository.NewRoulettePostgresRepository(db)
	historyRepo := repository.NewRouletteHistoryPostgresRepository(db)
	brokerRepo := repository.NewBrokerPostgresRepository(db)

	svc := NewLeadRouletteService(leadRepo, rouletteRepo, historyRepo, brokerRepo, nil, nil)

	brokerIDs := createBrokers(t, ctx, brokerRepo, tenantID, 5)

	cfg := &lead.RouletteConfig{
		TenantID:         tenantID,
		Enabled:          true,
		ActiveBrokers:    brokerIDs,
		LastIndex:        -1,
		StageBrokerPools: map[string][]string{"NEW": brokerIDs},
		StageLastIndex:   map[string]int{},
		DistMethod:       lead.DistMethodSequential,
		AutoCapLimit:     false,
		RespectSpecialty: true,
		RespectRegion:    false,
		RespectSchedule:  false,
	}
	if err := rouletteRepo.UpdateConfig(ctx, cfg); err != nil {
		t.Fatalf("init config: %v", err)
	}

	l := newTestLead(t, tenantID)
	l.Role = lead.ClientRoleBuyer
	if err := leadRepo.Create(ctx, l); err != nil {
		t.Fatalf("create lead: %v", err)
	}

	ok, err := svc.AssignByRoulette(ctx, l, "")
	if err != nil {
		t.Fatalf("assign: %v", err)
	}
	if !ok {
		t.Fatalf("expected assigned=true, got false")
	}
}

func TestRoulette_RespectRegionDoesNotBlockWhenBrokerHasNoRegions(t *testing.T) {
	ctx := context.Background()
	db := connectTestDB(t, ctx)
	defer db.Close()

	tenantID := uuid.NewString()

	leadRepo := repository.NewLeadPostgresRepository(db)
	rouletteRepo := repository.NewRoulettePostgresRepository(db)
	historyRepo := repository.NewRouletteHistoryPostgresRepository(db)
	brokerRepo := repository.NewBrokerPostgresRepository(db)

	svc := NewLeadRouletteService(leadRepo, rouletteRepo, historyRepo, brokerRepo, nil, nil)

	brokerIDs := createBrokers(t, ctx, brokerRepo, tenantID, 5)

	cfg := &lead.RouletteConfig{
		TenantID:         tenantID,
		Enabled:          true,
		ActiveBrokers:    brokerIDs,
		LastIndex:        -1,
		StageBrokerPools: map[string][]string{"NEW": brokerIDs},
		StageLastIndex:   map[string]int{},
		DistMethod:       lead.DistMethodSequential,
		AutoCapLimit:     false,
		RespectSpecialty: false,
		RespectRegion:    true,
		RespectSchedule:  false,
	}
	if err := rouletteRepo.UpdateConfig(ctx, cfg); err != nil {
		t.Fatalf("init config: %v", err)
	}

	l := newTestLead(t, tenantID)
	l.Role = lead.ClientRoleBuyer
	if l.PropertyInterest == nil {
		l.PropertyInterest = &lead.LeadProperty{}
	}
	l.PropertyInterest.PreferredLocation = "Interesse Geral"
	if err := leadRepo.Create(ctx, l); err != nil {
		t.Fatalf("create lead: %v", err)
	}

	ok, err := svc.AssignByRoulette(ctx, l, "")
	if err != nil {
		t.Fatalf("assign: %v", err)
	}
	if !ok {
		t.Fatalf("expected assigned=true, got false")
	}
}

func TestRoulette_SkipsPausedBrokerButKeepsOrder(t *testing.T) {
	ctx := context.Background()
	db := connectTestDB(t, ctx)
	defer db.Close()

	tenantID := uuid.NewString()

	leadRepo := repository.NewLeadPostgresRepository(db)
	rouletteRepo := repository.NewRoulettePostgresRepository(db)
	historyRepo := repository.NewRouletteHistoryPostgresRepository(db)
	brokerRepo := repository.NewBrokerPostgresRepository(db)

	svc := NewLeadRouletteService(leadRepo, rouletteRepo, historyRepo, brokerRepo, nil, nil)

	brokerIDs := createBrokers(t, ctx, brokerRepo, tenantID, 5)
	if ok, err := brokerRepo.SetPaused(ctx, brokerIDs[2], tenantID, true); err != nil || !ok {
		t.Fatalf("pause broker: ok=%v err=%v", ok, err)
	}

	cfg := &lead.RouletteConfig{
		TenantID:         tenantID,
		Enabled:          true,
		ActiveBrokers:    brokerIDs,
		LastIndex:        -1,
		StageBrokerPools: map[string][]string{"NEW": brokerIDs},
		StageLastIndex:   map[string]int{},
		DistMethod:       lead.DistMethodSequential,
		AutoCapLimit:     false,
		RespectSpecialty: false,
		RespectRegion:    false,
		RespectSchedule:  false,
	}
	if err := rouletteRepo.UpdateConfig(ctx, cfg); err != nil {
		t.Fatalf("init config: %v", err)
	}

	want := []string{brokerIDs[0], brokerIDs[1], brokerIDs[3], brokerIDs[4], brokerIDs[0], brokerIDs[1]}
	got := make([]string, 0, len(want))
	for i := 0; i < len(want); i++ {
		l := newTestLead(t, tenantID)
		if err := leadRepo.Create(ctx, l); err != nil {
			t.Fatalf("create lead: %v", err)
		}
		ok, err := svc.AssignByRoulette(ctx, l, "")
		if err != nil {
			t.Fatalf("assign: %v", err)
		}
		if !ok {
			t.Fatalf("expected assigned=true, got false")
		}
		updated, err := leadRepo.GetByID(ctx, l.ID)
		if err != nil {
			t.Fatalf("get lead: %v", err)
		}
		got = append(got, updated.AssignedBrokerID)
	}

	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("assignment[%d] expected %s, got %s (all=%v)", i, want[i], got[i], got)
		}
	}
}

func TestRoulette_SeparatePointersPerStage(t *testing.T) {
	ctx := context.Background()
	db := connectTestDB(t, ctx)
	defer db.Close()

	tenantID := uuid.NewString()

	leadRepo := repository.NewLeadPostgresRepository(db)
	rouletteRepo := repository.NewRoulettePostgresRepository(db)
	historyRepo := repository.NewRouletteHistoryPostgresRepository(db)
	brokerRepo := repository.NewBrokerPostgresRepository(db)

	svc := NewLeadRouletteService(leadRepo, rouletteRepo, historyRepo, brokerRepo, nil, nil)

	newPool := createBrokers(t, ctx, brokerRepo, tenantID, 3)
	contactedPool := createBrokers(t, ctx, brokerRepo, tenantID, 2)

	cfg := &lead.RouletteConfig{
		TenantID:      tenantID,
		Enabled:       true,
		ActiveBrokers: newPool,
		LastIndex:     -1,
		StageBrokerPools: map[string][]string{
			"NEW":       newPool,
			"CONTACTED": contactedPool,
		},
		StageLastIndex:   map[string]int{},
		DistMethod:       lead.DistMethodSequential,
		AutoCapLimit:     false,
		RespectSpecialty: false,
		RespectRegion:    false,
		RespectSchedule:  false,
	}
	if err := rouletteRepo.UpdateConfig(ctx, cfg); err != nil {
		t.Fatalf("init config: %v", err)
	}

	l1 := newTestLead(t, tenantID)
	l1.Status = lead.LeadStatusNew
	if err := leadRepo.Create(ctx, l1); err != nil {
		t.Fatalf("create lead: %v", err)
	}
	if ok, err := svc.AssignByRoulette(ctx, l1, ""); err != nil || !ok {
		t.Fatalf("assign new: ok=%v err=%v", ok, err)
	}

	l2 := newTestLead(t, tenantID)
	l2.Status = lead.LeadStatusContacted
	if err := leadRepo.Create(ctx, l2); err != nil {
		t.Fatalf("create lead: %v", err)
	}
	if ok, err := svc.AssignByRoulette(ctx, l2, ""); err != nil || !ok {
		t.Fatalf("assign contacted: ok=%v err=%v", ok, err)
	}

	updated1, _ := leadRepo.GetByID(ctx, l1.ID)
	updated2, _ := leadRepo.GetByID(ctx, l2.ID)

	if updated1.AssignedBrokerID != newPool[0] {
		t.Fatalf("NEW expected %s, got %s", newPool[0], updated1.AssignedBrokerID)
	}
	if updated2.AssignedBrokerID != contactedPool[0] {
		t.Fatalf("CONTACTED expected %s, got %s", contactedPool[0], updated2.AssignedBrokerID)
	}
}

func connectTestDB(t *testing.T, ctx context.Context) *database.PostgresDB {
	t.Helper()

	uri := os.Getenv("DATABASE_URI_TEST")
	if uri == "" {
		uri = "postgres://postgres:postgres@localhost:5432/toca_test?sslmode=disable"
	}

	cfg := config.DatabaseConfig{URI: uri}
	db, err := database.ConnectPostgres(ctx, cfg)
	if err != nil {
		t.Skipf("skipping integration test: failed to connect to postgres: %v", err)
	}
	return db
}

func createBrokers(t *testing.T, ctx context.Context, repo broker.Repository, tenantID string, count int) []string {
	t.Helper()
	out := make([]string, 0, count)
	for i := 0; i < count; i++ {
		b := broker.New("E2E Broker", "corretor", "", tenantID)
		b.ID = uuid.NewString()
		b.Active = true
		if err := repo.Create(ctx, b); err != nil {
			t.Fatalf("create broker: %v", err)
		}
		out = append(out, b.ID)
	}
	return out
}

func newTestLead(t *testing.T, tenantID string) *lead.Lead {
	t.Helper()
	now := time.Now().UTC()
	return &lead.Lead{
		ID:        uuid.NewString(),
		TenantID:  tenantID,
		Name:      "E2E Lead",
		Email:     uuid.NewString() + "@test.com",
		Phone:     "11999999999",
		Source:    lead.LeadSourceWebsite,
		Status:    lead.LeadStatusNew,
		CreatedAt: now,
		UpdatedAt: now,
	}
}
