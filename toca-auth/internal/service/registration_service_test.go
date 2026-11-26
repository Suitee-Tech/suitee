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
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// registrationSupabase é um fake de supabaseauth.Client específico para os
// testes de RegistrationService. Mantido separado de fakeSupabase para não
// alterar o SignUp existente (que faz panic "unexpected SignUp").
type registrationSupabase struct {
	mu sync.Mutex

	// SignUp
	signUpErr  error
	signUpSess *supabaseauth.Session

	// UpdateAppMetadata
	updateMetaErr error
	updateUserID  string
	updateMeta    map[string]interface{}

	// RefreshToken
	refreshErr  error
	refreshSess *supabaseauth.Session

	// SignInWithPassword (fallback quando RefreshToken falha)
	signInErr  error
	signInSess *supabaseauth.Session

	// DeleteUser (rollback)
	deleteUserCalled []string
}

func newOKRegistrationSupabase(userID string) *registrationSupabase {
	sess := &supabaseauth.Session{
		AccessToken:  "access-signup",
		RefreshToken: "refresh-signup",
		UserID:       userID,
		Email:        "user@example.com",
	}
	refreshed := &supabaseauth.Session{
		AccessToken:  "access-refreshed",
		RefreshToken: "refresh-refreshed",
		UserID:       userID,
		Email:        "user@example.com",
	}
	return &registrationSupabase{
		signUpSess:  sess,
		refreshSess: refreshed,
	}
}

func (f *registrationSupabase) SignUp(ctx context.Context, email, password string) (*supabaseauth.Session, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.signUpErr != nil {
		return nil, f.signUpErr
	}
	return f.signUpSess, nil
}

func (f *registrationSupabase) SignInWithPassword(ctx context.Context, email, password string) (*supabaseauth.Session, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.signInErr != nil {
		return nil, f.signInErr
	}
	if f.signInSess != nil {
		return f.signInSess, nil
	}
	// Fallback: re-use signUpSess data
	if f.signUpSess != nil {
		return &supabaseauth.Session{
			AccessToken:  "access-signin-fallback",
			RefreshToken: "refresh-signin-fallback",
			UserID:       f.signUpSess.UserID,
			Email:        email,
		}, nil
	}
	return nil, errors.New("sign in not configured")
}

func (f *registrationSupabase) RefreshToken(ctx context.Context, refreshToken string) (*supabaseauth.Session, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.refreshErr != nil {
		return nil, f.refreshErr
	}
	if f.refreshSess != nil {
		return f.refreshSess, nil
	}
	return nil, errors.New("refresh not configured")
}

func (f *registrationSupabase) UpdateAppMetadata(ctx context.Context, userID string, appMetadata map[string]interface{}) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.updateUserID = userID
	f.updateMeta = appMetadata
	return f.updateMetaErr
}

func (f *registrationSupabase) DeleteUser(ctx context.Context, userID string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.deleteUserCalled = append(f.deleteUserCalled, userID)
	return nil
}

// --- métodos restantes da interface (não usados no fluxo de Register) ---

func (f *registrationSupabase) Logout(ctx context.Context, accessToken string) error {
	return errors.New("unexpected Logout")
}
func (f *registrationSupabase) LogoutAll(ctx context.Context, accessToken string) error {
	return errors.New("unexpected LogoutAll")
}
func (f *registrationSupabase) GenerateEmailOTP(ctx context.Context, email string) (string, error) {
	return "", errors.New("unexpected GenerateEmailOTP")
}
func (f *registrationSupabase) GenerateRecoveryLink(ctx context.Context, email, redirectTo string) (string, error) {
	return "", errors.New("unexpected GenerateRecoveryLink")
}
func (f *registrationSupabase) GenerateRecoveryTokenHash(ctx context.Context, email string) (string, error) {
	return "", errors.New("unexpected GenerateRecoveryTokenHash")
}
func (f *registrationSupabase) VerifyRecoveryTokenHash(ctx context.Context, tokenHash string) (*supabaseauth.Session, error) {
	return nil, errors.New("unexpected VerifyRecoveryTokenHash")
}
func (f *registrationSupabase) SendOTP(ctx context.Context, email, phone, channel string, createUser bool) error {
	return errors.New("unexpected SendOTP")
}
func (f *registrationSupabase) VerifyOTP(ctx context.Context, typ, email, phone, token string) (*supabaseauth.Session, error) {
	return nil, errors.New("unexpected VerifyOTP")
}
func (f *registrationSupabase) UpdateUserPassword(ctx context.Context, userID, password string) error {
	return errors.New("unexpected UpdateUserPassword")
}
func (f *registrationSupabase) GetUser(ctx context.Context, accessToken string) (string, error) {
	return "", errors.New("unexpected GetUser")
}

// ─────────────────────────── helpers ────────────────────────────────────────

func newRegistrationSvc(
	accRepo *fakeAccountRepo,
	sb supabaseauth.Client,
	bus *fakeEventBus,
) *RegistrationService {
	cfg := &app.Config{FrontendURL: "https://app.example.com"}
	return NewRegistrationService(accRepo, sb, bus, cfg)
}

func validIndividualReq() *auth.RegisterRequest {
	return &auth.RegisterRequest{
		Email:           "new@example.com",
		Password:        "StrongPass1!",
		ConfirmPassword: "StrongPass1!",
		Type:            "individual",
		FirstName:       "Ana",
		LastName:        "Silva",
	}
}

// ─────────────────────────── testes ─────────────────────────────────────────

// 1. Cadastro individual bem-sucedido
func TestRegister_Success(t *testing.T) {
	ctx := context.Background()
	const userID = "uuid-user-1"

	sb := newOKRegistrationSupabase(userID)
	accRepo := &fakeAccountRepo{}
	bus := &fakeEventBus{}

	svc := newRegistrationSvc(accRepo, sb, bus)

	tokens, err := svc.Register(ctx, validIndividualReq())

	require.NoError(t, err)
	require.NotNil(t, tokens)
	assert.NotEmpty(t, tokens.AccessToken)
	assert.NotEmpty(t, tokens.RefreshToken)

	// eventBus deve ter recebido exatamente 1 evento
	bus.mu.Lock()
	evCount := len(bus.events)
	bus.mu.Unlock()
	assert.Equal(t, 1, evCount, "esperado 1 evento publicado no eventBus")

	// Conta deve ter sido criada no repo
	acc, _ := accRepo.GetByIDService(ctx, userID)
	require.NotNil(t, acc, "account should be persisted")
	assert.Equal(t, "Ana", acc.Individual.FirstName)
}

// 2. Senha fraca — validação antes de qualquer I/O
func TestRegister_WeakPassword(t *testing.T) {
	ctx := context.Background()

	// registrationSupabase panics se SignUp for chamado (não esperado).
	sb := &registrationSupabase{}
	accRepo := &fakeAccountRepo{}

	svc := newRegistrationSvc(accRepo, sb, nil)

	req := validIndividualReq()
	req.Password = "123"
	req.ConfirmPassword = "123"

	_, err := svc.Register(ctx, req)

	require.Error(t, err)
	// Supabase NÃO deve ter sido chamado
	sb.mu.Lock()
	assert.Empty(t, sb.deleteUserCalled)
	sb.mu.Unlock()
}

// 3. E-mail já existente no banco — rejeitar antes de chamar Supabase
func TestRegister_EmailAlreadyExistsInDB(t *testing.T) {
	ctx := context.Background()

	accRepo := &fakeAccountRepo{
		byEmail: map[string]*account.Account{
			"new@example.com": {ID: "acc-existing"},
		},
	}
	// Se SignUp for chamado a fake retornará erro, garantindo detecção do bug.
	sb := &registrationSupabase{signUpErr: errors.New("supabase should NOT be called")}
	svc := newRegistrationSvc(accRepo, sb, nil)

	_, err := svc.Register(ctx, validIndividualReq())

	require.ErrorIs(t, err, auth.ErrEmailAlreadyExists)
}

// 4. Telefone já existente no banco — rejeitar antes de chamar Supabase
func TestRegister_PhoneAlreadyExists(t *testing.T) {
	ctx := context.Background()

	// normalizePhone("(11) 99999-9999") → "11999999999"
	accRepo := &fakeAccountRepo{
		byPhoneNorm: map[string]*account.Account{
			"11999999999": {ID: "acc-phone-existing"},
		},
	}
	sb := &registrationSupabase{signUpErr: errors.New("supabase should NOT be called")}
	svc := newRegistrationSvc(accRepo, sb, nil)

	req := validIndividualReq()
	req.Phone = "(11) 99999-9999"

	_, err := svc.Register(ctx, req)

	require.ErrorIs(t, err, auth.ErrPhoneAlreadyExists)
}

// 5. Supabase SignUp retorna erro — serviço propaga
func TestRegister_SupabaseSignUpError(t *testing.T) {
	ctx := context.Background()

	signUpErr := errors.New("supabase: provider error")
	sb := &registrationSupabase{signUpErr: signUpErr}
	accRepo := &fakeAccountRepo{}
	svc := newRegistrationSvc(accRepo, sb, nil)

	_, err := svc.Register(ctx, validIndividualReq())

	require.Error(t, err)
	assert.Equal(t, signUpErr, err)
}

// 6. Race condition: Supabase cria mas GetByIDService já encontra conta
// (duplicata detectada após o SignUp bem-sucedido).
func TestRegister_DuplicateSupabaseUser(t *testing.T) {
	ctx := context.Background()
	const userID = "uuid-race"

	sb := newOKRegistrationSupabase(userID)
	// Pré-popula o repo com a conta que "já existia" para simular a race.
	accRepo := &fakeAccountRepo{
		byID: map[string]*account.Account{
			userID: {ID: userID},
		},
	}
	svc := newRegistrationSvc(accRepo, sb, nil)

	_, err := svc.Register(ctx, validIndividualReq())

	require.ErrorIs(t, err, auth.ErrEmailAlreadyExists)
}

// 7. supabaseAuth == nil → erro imediato sem panic
func TestRegister_NilSupabaseClient(t *testing.T) {
	ctx := context.Background()

	cfg := &app.Config{}
	svc := NewRegistrationService(&fakeAccountRepo{}, nil, nil, cfg)

	_, err := svc.Register(ctx, validIndividualReq())

	require.Error(t, err)
	assert.Contains(t, err.Error(), "supabase auth not configured")
}
