package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/company"
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca-auth/internal/domain/user"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/oginoino/toca/pkg/events"
)

// ─── fakes de invitation ──────────────────────────────────────────────────────

type fakeInvitationRepo struct {
	byToken   map[string]*invitation.Invitation
	byCompany map[string][]*invitation.Invitation
	createErr error
}

func (r *fakeInvitationRepo) Create(_ context.Context, inv *invitation.Invitation) error {
	if r.createErr != nil {
		return r.createErr
	}
	if r.byToken == nil {
		r.byToken = make(map[string]*invitation.Invitation)
	}
	r.byToken[inv.Token] = inv
	return nil
}

func (r *fakeInvitationRepo) GetByToken(_ context.Context, token string) (*invitation.Invitation, error) {
	if r.byToken == nil {
		return nil, nil
	}
	return r.byToken[token], nil
}

func (r *fakeInvitationRepo) GetByEmailAndCompany(_ context.Context, _, _ string) (*invitation.Invitation, error) {
	return nil, nil
}

func (r *fakeInvitationRepo) UpdateStatus(_ context.Context, _, id, status string) error {
	for _, inv := range r.byToken {
		if inv.ID == id {
			inv.Status = status
		}
	}
	return nil
}

func (r *fakeInvitationRepo) ListByCompany(_ context.Context, companyID string) ([]*invitation.Invitation, error) {
	return r.byCompany[companyID], nil
}

// serviceRepo wraps fakeInvitationRepo, adding the service-role methods.
type fakeInvitationServiceRepo struct {
	*fakeInvitationRepo
	updateStatusErr error
}

func (r *fakeInvitationServiceRepo) GetByTokenService(ctx context.Context, token string) (*invitation.Invitation, error) {
	return r.GetByToken(ctx, token)
}

func (r *fakeInvitationServiceRepo) UpdateStatusService(_ context.Context, _, id, status string) error {
	if r.updateStatusErr != nil {
		return r.updateStatusErr
	}
	for _, inv := range r.byToken {
		if inv.ID == id {
			inv.Status = status
		}
	}
	return nil
}

// ─── fake de credential service repo ─────────────────────────────────────────

type fakeCredentialServiceRepo struct {
	byEmail map[string]*auth.Credential
}

func (r *fakeCredentialServiceRepo) CreateService(_ context.Context, cred *auth.Credential) error {
	return nil
}

func (r *fakeCredentialServiceRepo) GetByEmailService(_ context.Context, email string) (*auth.Credential, error) {
	if r.byEmail == nil {
		return nil, nil
	}
	return r.byEmail[email], nil
}

func (r *fakeCredentialServiceRepo) GetByAccountIDService(_ context.Context, accountID string) (*auth.Credential, error) {
	for _, c := range r.byEmail {
		if c != nil && c.AccountID == accountID {
			return c, nil
		}
	}
	return nil, nil
}

// ─── fake de supabase para o fluxo público ───────────────────────────────────

type fakeSupabaseForInvite struct {
	signInErr   error
	signUpErr   error
	refreshErr  error
	sessionUser string
}

func (f *fakeSupabaseForInvite) SignUp(_ context.Context, email, _ string) (*supabaseauth.Session, error) {
	if f.signUpErr != nil {
		return nil, f.signUpErr
	}
	uid := f.sessionUser
	if uid == "" {
		uid = "new-user-id"
	}
	return &supabaseauth.Session{AccessToken: "access", RefreshToken: "refresh", UserID: uid, Email: email}, nil
}

func (f *fakeSupabaseForInvite) SignInWithPassword(_ context.Context, email, _ string) (*supabaseauth.Session, error) {
	if f.signInErr != nil {
		return nil, f.signInErr
	}
	uid := f.sessionUser
	if uid == "" {
		uid = "existing-user-id"
	}
	return &supabaseauth.Session{AccessToken: "access", RefreshToken: "refresh", UserID: uid, Email: email}, nil
}

func (f *fakeSupabaseForInvite) GetUser(_ context.Context, _ string) (string, error) {
	uid := f.sessionUser
	if uid == "" {
		uid = "new-user-id"
	}
	return uid, nil
}

func (f *fakeSupabaseForInvite) RefreshToken(_ context.Context, _ string) (*supabaseauth.Session, error) {
	if f.refreshErr != nil {
		return nil, f.refreshErr
	}
	return &supabaseauth.Session{
		AccessToken:  "access-refreshed",
		RefreshToken: "refresh-refreshed",
		UserID:       "new-user-id",
		Email:        "invited@example.com",
	}, nil
}

func (f *fakeSupabaseForInvite) UpdateAppMetadata(_ context.Context, _ string, _ map[string]interface{}) error {
	return nil
}

func (f *fakeSupabaseForInvite) UpdateUserPassword(_ context.Context, _, _ string) error { return nil }
func (f *fakeSupabaseForInvite) Logout(_ context.Context, _ string) error                { return nil }
func (f *fakeSupabaseForInvite) LogoutAll(_ context.Context, _ string) error             { return nil }
func (f *fakeSupabaseForInvite) GenerateEmailOTP(_ context.Context, _ string) (string, error) {
	return "", nil
}
func (f *fakeSupabaseForInvite) GenerateRecoveryLink(_ context.Context, _, _ string) (string, error) {
	return "", nil
}
func (f *fakeSupabaseForInvite) GenerateRecoveryTokenHash(_ context.Context, _ string) (string, error) {
	return "", nil
}
func (f *fakeSupabaseForInvite) VerifyRecoveryTokenHash(_ context.Context, _ string) (*supabaseauth.Session, error) {
	return nil, nil
}
func (f *fakeSupabaseForInvite) SendOTP(_ context.Context, _, _, _ string, _ bool) error {
	return nil
}
func (f *fakeSupabaseForInvite) VerifyOTP(_ context.Context, _, _, _, _ string) (*supabaseauth.Session, error) {
	return nil, errors.New("not implemented")
}
func (f *fakeSupabaseForInvite) DeleteUser(_ context.Context, _ string) error { return nil }

// ─── fake event bus ──────────────────────────────────────────────────────────

type fakeEventBusForInvite struct {
	published []events.Event
}

func (b *fakeEventBusForInvite) Publish(_ context.Context, e events.Event) error {
	b.published = append(b.published, e)
	return nil
}

func (b *fakeEventBusForInvite) PublishReliable(_ context.Context, e events.Event) error {
	return b.Publish(context.Background(), e)
}

func (b *fakeEventBusForInvite) Subscribe(_ string, _ events.EventHandler) error { return nil }
func (b *fakeEventBusForInvite) SubscribeWithQueue(_, _ string, _ events.EventHandler) error {
	return nil
}

// ─── helpers ──────────────────────────────────────────────────────────────────

// newPendingInvite cria um convite válido e pendente e o coloca no repo.
func newPendingInvite(token, email, companyID, role string, expiresIn time.Duration) *invitation.Invitation {
	return &invitation.Invitation{
		ID:        uuid.New().String(),
		Email:     email,
		CompanyID: companyID,
		Role:      role,
		Status:    "pending",
		Token:     token,
		CreatedAt: time.Now(),
		ExpiresAt: time.Now().Add(expiresIn),
	}
}

// buildInvitationService monta um InvitationService mínimo para testar
// AcceptPublicInvitation. Apenas os repos/serviços usados no caminho de
// AcceptPublicInvitation (via GetInvitation + AcceptInvitation) são
// fornecidos; os demais ficam nil.
func buildInvitationService(
	invSvcRepo invitation.ServiceRepository,
	accSvcRepo account.ServiceRepository,
	credSvcRepo auth.ServiceRepository,
	sb supabaseauth.Client,
) *InvitationService {
	authSvc := &AuthService{supabaseAuth: sb}

	return &InvitationService{
		authService:           authSvc,
		invitationServiceRepo: invSvcRepo,
		accountServiceRepo:    accSvcRepo,
		credentialServiceRepo: credSvcRepo,
	}
}

// ─── testes de AcceptPublicInvitation ────────────────────────────────────────

// TestInvitationService_AcceptPublicInvitation_Success:
// convite válido + usuário novo → aceita e devolve token pair.
func TestInvitationService_AcceptPublicInvitation_Success(t *testing.T) {
	token := "valid-token-success"
	inv := newPendingInvite(token, "invited@example.com", "company-1", "corretor", 48*time.Hour)

	invRepo := &fakeInvitationRepo{byToken: map[string]*invitation.Invitation{token: inv}}
	invSvcRepo := &fakeInvitationServiceRepo{fakeInvitationRepo: invRepo}

	newUserID := "new-user-id"
	accRepo := &fakeAccountRepo{byID: map[string]*account.Account{}}
	// companyAccount com a empresa (necessário para AcceptInvitation adicionar membro)
	companyAcc := &account.Account{
		ID:   "company-1",
		Type: account.AccountTypeCompany,
		Company: &company.Company{
			Name:    "Imobiliária Teste",
			OwnerID: "owner-1",
			Members: nil,
		},
	}
	accRepo.byID["company-1"] = companyAcc
	_ = newUserID

	sb := &fakeSupabaseForInvite{
		signInErr:   errors.New("wrong password"), // força SignUp
		sessionUser: newUserID,
	}

	svc := buildInvitationService(invSvcRepo, accRepo, &fakeCredentialServiceRepo{}, sb)

	req := &auth.RegisterRequest{
		Email:     "invited@example.com",
		Password:  "StrongPass1!",
		FirstName: "João",
		LastName:  "Silva",
	}

	pair, err := svc.AcceptPublicInvitation(context.Background(), token, req)
	if err != nil {
		t.Fatalf("AcceptPublicInvitation inesperadamente falhou: %v", err)
	}
	if pair == nil || pair.AccessToken == "" {
		t.Fatal("esperava token pair não-vazio")
	}
}

// TestInvitationService_AcceptPublicInvitation_NotFound:
// token inválido → retorna erro de não encontrado.
func TestInvitationService_AcceptPublicInvitation_NotFound(t *testing.T) {
	invRepo := &fakeInvitationRepo{byToken: map[string]*invitation.Invitation{}}
	invSvcRepo := &fakeInvitationServiceRepo{fakeInvitationRepo: invRepo}

	svc := buildInvitationService(invSvcRepo, &fakeAccountRepo{}, &fakeCredentialServiceRepo{}, &fakeSupabaseForInvite{})

	req := &auth.RegisterRequest{
		Email:    "x@example.com",
		Password: "pass",
	}

	_, err := svc.AcceptPublicInvitation(context.Background(), "token-que-nao-existe", req)
	if err == nil {
		t.Fatal("esperava erro para token inválido")
	}
	if err.Error() != "invalid invitation token" {
		t.Fatalf("esperava 'invalid invitation token', veio: %v", err)
	}
}

// TestInvitationService_AcceptPublicInvitation_AlreadyAccepted:
// convite já aceito → retorna erro de estado inválido.
func TestInvitationService_AcceptPublicInvitation_AlreadyAccepted(t *testing.T) {
	token := "already-accepted-token"
	inv := &invitation.Invitation{
		ID:        uuid.New().String(),
		Email:     "done@example.com",
		CompanyID: "company-1",
		Role:      "corretor",
		Status:    "accepted", // já aceito
		Token:     token,
		CreatedAt: time.Now(),
		ExpiresAt: time.Now().Add(48 * time.Hour),
	}

	invRepo := &fakeInvitationRepo{byToken: map[string]*invitation.Invitation{token: inv}}
	invSvcRepo := &fakeInvitationServiceRepo{fakeInvitationRepo: invRepo}

	svc := buildInvitationService(invSvcRepo, &fakeAccountRepo{}, &fakeCredentialServiceRepo{}, &fakeSupabaseForInvite{})

	req := &auth.RegisterRequest{Email: "done@example.com", Password: "pass"}

	_, err := svc.AcceptPublicInvitation(context.Background(), token, req)
	if err == nil {
		t.Fatal("esperava erro para convite já aceito")
	}
	if err.Error() != "invitation is not pending" {
		t.Fatalf("mensagem de erro inesperada: %v", err)
	}
}

// TestInvitationService_AcceptPublicInvitation_Expired:
// convite expirado → retorna erro de expiração.
func TestInvitationService_AcceptPublicInvitation_Expired(t *testing.T) {
	token := "expired-token"
	inv := &invitation.Invitation{
		ID:        uuid.New().String(),
		Email:     "expired@example.com",
		CompanyID: "company-2",
		Role:      "corretor",
		Status:    "pending",
		Token:     token,
		CreatedAt: time.Now().Add(-72 * time.Hour),
		ExpiresAt: time.Now().Add(-24 * time.Hour), // expirado
	}

	invRepo := &fakeInvitationRepo{byToken: map[string]*invitation.Invitation{token: inv}}
	invSvcRepo := &fakeInvitationServiceRepo{fakeInvitationRepo: invRepo}

	svc := buildInvitationService(invSvcRepo, &fakeAccountRepo{}, &fakeCredentialServiceRepo{}, &fakeSupabaseForInvite{})

	req := &auth.RegisterRequest{Email: "expired@example.com", Password: "pass"}

	_, err := svc.AcceptPublicInvitation(context.Background(), token, req)
	if err == nil {
		t.Fatal("esperava erro para convite expirado")
	}
	if err.Error() != "invitation expired" {
		t.Fatalf("mensagem de erro inesperada: %v", err)
	}
}

// TestInvitationService_AcceptPublicInvitation_PasswordRequired:
// senha em branco → retorna erro antes de qualquer operação remota.
func TestInvitationService_AcceptPublicInvitation_PasswordRequired(t *testing.T) {
	token := "pw-required-token"
	inv := newPendingInvite(token, "pw@example.com", "company-3", "corretor", 48*time.Hour)
	invRepo := &fakeInvitationRepo{byToken: map[string]*invitation.Invitation{token: inv}}
	invSvcRepo := &fakeInvitationServiceRepo{fakeInvitationRepo: invRepo}

	svc := buildInvitationService(invSvcRepo, &fakeAccountRepo{}, &fakeCredentialServiceRepo{}, &fakeSupabaseForInvite{})

	req := &auth.RegisterRequest{Email: "pw@example.com", Password: ""} // sem senha

	_, err := svc.AcceptPublicInvitation(context.Background(), token, req)
	if err == nil {
		t.Fatal("esperava erro de senha obrigatória")
	}
	if err.Error() != "password is required" {
		t.Fatalf("mensagem inesperada: %v", err)
	}
}

// TestInvitationService_AcceptPublicInvitation_ExistingUserSignsIn:
// usuário já cadastrado consegue aceitar o convite via sign-in.
func TestInvitationService_AcceptPublicInvitation_ExistingUserSignsIn(t *testing.T) {
	token := "existing-user-token"
	inv := newPendingInvite(token, "existing@example.com", "company-4", "corretor", 48*time.Hour)

	invRepo := &fakeInvitationRepo{byToken: map[string]*invitation.Invitation{token: inv}}
	invSvcRepo := &fakeInvitationServiceRepo{fakeInvitationRepo: invRepo}

	existingUserID := "existing-user-id"
	existingAcc := &account.Account{
		ID:   existingUserID,
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID:        existingUserID,
			Email:     "existing@example.com",
			FirstName: "Maria",
			LastName:  "Costa",
		},
	}
	companyAcc := &account.Account{
		ID:   "company-4",
		Type: account.AccountTypeCompany,
		Company: &company.Company{
			Name:    "Imob 4",
			OwnerID: "owner-4",
		},
	}

	accRepo := &fakeAccountRepo{byID: map[string]*account.Account{
		existingUserID: existingAcc,
		"company-4":    companyAcc,
	}}

	// sign-in bem-sucedido (sem signInErr)
	sb := &fakeSupabaseForInvite{sessionUser: existingUserID}

	svc := buildInvitationService(invSvcRepo, accRepo, &fakeCredentialServiceRepo{}, sb)

	req := &auth.RegisterRequest{
		Email:    "existing@example.com",
		Password: "CorrectPass1!",
	}

	pair, err := svc.AcceptPublicInvitation(context.Background(), token, req)
	if err != nil {
		t.Fatalf("usuario existente deve conseguir aceitar convite: %v", err)
	}
	if pair == nil || pair.AccessToken == "" {
		t.Fatal("esperava token pair")
	}
}

func TestInvitationService_GetInvitation_PasswordlessClientRequiresSetupAndBlocksMFABypass(t *testing.T) {
	token := "pwdless-invite-token"
	inv := newPendingInvite(token, "cliente-portal@example.com", "company-5", "corretor", 48*time.Hour)
	invRepo := &fakeInvitationRepo{byToken: map[string]*invitation.Invitation{token: inv}}
	invSvcRepo := &fakeInvitationServiceRepo{fakeInvitationRepo: invRepo}

	falseVal := false
	clientAcc := &account.Account{
		ID:   "client-acc-1",
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID:       "client-acc-1",
			Email:    "cliente-portal@example.com",
			Role:     "user",
			IsActive: true,
		},
	}
	credRepo := &fakeCredentialServiceRepo{
		byEmail: map[string]*auth.Credential{
			"cliente-portal@example.com": {
				ID:                 "client-acc-1",
				AccountID:          "client-acc-1",
				Email:              "cliente-portal@example.com",
				PasswordHash:       "passwordless",
				PasswordConfigured: &falseVal,
				IsVerified:         true,
				TwoFactorEnabled:   true,
			},
		},
	}
	accRepo := &fakeAccountRepo{byID: map[string]*account.Account{
		"client-acc-1": clientAcc,
	}}
	svc := buildInvitationService(invSvcRepo, accRepo, credRepo, &fakeSupabaseForInvite{sessionUser: "client-acc-1"})

	gotInv, isReg, err := svc.GetInvitation(context.Background(), token)
	if err != nil {
		t.Fatalf("GetInvitation: %v", err)
	}
	if gotInv == nil || isReg {
		t.Fatalf("expected passwordless OTP client to have is_registered=false, got isReg=%v", isReg)
	}

	// Usuário existente com 2FA ativo NÃO pode contornar 2FA usando VerificationCode público no aceite.
	credRepo.byEmail["cliente-portal@example.com"].PasswordHash = "cognito_managed"
	trueVal := true
	credRepo.byEmail["cliente-portal@example.com"].PasswordConfigured = &trueVal
	_, err = svc.AcceptPublicInvitation(context.Background(), token, &auth.RegisterRequest{
		Email:            "cliente-portal@example.com",
		Password:         "CorrectPass1!",
		VerificationCode: "123456",
	})
	if !errors.Is(err, auth.ErrMFARequired) {
		t.Fatalf("expected ErrMFARequired when 2FA user tries to bypass MFA with VerificationCode, got %v", err)
	}
}
