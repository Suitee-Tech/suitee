package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/company"
	"github.com/oginoino/toca-auth/internal/domain/user"
	"github.com/oginoino/toca/pkg/events/contracts"
)

type multiCompanyFakeAccountRepo struct {
	fakeAccountRepo
	companiesByMember map[string][]*account.Account
}

func (r *multiCompanyFakeAccountRepo) GetCompaniesByMemberID(_ context.Context, memberID string) ([]*account.Account, error) {
	return r.companiesByMember[memberID], nil
}

func TestOTPContactLimiter_NormalizesPhoneFormatsTogether(t *testing.T) {
	t.Setenv("OTP_RATE_LIMIT_PER_CONTACT", "1")
	t.Setenv("OTP_RATE_LIMIT_WINDOW", "15m")

	limiter := NewOTPContactLimiter(nil)
	ctx := context.Background()

	if !limiter.Allow(ctx, "(11) 98765-4321") {
		t.Fatal("first phone format should pass")
	}
	if limiter.Allow(ctx, "+55 11 98765-4321") {
		t.Fatal("E.164 variant of the same Brazilian mobile number must share the quota")
	}
}

func TestUpdateCompanyMember_DeactivateAndChangeRolePreservesDurableSuspension(t *testing.T) {
	acc := companyWithMembers("owner-1",
		company.CompanyMember{AccountID: "owner-1", Profile: "owner", FunctionalRole: "admin", IsActive: active()},
		company.CompanyMember{AccountID: "member-1", Profile: "member", FunctionalRole: "corretor", IsActive: active()},
	)
	svc, _ := newCompanyServiceWithRepo(t, acc)
	revoker := &recordingRevoker{}
	svc.WithMembershipRevoker(revoker)

	inactiveFlag := false
	_, err := svc.UpdateCompanyMember(context.Background(), "owner-1", acc.ID, "member-1", &auth.UpdateMemberRequest{
		FunctionalRole: "financeiro",
		IsActive:       &inactiveFlag,
	})
	if err != nil {
		t.Fatalf("UpdateCompanyMember: %v", err)
	}

	if len(revoker.keys) != 1 {
		t.Fatalf("expected exactly 1 durable suspension mark (not overwritten by role-change TTL), got %d keys (%v)", len(revoker.keys), revoker.keys)
	}
	if revoker.ttl != 0 {
		t.Fatalf("suspension TTL = %v, want 0 (durable)", revoker.ttl)
	}
}

func TestRefreshToken_DeniesDeactivatedOperatorAccount(t *testing.T) {
	comp := companyWith("owner-1",
		company.CompanyMember{AccountID: "owner-1", Profile: "owner", FunctionalRole: "admin", IsActive: active()},
		company.CompanyMember{AccountID: testAccount, Profile: "member", FunctionalRole: "corretor", IsActive: active()},
	)
	deactivatedOp := &account.Account{
		ID:   testAccount,
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID:       testAccount,
			Email:    "op@example.com",
			IsActive: false,
		},
	}

	svc := &AuthService{
		accountRepo: &fakeAccountRepo{byID: map[string]*account.Account{
			testTenant:  comp,
			testAccount: deactivatedOp,
		}},
		supabaseAuth: &refreshFakeSupabase{
			accessToken: jwtWithContext(t, testTenant, testAccount, "member", "corretor"),
		},
	}

	_, err := svc.RefreshToken(context.Background(), "refresh-op")
	if !errors.Is(err, ErrAccountInactive) {
		t.Fatalf("deactivated operator refresh: err = %v, want ErrAccountInactive", err)
	}
}

func TestFinalizeAccountDeletion_RevokesAndPublishesOutboxEvent(t *testing.T) {
	bus := &fakeEventBus{}
	sb := &fakeSupabase{}
	revoker := &recordingRevoker{}
	comp := companyWithMembers("owner-1", company.CompanyMember{AccountID: "acc-lgpd"})
	accRepo := &multiCompanyFakeAccountRepo{
		fakeAccountRepo: fakeAccountRepo{byID: map[string]*account.Account{comp.ID: comp}},
		companiesByMember: map[string][]*account.Account{
			"acc-lgpd": {comp},
		},
	}

	svc := &AuthService{
		accountRepo:       accRepo,
		eventBus:          bus,
		supabaseAuth:      sb,
		membershipRevoker: revoker,
	}

	svc.FinalizeAccountDeletion(context.Background(), "acc-lgpd", "bearer-tok-lgpd")

	hasMembership := false
	hasUserSuspend := false
	for _, k := range revoker.keys {
		if k == "revoked:company-1:acc-lgpd" {
			hasMembership = true
		}
		if k == "revoked:user:acc-lgpd" {
			hasUserSuspend = true
		}
	}
	if !hasMembership || !hasUserSuspend {
		t.Fatalf("expected company membership suspension and user suspension marks, got %v", revoker.keys)
	}
	if len(sb.logoutAllTokens) != 1 || sb.logoutAllTokens[0] != "bearer-tok-lgpd" {
		t.Fatalf("expected LogoutAll with bearer token, got %v", sb.logoutAllTokens)
	}
	if len(bus.events) != 1 {
		t.Fatalf("expected 1 outbox event, got %d", len(bus.events))
	}
	evt, ok := bus.events[0].(contracts.LGPDAccountAnonymizationRequestedEvent)
	if !ok || evt.Data.AccountID != "acc-lgpd" || evt.Name() != "lgpd.account_anonymization_requested" {
		t.Fatalf("unexpected event published: %#v", bus.events[0])
	}
	_ = time.Now()
}
