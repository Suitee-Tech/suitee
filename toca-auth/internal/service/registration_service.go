package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/company"
	domainevents "github.com/oginoino/toca-auth/internal/domain/events"
	"github.com/oginoino/toca-auth/internal/domain/user"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
)

type RegistrationService struct {
	accountRepo    account.ServiceRepository
	credentialRepo auth.ServiceRepository
	supabaseAuth   supabaseauth.Client
	eventBus       events.EventBus
	config         *app.Config
	redis          otpStore
	authService    *AuthService
}

type companyTaxIDLookupService interface {
	GetCompanyByTaxIDOrEmailService(ctx context.Context, taxID, email string) (*account.Account, error)
}

type credentialServiceDeleter interface {
	DeleteByAccountIDService(ctx context.Context, accountID string) error
}

func NewRegistrationService(
	accRepo account.ServiceRepository,
	supabaseClient supabaseauth.Client,
	eventBus events.EventBus,
	cfg *app.Config,
) *RegistrationService {
	return &RegistrationService{
		accountRepo:  accRepo,
		supabaseAuth: supabaseClient,
		eventBus:     eventBus,
		config:       cfg,
	}
}

// WithCredentialRepo attaches the service-role credential repository so
// registered email/password accounts persist an entry in toca_auth.credentials.
func (s *RegistrationService) WithCredentialRepo(credRepo auth.ServiceRepository) *RegistrationService {
	s.credentialRepo = credRepo
	return s
}

// WithRedis anexa a store Redis usada no fluxo de verificação por código.
func (s *RegistrationService) WithRedis(store otpStore) *RegistrationService {
	if isNilOTPStore(store) {
		store = nil
	}
	s.redis = store
	return s
}

// WithAuthService conecta o AuthService (rate-limiter e auto-login após confirmar código).
func (s *RegistrationService) WithAuthService(authSvc *AuthService) *RegistrationService {
	s.authService = authSvc
	return s
}

func (s *RegistrationService) requiresEmailVerification() bool {
	return s.config != nil && s.config.RequireEmailVerification
}

func (s *RegistrationService) Register(ctx context.Context, req *auth.RegisterRequest) (*auth.TokenPair, error) {
	outcome, err := s.registerInternal(ctx, req, false)
	if err != nil {
		return nil, err
	}
	return outcome.Tokens, nil
}

// RegisterFlow executa o cadastro considerando o gate de verificação de e-mail
// via código de 6 dígitos quando habilitado no ambiente (Cognito + Resend).
func (s *RegistrationService) RegisterFlow(ctx context.Context, req *auth.RegisterRequest) (*auth.RegisterOutcome, error) {
	return s.registerInternal(ctx, req, s.requiresEmailVerification())
}

func (s *RegistrationService) registerInternal(ctx context.Context, req *auth.RegisterRequest, verifyByEmail bool) (*auth.RegisterOutcome, error) {
	if s.supabaseAuth == nil {
		return nil, errors.New("supabase auth not configured")
	}
	if verifyByEmail && isNilOTPStore(s.redis) {
		return nil, ErrAuthUpstreamUnavailable
	}
	if err := auth.ValidatePasswordComplexity(req.Password); err != nil {
		return nil, err
	}

	emailLower := strings.ToLower(strings.TrimSpace(req.Email))
	var existingByEmail *account.Account
	if emailLower != "" {
		existingByEmail, _ = s.accountRepo.GetByIndividualEmailService(ctx, emailLower)
	}
	var existingByPhone *account.Account
	if req.Type == "individual" && strings.TrimSpace(req.Phone) != "" {
		existingByPhone, _ = s.accountRepo.GetByIndividualPhoneService(ctx, req.Phone)
	}

	if existingByEmail != nil {
		if verifyByEmail {
			canRecover, recErr := s.isIncompleteUnverifiedAccount(ctx, existingByEmail)
			if recErr != nil {
				return nil, recErr
			}
			if canRecover {
				outcome, handled, err := s.recoverUnverifiedRegistration(ctx, existingByEmail, existingByPhone, req)
				if err != nil || handled {
					return outcome, err
				}
				existingByEmail = nil
				if req.Type == "individual" && strings.TrimSpace(req.Phone) != "" {
					existingByPhone, _ = s.accountRepo.GetByIndividualPhoneService(ctx, req.Phone)
				} else {
					existingByPhone = nil
				}
			} else {
				return nil, auth.ErrEmailAlreadyExists
			}
		} else {
			return nil, auth.ErrEmailAlreadyExists
		}
	}
	if existingByPhone != nil {
		if verifyByEmail {
			canRecoverPhone, recErr := s.isIncompleteUnverifiedAccount(ctx, existingByPhone)
			if recErr != nil {
				return nil, recErr
			}
			if canRecoverPhone {
				if err := s.allowEmailVerificationSend(ctx, emailLower); err != nil {
					return nil, err
				}
				s.cleanupIncompleteAccount(ctx, existingByPhone)
			} else {
				return nil, auth.ErrPhoneAlreadyExists
			}
		} else {
			return nil, auth.ErrPhoneAlreadyExists
		}
	}

	// Pre-check duplicates de CNPJ mantido antes de criar usuário no provedor.
	if req.Type == "company" && strings.TrimSpace(req.TaxID) != "" {
		if taxLookup, ok := s.accountRepo.(companyTaxIDLookupService); ok {
			if existing, _ := taxLookup.GetCompanyByTaxIDOrEmailService(ctx, req.TaxID, ""); existing != nil {
				return nil, errors.New("company with this Tax ID already exists")
			}
		}
	}

	session, err := s.supabaseAuth.SignUp(ctx, req.Email, req.Password)
	if err != nil {
		// Se o usuário ficou órfão apenas no provedor (sem conta no Postgres e e-mail ainda não confirmado),
		// remove o rascunho não verificado e permite concluir o cadastro.
		if verifyByEmail && errors.Is(err, auth.ErrEmailAlreadyExists) && emailLower != "" {
			if verifier, ok := s.supabaseAuth.(emailVerifier); ok {
				if verified, verErr := verifier.IsEmailVerified(ctx, emailLower); verErr == nil && !verified {
					_ = s.supabaseAuth.DeleteUser(ctx, emailLower)
					session, err = s.supabaseAuth.SignUp(ctx, req.Email, req.Password)
				}
			}
		}
		if err != nil {
			return nil, err
		}
	}

	userID := session.UserID
	now := time.Now()

	if existing, _ := s.accountRepo.GetByIDService(ctx, userID); existing != nil {
		_ = s.supabaseAuth.DeleteUser(ctx, userID)
		return nil, auth.ErrEmailAlreadyExists
	}

	var tenantID string
	appPermission := ""
	appFunctionalRole := ""
	createdAccountIDs := []string{}

	rollback := func() {
		for _, id := range createdAccountIDs {
			if cd, ok := s.credentialRepo.(credentialServiceDeleter); ok {
				_ = cd.DeleteByAccountIDService(ctx, id)
			}
			_ = s.accountRepo.DeleteService(ctx, id)
		}
		_ = s.supabaseAuth.DeleteUser(ctx, userID)
	}

	userAcc := &account.Account{
		ID:        userID,
		Type:      account.AccountTypeIndividual,
		CreatedAt: now,
		UpdatedAt: now,
		Individual: &user.User{
			ID:       userID,
			Email:    req.Email,
			Role:     "user",
			IsActive: true,
			Phone:    req.Phone,
			Bio:      req.Bio,
		},
	}

	switch req.Type {
	case "individual":
		userAcc.Individual.FirstName = req.FirstName
		userAcc.Individual.LastName = req.LastName
		userAcc.Individual.FullName = strings.TrimSpace(req.FirstName + " " + req.LastName)
		tenantID = userID
	case "company":
		companyID := uuid.NewString()
		tenantID = companyID
		appPermission = "owner"
		appFunctionalRole = "admin"

		if req.CompanyName != "" {
			userAcc.Individual.FirstName = req.CompanyName
			userAcc.Individual.FullName = req.CompanyName
		}

		compAcc := &account.Account{
			ID:        companyID,
			Type:      account.AccountTypeCompany,
			CreatedAt: now,
			UpdatedAt: now,
			Company: &company.Company{
				ID:       uuid.NewString(),
				Name:     req.CompanyName,
				TaxID:    req.TaxID,
				Email:    req.Email,
				Type:     "franchisee",
				IsActive: true,
				OwnerID:  userID,
				Members:  []company.CompanyMember{{AccountID: userID, Profile: "owner", FunctionalRole: "admin"}},
			},
		}

		if err := s.accountRepo.CreateService(ctx, compAcc); err != nil {
			rollback()
			return nil, err
		}
		createdAccountIDs = append(createdAccountIDs, companyID)
	default:
		rollback()
		return nil, errors.New("invalid account type")
	}

	if err := s.accountRepo.CreateService(ctx, userAcc); err != nil {
		rollback()
		return nil, err
	}
	createdAccountIDs = append(createdAccountIDs, userID)

	appMeta := map[string]interface{}{
		// P2/M9: identidade em claim própria (`account_id`) e tenant no
		// `tenant_id` — a mesma separação vale para o cadastro novo.
		"account_id":      userID,
		"tenant_id":       tenantID,
		"permission":      appPermission,
		"functional_role": appFunctionalRole,
		"type":            req.Type,
	}
	if err := s.supabaseAuth.UpdateAppMetadata(ctx, userID, appMeta); err != nil {
		rollback()
		return nil, err
	}

	if verifyByEmail {
		ensureCredentialRecord(ctx, s.credentialRepo, userAcc)
	if s.credentialRepo != nil {
		if cred, cerr := s.credentialRepo.GetByAccountIDService(ctx, userID); cerr == nil && cred != nil {
			configured := true
			cred.PasswordConfigured = &configured
			_ = persistCredential(ctx, s.credentialRepo, cred)
		}
	}
		code, codeErr := issueStoredCode(ctx, s.redis, emailVerifyRedisPrefix, emailLower, emailVerifyCodeTTL)
		if codeErr != nil {
			rollback()
			return nil, codeErr
		}
		if s.eventBus != nil {
			if pubErr := s.eventBus.Publish(ctx, domainevents.EmailVerificationRequestedEvent{
				Email: emailLower,
				Code:  code,
			}); pubErr != nil {
				logger.Error("Failed to publish email verification event", "error", pubErr)
			}
		}
		return &auth.RegisterOutcome{
			RequiresVerification: true,
			Email:                emailLower,
		}, nil
	}

	refreshed, err := s.supabaseAuth.RefreshToken(ctx, session.RefreshToken)
	if err != nil {
		refreshed, err = s.supabaseAuth.SignInWithPassword(ctx, req.Email, req.Password)
		if err != nil {
			rollback()
			return nil, err
		}
	}
	ensureCredentialRecord(ctx, s.credentialRepo, userAcc)
	if s.credentialRepo != nil {
		if cred, cerr := s.credentialRepo.GetByAccountIDService(ctx, userID); cerr == nil && cred != nil {
			configured := true
			cred.PasswordConfigured = &configured
			_ = persistCredential(ctx, s.credentialRepo, cred)
		}
	}

	if s.eventBus != nil && userAcc.Individual != nil {
		eventPayload := domainevents.UserRegisteredEvent{
			Email:     req.Email,
			FirstName: userAcc.Individual.FirstName,
			TenantID:  tenantID,
			AppURL:    s.config.FrontendURL,
		}
		if err := s.eventBus.Publish(ctx, eventPayload); err != nil {
			logger.Error("Failed to publish user registered event", "error", err)
		}
	}

	return &auth.RegisterOutcome{
		Tokens: &auth.TokenPair{
			AccessToken:  refreshed.AccessToken,
			RefreshToken: refreshed.RefreshToken,
		},
	}, nil
}

// VerifyEmailCode valida o código de 6 dígitos enviado pelo Resend, marca
// email_verified=true no Cognito e no banco local, dispara o e-mail de
// boas-vindas e (quando password é informada no mesmo formulário) já devolve os tokens.
func (s *RegistrationService) VerifyEmailCode(ctx context.Context, req *auth.VerifyEmailRequest) (*auth.TokenPair, error) {
	if s.supabaseAuth == nil {
		return nil, errors.New("authentication provider not configured")
	}
	emailLower := strings.ToLower(strings.TrimSpace(req.Email))
	if isNilOTPStore(s.redis) {
		return nil, ErrAuthUpstreamUnavailable
	}
	if err := verifyStoredCodeAtomic(ctx, s.redis, emailVerifyRedisPrefix, emailLower, req.Code, emailVerifyCodeTTL); err != nil {
		return nil, auth.ErrInvalidVerificationCode
	}

	if verifier, ok := s.supabaseAuth.(emailVerifier); ok {
		if err := verifier.MarkEmailVerified(ctx, emailLower); err != nil {
			return nil, fmt.Errorf("failed to mark email verified: %w", err)
		}
	}

	var firstName, tenantID string
	if s.credentialRepo != nil {
		if cred, err := s.credentialRepo.GetByEmailService(ctx, emailLower); err == nil && cred != nil {
			markLocalCredentialVerified(ctx, s.credentialRepo, emailLower)
			cred.IsVerified = true
			configured := true
			cred.PasswordConfigured = &configured
			cred.UpdatedAt = time.Now()
			_ = persistCredential(ctx, s.credentialRepo, cred)
			tenantID = cred.AccountID
			if acc, aerr := s.accountRepo.GetByIDService(ctx, cred.AccountID); aerr == nil && acc != nil && acc.Individual != nil {
				firstName = acc.Individual.FirstName
			}
		}
	}

	if s.eventBus != nil {
		appURL := ""
		if s.config != nil {
			appURL = s.config.FrontendURL
		}
		if err := s.eventBus.Publish(ctx, domainevents.UserRegisteredEvent{
			Email:     emailLower,
			FirstName: firstName,
			TenantID:  tenantID,
			AppURL:    appURL,
		}); err != nil {
			logger.Error("Failed to publish user registered event after email verify", "error", err)
		}
	}

	if strings.TrimSpace(req.Password) != "" && s.authService != nil {
		return s.authService.Login(ctx, &auth.LoginRequest{
			Email:    emailLower,
			Password: req.Password,
		})
	}
	return nil, nil
}

func (s *RegistrationService) allowEmailVerificationSend(ctx context.Context, emailLower string) error {
	if s.authService != nil {
		if !s.authService.verifyEmailLimiterOrDefault().Allow(ctx, emailLower) {
			return ErrOTPRateLimited
		}
	}
	return nil
}

func isProviderNotFoundError(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "not found") ||
		strings.Contains(msg, "não encontrado") ||
		strings.Contains(msg, "usernotfound")
}

// isIncompleteUnverifiedAccount verifica de forma conservadora (fail-closed) se
// uma conta individual existente jamais confirmou o e-mail e não pertence a
// nenhuma empresa, permitindo retomar/desbloquear o cadastro sem risco a contas ativas.
func (s *RegistrationService) isIncompleteUnverifiedAccount(ctx context.Context, acc *account.Account) (bool, error) {
	if acc == nil || acc.Type != account.AccountTypeIndividual || acc.Individual == nil {
		return false, nil
	}
	if s.credentialRepo != nil {
		cred, err := s.credentialRepo.GetByAccountIDService(ctx, acc.ID)
		if err != nil {
			return false, ErrAuthUpstreamUnavailable
		}
		if cred != nil && (cred.IsVerified || cred.PasswordHash == "passwordless" || (cred.PasswordConfigured != nil && !*cred.PasswordConfigured)) {
			return false, nil
		}
	}
	finder, ok := s.accountRepo.(companiesByMemberServiceFinder)
	if !ok {
		return false, nil
	}
	companies, err := finder.GetCompaniesByMemberIDService(ctx, acc.ID)
	if err != nil {
		return false, ErrAuthUpstreamUnavailable
	}
	if len(companies) > 0 {
		return false, nil
	}
	email := strings.ToLower(strings.TrimSpace(acc.Individual.Email))
	if verifier, ok := s.supabaseAuth.(emailVerifier); ok && email != "" {
		verified, verr := verifier.IsEmailVerified(ctx, email)
		if verr != nil {
			if !isProviderNotFoundError(verr) {
				return false, ErrAuthUpstreamUnavailable
			}
			return true, nil
		}
		if verified {
			return false, nil
		}
	}
	return true, nil
}

func (s *RegistrationService) cleanupIncompleteAccount(ctx context.Context, acc *account.Account) {
	if acc == nil {
		return
	}
	if cd, ok := s.credentialRepo.(credentialServiceDeleter); ok {
		_ = cd.DeleteByAccountIDService(ctx, acc.ID)
	}
	if s.accountRepo != nil {
		_ = s.accountRepo.DeleteService(ctx, acc.ID)
	}
	if s.supabaseAuth != nil {
		target := acc.ID
		if acc.Individual != nil && strings.TrimSpace(acc.Individual.Email) != "" {
			target = strings.ToLower(strings.TrimSpace(acc.Individual.Email))
		}
		_ = s.supabaseAuth.DeleteUser(ctx, target)
	}
}

func (s *RegistrationService) recoverUnverifiedRegistration(
	ctx context.Context,
	existingByEmail *account.Account,
	existingByPhone *account.Account,
	req *auth.RegisterRequest,
) (*auth.RegisterOutcome, bool, error) {
	emailLower := strings.ToLower(strings.TrimSpace(req.Email))
	if err := s.allowEmailVerificationSend(ctx, emailLower); err != nil {
		return nil, true, err
	}
	if existingByPhone != nil && existingByPhone.ID != existingByEmail.ID {
		canRecoverPhone, recErr := s.isIncompleteUnverifiedAccount(ctx, existingByPhone)
		if recErr != nil {
			return nil, true, recErr
		}
		if !canRecoverPhone {
			return nil, true, auth.ErrPhoneAlreadyExists
		}
		s.cleanupIncompleteAccount(ctx, existingByPhone)
	}

	// Cadastro de empresa com rascunho individual anterior não verificado: limpa o órfão e cria normalmente.
	if req.Type != "individual" {
		s.cleanupIncompleteAccount(ctx, existingByEmail)
		return nil, false, nil
	}

	if verifier, ok := s.supabaseAuth.(emailVerifier); ok {
		_, verr := verifier.IsEmailVerified(ctx, emailLower)
		if verr != nil {
			if isProviderNotFoundError(verr) {
				s.cleanupIncompleteAccount(ctx, existingByEmail)
				return nil, false, nil
			}
			return nil, true, ErrAuthUpstreamUnavailable
		}
	}

	if err := s.supabaseAuth.UpdateUserPassword(ctx, emailLower, req.Password); err != nil {
		if existingByEmail.ID == "" || s.supabaseAuth.UpdateUserPassword(ctx, existingByEmail.ID, req.Password) != nil {
			return nil, true, fmt.Errorf("update pending registration password: %w", err)
		}
	}

	existingByEmail.Individual.FirstName = req.FirstName
	existingByEmail.Individual.LastName = req.LastName
	existingByEmail.Individual.FullName = strings.TrimSpace(req.FirstName + " " + req.LastName)
	existingByEmail.Individual.Phone = req.Phone
	existingByEmail.Individual.Bio = req.Bio
	existingByEmail.UpdatedAt = time.Now()
	if err := s.accountRepo.UpdateService(ctx, existingByEmail); err != nil {
		return nil, true, err
	}

	ensureCredentialRecord(ctx, s.credentialRepo, existingByEmail)
	if s.credentialRepo != nil {
		if cred, cerr := s.credentialRepo.GetByAccountIDService(ctx, existingByEmail.ID); cerr == nil && cred != nil {
			configured := true
			cred.PasswordConfigured = &configured
			_ = persistCredential(ctx, s.credentialRepo, cred)
		}
	}

	code, codeErr := issueStoredCode(ctx, s.redis, emailVerifyRedisPrefix, emailLower, emailVerifyCodeTTL)
	if codeErr != nil {
		return nil, true, codeErr
	}
	if s.eventBus != nil {
		if pubErr := s.eventBus.Publish(ctx, domainevents.EmailVerificationRequestedEvent{
			Email: emailLower,
			Code:  code,
		}); pubErr != nil {
			logger.Error("Failed to publish email verification event on recovery", "error", pubErr)
		}
	}

	return &auth.RegisterOutcome{
		RequiresVerification: true,
		Email:                emailLower,
	}, true, nil
}

// ResendVerificationCode envia um novo código de confirmação para e-mail
// ainda não verificado, respeitando o limitador por contato.
func (s *RegistrationService) ResendVerificationCode(ctx context.Context, email string) error {
	if s.supabaseAuth == nil || isNilOTPStore(s.redis) {
		return nil
	}
	emailLower := strings.ToLower(strings.TrimSpace(email))
	if emailLower == "" {
		return nil
	}
	if err := s.allowEmailVerificationSend(ctx, emailLower); err != nil {
		return err
	}

	verifier, ok := s.supabaseAuth.(emailVerifier)
	if !ok {
		return nil
	}
	verified, err := verifier.IsEmailVerified(ctx, emailLower)
	if err != nil || verified {
		return nil
	}

	code, err := issueStoredCode(ctx, s.redis, emailVerifyRedisPrefix, emailLower, emailVerifyCodeTTL)
	if err != nil {
		return err
	}
	if s.eventBus != nil {
		return s.eventBus.Publish(ctx, domainevents.EmailVerificationRequestedEvent{
			Email: emailLower,
			Code:  code,
		})
	}
	return nil
}
