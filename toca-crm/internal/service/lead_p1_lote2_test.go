package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

func TestLeadCreate_DeduplicatesByPhoneAndEmail(t *testing.T) {
	ctx := context.Background()
	existing := &lead.Lead{
		ID:       "lead-existing",
		TenantID: "tenant-1",
		Name:     "Maria",
		Email:    "maria@example.com",
		Phone:    "+5511999998888",
	}
	repo := newAcceptRepo()
	repo.leads[existing.ID] = existing
	// Override GetByPhone / GetByEmail by wrapping repo.
	dedupRepo := &lookupLeadRepo{inMemoryAcceptLeadRepo: repo}
	svc := newCreateService(dedupRepo, &capturingEventBus{})

	dupPhone := newLead("tenant-1")
	dupPhone.Phone = "11999998888" // normalizes to +5511999998888
	dupPhone.Email = "other@example.com"
	err := svc.Create(ctx, dupPhone)
	var dupErr *DuplicateLeadError
	if !errors.As(err, &dupErr) || dupErr.Existing.ID != existing.ID {
		t.Fatalf("expected DuplicateLeadError for phone, got %v", err)
	}

	dupEmail := newLead("tenant-1")
	dupEmail.Phone = "+5511911112222"
	dupEmail.Email = "MARIA@example.com"
	err = svc.Create(ctx, dupEmail)
	if !errors.As(err, &dupErr) || dupErr.Existing.ID != existing.ID {
		t.Fatalf("expected DuplicateLeadError for email, got %v", err)
	}
}

type lookupLeadRepo struct {
	*inMemoryAcceptLeadRepo
}

func (r *lookupLeadRepo) GetByPhone(_ context.Context, tenantID, phone string) (*lead.Lead, error) {
	for _, l := range r.leads {
		if l.TenantID == tenantID && l.Phone == phone {
			return l, nil
		}
	}
	return nil, nil
}

func (r *lookupLeadRepo) GetByEmail(_ context.Context, tenantID, email string) (*lead.Lead, error) {
	for _, l := range r.leads {
		if l.TenantID == tenantID && strings.EqualFold(l.Email, email) {
			return l, nil
		}
	}
	return nil, nil
}

func TestSanitizeCSVCell_NeutralizesSpreadsheetFormulas(t *testing.T) {
	for _, raw := range []string{"=CMD()", "+1234", "-1+1", "@SUM(A1:A2)", " =1+1", "\t=1"} {
		got := sanitizeCSVCell(raw)
		if !strings.HasPrefix(got, "'") {
			t.Errorf("sanitizeCSVCell(%q) = %q, want apostrophe prefix", raw, got)
		}
	}
	if got := sanitizeCSVCell("Maria Silva"); got != "Maria Silva" {
		t.Errorf("benign cell mutated: %q", got)
	}
}

func TestProjectLeadForPartner_StripsDocumentAddressCompanyName(t *testing.T) {
	orig := &lead.Lead{
		ID:          "lead-1",
		Name:        "Maria",
		Email:       "maria@example.com",
		Phone:       "+5511999998888",
		Document:    "123.456.789-00",
		Address:     "Rua das Flores, 100",
		CompanyName: "Empresa Ltda",
		Status:      lead.LeadStatusQualified,
	}

	anon := lead.ProjectLeadForPartner(orig, false)
	if anon.Document != "" || anon.Address != "" || anon.CompanyName != "" || anon.Name != "" || anon.Email != "" {
		t.Fatalf("shareContact=false leaked PII: %+v", anon)
	}

	shared := lead.ProjectLeadForPartner(orig, true)
	if shared.Document != "" {
		t.Fatalf("Document (CPF/CNPJ) should never leak in partner projection even with shareContact=true: %q", shared.Document)
	}
}

func TestLeadSLAService_SkipsOnCASConflict(t *testing.T) {
	now := time.Now()
	l := &lead.Lead{
		ID:               "lead-cas-1",
		TenantID:         "t-1",
		Status:           lead.LeadStatusPendingAcceptance,
		AssignedBrokerID: "broker-1",
		AssignedAt:       now.Add(-20 * time.Minute),
		ExpiresAt:        now.Add(-10 * time.Minute),
	}
	repo := &slaCheckLeadRepo{
		captureRepo: captureRepo{patchResult: &lead.Lead{}, patchOk: false},
		pending:     []*lead.Lead{l},
	}
	rouletteRepo := &slaCheckRouletteRepo{
		tenants: []string{"t-1"},
		cfg: &lead.RouletteConfig{
			Enabled:  true,
			SLATiers: []lead.SLATier{{ID: "std", TimeLimitMin: 5, MaxRetries: 3}},
		},
	}
	bus := &captureBus{}
	svc := &LeadSLAService{leadRepo: repo, rouletteRepo: rouletteRepo, eventBus: bus}

	if err := svc.CheckSLAViolations(context.Background()); err != nil {
		t.Fatalf("CheckSLAViolations: %v", err)
	}
	if len(repo.patchCalls) != 1 {
		t.Fatalf("expected 1 CAS Patch attempt, got %d", len(repo.patchCalls))
	}
	if len(bus.reliable) != 0 {
		t.Fatalf("expected no escalation event when CAS lost, got %d", len(bus.reliable))
	}
}
