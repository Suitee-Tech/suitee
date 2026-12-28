package service

import (
	"context"
	"testing"

	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/company"
	"github.com/oginoino/toca-auth/internal/domain/user"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/oginoino/toca/pkg/audit"
)

type staffMemberAccountRepo struct {
	*fakeAccountRepo
	companies []*account.Account
}

func (r *staffMemberAccountRepo) GetCompaniesByMemberID(_ context.Context, _ string) ([]*account.Account, error) {
	return r.companies, nil
}

func (r *staffMemberAccountRepo) GetCompaniesByMemberIDService(_ context.Context, _ string) ([]*account.Account, error) {
	return r.companies, nil
}

type staffVerifySupabase struct {
	*fakeSupabase
	email  string
	userID string
}

func (f *staffVerifySupabase) VerifyOTP(ctx context.Context, typ, email, phone, token string) (*supabaseauth.Session, error) {
	sess, err := f.fakeSupabase.VerifyOTP(ctx, typ, email, phone, token)
	if err != nil {
		return nil, err
	}
	sess.UserID = f.userID
	sess.Email = f.email
	return sess, nil
}

func TestRequestOTP_And_VerifyOTP_BlockNonClientStaff(t *testing.T) {
	ctx := context.Background()
	var entries []audit.Entry
	cleanup := audit.SetTestSink(func(e audit.Entry) { entries = append(entries, e) })
	t.Cleanup(cleanup)

	staffAcc := &account.Account{
		ID:   "staff-1",
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID:       "staff-1",
			Email:    "admin@agency.example",
			Role:     "user",
			IsActive: true,
		},
	}
	agency := &account.Account{
		ID:   "agency-1",
		Type: account.AccountTypeCompany,
		Company: &company.Company{
			ID:       "agency-1",
			OwnerID:  "staff-1",
			IsActive: true,
			Members: []company.CompanyMember{
				{AccountID: "staff-1", Profile: "owner", FunctionalRole: "admin"},
			},
		},
	}
	sb := &staffVerifySupabase{
		fakeSupabase: &fakeSupabase{},
		email:        "admin@agency.example",
		userID:       "staff-1",
	}
	accRepo := &staffMemberAccountRepo{
		fakeAccountRepo: &fakeAccountRepo{byID: map[string]*account.Account{"staff-1": staffAcc}},
		companies:       []*account.Account{agency},
	}
	credRepo := &fakeCredentialRepo{
		byEmail: map[string]*auth.Credential{
			"admin@agency.example": {AccountID: "staff-1", Email: "admin@agency.example"},
		},
	}
	svc := newTestAuthService(accRepo, credRepo, sb)
	bus := &fakeEventBus{}
	svc.eventBus = bus

	if err := svc.RequestOTP(ctx, "admin@agency.example", "email"); err != nil {
		t.Fatalf("RequestOTP must return neutral nil, got: %v", err)
	}
	if len(sb.generated) != 0 || len(bus.events) != 0 {
		t.Fatalf("RequestOTP must not generate or publish OTP for non-client staff")
	}

	if _, err := svc.VerifyOTP(ctx, "admin@agency.example", "123456"); err == nil {
		t.Fatalf("VerifyOTP must reject non-client staff")
	}

	var sawSkip, sawDeny bool
	for _, e := range entries {
		if e.Action == "auth.otp_skipped_non_client_account" {
			sawSkip = true
		}
		if e.Action == "auth.otp_denied_non_client_account" {
			sawDeny = true
		}
	}
	if !sawSkip || !sawDeny {
		t.Fatalf("expected skip and deny audit entries, got skip=%v deny=%v", sawSkip, sawDeny)
	}
}
