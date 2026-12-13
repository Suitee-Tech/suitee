package services_test

import (
	"context"
	"strings"
	"testing"

	"github.com/oginoino/toca/toca-ops/internal/models/inspection"
	"github.com/oginoino/toca/toca-ops/internal/models/maintenance"
	"github.com/oginoino/toca/toca-ops/internal/models/supplier"
	"github.com/oginoino/toca/toca-ops/internal/services"
)

func TestWave4InspectionService_EnforcesStatusTransitions(t *testing.T) {
	repo := newInMemoryInspectionRepo()
	svc := services.NewInspectionService(repo, nil)

	insp := &inspection.Inspection{
		ID:       "insp-1",
		TenantID: "tenant-1",
		Type:     inspection.TypeEntry,
		Status:   inspection.StatusConcluida,
	}
	if err := repo.Create(context.Background(), insp); err != nil {
		t.Fatalf("Create: %v", err)
	}

	reopen := *insp
	reopen.Status = inspection.StatusAgendada
	if err := svc.Update(context.Background(), &reopen); err == nil || !strings.Contains(err.Error(), "status transition") {
		t.Fatalf("expected invalid inspection status transition error, got %v", err)
	}
}

func TestWave4MaintenanceService_SkipsForeignTenantAttachmentsDuringPresigning(t *testing.T) {
	repo := newInMemoryMaintenanceRepo()
	m := maintenance.New("hidraulica", "Vazamento", "prop-1", "c-1", "Casa", "Req", "tenant", "alta", "desc", "tenant-1")
	m.Attachments = []string{"other-tenant/secret.pdf", "tenant-1/maintenance/own.jpg"}
	_ = repo.Create(context.Background(), m)

	svc := services.NewMaintenanceService(repo, nil).WithStorage(maintenanceAttachmentStorage{})
	view, err := svc.GetByIDForOperator(context.Background(), "tenant-1", m.ID)
	if err != nil {
		t.Fatalf("GetByIDForOperator: %v", err)
	}
	if len(view.Attachments) != 1 || !strings.Contains(view.Attachments[0], "own.jpg") {
		t.Fatalf("expected only tenant-1 attachment signed, got %+v", view.Attachments)
	}
}

func TestWave4SupplierServiceUpdateChecksDuplicates(t *testing.T) {
	repo := &fakeSupplierRepo{}
	svc := services.NewSupplierService(repo)

	s1 := supplier.New("Pedro", "Elétrica", "externo", "", "pedro@ex.com", "11999991111", "", "", "tenant-1")
	s2 := supplier.New("Maria", "Hidráulica", "externo", "", "maria@ex.com", "11999992222", "", "", "tenant-1")
	if _, _, err := svc.Create(context.Background(), s1); err != nil {
		t.Fatalf("Create s1: %v", err)
	}
	if _, _, err := svc.Create(context.Background(), s2); err != nil {
		t.Fatalf("Create s2: %v", err)
	}

	dupEmail := "pedro@ex.com"
	if _, err := svc.Update(context.Background(), "tenant-1", s2.ID, supplier.Changes{Email: &dupEmail}); err == nil {
		t.Fatal("expected duplicate email error on Update")
	}

	// Updating own note without changing email/phone/doc must pass cleanly
	note := "Atende Zona Sul"
	if _, err := svc.Update(context.Background(), "tenant-1", s2.ID, supplier.Changes{Notes: &note}); err != nil {
		t.Fatalf("updating non-conflicting field failed: %v", err)
	}
}
