package service

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	domainEvents "github.com/oginoino/toca-auth/internal/domain/events"
	"github.com/oginoino/toca-auth/internal/domain/user"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type cognitoFakeClient struct {
	fakeSupabase
	verifiedEmails      map[string]bool
	recoveryTokenIssued string
	resetCalls          []string
	otpSessionCalls     []string
	deletedUsers        []string
	signUpErrQueue      []error
	perEmailSub         bool
}

func (c *cognitoFakeClient) subForEmail(email string) string {
	if c.perEmailSub {
		return "sub-" + strings.ToLower(strings.TrimSpace(email))
	}
	return c.sessionUserID
}

func (c *cognitoFakeClient) SignUp(_ context.Context, email, _ string) (*supabaseauth.Session, error) {
	if len(c.signUpErrQueue) > 0 {
		err := c.signUpErrQueue[0]
		c.signUpErrQueue = c.signUpErrQueue[1:]
		if err != nil {
			return nil, err
		}
	}
	return &supabaseauth.Session{
		AccessToken:  "signup-access",
		RefreshToken: "signup-refresh",
		UserID:       c.subForEmail(email),
		Email:        strings.ToLower(strings.TrimSpace(email)),
	}, nil
}

func (c *cognitoFakeClient) DeleteUser(_ context.Context, userID string) error {
	key := strings.ToLower(strings.TrimSpace(userID))
	c.deletedUsers = append(c.deletedUsers, key)
	if c.verifiedEmails != nil {
		delete(c.verifiedEmails, key)
	}
	return nil
}

func (c *cognitoFakeClient) SignInWithPassword(_ context.Context, email, _ string) (*supabaseauth.Session, error) {
	return &supabaseauth.Session{
		AccessToken:  "signin-access",
		RefreshToken: "signin-refresh",
		UserID:       c.subForEmail(email),
		Email:        strings.ToLower(strings.TrimSpace(email)),
	}, nil
}

func (c *cognitoFakeClient) IsEmailVerified(_ context.Context, id string) (bool, error) {
	if c.verifiedEmails == nil {
		return false, nil
	}
	return c.verifiedEmails[strings.ToLower(strings.TrimSpace(id))], nil
}

func (c *cognitoFakeClient) MarkEmailVerified(_ context.Context, id string) error {
	if c.verifiedEmails == nil {
		c.verifiedEmails = map[string]bool{}
	}
	c.verifiedEmails[strings.ToLower(strings.TrimSpace(id))] = true
	if c.sessionUserID != "" {
		c.verifiedEmails[c.sessionUserID] = true
	}
	return nil
}

func (c *cognitoFakeClient) ResetPasswordByRecoveryToken(_ context.Context, tokenHash, newPassword string) (string, string, error) {
	if tokenHash != c.recoveryTokenIssued || tokenHash == "" {
		return "", "", errors.New("invalid recovery token")
	}
	c.resetCalls = append(c.resetCalls, newPassword)
	c.recoveryTokenIssued = ""
	return "cognito-sub-1", "ana@example.com", nil
}

func (c *cognitoFakeClient) IssueSessionForVerifiedOTP(_ context.Context, email string) (*supabaseauth.Session, error) {
	c.otpSessionCalls = append(c.otpSessionCalls, email)
	return &supabaseauth.Session{
		AccessToken:  "otp-access-1",
		RefreshToken: "otp-refresh-1",
		UserID:       "acc-portal-1",
		Email:        email,
	}, nil
}

func TestCognitoRegistration_RequiresEmailCodeBeforeSession(t *testing.T) {
	ctx := context.Background()
	store := newFakeOTPStore()
	bus := &fakeEventBus{}
	credRepo := &fakeCredentialRepo{}
	accRepo := &fakeAccountRepo{byID: map[string]*account.Account{}}
	cog := &cognitoFakeClient{
		fakeSupabase: fakeSupabase{sessionUserID: "cognito-sub-1"},
		verifiedEmails: map[string]bool{
			"cognito-sub-1":   false,
			"ana@example.com": false,
		},
	}

	cfg := &app.Config{
		FrontendURL:              "https://app.suitee.com.br",
		RequireEmailVerification: true,
	}
	authSvc := NewAuthService(accRepo, credRepo, nil, nil, nil, nil, bus, cfg, store, cog, accRepo, credRepo)
	regSvc := NewRegistrationService(accRepo, cog, bus, cfg).
		WithCredentialRepo(credRepo).
		WithRedis(store).
		WithAuthService(authSvc)

	req := &auth.RegisterRequest{
		Email:           "Ana@Example.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Ana",
		LastName:        "Silva",
	}

	outcome, err := regSvc.RegisterFlow(ctx, req)
	require.NoError(t, err)
	require.True(t, outcome.RequiresVerification)
	assert.Nil(t, outcome.Tokens)
	assert.Equal(t, "ana@example.com", outcome.Email)

	// Deve ter publicado auth.email_verification.requested (não UserRegistered ainda).
	var verifyEv domainEvents.EmailVerificationRequestedEvent
	bus.mu.Lock()
	for _, ev := range bus.events {
		if v, ok := ev.(domainEvents.EmailVerificationRequestedEvent); ok {
			verifyEv = v
		}
	}
	bus.mu.Unlock()
	require.Len(t, verifyEv.Code, 6)

	// Login antes de confirmar o código é bloqueado com ErrEmailNotVerified.
	_, err = authSvc.Login(ctx, &auth.LoginRequest{Email: "ana@example.com", Password: "ForteSenha1!"})
	require.ErrorIs(t, err, ErrEmailNotVerified)

	// Código errado falha sem verificar.
	_, err = regSvc.VerifyEmailCode(ctx, &auth.VerifyEmailRequest{Email: "ana@example.com", Code: "000000", Password: "ForteSenha1!"})
	require.Error(t, err)

	// Agora confirma com o código correto e devolve tokens sem sobrescrever o código no Login intermediário.
	tokens, err := regSvc.VerifyEmailCode(ctx, &auth.VerifyEmailRequest{Email: "ana@example.com", Code: verifyEv.Code, Password: "ForteSenha1!"})
	require.NoError(t, err)
	require.NotNil(t, tokens)
	assert.Equal(t, "access-refreshed", tokens.AccessToken)
	assert.True(t, cog.verifiedEmails["ana@example.com"])
}

func TestCognitoPasswordRecoveryAndPortalOTP(t *testing.T) {
	ctx := context.Background()
	store := newFakeOTPStore()
	bus := &fakeEventBus{}
	credRepo := &fakeCredentialRepo{
		byEmail: map[string]*auth.Credential{
			"cliente@example.com": {AccountID: "acc-portal-1", Email: "cliente@example.com", Role: "user"},
		},
	}
	accRepo := &fakeAccountRepo{
		byID: map[string]*account.Account{
			"acc-portal-1": {
				ID:   "acc-portal-1",
				Type: account.AccountTypeIndividual,
				Individual: &user.User{
					ID:       "acc-portal-1",
					Email:    "cliente@example.com",
					IsActive: true,
				},
			},
		},
	}
	cog := &cognitoFakeClient{
		fakeSupabase: fakeSupabase{
			sessionUserID: "acc-portal-1",
		},
		recoveryTokenIssued: "valid-recovery-hash",
	}
	cfg := &app.Config{
		FrontendURL:             "https://app.suitee.com.br",
		PasswordResetSigningKey: "signing-secret-123",
		PasswordResetTTLMinutes: 60,
	}
	authSvc := NewAuthService(accRepo, credRepo, nil, nil, nil, nil, bus, cfg, store, cog, accRepo, credRepo)
	pwdSvc := NewPasswordService(credRepo, authSvc, bus, cfg)

	// 1. Recuperação de senha direta via Cognito resetter.
	err := pwdSvc.ResetPasswordWithRecoveryTokenHash(
		ctx,
		"valid-recovery-hash",
		9999999999,
		recoverySignature("signing-secret-123", "valid-recovery-hash", 9999999999),
		"NovaSenhaForte1!",
	)
	require.NoError(t, err)
	assert.Equal(t, []string{"NovaSenhaForte1!"}, cog.resetCalls)

	// 2. OTP Portal via Redis + Resend + CUSTOM_AUTH bridge.
	require.NoError(t, authSvc.RequestOTP(ctx, "Cliente@Example.com", "email"))
	var otpEv domainEvents.OTPRequestedEvent
	bus.mu.Lock()
	for _, ev := range bus.events {
		if v, ok := ev.(domainEvents.OTPRequestedEvent); ok {
			otpEv = v
		}
	}
	bus.mu.Unlock()
	require.Len(t, otpEv.Code, 6)

	tokens, err := authSvc.VerifyOTP(ctx, "cliente@example.com", otpEv.Code)
	require.NoError(t, err)
	require.NotNil(t, tokens)
	assert.Equal(t, []string{"cliente@example.com"}, cog.otpSessionCalls)
}

type recoveryCredentialRepo struct {
	*fakeCredentialRepo
}

func (r *recoveryCredentialRepo) VerifyEmail(_ context.Context, email string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if cred, ok := r.byEmail[strings.ToLower(strings.TrimSpace(email))]; ok && cred != nil {
		cred.IsVerified = true
	}
	return nil
}

func (r *recoveryCredentialRepo) VerifyEmailService(ctx context.Context, email string) error {
	return r.VerifyEmail(ctx, email)
}

type recoveryAccountRepo struct {
	*fakeAccountRepo
	companiesByMember map[string][]*account.Account
	deletedIDs        []string
}

func newRecoveryAccountRepo() *recoveryAccountRepo {
	return &recoveryAccountRepo{
		fakeAccountRepo: &fakeAccountRepo{
			byID:        map[string]*account.Account{},
			byEmail:     map[string]*account.Account{},
			byPhoneNorm: map[string]*account.Account{},
		},
		companiesByMember: map[string][]*account.Account{},
	}
}

func (r *recoveryAccountRepo) indexAccountLocked(acc *account.Account) {
	if acc == nil || acc.Type != account.AccountTypeIndividual || acc.Individual == nil {
		return
	}
	if email := strings.ToLower(strings.TrimSpace(acc.Individual.Email)); email != "" {
		r.byEmail[email] = acc
	}
	if phone := normalizePhone(acc.Individual.Phone); phone != "" {
		r.byPhoneNorm[phone] = acc
	}
}

func (r *recoveryAccountRepo) unindexAccountLocked(acc *account.Account) {
	if acc == nil || acc.Type != account.AccountTypeIndividual || acc.Individual == nil {
		return
	}
	if email := strings.ToLower(strings.TrimSpace(acc.Individual.Email)); email != "" {
		if cur := r.byEmail[email]; cur != nil && cur.ID == acc.ID {
			delete(r.byEmail, email)
		}
	}
	if phone := normalizePhone(acc.Individual.Phone); phone != "" {
		if cur := r.byPhoneNorm[phone]; cur != nil && cur.ID == acc.ID {
			delete(r.byPhoneNorm, phone)
		}
	}
}

func (r *recoveryAccountRepo) Create(ctx context.Context, acc *account.Account) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if acc != nil {
		r.byID[acc.ID] = acc
		r.indexAccountLocked(acc)
	}
	return nil
}

func (r *recoveryAccountRepo) CreateService(ctx context.Context, acc *account.Account) error {
	return r.Create(ctx, acc)
}

func (r *recoveryAccountRepo) Update(ctx context.Context, acc *account.Account) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if acc == nil {
		return nil
	}
	if old, ok := r.byID[acc.ID]; ok {
		r.unindexAccountLocked(old)
	}
	r.byID[acc.ID] = acc
	r.indexAccountLocked(acc)
	return nil
}

func (r *recoveryAccountRepo) UpdateService(ctx context.Context, acc *account.Account) error {
	return r.Update(ctx, acc)
}

func (r *recoveryAccountRepo) Delete(ctx context.Context, id string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.deletedIDs = append(r.deletedIDs, id)
	if old, ok := r.byID[id]; ok {
		r.unindexAccountLocked(old)
		delete(r.byID, id)
	}
	return nil
}

func (r *recoveryAccountRepo) DeleteService(ctx context.Context, id string) error {
	return r.Delete(ctx, id)
}

func (r *recoveryAccountRepo) GetCompaniesByMemberID(_ context.Context, memberID string) ([]*account.Account, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.companiesByMember[memberID], nil
}

func (r *recoveryAccountRepo) GetCompaniesByMemberIDService(ctx context.Context, memberID string) ([]*account.Account, error) {
	return r.GetCompaniesByMemberID(ctx, memberID)
}

func lastEmailVerificationCode(bus *fakeEventBus, email string) string {
	target := strings.ToLower(strings.TrimSpace(email))
	bus.mu.Lock()
	defer bus.mu.Unlock()
	var code string
	for _, ev := range bus.events {
		if v, ok := ev.(domainEvents.EmailVerificationRequestedEvent); ok {
			if strings.ToLower(strings.TrimSpace(v.Email)) == target {
				code = v.Code
			}
		}
	}
	return code
}

func TestCognitoRegistration_ResendGraceWindowAndSharedAttemptLockout(t *testing.T) {
	ctx := context.Background()
	store := newFakeOTPStore()
	bus := &fakeEventBus{}
	credRepo := &recoveryCredentialRepo{fakeCredentialRepo: &fakeCredentialRepo{}}
	accRepo := newRecoveryAccountRepo()
	cog := &cognitoFakeClient{
		verifiedEmails: map[string]bool{},
		perEmailSub:    true,
	}
	cfg := &app.Config{
		FrontendURL:              "https://app.suitee.com.br",
		RequireEmailVerification: true,
	}
	authSvc := NewAuthService(accRepo, credRepo, nil, nil, nil, nil, bus, cfg, store, cog, accRepo, credRepo)
	regSvc := NewRegistrationService(accRepo, cog, bus, cfg).
		WithCredentialRepo(credRepo).
		WithRedis(store).
		WithAuthService(authSvc)

	// 1. Código anterior continua válido após reenvio (janela de graça) e é uso único.
	_, err := regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "grace-old@example.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Grace",
		LastName:        "Old",
	})
	require.NoError(t, err)
	code1 := lastEmailVerificationCode(bus, "grace-old@example.com")
	require.Len(t, code1, 6)

	require.NoError(t, regSvc.ResendVerificationCode(ctx, "grace-old@example.com"))
	code2 := lastEmailVerificationCode(bus, "grace-old@example.com")
	require.Len(t, code2, 6)

	tokens, err := regSvc.VerifyEmailCode(ctx, &auth.VerifyEmailRequest{
		Email:    "grace-old@example.com",
		Code:     code1,
		Password: "ForteSenha1!",
	})
	require.NoError(t, err)
	require.NotNil(t, tokens)
	assert.True(t, cog.verifiedEmails["grace-old@example.com"])

	// Reuso do segundo código após consumo falha.
	_, err = regSvc.VerifyEmailCode(ctx, &auth.VerifyEmailRequest{
		Email:    "grace-old@example.com",
		Code:     code2,
		Password: "ForteSenha1!",
	})
	require.Error(t, err)

	// 2. Segundo código também funciona após reenvio e invalida o primeiro.
	_, err = regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "grace-new@example.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Grace",
		LastName:        "New",
	})
	require.NoError(t, err)
	firstCode := lastEmailVerificationCode(bus, "grace-new@example.com")
	require.Len(t, firstCode, 6)

	require.NoError(t, regSvc.ResendVerificationCode(ctx, "grace-new@example.com"))
	latestCode := lastEmailVerificationCode(bus, "grace-new@example.com")
	require.Len(t, latestCode, 6)

	tokens, err = regSvc.VerifyEmailCode(ctx, &auth.VerifyEmailRequest{
		Email:    "grace-new@example.com",
		Code:     latestCode,
		Password: "ForteSenha1!",
	})
	require.NoError(t, err)
	require.NotNil(t, tokens)

	_, err = regSvc.VerifyEmailCode(ctx, &auth.VerifyEmailRequest{
		Email:    "grace-new@example.com",
		Code:     firstCode,
		Password: "ForteSenha1!",
	})
	require.Error(t, err)

	// 3. Limite compartilhado de 5 tentativas inválidas descarta o código mesmo que a 6a tentativa seja válida.
	_, err = regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "lockout@example.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Lock",
		LastName:        "Out",
	})
	require.NoError(t, err)
	validCode := lastEmailVerificationCode(bus, "lockout@example.com")
	require.Len(t, validCode, 6)

	wrongCode := "000000"
	if validCode == wrongCode {
		wrongCode = "999999"
	}
	for i := 0; i < 5; i++ {
		_, err = regSvc.VerifyEmailCode(ctx, &auth.VerifyEmailRequest{
			Email:    "lockout@example.com",
			Code:     wrongCode,
			Password: "ForteSenha1!",
		})
		require.Error(t, err)
	}
	_, err = regSvc.VerifyEmailCode(ctx, &auth.VerifyEmailRequest{
		Email:    "lockout@example.com",
		Code:     validCode,
		Password: "ForteSenha1!",
	})
	require.Error(t, err)
}

func TestCognitoRegistration_RecoversIncompleteUnverifiedEmailAndPhoneTypo(t *testing.T) {
	ctx := context.Background()
	store := newFakeOTPStore()
	bus := &fakeEventBus{}
	credRepo := &recoveryCredentialRepo{fakeCredentialRepo: &fakeCredentialRepo{}}
	accRepo := newRecoveryAccountRepo()
	cog := &cognitoFakeClient{
		verifiedEmails: map[string]bool{},
		perEmailSub:    true,
	}
	cfg := &app.Config{
		FrontendURL:              "https://app.suitee.com.br",
		RequireEmailVerification: true,
	}
	authSvc := NewAuthService(accRepo, credRepo, nil, nil, nil, nil, bus, cfg, store, cog, accRepo, credRepo)
	regSvc := NewRegistrationService(accRepo, cog, bus, cfg).
		WithCredentialRepo(credRepo).
		WithRedis(store).
		WithAuthService(authSvc)

	// 1. Mesmo e-mail não verificado: atualiza senha/dados, reenvia código e conclui validação.
	_, err := regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "joao@example.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Joao",
		LastName:        "Antigo",
		Phone:           "+5511999990001",
	})
	require.NoError(t, err)
	code1 := lastEmailVerificationCode(bus, "joao@example.com")
	require.Len(t, code1, 6)

	outcome, err := regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "joao@example.com",
		Password:        "NovaSenhaForte2!",
		ConfirmPassword: "NovaSenhaForte2!",
		Type:            "individual",
		FirstName:       "Joao",
		LastName:        "Atualizado",
		Phone:           "+5511999990001",
	})
	require.NoError(t, err)
	require.True(t, outcome.RequiresVerification)
	assert.Equal(t, "joao@example.com", outcome.Email)
	require.NotEmpty(t, cog.passwordUpdates)
	assert.Equal(t, "joao@example.com", cog.passwordUpdates[len(cog.passwordUpdates)-1].userID)
	assert.Equal(t, "NovaSenhaForte2!", cog.passwordUpdates[len(cog.passwordUpdates)-1].password)

	acc, err := accRepo.GetByIndividualEmailService(ctx, "joao@example.com")
	require.NoError(t, err)
	require.NotNil(t, acc)
	assert.Equal(t, "Atualizado", acc.Individual.LastName)

	tokens, err := regSvc.VerifyEmailCode(ctx, &auth.VerifyEmailRequest{
		Email:    "joao@example.com",
		Code:     code1,
		Password: "NovaSenhaForte2!",
	})
	require.NoError(t, err)
	require.NotNil(t, tokens)

	// 2. Telefone travado por e-mail com erro de digitação (@gmail.co) é recuperado ao corrigir (@gmail.com).
	_, err = regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "maria@gmail.co",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Maria",
		LastName:        "Silva",
		Phone:           "+5511999990002",
	})
	require.NoError(t, err)

	outcome, err = regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "maria@gmail.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Maria",
		LastName:        "Silva",
		Phone:           "+5511999990002",
	})
	require.NoError(t, err)
	require.True(t, outcome.RequiresVerification)
	assert.Equal(t, "maria@gmail.com", outcome.Email)

	typoAcc, err := accRepo.GetByIndividualEmailService(ctx, "maria@gmail.co")
	require.NoError(t, err)
	assert.Nil(t, typoAcc)
	typoCred, err := credRepo.GetByEmailService(ctx, "maria@gmail.co")
	require.NoError(t, err)
	assert.Nil(t, typoCred)
	assert.Contains(t, cog.deletedUsers, "maria@gmail.co")

	mariaCode := lastEmailVerificationCode(bus, "maria@gmail.com")
	require.Len(t, mariaCode, 6)
	tokens, err = regSvc.VerifyEmailCode(ctx, &auth.VerifyEmailRequest{
		Email:    "maria@gmail.com",
		Code:     mariaCode,
		Password: "ForteSenha1!",
	})
	require.NoError(t, err)
	require.NotNil(t, tokens)

	// 3. Órfão apenas no Cognito (ausente no Postgres) é limpo e recriado na primeira tentativa.
	cog.signUpErrQueue = []error{auth.ErrEmailAlreadyExists}
	outcome, err = regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "cognito-orphan@example.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Orphan",
		LastName:        "User",
		Phone:           "+5511999990003",
	})
	require.NoError(t, err)
	require.True(t, outcome.RequiresVerification)
	assert.Contains(t, cog.deletedUsers, "cognito-orphan@example.com")

	// 4. Rascunho individual não verificado seguido por cadastro de empresa no mesmo e-mail limpa o rascunho.
	_, err = regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "empresa@example.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Dono",
		LastName:        "Imob",
		Phone:           "+5511999990004",
	})
	require.NoError(t, err)

	outcome, err = regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "empresa@example.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "company",
		CompanyName:     "Imob Teste Ltda",
		TaxID:           "11222333000181",
	})
	require.NoError(t, err)
	require.True(t, outcome.RequiresVerification)
	assert.Contains(t, cog.deletedUsers, "empresa@example.com")
}

func TestCognitoRegistration_RejectsVerifiedOrCompanyMemberConflicts(t *testing.T) {
	ctx := context.Background()
	store := newFakeOTPStore()
	bus := &fakeEventBus{}
	credRepo := &recoveryCredentialRepo{fakeCredentialRepo: &fakeCredentialRepo{}}
	accRepo := newRecoveryAccountRepo()
	cog := &cognitoFakeClient{
		fakeSupabase: fakeSupabase{sessionUserID: "cognito-sub-verified"},
		verifiedEmails: map[string]bool{
			"verificado@example.com": true,
		},
	}
	cfg := &app.Config{
		FrontendURL:              "https://app.suitee.com.br",
		RequireEmailVerification: true,
	}
	authSvc := NewAuthService(accRepo, credRepo, nil, nil, nil, nil, bus, cfg, store, cog, accRepo, credRepo)
	regSvc := NewRegistrationService(accRepo, cog, bus, cfg).
		WithCredentialRepo(credRepo).
		WithRedis(store).
		WithAuthService(authSvc)

	// Conta verificada: e-mail e telefone permanecem protegidos.
	require.NoError(t, accRepo.CreateService(ctx, &account.Account{
		ID:   "acc-verified-1",
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID:    "acc-verified-1",
			Email: "verificado@example.com",
			Phone: "+5511988880001",
		},
	}))
	require.NoError(t, credRepo.CreateService(ctx, &auth.Credential{
		AccountID:  "acc-verified-1",
		Email:      "verificado@example.com",
		IsVerified: true,
	}))

	_, err := regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "verificado@example.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Outro",
		LastName:        "Nome",
		Phone:           "+5511977770001",
	})
	require.ErrorIs(t, err, auth.ErrEmailAlreadyExists)

	_, err = regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "terceiro@example.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Terceiro",
		LastName:        "Usuario",
		Phone:           "+5511988880001",
	})
	require.ErrorIs(t, err, auth.ErrPhoneAlreadyExists)

	// Conta vinculada a uma empresa (mesmo com is_verified=false) jamais pode ser sobrescrita ou removida.
	require.NoError(t, accRepo.CreateService(ctx, &account.Account{
		ID:   "acc-member-1",
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID:    "acc-member-1",
			Email: "membro@example.com",
			Phone: "+5511988880002",
		},
	}))
	accRepo.companiesByMember["acc-member-1"] = []*account.Account{{
		ID:   "comp-1",
		Type: account.AccountTypeCompany,
	}}

	_, err = regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "membro@example.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Membro",
		LastName:        "Empresa",
		Phone:           "+5511977770002",
	})
	require.ErrorIs(t, err, auth.ErrEmailAlreadyExists)

	_, err = regSvc.RegisterFlow(ctx, &auth.RegisterRequest{
		Email:           "novo-email@example.com",
		Password:        "ForteSenha1!",
		ConfirmPassword: "ForteSenha1!",
		Type:            "individual",
		FirstName:       "Outro",
		LastName:        "Membro",
		Phone:           "+5511988880002",
	})
	require.ErrorIs(t, err, auth.ErrPhoneAlreadyExists)

	assert.Empty(t, accRepo.deletedIDs)
	assert.Empty(t, cog.deletedUsers)
}
