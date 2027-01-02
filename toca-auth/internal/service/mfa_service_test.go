package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/company"
	domainevents "github.com/oginoino/toca-auth/internal/domain/events"
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca-auth/internal/domain/tenantsettings"
	"github.com/oginoino/toca-auth/internal/domain/user"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/stretchr/testify/require"
)

type mfaFakeSecurityPolicyRepo struct {
	mu       sync.Mutex
	policies map[string]tenantsettings.SecurityPolicy
}

func (r *mfaFakeSecurityPolicyRepo) GetSecurityPolicy(_ context.Context, tenantID string) (tenantsettings.SecurityPolicy, bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.policies == nil {
		return tenantsettings.SecurityPolicy{}, false, nil
	}
	p, ok := r.policies[tenantID]
	return p, ok, nil
}

func (r *mfaFakeSecurityPolicyRepo) UpsertSecurityPolicy(_ context.Context, tenantID string, require2FA bool, updatedBy string) (tenantsettings.SecurityPolicy, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.policies == nil {
		r.policies = map[string]tenantsettings.SecurityPolicy{}
	}
	cur := r.policies[tenantID]
	next := tenantsettings.SecurityPolicy{
		SchemaVersion: tenantsettings.SecurityPolicySchemaVersion,
		Revision:      cur.Revision + 1,
		Require2FA:    require2FA,
		UpdatedAt:     time.Now(),
		UpdatedBy:     updatedBy,
		Source:        "tenant_settings",
	}
	r.policies[tenantID] = next
	return next, nil
}

type mfaFakeCredRepo struct {
	auth.Repository
	mu     sync.Mutex
	byID   map[string]*auth.Credential
	byMail map[string]*auth.Credential
}

func newMFAFakeCredRepo() *mfaFakeCredRepo {
	return &mfaFakeCredRepo{
		byID:   map[string]*auth.Credential{},
		byMail: map[string]*auth.Credential{},
	}
}

func (r *mfaFakeCredRepo) CreateService(_ context.Context, cred *auth.Credential) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	cp := *cred
	if cred.RecoveryCodeHashes != nil {
		cp.RecoveryCodeHashes = append([]string(nil), cred.RecoveryCodeHashes...)
	}
	r.byID[cred.AccountID] = &cp
	r.byMail[strings.ToLower(strings.TrimSpace(cred.Email))] = &cp
	return nil
}

func (r *mfaFakeCredRepo) Create(ctx context.Context, cred *auth.Credential) error {
	return r.CreateService(ctx, cred)
}

func (r *mfaFakeCredRepo) UpdateCredentialService(ctx context.Context, cred *auth.Credential) error {
	return r.CreateService(ctx, cred)
}

func (r *mfaFakeCredRepo) GetByEmailService(_ context.Context, email string) (*auth.Credential, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	c, ok := r.byMail[strings.ToLower(strings.TrimSpace(email))]
	if !ok {
		return nil, nil
	}
	cp := *c
	return &cp, nil
}

func (r *mfaFakeCredRepo) GetByAccountIDService(_ context.Context, accountID string) (*auth.Credential, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	c, ok := r.byID[accountID]
	if !ok {
		return nil, nil
	}
	cp := *c
	if c.RecoveryCodeHashes != nil {
		cp.RecoveryCodeHashes = append([]string(nil), c.RecoveryCodeHashes...)
	}
	return &cp, nil
}

func (r *mfaFakeCredRepo) VerifyEmail(_ context.Context, email string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if c, ok := r.byMail[strings.ToLower(strings.TrimSpace(email))]; ok {
		c.IsVerified = true
	}
	return nil
}

type mfaFakeAccRepo struct {
	fakeAccountRepo
	companies []*account.Account
}

func (r *mfaFakeAccRepo) Create(_ context.Context, acc *account.Account) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.byID == nil {
		r.byID = map[string]*account.Account{}
	}
	if r.byEmail == nil {
		r.byEmail = map[string]*account.Account{}
	}
	if r.byPhoneNorm == nil {
		r.byPhoneNorm = map[string]*account.Account{}
	}
	if acc != nil {
		if strings.TrimSpace(acc.ID) == "" {
			acc.ID = fmt.Sprintf("acc-fake-%d", len(r.byID)+1)
		}
		r.byID[acc.ID] = acc
		if acc.Individual != nil {
			if strings.TrimSpace(acc.Individual.ID) == "" {
				acc.Individual.ID = acc.ID
			}
			if acc.Individual.Email != "" {
				r.byEmail[strings.ToLower(strings.TrimSpace(acc.Individual.Email))] = acc
			}
			if acc.Individual.Phone != "" {
				r.byPhoneNorm[normalizePhone(acc.Individual.Phone)] = acc
			}
		}
	}
	return nil
}

func (r *mfaFakeAccRepo) CreateService(ctx context.Context, acc *account.Account) error {
	return r.Create(ctx, acc)
}

func (r *mfaFakeAccRepo) GetCompaniesByMemberID(_ context.Context, memberID string) ([]*account.Account, error) {
	var out []*account.Account
	for _, c := range r.companies {
		if c.Company == nil {
			continue
		}
		for _, m := range c.Company.Members {
			if m.AccountID == memberID {
				out = append(out, c)
				break
			}
		}
	}
	return out, nil
}

func (r *mfaFakeAccRepo) GetCompaniesByMemberIDService(ctx context.Context, memberID string) ([]*account.Account, error) {
	return r.GetCompaniesByMemberID(ctx, memberID)
}

type mfaFakeProvider struct {
	mu             sync.Mutex
	users          map[string]string // email -> password
	userSub        map[string]string
	recoveryTokens map[string]string // token -> email
	verified       map[string]bool
	isVerifiedErr  error
	totpSecret     map[string]bool // enabled
	deletedUsers   []string
	emailOTPs      map[string]string
}

func newMFAFakeProvider() *mfaFakeProvider {
	return &mfaFakeProvider{
		users:          map[string]string{},
		userSub:        map[string]string{},
		recoveryTokens: map[string]string{},
		verified:       map[string]bool{},
		totpSecret:     map[string]bool{},
		emailOTPs:      map[string]string{},
	}
}

func (p *mfaFakeProvider) SignUp(_ context.Context, email, password string) (*supabaseauth.Session, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	e := strings.ToLower(strings.TrimSpace(email))
	if _, exists := p.users[e]; exists {
		return nil, auth.ErrEmailAlreadyExists
	}
	p.users[e] = password
	return &supabaseauth.Session{AccessToken: "at-signup", RefreshToken: "rt-signup", UserID: "acc-" + e, Email: e}, nil
}

func (p *mfaFakeProvider) SignInWithPassword(_ context.Context, email, password string) (*supabaseauth.Session, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	e := strings.ToLower(strings.TrimSpace(email))
	want, ok := p.users[e]
	if !ok || want != password {
		return nil, errors.New("invalid credentials")
	}
	if p.totpSecret[e] {
		return &supabaseauth.Session{
			Email:            e,
			ChallengeName:    "SOFTWARE_TOKEN_MFA",
			ChallengeSession: "cog-mfa-" + e,
		}, nil
	}
	return &supabaseauth.Session{AccessToken: "at-login", RefreshToken: "rt-login", UserID: "acc-" + e, Email: e}, nil
}

func (p *mfaFakeProvider) RefreshToken(_ context.Context, rt string) (*supabaseauth.Session, error) {
	return &supabaseauth.Session{AccessToken: "at-refreshed", RefreshToken: rt, UserID: "acc-user", Email: "user@example.com"}, nil
}
func (p *mfaFakeProvider) Logout(context.Context, string) error                       { return nil }
func (p *mfaFakeProvider) LogoutAll(context.Context, string) error                    { return nil }
func (p *mfaFakeProvider) GenerateEmailOTP(_ context.Context, _ string) (string, error) {
	return "654321", nil
}
func (p *mfaFakeProvider) GenerateRecoveryLink(context.Context, string, string) (string, error) {
	return "", nil
}
func (p *mfaFakeProvider) SendOTP(context.Context, string, string, string, bool) error { return nil }
func (p *mfaFakeProvider) VerifyOTP(_ context.Context, _, email, _, _ string) (*supabaseauth.Session, error) {
	return &supabaseauth.Session{AccessToken: "at-otp", RefreshToken: "rt-otp", UserID: "acc-" + email, Email: email}, nil
}
func (p *mfaFakeProvider) UpdateAppMetadata(context.Context, string, map[string]interface{}) error {
	return nil
}
func (p *mfaFakeProvider) UpdateUserPassword(_ context.Context, idOrEmail, pwd string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.users[strings.ToLower(strings.TrimSpace(idOrEmail))] = pwd
	return nil
}
func (p *mfaFakeProvider) GetUser(context.Context, string) (string, error)               { return "acc-1", nil }
func (p *mfaFakeProvider) GenerateRecoveryTokenHash(context.Context, string) (string, error) {
	return "", nil
}
func (p *mfaFakeProvider) VerifyRecoveryTokenHash(context.Context, string) (*supabaseauth.Session, error) {
	return nil, nil
}
func (p *mfaFakeProvider) DeleteUser(_ context.Context, userID string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.deletedUsers = append(p.deletedUsers, userID)
	return nil
}
func (p *mfaFakeProvider) IsEmailVerified(_ context.Context, identifier string) (bool, error) {
	if p.isVerifiedErr != nil {
		return false, p.isVerifiedErr
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.verified[strings.ToLower(strings.TrimSpace(identifier))], nil
}
func (p *mfaFakeProvider) MarkEmailVerified(_ context.Context, identifier string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.verified[strings.ToLower(strings.TrimSpace(identifier))] = true
	return nil
}
func (p *mfaFakeProvider) HasUser(_ context.Context, identifier string) (bool, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	_, ok := p.users[strings.ToLower(strings.TrimSpace(identifier))]
	return ok, nil
}
func (p *mfaFakeProvider) GetUserSubjectSub(_ context.Context, identifier string) (bool, string, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	key := strings.ToLower(strings.TrimSpace(identifier))
	if _, ok := p.users[key]; !ok {
		return false, "", nil
	}
	sub := p.userSub[key]
	if sub == "" {
		sub = "cognito-sub-" + key
	}
	return true, sub, nil
}
func (p *mfaFakeProvider) IssueRecoveryToken(_ context.Context, email string) (string, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	tok := fmt.Sprintf("rec-tok-%d", len(p.recoveryTokens)+1)
	p.recoveryTokens[tok] = strings.ToLower(strings.TrimSpace(email))
	return tok, nil
}
func (p *mfaFakeProvider) ResetPasswordByRecoveryToken(_ context.Context, tokenHash, newPassword string) (string, string, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	email, ok := p.recoveryTokens[tokenHash]
	if !ok {
		return "", "", errors.New("invalid recovery token")
	}
	delete(p.recoveryTokens, tokenHash)
	p.users[email] = newPassword
	p.verified[email] = true
	sub := p.userSub[email]
	if sub == "" {
		sub = "cognito-sub-" + email
		p.userSub[email] = sub
	}
	return sub, email, nil
}
func (p *mfaFakeProvider) ActivateUserWithPassword(_ context.Context, email, password string) (string, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	e := strings.ToLower(strings.TrimSpace(email))
	p.users[e] = password
	p.verified[e] = true
	return "acc-" + e, nil
}
func (p *mfaFakeProvider) IssueSessionForVerifiedOTP(_ context.Context, email string) (*supabaseauth.Session, error) {
	e := strings.ToLower(strings.TrimSpace(email))
	return &supabaseauth.Session{AccessToken: "at-otp-" + e, RefreshToken: "rt-otp-" + e, UserID: "acc-" + e, Email: e}, nil
}

func buildMFATestHarness(t *testing.T, requireVerify bool) (*AuthService, *MFAService, *SecurityPolicyService, *mfaFakeCredRepo, *mfaFakeAccRepo, *mfaFakeProvider, *fakeOTPStore, *fakeEventBus, *mfaFakeSecurityPolicyRepo) {
	t.Helper()
	accRepo := &mfaFakeAccRepo{
		fakeAccountRepo: fakeAccountRepo{
			byID:    map[string]*account.Account{},
			byEmail: map[string]*account.Account{},
		},
	}
	credRepo := newMFAFakeCredRepo()
	provider := newMFAFakeProvider()
	store := newFakeOTPStore()
	bus := &fakeEventBus{}
	cfg := &app.Config{RequireEmailVerification: requireVerify, FrontendURL: "https://app.suitee.com.br"}
	polRepo := &mfaFakeSecurityPolicyRepo{}
	polSvc := NewSecurityPolicyService(polRepo)

	authSvc := NewAuthService(accRepo, credRepo, nil, nil, nil, nil, bus, cfg, store, provider, accRepo, credRepo)
	authSvc.WithSecurityPolicyService(polSvc)
	mfaSvc := NewMFAService(authSvc, credRepo, accRepo, accRepo, polSvc, store, bus)
	authSvc.WithMFAService(mfaSvc)
	return authSvc, mfaSvc, polSvc, credRepo, accRepo, provider, store, bus, polRepo
}

func TestMFA_TOTPSetupChallengeRecoveryAndReplayProtection(t *testing.T) {
	ctx := context.Background()
	authSvc, mfaSvc, _, credRepo, accRepo, provider, _, bus, _ := buildMFATestHarness(t, true)

	email := "corretor@example.com"
	acc := &account.Account{
		ID:   "acc-1",
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID: "acc-1", Email: email, FullName: "Corretor Teste", Role: "user", IsActive: true,
		},
	}
	accRepo.byID[acc.ID] = acc
	accRepo.byEmail[email] = acc
	provider.users[email] = "StrongPass!1"
	provider.verified[email] = true
	require.NoError(t, credRepo.CreateService(ctx, &auth.Credential{ID: acc.ID, AccountID: acc.ID, Email: email, IsVerified: true}))

	// 1. Setup TOTP while authenticated
	setupOut, err := mfaSvc.InitTOTPSetup(ctx, acc.ID, "at-user", "")
	require.NoError(t, err)
	require.NotEmpty(t, setupOut.Secret)
	require.Contains(t, setupOut.OTPAuthURI, "otpauth://totp/")

	code, err := generateTOTPCode(setupOut.Secret, time.Now().Unix()/30)
	require.NoError(t, err)

	confirmed, err := mfaSvc.ConfirmTOTPSetup(ctx, acc.ID, "at-user", "", code, "Phone")
	require.NoError(t, err)
	require.True(t, confirmed.Enabled)
	require.Equal(t, "totp", confirmed.Method)
	require.Len(t, confirmed.RecoveryCodes, 8)

	// 2. Login with password must stop at 2FA challenge (NO JWT returned)
	_, err = authSvc.Login(ctx, &auth.LoginRequest{Email: email, Password: "StrongPass!1"})
	var mfaErr *MFAChallengeError
	require.ErrorAs(t, err, &mfaErr)
	require.Equal(t, "mfa_required", mfaErr.Result.Status)
	require.Contains(t, mfaErr.Result.AvailableMethods, "totp")
	require.Contains(t, mfaErr.Result.AvailableMethods, "email")
	require.Contains(t, mfaErr.Result.AvailableMethods, "recovery")

	// 3. Reusing the exact TOTP code from setup step must be blocked (replay guard)
	_, _, err = mfaSvc.VerifyLoginChallengeWithScope(ctx, mfaErr.Result.ChallengeToken, "totp", code)
	require.ErrorIs(t, err, auth.ErrInvalidMFACode)

	// 4. Verify using next time-step TOTP code succeeds and consumes challenge
	nextCode, err := generateTOTPCode(setupOut.Secret, (time.Now().Unix()/30)+1)
	require.NoError(t, err)
	tokens, isPortal, err := mfaSvc.VerifyLoginChallengeWithScope(ctx, mfaErr.Result.ChallengeToken, "totp", nextCode)
	require.NoError(t, err)
	require.False(t, isPortal)
	require.NotEmpty(t, tokens.AccessToken)

	// Challenge replay must fail
	_, _, err = mfaSvc.VerifyLoginChallengeWithScope(ctx, mfaErr.Result.ChallengeToken, "totp", nextCode)
	require.ErrorIs(t, err, auth.ErrMFAChallengeExpired)

	// 5. Fallback Email code & Single-use Recovery code work cleanly
	_, err = authSvc.Login(ctx, &auth.LoginRequest{Email: email, Password: "StrongPass!1"})
	require.ErrorAs(t, err, &mfaErr)
	require.NoError(t, mfaSvc.SendChallengeEmailCode(ctx, mfaErr.Result.ChallengeToken))
	require.NotEmpty(t, bus.events)

	rc := confirmed.RecoveryCodes[0]
	tokens2, _, err := mfaSvc.VerifyLoginChallengeWithScope(ctx, mfaErr.Result.ChallengeToken, "recovery", rc)
	require.NoError(t, err)
	require.NotEmpty(t, tokens2.AccessToken)

	// Reusing the same recovery code must fail
	_, err = authSvc.Login(ctx, &auth.LoginRequest{Email: email, Password: "StrongPass!1"})
	require.ErrorAs(t, err, &mfaErr)
	_, _, err = mfaSvc.VerifyLoginChallengeWithScope(ctx, mfaErr.Result.ChallengeToken, "recovery", rc)
	require.ErrorIs(t, err, auth.ErrInvalidMFACode)

	// 6. Step-up check required to Disable2FA
	err = mfaSvc.Disable2FA(ctx, acc.ID, "", "")
	require.ErrorIs(t, err, auth.ErrStepUpRequired)
	require.NoError(t, mfaSvc.Disable2FA(ctx, acc.ID, "StrongPass!1", ""))
	st, err := mfaSvc.GetMFAStatus(ctx, acc.ID)
	require.NoError(t, err)
	require.False(t, st.Enabled)

	_ = domainevents.MFACodeRequestedEvent{}
}

func TestMFA_CompanyRequire2FAPolicyEnforcesLoginSetupAndSwitchContext(t *testing.T) {
	ctx := context.Background()
	authSvc, mfaSvc, polSvc, credRepo, accRepo, provider, _, _, _ := buildMFATestHarness(t, true)

	email := "membro@example.com"
	userAcc := &account.Account{
		ID:   "acc-user",
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID: "acc-user", Email: email, FullName: "Membro", Role: "user", IsActive: true,
		},
	}
	compA := &account.Account{
		ID: "comp-a", Type: account.AccountTypeCompany,
		Company: &company.Company{
			ID: "comp-a", Name: "Imob Livre", IsActive: true, OwnerID: "owner-1",
			Members: []company.CompanyMember{{AccountID: userAcc.ID, Profile: "member", FunctionalRole: "corretor"}},
		},
	}
	compB := &account.Account{
		ID: "comp-b", Type: account.AccountTypeCompany,
		Company: &company.Company{
			ID: "comp-b", Name: "Imob Segura", IsActive: true, OwnerID: "owner-1",
			Members: []company.CompanyMember{{AccountID: userAcc.ID, Profile: "member", FunctionalRole: "gestor"}},
		},
	}
	accRepo.byID[userAcc.ID] = userAcc
	accRepo.byID[compA.ID] = compA
	accRepo.byID[compB.ID] = compB
	accRepo.byEmail[email] = userAcc
	accRepo.companies = []*account.Account{compA, compB}
	provider.users[email] = "StrongPass!1"
	provider.verified[email] = true
	require.NoError(t, credRepo.CreateService(ctx, &auth.Credential{ID: userAcc.ID, AccountID: userAcc.ID, Email: email, IsVerified: true}))

	// Company B requires 2FA while Company A does not -> user can log into personal/Company A, blocked at SwitchContext(compB)
	_, err := polSvc.Update(ctx, compB.ID, UpdateSecurityPolicyInput{Require2FA: true, UpdatedBy: "owner-1"})
	require.NoError(t, err)

	_, err = authSvc.Login(ctx, &auth.LoginRequest{Email: email, Password: "StrongPass!1"})
	require.NoError(t, err)

	_, err = authSvc.SwitchContext(ctx, userAcc.ID, compB.ID, "rt-login")
	require.ErrorIs(t, err, auth.ErrCompanyRequires2FA)

	// Now make Company A ALSO require 2FA -> Login itself requires mandatory 2FA setup before returning tokens
	_, err = polSvc.Update(ctx, compA.ID, UpdateSecurityPolicyInput{Require2FA: true, UpdatedBy: "owner-1"})
	require.NoError(t, err)

	_, err = authSvc.Login(ctx, &auth.LoginRequest{Email: email, Password: "StrongPass!1"})
	var setupErr *MFAChallengeError
	require.ErrorAs(t, err, &setupErr)
	require.Equal(t, "mfa_setup_required", setupErr.Result.Status)
	require.NotEmpty(t, setupErr.Result.SetupToken)

	// Setup via SetupToken completes 2FA and returns final tokens
	totpInit, err := mfaSvc.InitTOTPSetup(ctx, "", "", setupErr.Result.SetupToken)
	require.NoError(t, err)
	code, _ := generateTOTPCode(totpInit.Secret, time.Now().Unix()/30)
	setupRes, err := mfaSvc.ConfirmTOTPSetup(ctx, "", "", setupErr.Result.SetupToken, code, "Browser")
	require.NoError(t, err)
	require.NotNil(t, setupRes.Tokens)
	require.Len(t, setupRes.RecoveryCodes, 8)

	// Disable2FA must be blocked while enforcing company requires 2FA
	err = mfaSvc.Disable2FA(ctx, userAcc.ID, "StrongPass!1", "")
	require.ErrorIs(t, err, auth.ErrCompanyRequires2FA)

	// SwitchContext into Company B now succeeds
	_, err = authSvc.SwitchContext(ctx, userAcc.ID, compB.ID, "rt-login")
	require.NoError(t, err)
}

func TestPortalActivation_OTPWithTOTPAndAntiEnumeration(t *testing.T) {
	ctx := context.Background()
	authSvc, mfaSvc, _, credRepo, accRepo, provider, _, bus, _ := buildMFATestHarness(t, true)

	clientEmail := "inquilino@example.com"
	clientID, err := authSvc.EnsureClientAccount(ctx, clientEmail, "Inquilino Teste", "11999990000")
	require.NoError(t, err)
	// Simulate pre-registered account lookup by email/id
	accRepo.byEmail[clientEmail] = accRepo.byID[clientID]

	// Password login on unactivated client returns generic invalid credentials (NO enumeration leak)
	_, err = authSvc.PortalLogin(ctx, &auth.LoginRequest{Email: clientEmail, Password: "AnyPassword1!"})
	require.Error(t, err)
	require.Equal(t, "invalid credentials", err.Error())

	// Unknown email RequestPortalActivation returns nil without sending email (anti-enumeration)
	require.NoError(t, authSvc.RequestPortalActivation(ctx, "desconhecido@example.com"))
	require.Empty(t, bus.events)

	// Eligible client RequestPortalActivation sends 6-digit code
	require.NoError(t, authSvc.RequestPortalActivation(ctx, clientEmail))
	require.Len(t, bus.events, 1)
	actEvt, ok := bus.events[0].(domainevents.PortalActivationRequestedEvent)
	require.True(t, ok)
	require.Len(t, actEvt.Code, 6)

	// Weak password rejected
	_, err = authSvc.ConfirmPortalActivation(ctx, clientEmail, actEvt.Code, "123")
	require.Error(t, err)

	// Confirm activation with strong password activates Cognito + cred + returns portal tokens
	tokens, err := authSvc.ConfirmPortalActivation(ctx, clientEmail, actEvt.Code, "PortalForte!1")
	require.NoError(t, err)
	require.NotEmpty(t, tokens.AccessToken)
	cred, _ := credRepo.GetByAccountIDService(ctx, clientID)
	require.True(t, cred.HasPassword())
	require.True(t, cred.IsVerified)

	// Enable TOTP for portal client -> subsequent Email OTP login MUST require TOTP 2nd factor
	totpInit, err := mfaSvc.InitTOTPSetup(ctx, clientID, tokens.AccessToken, "")
	require.NoError(t, err)
	totpCode, _ := generateTOTPCode(totpInit.Secret, time.Now().Unix()/30)
	_, err = mfaSvc.ConfirmTOTPSetup(ctx, clientID, tokens.AccessToken, "", totpCode, "PortalApp")
	require.NoError(t, err)

	// Issue portal OTP code and verify
	otpCode, err := issueStoredCode(ctx, authSvc.redis, portalOTPRedisPrefix, clientEmail, portalOTPCodeTTL)
	require.NoError(t, err)
	_, err = authSvc.VerifyOTP(ctx, clientEmail, otpCode)
	var otpMFA *MFAChallengeError
	require.ErrorAs(t, err, &otpMFA)
	require.Equal(t, "mfa_required", otpMFA.Result.Status)
	require.Equal(t, []string{"totp", "recovery"}, otpMFA.Result.AvailableMethods)

	// Wrong passwordless OTP replay fails, valid next TOTP completes portal login
	nextTotp, _ := generateTOTPCode(totpInit.Secret, (time.Now().Unix()/30)+1)
	finalPortalTokens, isPortal, err := mfaSvc.VerifyLoginChallengeWithScope(ctx, otpMFA.Result.ChallengeToken, "totp", nextTotp)
	require.NoError(t, err)
	require.True(t, isPortal)
	require.NotEmpty(t, finalPortalTokens.AccessToken)
	_ = provider
}

func TestInviteSignupVerificationAndLoginFailClosed(t *testing.T) {
	ctx := context.Background()
	authSvc, _, polSvc, credRepo, accRepo, provider, _, bus, _ := buildMFATestHarness(t, true)

	comp := &account.Account{
		ID: "comp-inv", Type: account.AccountTypeCompany,
		Company: &company.Company{
			ID: "comp-inv", Name: "Imob Convite", IsActive: true, OwnerID: "owner-1",
			Members: []company.CompanyMember{{AccountID: "owner-1", Profile: "owner", FunctionalRole: "admin"}},
		},
	}
	accRepo.byID[comp.ID] = comp
	_, err := polSvc.Update(ctx, comp.ID, UpdateSecurityPolicyInput{Require2FA: true, UpdatedBy: "owner-1"})
	require.NoError(t, err)

	invRepo := &fakeInvitationRepo{
		byToken: map[string]*invitation.Invitation{
			"tok-invite-1": {
				ID: "inv-1", CompanyID: comp.ID, Email: "novo@example.com", Role: "corretor",
				Status: "pending", Token: "tok-invite-1", ExpiresAt: time.Now().Add(time.Hour),
			},
		},
	}
	invSvcRepo := &fakeInvitationServiceRepo{fakeInvitationRepo: invRepo}
	invSvc := NewInvitationService(accRepo, credRepo, invRepo, authSvc, nil, bus, authSvc.config, nil, accRepo, credRepo, invSvcRepo)

	// Send verification code to invite email
	require.NoError(t, invSvc.SendInvitationVerificationCode(ctx, "tok-invite-1"))
	evEvt, ok := bus.events[0].(domainevents.EmailVerificationRequestedEvent)
	require.True(t, ok)

	// Missing/wrong verification code must reject
	_, err = invSvc.AcceptPublicInvitation(ctx, "tok-invite-1", &auth.RegisterRequest{
		FirstName: "Novo", LastName: "Corretor", Password: "StrongPass!1", VerificationCode: "000000",
	})
	require.ErrorIs(t, err, auth.ErrInvalidVerificationCode)

	// Valid verification code activates user and stops on company's mandatory 2FA setup!
	_, err = invSvc.AcceptPublicInvitation(ctx, "tok-invite-1", &auth.RegisterRequest{
		FirstName: "Novo", LastName: "Corretor", Password: "StrongPass!1", VerificationCode: evEvt.Code,
	})
	var setupErr *MFAChallengeError
	require.ErrorAs(t, err, &setupErr)
	require.Equal(t, "mfa_setup_required", setupErr.Result.Status)
	require.Equal(t, comp.ID, setupErr.Result.CompanyID)

	// Login fails closed when Cognito IsEmailVerified errors
	provider.isVerifiedErr = errors.New("cognito throttle")
	_, err = authSvc.Login(ctx, &auth.LoginRequest{Email: "novo@example.com", Password: "StrongPass!1"})
	require.ErrorIs(t, err, ErrAuthUpstreamUnavailable)
	provider.isVerifiedErr = nil

	// Login lockout after 10 wrong password attempts
	for i := 0; i < 10; i++ {
		_, err = authSvc.Login(ctx, &auth.LoginRequest{Email: "novo@example.com", Password: "WrongPassword!"})
		require.Error(t, err)
	}
	_, err = authSvc.Login(ctx, &auth.LoginRequest{Email: "novo@example.com", Password: "StrongPass!1"})
	require.ErrorIs(t, err, auth.ErrTooManyAttempts)
}

func TestPortalInviteOTPClient_SetupEmailAndTOTPAndSetInitialPassword(t *testing.T) {
	ctx := context.Background()
	authSvc, mfaSvc, _, credRepo, accRepo, _, _, bus, _ := buildMFATestHarness(t, true)
	pwdSvc := NewPasswordService(credRepo, authSvc, bus, authSvc.config)

	clientEmail := "convidado-otp@example.com"
	clientID, err := authSvc.EnsureClientAccount(ctx, "  "+strings.ToUpper(clientEmail)+" ", "Cliente Convidado", "11999991111")
	require.NoError(t, err)
	accRepo.byEmail[clientEmail] = accRepo.byID[clientID]

	// 1. Cliente recebe OTP e entra com código (sem senha configurada ainda).
	require.NoError(t, authSvc.RequestOTP(ctx, clientEmail, "email"))
	var otpEv domainevents.OTPRequestedEvent
	for _, ev := range bus.events {
		if v, ok := ev.(domainevents.OTPRequestedEvent); ok {
			otpEv = v
		}
	}
	require.Len(t, otpEv.Code, 6)

	otpTokens, err := authSvc.VerifyOTP(ctx, clientEmail, otpEv.Code)
	require.NoError(t, err)
	require.NotEmpty(t, otpTokens.AccessToken)

	// Flags refletem conta sem senha e 2FA ainda desativado.
	hasPwd, mfaOn, mfaMethod := authSvc.GetAccountSecurityFlags(ctx, clientID)
	require.False(t, hasPwd)
	require.False(t, mfaOn)
	require.Empty(t, mfaMethod)

	status, err := mfaSvc.GetMFAStatus(ctx, clientID)
	require.NoError(t, err)
	require.False(t, status.Enabled)
	require.False(t, status.HasPassword)
	require.True(t, status.EmailVerified)

	// 2. Cliente logado via OTP consegue ativar 2FA por e-mail.
	require.NoError(t, mfaSvc.RequestEmail2FAEnable(ctx, clientID, otpTokens.AccessToken, ""))
	var enableEv domainevents.MFACodeRequestedEvent
	for _, ev := range bus.events {
		if v, ok := ev.(domainevents.MFACodeRequestedEvent); ok {
			enableEv = v
		}
	}
	require.Len(t, enableEv.Code, 6)

	emailConfirm, err := mfaSvc.ConfirmEmail2FAEnable(ctx, clientID, otpTokens.AccessToken, "", enableEv.Code)
	require.NoError(t, err)
	require.True(t, emailConfirm.Enabled)
	require.Equal(t, "email", emailConfirm.Method)
	require.Len(t, emailConfirm.RecoveryCodes, 8)

	// Quando 2FA é por e-mail, entrar via canal distinto (WhatsApp/SMS) exige 2º fator por e-mail.
	cred, _ := credRepo.GetByAccountIDService(ctx, clientID)
	acc, _ := accRepo.GetByIDService(ctx, clientID)
	err = mfaSvc.EvaluatePortalOTPLogin(ctx, acc, cred, "whatsapp")
	var whatsappMFA *MFAChallengeError
	require.ErrorAs(t, err, &whatsappMFA)
	require.Equal(t, "mfa_required", whatsappMFA.Result.Status)
	require.Equal(t, "email", whatsappMFA.Result.PreferredMethod)
	require.Contains(t, whatsappMFA.Result.AvailableMethods, "recovery")

	// 3. Cliente OTP-only consegue definir senha inicial com código de segurança por e-mail.
	busCountBefore := len(bus.events)
	require.NoError(t, mfaSvc.RequestStepUpSecurityCode(ctx, clientID))
	var stepUpCode string
	for _, ev := range bus.events[busCountBefore:] {
		if v, ok := ev.(domainevents.MFACodeRequestedEvent); ok {
			stepUpCode = v.Code
		}
	}
	require.Len(t, stepUpCode, 6)

	require.Error(t, pwdSvc.SetInitialPassword(ctx, clientID, "000000", "PortalForte!1"))
	require.NoError(t, pwdSvc.SetInitialPassword(ctx, clientID, stepUpCode, "PortalForte!1"))

	hasPwdAfter, _, _ := authSvc.GetAccountSecurityFlags(ctx, clientID)
	require.True(t, hasPwdAfter)

	// Conta que já possui senha não pode usar SetInitialPassword sem senha atual.
	require.Error(t, pwdSvc.SetInitialPassword(ctx, clientID, stepUpCode, "OutraForte!2"))

	// 4. Cliente também consegue trocar para aplicativo autenticador (TOTP) mediante step-up prévio.
	_, err = mfaSvc.InitTOTPSetup(ctx, clientID, otpTokens.AccessToken, "")
	require.ErrorIs(t, err, auth.ErrStepUpRequired)
	require.NoError(t, mfaSvc.Authorize2FAReconfigure(ctx, clientID, "PortalForte!1", ""))
	totpInit, err := mfaSvc.InitTOTPSetup(ctx, clientID, otpTokens.AccessToken, "")
	require.NoError(t, err)
	code, err := generateTOTPCode(totpInit.Secret, time.Now().Unix()/30)
	require.NoError(t, err)

	totpConfirm, err := mfaSvc.ConfirmTOTPSetup(ctx, clientID, otpTokens.AccessToken, "", code, "PortalMobile")
	require.NoError(t, err)
	require.True(t, totpConfirm.Enabled)
	require.Equal(t, "totp", totpConfirm.Method)

	// Próximo login via OTP exige 2º fator TOTP e bloqueia reuso do código usado na ativação.
	otpCode2, err := issueStoredCode(ctx, authSvc.redis, portalOTPRedisPrefix, clientEmail, portalOTPCodeTTL)
	require.NoError(t, err)
	_, err = authSvc.VerifyOTP(ctx, clientEmail, otpCode2)
	var otpTOTP *MFAChallengeError
	require.ErrorAs(t, err, &otpTOTP)
	require.Equal(t, "totp", otpTOTP.Result.PreferredMethod)
	require.Equal(t, []string{"totp", "recovery"}, otpTOTP.Result.AvailableMethods)

	_, _, err = mfaSvc.VerifyLoginChallengeWithScope(ctx, otpTOTP.Result.ChallengeToken, "totp", code)
	require.ErrorIs(t, err, auth.ErrInvalidMFACode)

	nextCode, err := generateTOTPCode(totpInit.Secret, (time.Now().Unix()/30)+1)
	require.NoError(t, err)
	finalTokens, isPortal, err := mfaSvc.VerifyLoginChallengeWithScope(ctx, otpTOTP.Result.ChallengeToken, "totp", nextCode)
	require.NoError(t, err)
	require.True(t, isPortal)
	require.NotEmpty(t, finalTokens.AccessToken)
}

func TestLegacyPostgresPasswordlessCredential_ResolvedAndAllowedToSetInitialPassword(t *testing.T) {
	ctx := context.Background()
	authSvc, mfaSvc, _, credRepo, accRepo, provider, _, bus, _ := buildMFATestHarness(t, true)
	authSvc.config.PasswordResetSigningKey = "test-reset-signing-key-32bytes!!"
	authSvc.config.FrontendURL = "https://app.suitee.com.br"
	pwdSvc := NewPasswordService(credRepo, authSvc, bus, authSvc.config)

	// 1. Cliente convidado legado cujo PasswordHash foi perdido no Postgres JSON ("")
	//    e PasswordConfigured ficou nil, já tendo usuário Cognito com sub != account_id.
	legacyEmail := "legado-otp@example.com"
	legacyID := "acc-postgres-legacy-client"
	acc := &account.Account{
		ID:   legacyID,
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID:       legacyID,
			Email:    legacyEmail,
			Role:     "user",
			IsActive: true,
		},
	}
	require.NoError(t, accRepo.CreateService(ctx, acc))
	accRepo.byEmail[legacyEmail] = acc
	require.NoError(t, credRepo.CreateService(ctx, &auth.Credential{
		ID:                 legacyID,
		AccountID:          legacyID,
		Email:              legacyEmail,
		PasswordHash:       "", // simulando json:"-" do Postgres
		PasswordConfigured: nil,
		IsVerified:         true,
		Role:               "user",
	}))
	provider.users[legacyEmail] = "random-otp-bridge-temp"
	provider.userSub[legacyEmail] = "cognito-different-sub-999"

	hasPwd, _, _ := authSvc.GetAccountSecurityFlags(ctx, legacyID)
	require.False(t, hasPwd)
	status, err := mfaSvc.GetMFAStatus(ctx, legacyID)
	require.NoError(t, err)
	require.False(t, status.HasPassword)

	// SetInitialPassword deve aceitar código de segurança sem exigir senha atual.
	busStart := len(bus.events)
	require.NoError(t, mfaSvc.RequestStepUpSecurityCode(ctx, legacyID))
	var secCode string
	for _, ev := range bus.events[busStart:] {
		if v, ok := ev.(domainevents.MFACodeRequestedEvent); ok {
			secCode = v.Code
		}
	}
	require.Len(t, secCode, 6)
	require.NoError(t, pwdSvc.SetInitialPassword(ctx, legacyID, secCode, "NovaSenhaForte!1"))

	hasPwdAfter, _, _ := authSvc.GetAccountSecurityFlags(ctx, legacyID)
	require.True(t, hasPwdAfter)
	require.Error(t, pwdSvc.SetInitialPassword(ctx, legacyID, secCode, "OutraForte!2"))

	// 2. Conta legada de membro corporativo (com empresa) NÃO deve ser tratada como sem senha.
	panelID := "acc-panel-owner-legacy"
	panelEmail := "owner-legacy@example.com"
	panelAcc := &account.Account{
		ID:   panelID,
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID:       panelID,
			Email:    panelEmail,
			Role:     "admin",
			IsActive: true,
		},
	}
	require.NoError(t, accRepo.CreateService(ctx, panelAcc))
	accRepo.byEmail[panelEmail] = panelAcc
	accRepo.companies = append(accRepo.companies, &account.Account{
		ID:   "comp-1",
		Type: account.AccountTypeCompany,
		Company: &company.Company{
			ID:       "comp-1",
			Name:     "Imob",
			IsActive: true,
			Members:  []company.CompanyMember{{AccountID: panelID, FunctionalRole: "admin"}},
		},
	})
	require.NoError(t, credRepo.CreateService(ctx, &auth.Credential{
		ID:                 panelID,
		AccountID:          panelID,
		Email:              panelEmail,
		PasswordHash:       "",
		PasswordConfigured: nil,
		IsVerified:         true,
		Role:               "admin",
	}))
	provider.users[panelEmail] = "PanelPass!1"
	provider.userSub[panelEmail] = panelID

	panelHasPwd, _, _ := authSvc.GetAccountSecurityFlags(ctx, panelID)
	require.True(t, panelHasPwd)
	require.Error(t, pwdSvc.SetInitialPassword(ctx, panelID, "123456", "OutraForte!2"))

	// 3. Recovery link ("Esqueci minha senha") funciona mesmo para cliente convidado sem usuário Cognito prévio.
	unprovEmail := "convidado-sem-cognito@example.com"
	unprovID := "acc-unprov-1"
	unprovAcc := &account.Account{
		ID:   unprovID,
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID:       unprovID,
			Email:    unprovEmail,
			Role:     "user",
			IsActive: true,
		},
	}
	require.NoError(t, accRepo.CreateService(ctx, unprovAcc))
	accRepo.byEmail[unprovEmail] = unprovAcc
	f := false
	require.NoError(t, credRepo.CreateService(ctx, &auth.Credential{
		ID:                 unprovID,
		AccountID:          unprovID,
		Email:              unprovEmail,
		PasswordHash:       "passwordless",
		PasswordConfigured: &f,
		Role:               "user",
	}))

	evBefore := len(bus.events)
	require.NoError(t, pwdSvc.ForgotPassword(ctx, &auth.ForgotPasswordRequest{Email: unprovEmail}))
	var resetURL string
	for _, ev := range bus.events[evBefore:] {
		if v, ok := ev.(domainevents.PasswordResetRequestedEvent); ok {
			resetURL = v.ResetURL
		}
	}
	require.Contains(t, resetURL, "token_hash=")
	frag := strings.SplitN(resetURL, "#", 2)[1]
	parts := map[string]string{}
	for _, pair := range strings.Split(frag, "&") {
		kv := strings.SplitN(pair, "=", 2)
		if len(kv) == 2 {
			parts[kv[0]] = kv[1]
		}
	}
	expUnix := int64(0)
	_, _ = fmt.Sscanf(parts["exp"], "%d", &expUnix)
	sigDec := strings.ReplaceAll(strings.ReplaceAll(parts["sig"], "%2D", "-"), "%5F", "_")
	// token_hash e sig só usam chars URL-safe aqui
	require.NoError(t, pwdSvc.ResetPasswordWithRecoveryTokenHash(ctx, parts["token_hash"], expUnix, sigDec, "DefinidaPorLink!1"))

	unprovHasPwd, _, _ := authSvc.GetAccountSecurityFlags(ctx, unprovID)
	require.True(t, unprovHasPwd)
}

func TestMFA_Hardening_MethodAllowlist_SetupCap_AndStepUpLimits(t *testing.T) {
	ctx := context.Background()
	authSvc, mfaSvc, _, credRepo, accRepo, _, store, bus, _ := buildMFATestHarness(t, true)

	// 1. Desafio com AvailableMethods restrito a ["totp"] recusa envio/validação por email ou recovery.
	totpOnlyID := "acc-totp-only"
	totpOnlyEmail := "totp-only@example.com"
	require.NoError(t, accRepo.CreateService(ctx, &account.Account{
		ID:   totpOnlyID,
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID:       totpOnlyID,
			Email:    totpOnlyEmail,
			Role:     "admin",
			IsActive: true,
		},
	}))
	encKey, err := mfaSvc.totpEncryptionKey()
	require.NoError(t, err)
	encSecret, err := encryptSecretAESGCM("JBSWY3DPEHPK3PXP", encKey)
	require.NoError(t, err)
	require.NoError(t, credRepo.CreateService(ctx, &auth.Credential{
		ID:                 totpOnlyID,
		AccountID:          totpOnlyID,
		Email:              totpOnlyEmail,
		IsVerified:         true,
		TwoFactorEnabled:   true,
		TwoFactorMethod:    "totp",
		LocalTOTPSecretEnc: encSecret,
		Role:               "admin",
	}))
	require.NoError(t, mfaSvc.saveChallenge(ctx, "ch-totp-only", mfaChallengeRecord{
		Action:           "verify",
		AccountID:        totpOnlyID,
		Email:            totpOnlyEmail,
		AuthMethod:       "portal_otp",
		IsPortal:         true,
		AvailableMethods: []string{"totp"},
		CreatedAt:        time.Now(),
	}))
	require.ErrorIs(t, mfaSvc.SendChallengeEmailCode(ctx, "ch-totp-only"), auth.ErrInvalidMFACode)

	_, _, err = mfaSvc.VerifyLoginChallengeWithScope(ctx, "ch-totp-only", "email", "123456")
	require.ErrorIs(t, err, auth.ErrInvalidMFACode)
	_, _, err = mfaSvc.VerifyLoginChallengeWithScope(ctx, "ch-totp-only", "recovery", "ABCD-EFGH")
	require.ErrorIs(t, err, auth.ErrInvalidMFACode)

	// 2. Step-up consome recovery code em definitivo e bloqueia após maxMFAChallengeAttempts erros.
	rcPlain, rcHashes, err := generateRecoveryCodes(2, totpOnlyID)
	require.NoError(t, err)
	credSaved, err := credRepo.GetByAccountIDService(ctx, totpOnlyID)
	require.NoError(t, err)
	credSaved.RecoveryCodeHashes = rcHashes
	require.NoError(t, credRepo.UpdateCredentialService(ctx, credSaved))

	_, credAfterRC, err := mfaSvc.verifyStepUp(ctx, totpOnlyID, "", rcPlain[0], true)
	require.NoError(t, err)
	require.Len(t, credAfterRC.RecoveryCodeHashes, 1)
	// Mesmo código de recuperação não pode passar novamente.
	_, _, err = mfaSvc.verifyStepUp(ctx, totpOnlyID, "", rcPlain[0], true)
	require.ErrorIs(t, err, auth.ErrInvalidMFACode)

	for i := 0; i < maxMFAChallengeAttempts-1; i++ {
		_, _, err = mfaSvc.verifyStepUp(ctx, totpOnlyID, "", "000000", false)
		if errors.Is(err, auth.ErrTooManyAttempts) {
			break
		}
	}
	_, _, err = mfaSvc.verifyStepUp(ctx, totpOnlyID, "", "000000", false)
	require.ErrorIs(t, err, auth.ErrTooManyAttempts)

	// 3. Reconfigurar TOTP sem step-up é bloqueado; em conta sem 2FA, ConfirmTOTPSetup invalida pending secret após 5 tentativas erradas.
	_, err = mfaSvc.InitTOTPSetup(ctx, totpOnlyID, "", "")
	require.ErrorIs(t, err, auth.ErrStepUpRequired)
	setupCapID := "acc-setup-cap"
	require.NoError(t, accRepo.CreateService(ctx, &account.Account{
		ID:   setupCapID,
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID:       setupCapID,
			Email:    "setup-cap@example.com",
			Role:     "admin",
			IsActive: true,
		},
	}))
	setupOut, err := mfaSvc.InitTOTPSetup(ctx, setupCapID, "", "")
	require.NoError(t, err)
	require.NotEmpty(t, setupOut.Secret)
	for i := 0; i < maxMFAChallengeAttempts-1; i++ {
		_, err = mfaSvc.ConfirmTOTPSetup(ctx, setupCapID, "", "", "000000", "Device")
		require.ErrorIs(t, err, auth.ErrInvalidMFACode)
	}
	_, err = mfaSvc.ConfirmTOTPSetup(ctx, setupCapID, "", "", "000000", "Device")
	require.ErrorIs(t, err, auth.ErrTooManyAttempts)
	rawPending, err := store.Get(ctx, mfaTOTPPendingPrefix+setupCapID)
	require.True(t, err != nil || strings.TrimSpace(rawPending) == "")
	validCode, cerr := generateTOTPCode(setupOut.Secret, time.Now().Unix()/30)
	require.NoError(t, cerr)
	_, err = mfaSvc.ConfirmTOTPSetup(ctx, setupCapID, "", "", validCode, "Device")
	require.ErrorIs(t, err, auth.ErrMFAChallengeExpired)

	_ = authSvc
	_ = bus
}
