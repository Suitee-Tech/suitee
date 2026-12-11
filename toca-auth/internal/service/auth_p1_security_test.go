package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/company"
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca-auth/internal/domain/user"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	pkgcontext "github.com/oginoino/toca/pkg/context"
)

func TestInvitation_BlocksAdminEscalationByNonOwnerAndSuspends(t *testing.T) {
	comp := &account.Account{
		ID:   "comp-esc",
		Type: account.AccountTypeCompany,
		Company: &company.Company{
			ID:      "comp-esc",
			Name:    "Imob Escalation",
			OwnerID: "owner-1",
			Members: []company.CompanyMember{
				{AccountID: "owner-1", Profile: "owner", FunctionalRole: "admin"},
				{AccountID: "admin-1", Profile: "admin", FunctionalRole: "gestor"},
				{AccountID: "suspended-admin", Profile: "admin", FunctionalRole: "gestor", IsActive: inactive()},
			},
		},
	}
	invRepo := &fakeInvitationRepo{}
	invSvcRepo := &fakeInvitationServiceRepo{fakeInvitationRepo: invRepo}
	accRepo := &fakeAccountRepo{byID: map[string]*account.Account{
		"comp-esc": comp,
		"user-new": {ID: "user-new", Type: account.AccountTypeIndividual, Individual: &user.User{ID: "user-new", Email: "new@example.com", IsActive: true}},
	}}
	svc := NewInvitationService(
		accRepo,
		&fakeCredentialRepo{},
		invRepo,
		nil,
		nil,
		nil,
		nil,
		nil,
		accRepo,
		&fakeCredentialServiceRepo{},
		invSvcRepo,
	)

	if _, err := svc.CreateInvitation(context.Background(), "admin-1", "comp-esc", &invitation.CreateInvitationRequest{
		Email: "new@example.com",
		Role:  "admin",
	}); err == nil {
		t.Fatal("non-owner admin must not be allowed to invite role=admin")
	}

	if _, err := svc.CreateInvitation(context.Background(), "suspended-admin", "comp-esc", &invitation.CreateInvitationRequest{
		Email: "new@example.com",
		Role:  "corretor",
	}); err == nil {
		t.Fatal("suspended admin must not be allowed to create invitations")
	}

	// Forged/legacy pending admin invite not created by owner must not grant admin profile.
	forgedToken := "forged-admin-tok"
	invRepo.byToken = map[string]*invitation.Invitation{
		forgedToken: {
			ID:        uuid.NewString(),
			Email:     "new@example.com",
			CompanyID: "comp-esc",
			Role:      "admin",
			Status:    "pending",
			Token:     forgedToken,
			CreatedBy: "admin-1",
			ExpiresAt: time.Now().Add(time.Hour),
		},
	}
	if err := svc.AcceptInvitation(context.Background(), "user-new", &invitation.AcceptInvitationRequest{Token: forgedToken}); err != nil {
		t.Fatalf("AcceptInvitation: %v", err)
	}
	for _, m := range comp.Company.Members {
		if m.AccountID == "user-new" && m.Profile == "admin" {
			t.Fatalf("forged/non-owner invite granted profile=admin: %+v", m)
		}
	}
}

func TestCompanyAndGroup_EnforceActiveMembershipAndIgnoreBareTenantMatch(t *testing.T) {
	comp := &account.Account{
		ID:   "comp-1",
		Type: account.AccountTypeCompany,
		Company: &company.Company{
			ID:      "comp-1",
			Name:    "Imob Active",
			OwnerID: "owner-1",
			Members: []company.CompanyMember{
				{AccountID: "owner-1", Profile: "owner", FunctionalRole: "admin"},
				{AccountID: "suspended-admin", Profile: "admin", FunctionalRole: "gestor", IsActive: inactive()},
			},
		},
	}
	repo := &fakeAccountRepo{byID: map[string]*account.Account{"comp-1": comp}}
	svc := NewCompanyService(repo, nil, nil, nil)
	ctxWithTenant := pkgcontext.WithTenantID(context.Background(), "comp-1")

	// Spoofed/stale tenant claim without active membership must not grant GetCompany or ListCompanyMembers.
	if _, err := svc.GetCompany(ctxWithTenant, "outsider", "comp-1"); err == nil {
		t.Fatal("GetCompany trusted tenantID == companyID without active membership")
	}
	if _, err := svc.ListCompanyMembers(ctxWithTenant, "outsider", "comp-1"); err == nil {
		t.Fatal("ListCompanyMembers trusted tenantID == companyID without active membership")
	}
	if _, err := svc.ListCompanyMembers(ctxWithTenant, "suspended-admin", "comp-1"); err == nil {
		t.Fatal("ListCompanyMembers allowed suspended member")
	}
	if err := svc.UpdateCompanyAccount(ctxWithTenant, "suspended-admin", "comp-1", &company.Company{Name: "Hack"}); err == nil {
		t.Fatal("UpdateCompanyAccount allowed suspended admin")
	}

	gSvc := NewGroupService(nil, repo)
	if err := gSvc.checkCompanyAdmin(ctxWithTenant, "suspended-admin", "comp-1"); err == nil {
		t.Fatal("checkCompanyAdmin allowed suspended admin")
	}
	if err := gSvc.checkCompanyMember(ctxWithTenant, "suspended-admin", "comp-1"); err == nil {
		t.Fatal("checkCompanyMember allowed suspended member")
	}
	if err := gSvc.checkCompanyMember(ctxWithTenant, "owner-1", "comp-1"); err != nil {
		t.Fatalf("checkCompanyMember should allow company owner: %v", err)
	}
}

func TestListCompanyMembersInternal_UsesServiceRepoUnderRLS(t *testing.T) {
	comp := &account.Account{
		ID:   "comp-rls",
		Type: account.AccountTypeCompany,
		Company: &company.Company{
			ID:      "comp-rls",
			OwnerID: "owner-1",
			Members: []company.CompanyMember{
				{AccountID: "owner-1", Profile: "owner", FunctionalRole: "admin"},
			},
		},
	}
	// app repo returns nil (simulating RLS without JWT); service repo has the rows.
	appRepo := &fakeAccountRepo{}
	svcRepo := &fakeAccountRepo{byID: map[string]*account.Account{
		"comp-rls": comp,
		"owner-1":  {ID: "owner-1", Type: account.AccountTypeIndividual, Individual: &user.User{ID: "owner-1", FullName: "Owner Test", Phone: "11999990000", IsActive: true}},
	}}
	svc := NewCompanyService(appRepo, &fakeCredentialRepo{}, nil, nil).WithServiceRepos(svcRepo, &fakeCredentialServiceRepo{})

	members, err := svc.ListCompanyMembersInternal(context.Background(), "comp-rls")
	if err != nil {
		t.Fatalf("ListCompanyMembersInternal: %v", err)
	}
	if len(members) != 1 || members[0].AccountID != "owner-1" || members[0].Phone != "11999990000" {
		t.Fatalf("unexpected members: %+v", members)
	}
}

type otpDeactivatedSupabase struct {
	supabaseauth.Client
	sess *supabaseauth.Session
}

func (f *otpDeactivatedSupabase) VerifyOTP(_ context.Context, _, _, _, _ string) (*supabaseauth.Session, error) {
	return f.sess, nil
}

func TestVerifyOTP_DeniesDeactivatedAccount(t *testing.T) {
	deactivated := inactiveUserAccount()
	deactivated.ID = "acc-otp"
	deactivated.Individual.ID = "acc-otp"
	accRepo := &fakeAccountRepo{byID: map[string]*account.Account{"acc-otp": deactivated}}
	svc := newTestAuthService(accRepo, &fakeCredentialRepo{}, &otpDeactivatedSupabase{
		sess: &supabaseauth.Session{UserID: "acc-otp", Email: "inativo@example.com", RefreshToken: "r"},
	})
	svc.redis = &fakeOTPStore{values: map[string]string{"otp:inativo@example.com": "supa-tok"}}

	_, err := svc.VerifyOTP(context.Background(), "inativo@example.com", "123456")
	if !errors.Is(err, ErrAccountInactive) {
		t.Fatalf("expected ErrAccountInactive from VerifyOTP, got %v", err)
	}
}
