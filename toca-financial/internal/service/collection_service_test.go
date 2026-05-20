package service

import (
	"context"
	"errors"
	"testing"

	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
)

// fakeCollectionRepo é um collection.RepositoryInterface de teste com
// estado mínimo: guarda uma Collection e a devolve em GetByID. Update e
// Create sobrescrevem o estado. Os demais métodos são no-op — não são
// exercitados por SetJudicialProcess.
type fakeCollectionRepo struct {
	stored *collection.Collection
}

func (f *fakeCollectionRepo) Create(ctx context.Context, c *collection.Collection) error {
	f.stored = c
	return nil
}
func (f *fakeCollectionRepo) GetByID(ctx context.Context, tenantID, id string) (*collection.Collection, error) {
	if f.stored == nil || f.stored.ID != id {
		return nil, nil
	}
	return f.stored, nil
}
func (f *fakeCollectionRepo) Update(ctx context.Context, c *collection.Collection) error {
	f.stored = c
	return nil
}
func (f *fakeCollectionRepo) List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*collection.Collection, int64, error) {
	return nil, 0, nil
}
func (f *fakeCollectionRepo) AddAction(ctx context.Context, tenantID, id string, action collection.Action) error {
	return nil
}
func (f *fakeCollectionRepo) FindByChargeID(ctx context.Context, tenantID, chargeID string) (*collection.Collection, error) {
	return nil, nil
}
func (f *fakeCollectionRepo) FindByContract(ctx context.Context, contractID, tenantID string) ([]*collection.Collection, error) {
	return nil, nil
}
func (f *fakeCollectionRepo) FindActiveByDebtor(ctx context.Context, debtorID, tenantID string) (*collection.Collection, error) {
	return nil, nil
}
func (f *fakeCollectionRepo) GetStats(ctx context.Context, tenantID string) (*collection.CollectionStats, error) {
	return nil, nil
}

func newJudicialTestCollection() *collection.Collection {
	return collection.New("contract-1", "debtor-1", "Fulano de Tal", "tenant-1", 5000, 90, []string{"chg-1"})
}

func TestSetJudicialProcess_Success(t *testing.T) {
	coll := newJudicialTestCollection()
	repo := &fakeCollectionRepo{stored: coll}
	svc := NewCollectionService(repo)

	jp := collection.JudicialProcess{
		CaseNumber: "0001234-56.2024.8.26.0100",
		Court:      "2ª Vara Cível de São Paulo",
		Lawyer:     collection.Lawyer{Name: "Dra. Advogada", OAB: "SP123456"},
		ClaimValue: 12000,
		Status:     collection.JudicialStatusEmTramite,
	}
	out, err := svc.SetJudicialProcess(context.Background(), "tenant-1", coll.ID, jp, "user-1")
	if err != nil {
		t.Fatalf("SetJudicialProcess: %v", err)
	}
	if out.Judicial == nil {
		t.Fatal("Judicial não foi gravado na collection")
	}
	if out.Judicial.CaseNumber != "0001234-56.2024.8.26.0100" {
		t.Errorf("CaseNumber = %q", out.Judicial.CaseNumber)
	}
	if out.Status != collection.StatusJudicial {
		t.Errorf("status = %q, want JUDICIAL", out.Status)
	}
	if out.Judicial.CreatedAt.IsZero() || out.Judicial.UpdatedAt.IsZero() {
		t.Error("timestamps do processo judicial não preenchidos")
	}
	found := false
	for _, a := range out.Actions {
		if a.Type == "judicial_process" {
			found = true
		}
	}
	if !found {
		t.Error("nenhuma Action judicial_process registrada no histórico")
	}
}

func TestSetJudicialProcess_InvalidCNJ(t *testing.T) {
	coll := newJudicialTestCollection()
	svc := NewCollectionService(&fakeCollectionRepo{stored: coll})

	jp := collection.JudicialProcess{CaseNumber: "123", Court: "Vara X"}
	if _, err := svc.SetJudicialProcess(context.Background(), "tenant-1", coll.ID, jp, "user-1"); !errors.Is(err, ErrInvalidJudicial) {
		t.Errorf("esperava ErrInvalidJudicial para CNJ malformado, veio %v", err)
	}
}

func TestSetJudicialProcess_DefaultsStatusEmTramite(t *testing.T) {
	coll := newJudicialTestCollection()
	svc := NewCollectionService(&fakeCollectionRepo{stored: coll})

	// Status vazio no input → EM_TRAMITE.
	jp := collection.JudicialProcess{CaseNumber: "00012345620248260100", Court: "Vara X"}
	out, err := svc.SetJudicialProcess(context.Background(), "tenant-1", coll.ID, jp, "user-1")
	if err != nil {
		t.Fatalf("SetJudicialProcess: %v", err)
	}
	if out.Judicial.Status != collection.JudicialStatusEmTramite {
		t.Errorf("status default = %q, want EM_TRAMITE", out.Judicial.Status)
	}
}

func TestSetJudicialProcess_NotFound(t *testing.T) {
	svc := NewCollectionService(&fakeCollectionRepo{}) // nada armazenado
	jp := collection.JudicialProcess{CaseNumber: "0001234-56.2024.8.26.0100", Court: "Vara X"}
	if _, err := svc.SetJudicialProcess(context.Background(), "tenant-1", "missing", jp, "user-1"); err == nil || err.Error() != "collection not found" {
		t.Errorf("esperava 'collection not found', veio %v", err)
	}
}

func TestSetJudicialProcess_RegisterPreservesCreatedAt(t *testing.T) {
	coll := newJudicialTestCollection()
	svc := NewCollectionService(&fakeCollectionRepo{stored: coll})

	jp := collection.JudicialProcess{CaseNumber: "0001234-56.2024.8.26.0100", Court: "Vara X"}
	first, err := svc.SetJudicialProcess(context.Background(), "tenant-1", coll.ID, jp, "user-1")
	if err != nil {
		t.Fatalf("primeira chamada: %v", err)
	}
	originalCreated := first.Judicial.CreatedAt

	// Re-registrar com outros dados preserva o CreatedAt do processo.
	jp2 := collection.JudicialProcess{
		CaseNumber: "0001234-56.2024.8.26.0100",
		Court:      "Vara Y",
		Status:     collection.JudicialStatusAcordo,
	}
	second, err := svc.SetJudicialProcess(context.Background(), "tenant-1", coll.ID, jp2, "user-1")
	if err != nil {
		t.Fatalf("segunda chamada: %v", err)
	}
	if !second.Judicial.CreatedAt.Equal(originalCreated) {
		t.Errorf("CreatedAt mudou ao atualizar: %v != %v", second.Judicial.CreatedAt, originalCreated)
	}
	if second.Judicial.Court != "Vara Y" {
		t.Errorf("Court não atualizado: %q", second.Judicial.Court)
	}
}
