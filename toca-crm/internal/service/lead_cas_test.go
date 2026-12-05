package service

import (
	"context"
	"errors"
	"testing"
	"time"

	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

type casCaptureRepo struct {
	*captureRepo
	okSequence []bool
	callCount  int
}

func (r *casCaptureRepo) Patch(ctx context.Context, id, tenantID string, expected *lead.LeadExpectedVersion, updates map[string]interface{}) (*lead.Lead, bool, error) {
	idx := r.callCount
	r.callCount++
	r.captureRepo.Patch(ctx, id, tenantID, expected, updates)
	if idx < len(r.okSequence) && !r.okSequence[idx] {
		return nil, false, nil
	}
	return r.existing, true, nil
}

func TestLeadService_AddNote_And_ConvertToClient_OptimisticCAS(t *testing.T) {
	ctx := pkgcontext.WithTenantID(context.Background(), "tenant-cas")

	t.Run("AddNote retries once on CAS mismatch and succeeds", func(t *testing.T) {
		repo := &casCaptureRepo{
			captureRepo: &captureRepo{
				existing: &lead.Lead{
					ID:         "lead-1",
					TenantID:   "tenant-cas",
					Status:     lead.LeadStatusNew,
					UpdatedSeq: 7,
					UpdatedAt:  time.Unix(1700000000, 0),
				},
			},
			okSequence: []bool{false, true},
		}
		svc := &LeadService{repo: repo}

		got, err := svc.AddNote(ctx, "lead-1", "user-1", "Retorno agendado")
		if err != nil {
			t.Fatalf("AddNote failed after retry: %v", err)
		}
		if got == nil {
			t.Fatal("expected updated lead")
		}
		if repo.callCount != 2 {
			t.Fatalf("expected 2 CAS Patch attempts, got %d", repo.callCount)
		}
	})

	t.Run("ConvertToClient returns ErrLeadConflict after exhausting CAS retries", func(t *testing.T) {
		repo := &casCaptureRepo{
			captureRepo: &captureRepo{
				existing: &lead.Lead{
					ID:         "lead-2",
					TenantID:   "tenant-cas",
					Status:     lead.LeadStatusQualified,
					UpdatedSeq: 3,
				},
			},
			okSequence: []bool{false, false, false},
		}
		svc := &LeadService{repo: repo}

		_, err := svc.ConvertToClient(ctx, "lead-2", "user-1", lead.ClientRoleBuyer, "contract-1")
		if !errors.Is(err, ErrLeadConflict) {
			t.Fatalf("expected ErrLeadConflict, got %v", err)
		}
		if repo.callCount != 3 {
			t.Fatalf("expected 3 CAS Patch attempts, got %d", repo.callCount)
		}
	})
}
