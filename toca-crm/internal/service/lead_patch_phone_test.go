package service

import (
	"context"
	"strings"
	"testing"

	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

func TestPatch_NormalizesPhoneBeforeRepo(t *testing.T) {
	repo := &captureRepo{patchOk: true, patchResult: &lead.Lead{}}
	svc := &LeadService{repo: repo}

	updates := map[string]interface{}{
		"Phone": "(11) 99999-9999",
	}
	if _, ok, err := svc.Patch(context.Background(), "lead-1", "tenant-1", nil, updates); err != nil || !ok {
		t.Fatalf("patch failed: ok=%v err=%v", ok, err)
	}
	if len(repo.patchCalls) != 1 {
		t.Fatalf("expected 1 repo call, got %d", len(repo.patchCalls))
	}
	got := repo.patchCalls[0]["Phone"]
	if got != "+5511999999999" {
		t.Fatalf("phone not normalized in repo call: got %v", got)
	}
}

func TestPatch_InvalidPhoneRejectedBeforeRepo(t *testing.T) {
	repo := &captureRepo{patchOk: true, patchResult: &lead.Lead{}}
	svc := &LeadService{repo: repo}

	updates := map[string]interface{}{
		"Phone": "12345",
	}
	_, ok, err := svc.Patch(context.Background(), "lead-1", "tenant-1", nil, updates)
	if ok || err == nil {
		t.Fatalf("expected rejection, got ok=%v err=%v", ok, err)
	}
	if !strings.Contains(err.Error(), "invalid phone") {
		t.Fatalf("error should mention invalid phone, got %v", err)
	}
	if len(repo.patchCalls) != 0 {
		t.Fatalf("repo should not be called on invalid phone; got %d calls", len(repo.patchCalls))
	}
}

func TestPatch_EmptyPhoneSkipsNormalization(t *testing.T) {
	repo := &captureRepo{patchOk: true, patchResult: &lead.Lead{}}
	svc := &LeadService{repo: repo}

	updates := map[string]interface{}{
		"Phone": "",
		"Name":  "Alice",
	}
	_, ok, err := svc.Patch(context.Background(), "lead-1", "tenant-1", nil, updates)
	if !ok || err != nil {
		t.Fatalf("expected success with empty phone, got ok=%v err=%v", ok, err)
	}
	if v := repo.patchCalls[0]["Phone"]; v != "" {
		t.Fatalf("empty phone should remain empty, got %v", v)
	}
}
