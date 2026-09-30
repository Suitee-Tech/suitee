package repositories

import (
	"context"
	"testing"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

// O portal do cliente é cross-tenant: as operações do negócio dele precisam
// sair pelo pool de serviço. Sem wiring explícito (testes/dev), o repositório
// do portal simplesmente delega para o comum — nunca fica sem implementation.
type recordingRepository struct {
	deal.Repository
	getByIDCalls int
	updateCalls  int
	lastCtx      context.Context
}

func (r *recordingRepository) GetByID(ctx context.Context, tenantID, id string) (*deal.Deal, error) {
	r.getByIDCalls++
	r.lastCtx = ctx
	return &deal.Deal{ID: id, TenantID: tenantID}, nil
}

func (r *recordingRepository) Update(_ context.Context, _ *deal.Deal) error {
	r.updateCalls++
	return nil
}

func TestPortalDealRepositoryDelegatesWhenNoServicePool(t *testing.T) {
	inner := &recordingRepository{}
	repo := &portalDealRepository{Repository: inner}

	if _, err := repo.GetByID(context.Background(), "tenant", "deal"); err != nil {
		t.Fatal(err)
	}
	if err := repo.Update(context.Background(), &deal.Deal{}); err != nil {
		t.Fatal(err)
	}
	if inner.getByIDCalls != 1 || inner.updateCalls != 1 {
		t.Fatalf("delegação não aconteceu: get=%d update=%d", inner.getByIDCalls, inner.updateCalls)
	}
	if inner.lastCtx == nil {
		t.Fatal("contexto não foi repassado ao repositório comum")
	}
}
