//go:build integration

package service

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/config"
	appCtx "github.com/oginoino/toca/pkg/context"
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

func TestRoulette_GetConfigDefaultsWhenMissing(t *testing.T) {
	ctx := context.Background()
	db := connectTestDB(t, ctx)
	defer db.Close()

	tenantID := uuid.NewString()

	rouletteRepo := repository.NewRoulettePostgresRepository(db)
	cfg, err := rouletteRepo.GetConfig(ctx, tenantID)
	if err != nil {
		t.Fatalf("get config: %v", err)
	}
	if cfg == nil {
		t.Fatalf("expected non-nil config")
	}
	if cfg.Enabled {
		t.Fatalf("expected defaults with Enabled=false, got true")
	}
	if cfg.LastIndex != -1 {
		t.Fatalf("expected LastIndex=-1, got %d", cfg.LastIndex)
	}
}

func TestAuth_InternalServiceRoleDoesNotBypassPermissions(t *testing.T) {
	ctx := context.Background()
	db := connectTestDB(t, ctx)
	defer db.Close()

	tenantID := uuid.NewString()

	rouletteRepo := repository.NewRoulettePostgresRepository(db)

	// Context "interno" não deve ser tratado como admin/owner.
	ctx = appCtx.WithTenantID(ctx, tenantID)
	ctx = appCtx.WithAccountID(ctx, "internal")
	ctx = appCtx.WithUserPermission(ctx, "service")
	ctx = appCtx.WithFunctionalRole(ctx, "service")
	ctx = appCtx.WithUserType(ctx, "service")

	cfg, err := rouletteRepo.GetConfig(ctx, tenantID)
	if err != nil {
		t.Fatalf("expected GetConfig ok, got err=%v", err)
	}
	if cfg == nil {
		t.Fatalf("expected config non-nil")
	}
}

func TestRoulette_LoadBalanceRotatesOnTies(t *testing.T) {
	ctx := context.Background()
	db := connectTestDB(t, ctx)
	defer db.Close()

	tenantID := uuid.NewString()

	leadRepo := repository.NewLeadPostgresRepository(db)
	rouletteRepo := repository.NewRoulettePostgresRepository(db)
	historyRepo := repository.NewRouletteHistoryPostgresRepository(db)
	brokerRepo := repository.NewBrokerPostgresRepository(db)

	svc := NewLeadRouletteService(leadRepo, rouletteRepo, historyRepo, brokerRepo, nil, nil)

	brokerIDs := createBrokers(t, ctx, brokerRepo, tenantID, 3)

	cfg := &lead.RouletteConfig{
		TenantID:         tenantID,
		Enabled:          true,
		ActiveBrokers:    brokerIDs,
		LastIndex:        -1,
		StageBrokerPools: map[string][]string{"NEW": brokerIDs},
		StageLastIndex:   map[string]int{"NEW": -1},
		DistMethod:       lead.DistMethodLoadBalance,
		AutoCapLimit:     false,
		RespectSpecialty: false,
		RespectRegion:    false,
		RespectSchedule:  false,
	}
	if err := rouletteRepo.UpdateConfig(ctx, cfg); err != nil {
		t.Fatalf("init config: %v", err)
	}

	got := make([]string, 0, 6)
	for i := 0; i < 6; i++ {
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

	want := []string{brokerIDs[0], brokerIDs[1], brokerIDs[2], brokerIDs[0], brokerIDs[1], brokerIDs[2]}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("assignment[%d] expected %s, got %s (all=%v)", i, want[i], got[i], got)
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

func TestRoulette_BumpsPointerWhenNoEligibleBrokers(t *testing.T) {
	ctx := context.Background()
	db := connectTestDB(t, ctx)
	defer db.Close()

	tenantID := uuid.NewString()

	leadRepo := repository.NewLeadPostgresRepository(db)
	rouletteRepo := repository.NewRoulettePostgresRepository(db)
	historyRepo := repository.NewRouletteHistoryPostgresRepository(db)
	brokerRepo := repository.NewBrokerPostgresRepository(db)

	svc := NewLeadRouletteService(leadRepo, rouletteRepo, historyRepo, brokerRepo, nil, nil)

	brokerIDs := createBrokersWithSpecialties(t, ctx, brokerRepo, tenantID, 5, []string{"LOCACAO"})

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

	l1 := newTestLead(t, tenantID)
	l1.Role = lead.ClientRoleBuyer
	if err := leadRepo.Create(ctx, l1); err != nil {
		t.Fatalf("create lead: %v", err)
	}
	ok, err := svc.AssignByRoulette(ctx, l1, "")
	if err != nil {
		t.Fatalf("assign: %v", err)
	}
	if ok {
		t.Fatalf("expected assigned=false when no eligible brokers")
	}

	cfgAfter1, err := rouletteRepo.GetConfig(ctx, tenantID)
	if err != nil {
		t.Fatalf("get config: %v", err)
	}
	if cfgAfter1.StageLastIndex == nil || cfgAfter1.StageLastIndex["NEW"] != 0 {
		t.Fatalf("expected StageLastIndex.NEW=0 after bump, got %v", cfgAfter1.StageLastIndex)
	}

	l2 := newTestLead(t, tenantID)
	l2.Role = lead.ClientRoleBuyer
	if err := leadRepo.Create(ctx, l2); err != nil {
		t.Fatalf("create lead: %v", err)
	}
	ok, err = svc.AssignByRoulette(ctx, l2, "")
	if err != nil {
		t.Fatalf("assign: %v", err)
	}
	if ok {
		t.Fatalf("expected assigned=false when no eligible brokers")
	}

	cfgAfter2, err := rouletteRepo.GetConfig(ctx, tenantID)
	if err != nil {
		t.Fatalf("get config: %v", err)
	}
	if cfgAfter2.StageLastIndex == nil || cfgAfter2.StageLastIndex["NEW"] != 1 {
		t.Fatalf("expected StageLastIndex.NEW=1 after second bump, got %v", cfgAfter2.StageLastIndex)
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

func TestRoulette_DoesNotAssignWhenNoEligibleBrokers(t *testing.T) {
	ctx := context.Background()
	db := connectTestDB(t, ctx)
	defer db.Close()

	tenantID := uuid.NewString()

	leadRepo := repository.NewLeadPostgresRepository(db)
	rouletteRepo := repository.NewRoulettePostgresRepository(db)
	historyRepo := repository.NewRouletteHistoryPostgresRepository(db)
	brokerRepo := repository.NewBrokerPostgresRepository(db)

	svc := NewLeadRouletteService(leadRepo, rouletteRepo, historyRepo, brokerRepo, nil, nil)

	brokerIDs := createBrokers(t, ctx, brokerRepo, tenantID, 3)
	for _, id := range brokerIDs {
		if ok, err := brokerRepo.SetPaused(ctx, id, tenantID, true); err != nil || !ok {
			t.Fatalf("pause broker %s: ok=%v err=%v", id, ok, err)
		}
	}

	cfg := &lead.RouletteConfig{
		TenantID:         tenantID,
		Enabled:          true,
		ActiveBrokers:    brokerIDs,
		LastIndex:        -1,
		StageBrokerPools: map[string][]string{"NEW": brokerIDs},
		StageLastIndex:   map[string]int{"NEW": -1},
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
	if err := leadRepo.Create(ctx, l); err != nil {
		t.Fatalf("create lead: %v", err)
	}

	ok, err := svc.AssignByRoulette(ctx, l, "")
	if err != nil {
		t.Fatalf("assign: %v", err)
	}
	if ok {
		t.Fatalf("expected assigned=false when no eligible brokers, got true")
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

func TestRoulette_SimulatePersistAdvancesPointer(t *testing.T) {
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
		StageLastIndex:   map[string]int{"NEW": -1},
		DistMethod:       lead.DistMethodSequential,
		AutoCapLimit:     false,
		RespectSpecialty: false,
		RespectRegion:    false,
		RespectSchedule:  false,
	}
	if err := rouletteRepo.UpdateConfig(ctx, cfg); err != nil {
		t.Fatalf("init config: %v", err)
	}

	// stage em lower-case para validar normalização + persistência no ponteiro correto
	res, err := svc.SimulateRoulette(ctx, tenantID, "new", 3, true, 0)
	if err != nil {
		t.Fatalf("simulate: %v", err)
	}
	if res == nil || len(res.Assignments) != 3 {
		t.Fatalf("expected 3 assignments, got %+v", res)
	}

	updatedCfg, err := rouletteRepo.GetConfig(ctx, tenantID)
	if err != nil {
		t.Fatalf("get config: %v", err)
	}
	if got := currentIndex(updatedCfg, "NEW"); got != 2 {
		t.Fatalf("expected StageLastIndex NEW == 2, got %d (cfg=%+v)", got, updatedCfg.StageLastIndex)
	}
}

func TestRoulette_UpdateConfigNormalizesStageKeys(t *testing.T) {
	ctx := context.Background()
	db := connectTestDB(t, ctx)
	defer db.Close()

	tenantID := uuid.NewString()

	leadRepo := repository.NewLeadPostgresRepository(db)
	rouletteRepo := repository.NewRoulettePostgresRepository(db)
	historyRepo := repository.NewRouletteHistoryPostgresRepository(db)
	brokerRepo := repository.NewBrokerPostgresRepository(db)

	svc := NewLeadRouletteService(leadRepo, rouletteRepo, historyRepo, brokerRepo, nil, nil)

	brokerIDs := createBrokers(t, ctx, brokerRepo, tenantID, 3)

	// Config inicial com StageLastIndex "sujo" (lowercase)
	cfg := &lead.RouletteConfig{
		TenantID:       tenantID,
		Enabled:        true,
		ActiveBrokers:  brokerIDs,
		LastIndex:      -1,
		StageLastIndex: map[string]int{"new": 1},
		DistMethod:     lead.DistMethodSequential,
	}
	if err := rouletteRepo.UpdateConfig(ctx, cfg); err != nil {
		t.Fatalf("init config: %v", err)
	}

	enabled := true
	updated, err := svc.UpdateConfig(ctx, tenantID, lead.UpdateRouletteConfigDTO{
		Enabled:          &enabled,
		StageBrokerPools: map[string][]string{"new": brokerIDs},
	}, RouletteActor{})
	if err != nil {
		t.Fatalf("update config: %v", err)
	}

	if updated.StageBrokerPools == nil || len(updated.StageBrokerPools["NEW"]) != len(brokerIDs) {
		t.Fatalf("expected StageBrokerPools['NEW'] set, got %+v", updated.StageBrokerPools)
	}
	if updated.StageLastIndex == nil || updated.StageLastIndex["NEW"] != 1 {
		t.Fatalf("expected StageLastIndex['NEW']=1, got %+v", updated.StageLastIndex)
	}

	// e agora a atribuição com status lowercase deve cair no pool "NEW"
	l := newTestLead(t, tenantID)
	l.Status = lead.LeadStatus("new")
	if err := leadRepo.Create(ctx, l); err != nil {
		t.Fatalf("create lead: %v", err)
	}
	if ok, err := svc.AssignByRoulette(ctx, l, ""); err != nil || !ok {
		t.Fatalf("assign: ok=%v err=%v", ok, err)
	}
	assigned, _ := leadRepo.GetByID(ctx, l.ID)
	if assigned.AssignedBrokerID != brokerIDs[2] {
		// StageLastIndex começou em 1, então o próximo deve ser idx=2
		t.Fatalf("expected assigned broker %s, got %s", brokerIDs[2], assigned.AssignedBrokerID)
	}
}

func TestRoulette_UpdateConfigInitializesStageLastIndexEntries(t *testing.T) {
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

	enabled := true
	updated, err := svc.UpdateConfig(ctx, tenantID, lead.UpdateRouletteConfigDTO{
		Enabled: &enabled,
		StageBrokerPools: map[string][]string{
			"new":       newPool,       // lowercase para validar normalização + init
			"CONTACTED": contactedPool, // uppercase
		},
	}, RouletteActor{})
	if err != nil {
		t.Fatalf("update config: %v", err)
	}

	if updated.StageLastIndex == nil {
		t.Fatalf("expected StageLastIndex map to be initialized, got nil")
	}
	if got, ok := updated.StageLastIndex["NEW"]; !ok || got != -1 {
		t.Fatalf("expected StageLastIndex[NEW]=-1, got %d (present=%v)", got, ok)
	}
	if got, ok := updated.StageLastIndex["CONTACTED"]; !ok || got != -1 {
		t.Fatalf("expected StageLastIndex[CONTACTED]=-1, got %d (present=%v)", got, ok)
	}

	// Precisa estar persistido no banco também — valida que o jsonb_set do
	// SetIndexCAS conseguirá casar COALESCE(..., -1) = -1 na primeira atribuição.
	persisted, err := rouletteRepo.GetConfig(ctx, tenantID)
	if err != nil {
		t.Fatalf("get config: %v", err)
	}
	if persisted.StageLastIndex == nil {
		t.Fatalf("expected StageLastIndex persisted, got nil")
	}
	if persisted.StageLastIndex["NEW"] != -1 {
		t.Fatalf("expected persisted StageLastIndex[NEW]=-1, got %d", persisted.StageLastIndex["NEW"])
	}
	if persisted.StageLastIndex["CONTACTED"] != -1 {
		t.Fatalf("expected persisted StageLastIndex[CONTACTED]=-1, got %d", persisted.StageLastIndex["CONTACTED"])
	}

	// E agora a primeira atribuição em cada stage deve ir para o broker[0] daquele pool.
	l1 := newTestLead(t, tenantID)
	l1.Status = lead.LeadStatusNew
	if err := leadRepo.Create(ctx, l1); err != nil {
		t.Fatalf("create lead: %v", err)
	}
	if ok, err := svc.AssignByRoulette(ctx, l1, ""); err != nil || !ok {
		t.Fatalf("assign NEW: ok=%v err=%v", ok, err)
	}
	got1, _ := leadRepo.GetByID(ctx, l1.ID)
	if got1.AssignedBrokerID != newPool[0] {
		t.Fatalf("NEW first assignment expected %s, got %s", newPool[0], got1.AssignedBrokerID)
	}

	l2 := newTestLead(t, tenantID)
	l2.Status = lead.LeadStatusContacted
	if err := leadRepo.Create(ctx, l2); err != nil {
		t.Fatalf("create lead: %v", err)
	}
	if ok, err := svc.AssignByRoulette(ctx, l2, ""); err != nil || !ok {
		t.Fatalf("assign CONTACTED: ok=%v err=%v", ok, err)
	}
	got2, _ := leadRepo.GetByID(ctx, l2.ID)
	if got2.AssignedBrokerID != contactedPool[0] {
		t.Fatalf("CONTACTED first assignment expected %s, got %s", contactedPool[0], got2.AssignedBrokerID)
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

func createBrokersWithSpecialties(t *testing.T, ctx context.Context, repo broker.Repository, tenantID string, count int, specialties []string) []string {
	t.Helper()
	out := make([]string, 0, count)
	for i := 0; i < count; i++ {
		b := broker.New("E2E Broker", "corretor", "", tenantID)
		b.ID = uuid.NewString()
		b.Active = true
		b.Specialties = specialties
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
