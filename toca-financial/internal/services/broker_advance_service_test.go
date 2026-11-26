package services

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/broker_advance"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeBrokerAdvanceRepo implementa broker_advance.Repository em memória.
type fakeBrokerAdvanceRepo struct {
	byID      map[string]*broker_advance.Advance
	createErr error
	updateErr error
	getErr    error
	listErr   error
}

func newFakeBrokerAdvanceRepo() *fakeBrokerAdvanceRepo {
	return &fakeBrokerAdvanceRepo{byID: make(map[string]*broker_advance.Advance)}
}

func (r *fakeBrokerAdvanceRepo) Create(_ context.Context, a *broker_advance.Advance) error {
	if r.createErr != nil {
		return r.createErr
	}
	r.byID[a.ID] = a
	return nil
}

func (r *fakeBrokerAdvanceRepo) GetByID(_ context.Context, _, id string) (*broker_advance.Advance, error) {
	if r.getErr != nil {
		return nil, r.getErr
	}
	return r.byID[id], nil
}

func (r *fakeBrokerAdvanceRepo) ListByBroker(_ context.Context, _, brokerID string, filter broker_advance.ListFilter) ([]*broker_advance.Advance, error) {
	if r.listErr != nil {
		return nil, r.listErr
	}
	var out []*broker_advance.Advance
	for _, a := range r.byID {
		if a.BrokerID != brokerID {
			continue
		}
		if filter.OpenOnly && a.Status != broker_advance.StatusOpen {
			continue
		}
		out = append(out, a)
	}
	return out, nil
}

func (r *fakeBrokerAdvanceRepo) List(_ context.Context, _ string, _ broker_advance.ListFilter) ([]*broker_advance.Advance, error) {
	if r.listErr != nil {
		return nil, r.listErr
	}
	out := make([]*broker_advance.Advance, 0, len(r.byID))
	for _, a := range r.byID {
		out = append(out, a)
	}
	return out, nil
}

func (r *fakeBrokerAdvanceRepo) Balances(_ context.Context, _ string) ([]broker_advance.BrokerBalance, error) {
	return nil, nil
}

func (r *fakeBrokerAdvanceRepo) Update(_ context.Context, a *broker_advance.Advance, _ any) error {
	if r.updateErr != nil {
		return r.updateErr
	}
	r.byID[a.ID] = a
	return nil
}

// ─── Grant ────────────────────────────────────────────────────────────────────

func TestBrokerAdvanceService_Grant_Success(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	adv, err := svc.Grant(ctx, "tenant-1", "broker-1", 50000, "adiantamento de teste", "admin", time.Now())
	require.NoError(t, err)
	require.NotNil(t, adv)

	assert.Equal(t, "tenant-1", adv.TenantID)
	assert.Equal(t, "broker-1", adv.BrokerID)
	assert.Equal(t, int64(50000), adv.AmountCents)
	assert.Equal(t, broker_advance.StatusOpen, adv.Status)
	assert.NotEmpty(t, adv.ID)

	// deve ter sido persistido no repositório
	stored := repo.byID[adv.ID]
	require.NotNil(t, stored)
	assert.Equal(t, adv.ID, stored.ID)
}

func TestBrokerAdvanceService_Grant_ZeroAmount(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	_, err := svc.Grant(ctx, "tenant-1", "broker-1", 0, "inválido", "admin", time.Now())
	require.Error(t, err)
	assert.True(t, errors.Is(err, broker_advance.ErrInvalidInput), "esperava ErrInvalidInput, veio: %v", err)
	assert.Empty(t, repo.byID, "nada deve ser persistido em caso de erro de validação")
}

func TestBrokerAdvanceService_Grant_NegativeAmount(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	_, err := svc.Grant(ctx, "tenant-1", "broker-1", -100, "inválido", "admin", time.Now())
	require.Error(t, err)
	assert.True(t, errors.Is(err, broker_advance.ErrInvalidInput))
}

func TestBrokerAdvanceService_Grant_EmptyTenantID(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	_, err := svc.Grant(ctx, "", "broker-1", 50000, "adiantamento", "admin", time.Now())
	require.Error(t, err)
	assert.True(t, errors.Is(err, broker_advance.ErrInvalidInput))
}

func TestBrokerAdvanceService_Grant_RepoError(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	repo.createErr = errors.New("db unavailable")
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	_, err := svc.Grant(ctx, "tenant-1", "broker-1", 10000, "adiantamento", "admin", time.Now())
	require.Error(t, err)
	assert.Contains(t, err.Error(), "db unavailable")
}

// ─── Cancel ───────────────────────────────────────────────────────────────────

func TestBrokerAdvanceService_Cancel_Success(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	// Cria via Grant para ter o objeto persistido
	adv, err := svc.Grant(ctx, "tenant-1", "broker-2", 20000, "adiantamento p/ cancelar", "admin", time.Now())
	require.NoError(t, err)

	cancelled, err := svc.Cancel(ctx, "tenant-1", adv.ID, "admin", "motivo teste")
	require.NoError(t, err)
	require.NotNil(t, cancelled)
	assert.Equal(t, broker_advance.StatusCancelled, cancelled.Status)

	// confirma no repositório
	stored := repo.byID[adv.ID]
	assert.Equal(t, broker_advance.StatusCancelled, stored.Status)
}

func TestBrokerAdvanceService_Cancel_NotFound(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	_, err := svc.Cancel(ctx, "tenant-1", "id-inexistente", "admin", "motivo")
	require.Error(t, err)
	assert.True(t, errors.Is(err, broker_advance.ErrNotFound))
}

func TestBrokerAdvanceService_Cancel_WithSettlements_Fails(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	adv, err := svc.Grant(ctx, "tenant-1", "broker-3", 30000, "adiantamento com abatimento", "admin", time.Now())
	require.NoError(t, err)

	// aplica um abatimento diretamente no domínio e persiste
	_, err = adv.ApplySettlement(broker_advance.Settlement{
		CommissionID: "comm-1",
		DeductionID:  "ded-1",
		AmountCents:  10000,
	}, time.Now())
	require.NoError(t, err)
	repo.byID[adv.ID] = adv

	_, err = svc.Cancel(ctx, "tenant-1", adv.ID, "admin", "tentativa inválida")
	require.Error(t, err)
	assert.True(t, errors.Is(err, broker_advance.ErrHasSettlements))
}

// ─── GetByID ──────────────────────────────────────────────────────────────────

func TestBrokerAdvanceService_GetByID_Success(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	adv, err := svc.Grant(ctx, "tenant-1", "broker-4", 15000, "descrição", "admin", time.Now())
	require.NoError(t, err)

	got, err := svc.GetByID(ctx, "tenant-1", adv.ID)
	require.NoError(t, err)
	require.NotNil(t, got)
	assert.Equal(t, adv.ID, got.ID)
}

func TestBrokerAdvanceService_GetByID_NotFound(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	got, err := svc.GetByID(ctx, "tenant-1", "nao-existe")
	require.NoError(t, err) // repositório fake devolve nil, nil quando não encontra
	assert.Nil(t, got)
}

// ─── SettleFromDeduction ──────────────────────────────────────────────────────

func TestBrokerAdvanceService_SettleFromDeduction_FullSettlement(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	// Cria um adiantamento de R$ 100,00 (10000 centavos)
	adv, err := svc.Grant(ctx, "tenant-1", "broker-5", 10000, "adiantamento", "admin", time.Now())
	require.NoError(t, err)

	c := &commission.Commission{
		ID:       "comm-settle-1",
		TenantID: "tenant-1",
		BrokerID: "broker-5",
	}
	d := commission.Deduction{
		ID:     "ded-settle-1",
		Kind:   commission.DeductionAdvance,
		Amount: 100.0, // R$ 100,00 → 10000 centavos
	}

	err = svc.SettleFromDeduction(ctx, c, d)
	require.NoError(t, err)

	stored := repo.byID[adv.ID]
	assert.Equal(t, broker_advance.StatusSettled, stored.Status)
	assert.Equal(t, int64(10000), stored.SettledCents)
}

func TestBrokerAdvanceService_SettleFromDeduction_NonAdvanceDeduction(t *testing.T) {
	// Descontos de outro tipo não devem tocar o repositório.
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	adv, err := svc.Grant(ctx, "tenant-1", "broker-6", 10000, "adiantamento", "admin", time.Now())
	require.NoError(t, err)

	c := &commission.Commission{ID: "comm-2", TenantID: "tenant-1", BrokerID: "broker-6"}
	d := commission.Deduction{
		ID:     "ded-2",
		Kind:   commission.DeductionIRRF, // tipo diferente de DeductionAdvance
		Amount: 50.0,
	}

	err = svc.SettleFromDeduction(ctx, c, d)
	require.NoError(t, err)

	// adiantamento não deve ter sido tocado
	stored := repo.byID[adv.ID]
	assert.Equal(t, broker_advance.StatusOpen, stored.Status)
	assert.Equal(t, int64(0), stored.SettledCents)
}

func TestBrokerAdvanceService_SettleFromDeduction_ExceedsBalance(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	// Adiantamento de R$ 50,00
	_, err := svc.Grant(ctx, "tenant-1", "broker-7", 5000, "adiantamento parcial", "admin", time.Now())
	require.NoError(t, err)

	c := &commission.Commission{ID: "comm-3", TenantID: "tenant-1", BrokerID: "broker-7"}
	d := commission.Deduction{
		ID:     "ded-3",
		Kind:   commission.DeductionAdvance,
		Amount: 100.0, // R$ 100,00, excede o saldo de R$ 50,00
	}

	err = svc.SettleFromDeduction(ctx, c, d)
	require.Error(t, err, "desconto maior que o saldo deve retornar erro")
}

// ─── ReverseFromDeduction ─────────────────────────────────────────────────────

func TestBrokerAdvanceService_ReverseFromDeduction_Success(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	adv, err := svc.Grant(ctx, "tenant-1", "broker-8", 10000, "adiantamento para reverter", "admin", time.Now())
	require.NoError(t, err)

	// aplica o abatimento diretamente
	_, err = adv.ApplySettlement(broker_advance.Settlement{
		CommissionID: "comm-rev-1",
		DeductionID:  "ded-rev-1",
		AmountCents:  10000,
	}, time.Now())
	require.NoError(t, err)
	repo.byID[adv.ID] = adv
	require.Equal(t, broker_advance.StatusSettled, adv.Status)

	// reverte
	err = svc.ReverseFromDeduction(ctx, "tenant-1", "broker-8", "comm-rev-1", "ded-rev-1")
	require.NoError(t, err)

	stored := repo.byID[adv.ID]
	assert.Equal(t, broker_advance.StatusOpen, stored.Status)
	assert.Equal(t, int64(0), stored.SettledCents)
}

func TestBrokerAdvanceService_ReverseFromDeduction_EmptyBrokerID(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	svc := NewBrokerAdvanceService(repo)
	ctx := context.Background()

	// nil guard: broker vazio → retorna nil sem bater no repositório
	err := svc.ReverseFromDeduction(ctx, "tenant-1", "", "comm-1", "ded-1")
	require.NoError(t, err)
}
