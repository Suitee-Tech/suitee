package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/company"
	"github.com/oginoino/toca-auth/internal/domain/group"
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
)

type failingUpdateAccountRepo struct {
	*fakeAccountRepo
	updateErr error
}

func (r *failingUpdateAccountRepo) Update(ctx context.Context, acc *account.Account) error {
	if r.updateErr != nil {
		return r.updateErr
	}
	return r.fakeAccountRepo.Update(ctx, acc)
}

func TestDeleteGroup_PreservesOwnerAndPropagatesAccountUpdateError(t *testing.T) {
	t.Run("does not demote company owner even when owner role matches group RoleID", func(t *testing.T) {
		acc := companyWithMembers("owner-1",
			company.CompanyMember{AccountID: "owner-1", Profile: "admin", FunctionalRole: "custom_role_1"},
			company.CompanyMember{AccountID: "member-1", Profile: "member", FunctionalRole: "custom_role_1"},
		)
		accRepo := &fakeAccountRepo{byID: map[string]*account.Account{acc.ID: acc}}
		groups := &fakeGroupRepo{groups: map[string]*group.Group{
			"grp-custom": {ID: "grp-custom", CompanyID: acc.ID, Name: "Custom", RoleID: "custom_role_1"},
		}}
		svc := NewGroupService(groups, accRepo)
		revoker := &recordingRevoker{}
		svc.WithMembershipRevoker(revoker)

		if err := svc.DeleteGroup(context.Background(), "owner-1", acc.ID, "grp-custom"); err != nil {
			t.Fatalf("DeleteGroup failed: %v", err)
		}

		if got := accRepo.byID[acc.ID].Company.Members[0].FunctionalRole; got != "custom_role_1" {
			t.Fatalf("owner FunctionalRole mutated to %q; expected preserved custom_role_1", got)
		}
		if got := accRepo.byID[acc.ID].Company.Members[1].FunctionalRole; got != "corretor" {
			t.Fatalf("member FunctionalRole = %q, want corretor", got)
		}
		wantRevoked := pkgAuth.MembershipRevocationKey(acc.ID, "member-1")
		if len(revoker.keys) != 1 || revoker.keys[0] != wantRevoked {
			t.Fatalf("expected revocation for reassigned member (%s), got %v", wantRevoked, revoker.keys)
		}
	})

	t.Run("propagates accountRepo Update error and does not delete group", func(t *testing.T) {
		acc := companyWithMembers("owner-1",
			company.CompanyMember{AccountID: "owner-1", Profile: "admin", FunctionalRole: "admin"},
			company.CompanyMember{AccountID: "member-1", Profile: "member", FunctionalRole: "custom_role_1"},
		)
		baseRepo := &fakeAccountRepo{byID: map[string]*account.Account{acc.ID: acc}}
		failRepo := &failingUpdateAccountRepo{fakeAccountRepo: baseRepo, updateErr: errors.New("db write timeout")}
		groups := &fakeGroupRepo{groups: map[string]*group.Group{
			"grp-custom": {ID: "grp-custom", CompanyID: acc.ID, Name: "Custom", RoleID: "custom_role_1"},
		}}
		svc := NewGroupService(groups, failRepo)

		err := svc.DeleteGroup(context.Background(), "owner-1", acc.ID, "grp-custom")
		if err == nil || !strings.Contains(err.Error(), "db write timeout") {
			t.Fatalf("expected accountRepo.Update error, got %v", err)
		}
		if _, stillExists := groups.groups["grp-custom"]; !stillExists {
			t.Fatal("group should not be deleted when member reassignment update fails")
		}
	})
}

func TestAcceptPublicInvitation_ValidatesRegisterRequestOnSignUp(t *testing.T) {
	token := "signup-validation-token"
	inv := newPendingInvite(token, "newuser@example.com", "company-1", "corretor", 24*time.Hour)
	invRepo := &fakeInvitationRepo{byToken: map[string]*invitation.Invitation{token: inv}}
	invSvcRepo := &fakeInvitationServiceRepo{fakeInvitationRepo: invRepo}

	sb := &fakeSupabaseForInvite{
		signInErr: errors.New("invalid login credentials"),
		signUpErr: errors.New("SignUp must not be called when validation fails"),
	}
	svc := buildInvitationService(invSvcRepo, &fakeAccountRepo{}, &fakeCredentialServiceRepo{}, sb)

	req := &auth.RegisterRequest{
		Email:     "newuser@example.com",
		FirstName: "Maria",
		LastName:  "Silva",
		Password:  "short", // fails validate:"required,min=8"
	}
	_, err := svc.AcceptPublicInvitation(context.Background(), token, req)
	if err == nil {
		t.Fatal("expected RegisterRequest.Validate error for short password")
	}
	if strings.Contains(err.Error(), "SignUp must not be called") {
		t.Fatalf("SignUp was invoked despite invalid RegisterRequest: %v", err)
	}
}
