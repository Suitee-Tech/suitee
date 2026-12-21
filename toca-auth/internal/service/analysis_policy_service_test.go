package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca-auth/internal/domain/tenantsettings"
)

type fakeAnalysisPolicyRepository struct {
	policy        tenantsettings.AnalysisPolicy
	found         bool
	getErr        error
	upsertErr     error
	upsertCalls   int
	gotInherit    bool
	gotRules      tenantsettings.AnalysisPolicyRules
	gotUpdatedBy  string
}

func (f *fakeAnalysisPolicyRepository) GetAnalysisPolicy(context.Context, string) (tenantsettings.AnalysisPolicy, bool, error) {
	return f.policy, f.found, f.getErr
}

func (f *fakeAnalysisPolicyRepository) UpsertAnalysisPolicy(_ context.Context, _ string, inherit bool, rules tenantsettings.AnalysisPolicyRules, updatedBy string) (tenantsettings.AnalysisPolicy, error) {
	f.upsertCalls++
	f.gotInherit = inherit
	f.gotRules = tenantsettings.CloneAnalysisPolicyRules(rules)
	f.gotUpdatedBy = updatedBy
	if f.upsertErr != nil {
		return tenantsettings.AnalysisPolicy{}, f.upsertErr
	}
	return tenantsettings.AnalysisPolicy{
		SchemaVersion:           1,
		Revision:                2,
		SpouseInheritsPrincipal: inherit,
		SpouseInheritsByDealType: map[string]bool{
			"SALE": inherit,
			"RENT": inherit,
		},
		Rules:     tenantsettings.CloneAnalysisPolicyRules(rules),
		UpdatedAt: time.Now().UTC(),
		UpdatedBy: updatedBy,
		Source:    "tenant_settings",
	}, nil
}

func (f *fakeAnalysisPolicyRepository) UpsertAnalysisPolicyScope(_ context.Context, _ string, dealType string, inherit bool, scopeRules tenantsettings.AnalysisRoleRules, updatedBy string) (tenantsettings.AnalysisPolicy, error) {
	f.upsertCalls++
	f.gotInherit = inherit
	f.gotUpdatedBy = updatedBy
	if f.upsertErr != nil {
		return tenantsettings.AnalysisPolicy{}, f.upsertErr
	}
	base := tenantsettings.DefaultAnalysisPolicy()
	if f.found {
		base = f.policy
		base.Rules = tenantsettings.CloneAnalysisPolicyRules(f.policy.Rules)
	}
	if base.SpouseInheritsByDealType == nil {
		base.SpouseInheritsByDealType = map[string]bool{"SALE": true, "RENT": true}
	}
	base.SpouseInheritsByDealType[dealType] = inherit
	base.Rules[dealType] = scopeRules
	base.Revision++
	base.UpdatedAt = time.Now().UTC()
	base.UpdatedBy = updatedBy
	base.Source = "tenant_settings"
	f.gotRules = tenantsettings.CloneAnalysisPolicyRules(base.Rules)
	return base, nil
}

func TestAnalysisPolicyServiceGetReturnsDefaultWhenNotConfigured(t *testing.T) {
	svc := NewAnalysisPolicyService(&fakeAnalysisPolicyRepository{})
	policy, err := svc.Get(context.Background(), "11111111-1111-1111-1111-111111111111")
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if policy.Source != "platform_default" || !policy.SpouseInheritsPrincipal {
		t.Fatalf("unexpected default: %+v", policy)
	}
	if policy.Rules["SALE"]["owner"]["cnd"] != "required" {
		t.Fatalf("expected SALE.owner.cnd required, got %+v", policy.Rules["SALE"]["owner"])
	}
	if policy.Rules["RENT"]["tenant"]["score"] != "required" {
		t.Fatalf("expected RENT.tenant.score required, got %+v", policy.Rules["RENT"]["tenant"])
	}
	if policy.Rules["RENT"]["owner"]["score"] != "optional" {
		t.Fatalf("expected RENT.owner.score optional, got %+v", policy.Rules["RENT"]["owner"])
	}
}

func TestAnalysisPolicyServiceGetPropagatesError(t *testing.T) {
	want := errors.New("db down")
	svc := NewAnalysisPolicyService(&fakeAnalysisPolicyRepository{getErr: want})
	_, err := svc.Get(context.Background(), "11111111-1111-1111-1111-111111111111")
	if !errors.Is(err, want) {
		t.Fatalf("err = %v, want %v", err, want)
	}
}

func TestAnalysisPolicyServiceUpdateNormalizesAndPersists(t *testing.T) {
	repo := &fakeAnalysisPolicyRepository{}
	svc := NewAnalysisPolicyService(repo)
	updated, err := svc.Update(context.Background(), "22222222-2222-2222-2222-222222222222", UpdateAnalysisPolicyInput{
		SpouseInheritsPrincipal: true,
		Rules: tenantsettings.AnalysisPolicyRules{
			"rent": {
				"OWNER": {
					"SCORE": "required",
				},
			},
		},
		UpdatedBy: "  user-9  ",
	})
	if err != nil {
		t.Fatalf("Update: %v", err)
	}
	if repo.upsertCalls != 1 || !repo.gotInherit || repo.gotUpdatedBy != "user-9" {
		t.Fatalf("unexpected upsert: %+v", repo)
	}
	if updated.Rules["RENT"]["OWNER"]["SCORE"] != "" {
		t.Fatalf("expected canonical lower/upper keys, got %+v", updated.Rules)
	}
	if updated.Rules["RENT"]["owner"]["score"] != "required" {
		t.Fatalf("expected RENT.owner.score=required, got %+v", updated.Rules["RENT"]["owner"])
	}
	if updated.Rules["SALE"]["owner"]["cnd"] != "required" {
		t.Fatalf("expected defaults preserved, got %+v", updated.Rules["SALE"]["owner"])
	}
}

func TestAnalysisPolicyServiceUpdateRejectsInvalidEntries(t *testing.T) {
	repo := &fakeAnalysisPolicyRepository{}
	svc := NewAnalysisPolicyService(repo)
	_, err := svc.Update(context.Background(), "33333333-3333-3333-3333-333333333333", UpdateAnalysisPolicyInput{
		SpouseInheritsPrincipal: true,
		Rules: tenantsettings.AnalysisPolicyRules{
			"SALE": {
				"witness": {"score": "required"},
			},
		},
	})
	if err == nil || repo.upsertCalls != 0 {
		t.Fatalf("expected validation rejection without upsert, err=%v calls=%d", err, repo.upsertCalls)
	}
}

func TestAnalysisPolicyServiceUpdateScopeIsolatesDealType(t *testing.T) {
	initial := tenantsettings.DefaultAnalysisPolicy()
	initial.Rules["SALE"]["buyer"]["score"] = "required"
	initial.SpouseInheritsByDealType = map[string]bool{"SALE": true, "RENT": true}
	repo := &fakeAnalysisPolicyRepository{policy: initial, found: true}
	svc := NewAnalysisPolicyService(repo)

	updated, err := svc.UpdateScope(context.Background(), "44444444-4444-4444-4444-444444444444", UpdateAnalysisPolicyScopeInput{
		DealType:                "RENT",
		SpouseInheritsPrincipal: false,
		Rules: tenantsettings.AnalysisRoleRules{
			"owner": {"score": "required"},
		},
		UpdatedBy: "rent-mgr",
	})
	if err != nil {
		t.Fatalf("UpdateScope: %v", err)
	}
	if updated.Rules["SALE"]["buyer"]["score"] != "required" {
		t.Fatalf("RENT update must not touch SALE rules: %+v", updated.Rules["SALE"])
	}
	if !updated.SpouseInheritsByDealType["SALE"] || updated.SpouseInheritsByDealType["RENT"] {
		t.Fatalf("expected SALE=true RENT=false, got %+v", updated.SpouseInheritsByDealType)
	}
	if updated.Rules["RENT"]["owner"]["score"] != "required" {
		t.Fatalf("expected RENT.owner.score=required, got %+v", updated.Rules["RENT"]["owner"])
	}
}
