package service

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

type serviceLookupStubRepo struct {
	lead.Repository
	appPhoneCalls int
	svcPhoneCalls int
	appEmailCalls int
	svcEmailCalls int
	existingPhone *lead.Lead
	existingEmail *lead.Lead
}

func (r *serviceLookupStubRepo) GetByPhone(context.Context, string, string) (*lead.Lead, error) {
	r.appPhoneCalls++
	return nil, errors.New("rls denied")
}

func (r *serviceLookupStubRepo) GetByPhoneService(context.Context, string, string) (*lead.Lead, error) {
	r.svcPhoneCalls++
	return r.existingPhone, nil
}

func (r *serviceLookupStubRepo) GetByEmail(context.Context, string, string) (*lead.Lead, error) {
	r.appEmailCalls++
	return nil, errors.New("rls denied")
}

func (r *serviceLookupStubRepo) GetByEmailService(context.Context, string, string) (*lead.Lead, error) {
	r.svcEmailCalls++
	return r.existingEmail, nil
}

func TestCanonicalLeadPhoneLockKey_Equivalences(t *testing.T) {
	want := "+5511980000001"
	for _, raw := range []string{"+5511980000001", "5511980000001", "(11) 98000-0001", "551180000001"} {
		if got := canonicalLeadPhoneLockKey(raw); got != want {
			t.Fatalf("canonicalLeadPhoneLockKey(%q) = %q, want %q", raw, got, want)
		}
	}
	// Fixo (inicia em 3) permanece distinto de celular com 9.
	if got := canonicalLeadPhoneLockKey("551130000001"); got != "+551130000001" {
		t.Fatalf("canonicalLeadPhoneLockKey landline = %q, want +551130000001", got)
	}
}

func TestSortedLeadDedupLockKeys_DeterministicOrder(t *testing.T) {
	got := sortedLeadDedupLockKeys("tenant-1", "5511900000001", "User@Example.COM")
	want := []string{
		"crm.lead.email:tenant-1:user@example.com",
		"crm.lead.phone:tenant-1:+5511900000001",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("sortedLeadDedupLockKeys = %v, want %v", got, want)
	}
}

func TestFindDuplicateLead_PrefersServiceLookups(t *testing.T) {
	repo := &serviceLookupStubRepo{
		existingPhone: &lead.Lead{ID: "lead-existing-phone"},
	}
	svc := NewLeadService(repo, nil, nil, nil, nil, nil)
	got, field := svc.findDuplicateLead(context.Background(), "tenant-1", "lead-new", "+5511900000001", "a@b.com")
	if got == nil || got.ID != "lead-existing-phone" || field != "phone" {
		t.Fatalf("got (%+v, %q), want lead-existing-phone/phone", got, field)
	}
	if repo.svcPhoneCalls != 1 || repo.appPhoneCalls != 0 {
		t.Fatalf("expected service phone lookup only, got svc=%d app=%d", repo.svcPhoneCalls, repo.appPhoneCalls)
	}

	repo.existingPhone = nil
	repo.existingEmail = &lead.Lead{ID: "lead-existing-email"}
	got, field = svc.findDuplicateLead(context.Background(), "tenant-1", "lead-new", "+5511900000001", "a@b.com")
	if got == nil || got.ID != "lead-existing-email" || field != "email" {
		t.Fatalf("got (%+v, %q), want lead-existing-email/email", got, field)
	}
	if repo.svcEmailCalls != 1 || repo.appEmailCalls != 0 {
		t.Fatalf("expected service email lookup only, got svc=%d app=%d", repo.svcEmailCalls, repo.appEmailCalls)
	}
}
