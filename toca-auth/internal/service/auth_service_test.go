package service

import (
	"context"
	"errors"
	"sync"
	"testing"

	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
)

type fakeCredentialRepo struct {
	byEmail map[string]*auth.Credential
}

func (r *fakeCredentialRepo) Create(ctx context.Context, cred *auth.Credential) error {
	panic("unexpected Create")
}

func (r *fakeCredentialRepo) GetByEmail(ctx context.Context, email string) (*auth.Credential, error) {
	if r.byEmail == nil {
		return nil, nil
	}
	return r.byEmail[email], nil
}

func (r *fakeCredentialRepo) GetByAccountID(ctx context.Context, accountID string) (*auth.Credential, error) {
	return nil, nil
}

func (r *fakeCredentialRepo) UpdatePassword(ctx context.Context, email, passwordHash string) error {
	return nil
}

func (r *fakeCredentialRepo) VerifyEmail(ctx context.Context, email string) error {
	return nil
}

type fakeAccountRepo struct {
	mu          sync.Mutex
	byID        map[string]*account.Account
	byPhoneNorm map[string]*account.Account
}

func (r *fakeAccountRepo) Create(ctx context.Context, acc *account.Account) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.byID == nil {
		r.byID = map[string]*account.Account{}
	}
	r.byID[acc.ID] = acc
	return nil
}

func (r *fakeAccountRepo) GetByID(ctx context.Context, id string) (*account.Account, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.byID == nil {
		return nil, nil
	}
	return r.byID[id], nil
}

func (r *fakeAccountRepo) GetByIndividualPhone(ctx context.Context, phone string) (*account.Account, error) {
	if r.byPhoneNorm == nil {
		return nil, nil
	}
	return r.byPhoneNorm[normalizePhone(phone)], nil
}

func (r *fakeAccountRepo) Update(ctx context.Context, acc *account.Account) error {
	return nil
}

func (r *fakeAccountRepo) Delete(ctx context.Context, id string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.byID == nil {
		return nil
	}
	delete(r.byID, id)
	return nil
}

func (r *fakeAccountRepo) GetCompaniesByMemberID(ctx context.Context, memberID string) ([]*account.Account, error) {
	return nil, nil
}

func (r *fakeAccountRepo) GetCompanyByTaxIDOrEmail(ctx context.Context, taxID, email string) (*account.Account, error) {
	return nil, nil
}

type fakeSupabase struct {
	mu           sync.Mutex
	sent         []struct{ email, phone, channel string }
	verifyErr    error
	verifyEmail  string
	verifyPhone  string
	verifyType   string
	verifyToken  string
	updateUserID string
	updateMeta   map[string]interface{}
	refreshIn    string
}

func (f *fakeSupabase) SignUp(ctx context.Context, email, password string) (*supabaseauth.Session, error) {
	return nil, errors.New("unexpected SignUp")
}

func (f *fakeSupabase) SignInWithPassword(ctx context.Context, email, password string) (*supabaseauth.Session, error) {
	return nil, errors.New("unexpected SignInWithPassword")
}

func (f *fakeSupabase) RefreshToken(ctx context.Context, refreshToken string) (*supabaseauth.Session, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.refreshIn = refreshToken
	return &supabaseauth.Session{
		AccessToken:  "access-refreshed",
		RefreshToken: "refresh-refreshed",
		UserID:       "acc1",
		Email:        "client@example.com",
	}, nil
}

func (f *fakeSupabase) Logout(ctx context.Context, accessToken string) error {
	return errors.New("unexpected Logout")
}

func (f *fakeSupabase) LogoutAll(ctx context.Context, accessToken string) error {
	return errors.New("unexpected LogoutAll")
}

func (f *fakeSupabase) SendOTP(ctx context.Context, email, phone, channel string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.sent = append(f.sent, struct{ email, phone, channel string }{email: email, phone: phone, channel: channel})
	return nil
}

func (f *fakeSupabase) VerifyOTP(ctx context.Context, typ, email, phone, token string) (*supabaseauth.Session, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.verifyType = typ
	f.verifyEmail = email
	f.verifyPhone = phone
	f.verifyToken = token
	if f.verifyErr != nil {
		return nil, f.verifyErr
	}
	return &supabaseauth.Session{
		AccessToken:  "access",
		RefreshToken: "refresh",
		UserID:       "acc1",
		Email:        "client@example.com",
	}, nil
}

func (f *fakeSupabase) UpdateAppMetadata(ctx context.Context, userID string, appMetadata map[string]interface{}) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.updateUserID = userID
	f.updateMeta = appMetadata
	return nil
}

func (f *fakeSupabase) DeleteUser(ctx context.Context, userID string) error {
	return nil
}

func newTestAuthService(accRepo account.Repository, credRepo auth.Repository, sb supabaseauth.Client) *AuthService {
	return &AuthService{
		accountRepo:    accRepo,
		credentialRepo: credRepo,
		supabaseAuth:   sb,
		config:         &app.Config{},
	}
}

func TestRequestOTP_Email_CallsSupabase(t *testing.T) {
	ctx := context.Background()
	sb := &fakeSupabase{}
	svc := newTestAuthService(&fakeAccountRepo{}, &fakeCredentialRepo{}, sb)

	if err := svc.RequestOTP(ctx, "client@example.com", "email"); err != nil {
		t.Fatalf("RequestOTP error: %v", err)
	}

	if len(sb.sent) != 1 || sb.sent[0].email != "client@example.com" {
		t.Fatalf("expected email OTP to be sent")
	}
}

func TestRequestOTP_WhatsApp_CallsSupabaseWithChannel(t *testing.T) {
	ctx := context.Background()
	sb := &fakeSupabase{}
	svc := newTestAuthService(&fakeAccountRepo{}, &fakeCredentialRepo{}, sb)

	contact := "(11) 98765-4321"
	if err := svc.RequestOTP(ctx, contact, "whatsapp"); err != nil {
		t.Fatalf("RequestOTP error: %v", err)
	}

	if len(sb.sent) != 1 || sb.sent[0].phone != normalizePhone(contact) || sb.sent[0].channel != "whatsapp" {
		t.Fatalf("expected whatsapp OTP to be sent with normalized phone")
	}
}

func TestVerifyOTP_Email_ReturnsRefreshedTokensAndSetsMetadata(t *testing.T) {
	ctx := context.Background()

	sb := &fakeSupabase{}
	accRepo := &fakeAccountRepo{}
	svc := newTestAuthService(accRepo, &fakeCredentialRepo{}, sb)

	tokens, err := svc.VerifyOTP(ctx, "client@example.com", "123456")
	if err != nil {
		t.Fatalf("VerifyOTP error: %v", err)
	}
	if tokens.AccessToken != "access-refreshed" || tokens.RefreshToken != "refresh-refreshed" {
		t.Fatalf("unexpected token pair")
	}

	if sb.updateUserID != "acc1" {
		t.Fatalf("expected UpdateAppMetadata to be called")
	}
	if sb.updateMeta["tenant_id"] != "acc1" || sb.updateMeta["functional_role"] != "cliente" {
		t.Fatalf("unexpected app metadata: %#v", sb.updateMeta)
	}

	acc, _ := accRepo.GetByID(ctx, "acc1")
	if acc == nil || acc.Individual == nil || acc.Individual.Email != "client@example.com" {
		t.Fatalf("expected account to be created")
	}
}

func TestVerifyOTP_InvalidCode_ReturnsNeutralError(t *testing.T) {
	ctx := context.Background()
	sb := &fakeSupabase{verifyErr: errors.New("invalid")}
	svc := newTestAuthService(&fakeAccountRepo{}, &fakeCredentialRepo{}, sb)

	_, err := svc.VerifyOTP(ctx, "client@example.com", "000000")
	if err == nil || err.Error() != "invalid or expired code" {
		t.Fatalf("expected neutral error, got %v", err)
	}
}

func TestNormalizePhone_Idempotent(t *testing.T) {
	if normalizePhone("(11) 98765-4321") != normalizePhone("11987654321") {
		t.Fatalf("expected normalized phones to match")
	}
}
