package service

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"sync"
	"time"

	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	domainEvents "github.com/oginoino/toca-auth/internal/domain/events"
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca-auth/internal/domain/preferences"
	"github.com/oginoino/toca-auth/internal/domain/user"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/oginoino/toca/pkg/audit"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/storage"
	pkgvalidation "github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/pkg/virusscan"
)

type TenantSettingsRepository interface {
	GetByTenantID(ctx context.Context, tenantID string) (map[string]interface{}, error)
	GetDefaultRole(ctx context.Context, tenantID string) (string, error)
	// GetAccessProfileBaseRole resolve o papel do catálogo em que um PERFIL DE
	// ACESSO personalizado se baseia ("" quando não é um perfil do tenant).
	GetAccessProfileBaseRole(ctx context.Context, tenantID, profileID string) (string, error)
}

type AuthService struct {
	accountRepo        account.Repository
	credentialRepo     auth.Repository
	invitationRepo     invitation.Repository
	preferencesRepo    preferences.Repository
	tenantSettingsRepo TenantSettingsRepository
	storage            storage.Service
	eventBus           events.EventBus
	config             *app.Config
	redis              otpStore
	supabaseAuth       supabaseauth.Client
	// accountServiceRepo/credentialServiceRepo are the service-role (BYPASSRLS)
	// surfaces used by pre-authentication flows (login, OTP, e-mail availability)
	// that run before a JWT exists and are otherwise RLS-denied.
	accountServiceRepo    account.ServiceRepository
	credentialServiceRepo auth.ServiceRepository
	// otpLimiter aplica a cota POR CONTATO do /auth/otp/request (M14).
	otpLimiter        *OTPContactLimiter
	db                *database.PostgresDB
	virusScanner      virusscan.Scanner
	membershipRevoker pkgAuth.MembershipRevoker
	securityPolicySvc *SecurityPolicyService
	mfaSvc            *MFAService
	loginLimiter      *securityRateLimiter
	verifyEmailLimiter *securityRateLimiter
	portalActLimiter  *securityRateLimiter
}

// WithDB attaches the Postgres handle used for transactional FOR UPDATE locks.
func (s *AuthService) WithDB(db *database.PostgresDB) *AuthService {
	s.db = db
	return s
}

// WithVirusScanner attaches a malware scanner used to inspect uploaded avatars.
func (s *AuthService) WithVirusScanner(scanner virusscan.Scanner) *AuthService {
	s.virusScanner = scanner
	return s
}

// WithMembershipRevoker attaches a membership revoker for suspending sessions on deletion.
func (s *AuthService) WithMembershipRevoker(revoker pkgAuth.MembershipRevoker) *AuthService {
	s.membershipRevoker = revoker
	return s
}

// WithSecurityPolicyService attaches tenant 2FA enforcement lookup.
func (s *AuthService) WithSecurityPolicyService(svc *SecurityPolicyService) *AuthService {
	s.securityPolicySvc = svc
	return s
}

// WithMFAService attaches 2FA challenge/verification orchestration.
func (s *AuthService) WithMFAService(svc *MFAService) *AuthService {
	s.mfaSvc = svc
	return s
}

func ensureCredentialRecord(ctx context.Context, credRepo auth.ServiceRepository, acc *account.Account) {
	ensureCredentialRecordWithPassword(ctx, credRepo, acc, nil)
}

func ensureCredentialRecordWithPassword(ctx context.Context, credRepo auth.ServiceRepository, acc *account.Account, passwordConfigured *bool) {
	if credRepo == nil || acc == nil || acc.Individual == nil || !acc.Individual.IsActive {
		return
	}
	email := strings.ToLower(strings.TrimSpace(acc.Individual.Email))
	if acc.ID == "" || email == "" {
		return
	}
	if existing, err := credRepo.GetByAccountIDService(ctx, acc.ID); err == nil && existing != nil {
		return
	}
	if existing, err := credRepo.GetByEmailService(ctx, email); err == nil && existing != nil {
		return
	}
	role := strings.TrimSpace(acc.Individual.Role)
	if role == "" {
		role = "user"
	}
	pwHash := "supabase_managed"
	if passwordConfigured != nil && !*passwordConfigured {
		pwHash = "passwordless"
	}
	_ = credRepo.CreateService(ctx, &auth.Credential{
		AccountID:          acc.ID,
		Email:              email,
		PasswordHash:       pwHash,
		PasswordConfigured: passwordConfigured,
		Role:               role,
		CreatedAt:          time.Now(),
		UpdatedAt:          time.Now(),
	})
}

type otpStore interface {
	Set(ctx context.Context, key string, value interface{}, ttl time.Duration) error
	Get(ctx context.Context, key string) (string, error)
	Delete(ctx context.Context, keys ...string) error
	Exists(ctx context.Context, key string) (bool, error)
}

func NewAuthService(
	accRepo account.Repository,
	credRepo auth.Repository,
	inviteRepo invitation.Repository,
	prefsRepo preferences.Repository,
	tenantSettingsRepo TenantSettingsRepository,
	storageService storage.Service,
	eventBus events.EventBus,
	cfg *app.Config,
	redis otpStore,
	supabaseClient supabaseauth.Client,
	accountServiceRepo account.ServiceRepository,
	credentialServiceRepo auth.ServiceRepository,
) *AuthService {
	svc := &AuthService{
		accountRepo:           accRepo,
		credentialRepo:        credRepo,
		invitationRepo:        inviteRepo,
		preferencesRepo:       prefsRepo,
		tenantSettingsRepo:    tenantSettingsRepo,
		storage:               storageService,
		eventBus:              eventBus,
		config:                cfg,
		redis:                 redis,
		supabaseAuth:          supabaseClient,
		accountServiceRepo:    accountServiceRepo,
		credentialServiceRepo: credentialServiceRepo,
	}
	// M14: cota por contato do OTP. Usa o mesmo store do OTP (Redis quando
	// configurado) e cai para memória do processo quando não há.
	svc.otpLimiter = NewOTPContactLimiter(redis)
	svc.loginLimiter = newSecurityRateLimiter(redis, "auth:login_rl:", 10, 15*time.Minute)
	svc.verifyEmailLimiter = newSecurityRateLimiter(redis, "auth:ev_resend_rl:", 5, 15*time.Minute)
	svc.portalActLimiter = newSecurityRateLimiter(redis, "portal:act_rl:", 3, 15*time.Minute)
	return svc
}

// contactLimiter devolve o limitador por contato, criando um default em memória
// quando o serviço não passou pelo construtor (M14: a cota não pode depender de
// wiring — um AuthService montado à mão continua limitado).
func (s *AuthService) contactLimiter() *OTPContactLimiter {
	if s != nil && s.otpLimiter != nil {
		return s.otpLimiter
	}
	defaultOTPLimiterOnce.Do(func() { defaultOTPLimiter = NewOTPContactLimiter(nil) })
	return defaultOTPLimiter
}

var (
	defaultOTPLimiterOnce sync.Once
	defaultOTPLimiter     *OTPContactLimiter
)

func (s *AuthService) GetUserInfo(ctx context.Context, userID string) (*account.Account, error) {
	return s.accountRepo.GetByID(ctx, userID)
}

// ResolveHasPassword determina com segurança se a conta possui senha configurada,
// inclusive para registros legados do Postgres em que PasswordHash ("json:\"-\"")
// veio vazio e PasswordConfigured ainda é nil.
func (s *AuthService) ResolveHasPassword(ctx context.Context, acc *account.Account, cred *auth.Credential) bool {
	if cred == nil {
		return false
	}
	if cred.PasswordConfigured != nil {
		return *cred.PasswordConfigured
	}
	if cred.PasswordHash == "passwordless" {
		return false
	}
	if cred.PasswordHash != "" {
		return true
	}

	if acc == nil && cred.AccountID != "" && s != nil && s.accountServiceRepo != nil {
		acc, _ = s.accountServiceRepo.GetByIDService(ctx, cred.AccountID)
	}
	if s != nil && cred.AccountID != "" {
		if s.hasNonClientCompanyMembership(ctx, cred.AccountID) {
			return true
		}
	}

	email := credEmail(acc, cred)
	if email != "" && s != nil && s.supabaseAuth != nil {
		if subjChecker, ok := s.supabaseAuth.(userSubjectChecker); ok {
			exists, sub, err := subjChecker.GetUserSubjectSub(ctx, email)
			if err == nil {
				if !exists {
					return false
				}
				// Contas pré-cadastradas via EnsureClientAccount geram ID local no Postgres
				// antes de existir usuário no Cognito (sub Cognito diferente do account_id).
				if sub != "" && cred.AccountID != "" && sub != cred.AccountID {
					return false
				}
				return true
			}
		} else if existsChecker, ok := s.supabaseAuth.(userExistenceChecker); ok {
			if exists, err := existsChecker.HasUser(ctx, email); err == nil && !exists {
				return false
			}
		}
	}

	return cred.HasPassword()
}

func (s *AuthService) hasNonClientCompanyMembership(ctx context.Context, accountID string) bool {
	if s == nil || accountID == "" {
		return false
	}
	var companies []*account.Account
	var err error
	if s.accountServiceRepo != nil {
		if finder, ok := s.accountServiceRepo.(companiesByMemberServiceFinder); ok {
			companies, err = finder.GetCompaniesByMemberIDService(ctx, accountID)
		}
	}
	if err != nil || (len(companies) == 0 && s.accountRepo != nil) {
		companies, _ = s.accountRepo.GetCompaniesByMemberID(ctx, accountID)
	}
	for _, c := range companies {
		if c == nil || c.Company == nil || !c.Company.IsActive {
			continue
		}
		if !isClientMemberInCompany(c.Company, accountID) {
			return true
		}
	}
	return false
}

// GetAccountSecurityFlags devolve se a conta já possui senha definida e o estado de 2FA.
func (s *AuthService) GetAccountSecurityFlags(ctx context.Context, accountID string) (hasPassword bool, twoFactorEnabled bool, twoFactorMethod string) {
	if s == nil || strings.TrimSpace(accountID) == "" {
		return false, false, ""
	}
	var cred *auth.Credential
	if s.credentialServiceRepo != nil {
		cred, _ = s.credentialServiceRepo.GetByAccountIDService(ctx, accountID)
	}
	if cred == nil && s.credentialRepo != nil {
		cred, _ = s.credentialRepo.GetByAccountID(ctx, accountID)
	}
	if cred == nil {
		return false, false, ""
	}
	return s.ResolveHasPassword(ctx, nil, cred), cred.TwoFactorEnabled, cred.TwoFactorMethod
}

func (s *AuthService) UpdateUserInfo(ctx context.Context, userID string, updates map[string]interface{}) error {
	// First, fetch the account to ensure it exists
	acc, err := s.accountRepo.GetByID(ctx, userID)
	if err != nil {
		return err
	}
	if acc == nil {
		return errors.New("account not found")
	}

	// Capture banking-before-update para audit. Comparamos campo a
	// campo na hora de gravar a entry para que o log só liste o que
	// realmente mudou (sem inflar com diff vazio).
	var bankingBefore user.BankingInfo
	if acc.Individual != nil {
		bankingBefore = acc.Individual.Banking
	}

	// Currently, the account repository only has an Update method that takes a full account object
	// We'll update the fields on the object and save it
	bankingChanged := false
	if acc.Individual != nil {
		if val, ok := updates["individual.firstname"].(string); ok {
			acc.Individual.FirstName = val
		}
		if val, ok := updates["individual.lastname"].(string); ok {
			acc.Individual.LastName = val
		}
		if val, ok := updates["individual.phone"].(string); ok {
			acc.Individual.Phone = val
		}
		if val, ok := updates["individual.address"].(*user.Address); ok {
			acc.Individual.Address = *val
		}
		if val, ok := updates["individual.notifications"].(*user.Notifications); ok {
			acc.Individual.Notifications = *val
		}
		if val, ok := updates["individual.banking"].(*user.BankingInfo); ok && val != nil {
			// Re-valida no service como defesa em profundidade. Handler
			// já validou, mas o service pode ser chamado por outros
			// callers (ex.: webhook KYC futuro).
			if err := val.Validate(); err != nil {
				return err
			}
			acc.Individual.Banking = *val
			bankingChanged = true
		}
		// FullName logic
		acc.Individual.FullName = strings.TrimSpace(acc.Individual.FirstName + " " + acc.Individual.LastName)
	}

	if err := s.accountRepo.Update(ctx, acc); err != nil {
		return err
	}

	// Audit trail bancário (#463). Mudança em dados de repasse é
	// alvo clássico de fraude — auditoria é gate regulatório (LGPD +
	// PCI-like) e operacional (rastreio quando o usuário reclama
	// "alguém alterou minha conta"). LGPD: NUNCA gravar pix_key,
	// account number ou holder document inteiros. Em vez disso,
	// resumimos: tipo+último-4 (suficiente para o usuário identificar
	// "essa é a conta que eu mudei") e fingerprint hash (suficiente
	// para investigação determinar se duas mudanças apontam pra
	// mesma conta) — fingerprint não implementado aqui, mantemos
	// apenas tipo+last4 que já satisfaz o caso comum.
	if bankingChanged {
		audit.Record(ctx, audit.Entry{
			Action:     "auth.banking_updated",
			EntityType: "User",
			EntityID:   userID,
			Metadata: map[string]any{
				"before_summary": bankingSummary(bankingBefore),
				"after_summary":  bankingSummary(acc.Individual.Banking),
			},
		})
	}

	return nil
}

// bankingSummary produz um resumo seguro para audit log: tipo de
// dado preenchido + últimos 4 dígitos quando aplicável. Nunca expõe
// o valor completo da chave PIX ou número da conta. Issue #463 + LGPD.
func bankingSummary(b user.BankingInfo) map[string]any {
	summary := map[string]any{
		"has_bank_data": !b.IsEmpty(),
	}
	if b.BankCode != "" {
		summary["bank_code"] = b.BankCode // não é PII — código compe público
	}
	if b.AccountType != "" {
		summary["account_type"] = string(b.AccountType)
	}
	if b.Account != "" {
		summary["account_last4"] = lastN(b.Account, 4)
	}
	if b.PixKeyType != "" {
		summary["pix_key_type"] = string(b.PixKeyType)
	}
	if b.PixKey != "" {
		summary["pix_key_last4"] = lastN(b.PixKey, 4)
	}
	return summary
}

func lastN(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[len(s)-n:]
}

func (s *AuthService) loginLimiterOrDefault() *securityRateLimiter {
	if s.loginLimiter == nil {
		s.loginLimiter = newSecurityRateLimiter(s.redis, "auth:login_rl:", 10, 15*time.Minute)
	}
	return s.loginLimiter
}

func (s *AuthService) verifyEmailLimiterOrDefault() *securityRateLimiter {
	if s.verifyEmailLimiter == nil {
		s.verifyEmailLimiter = newSecurityRateLimiter(s.redis, "auth:ev_resend_rl:", 5, 15*time.Minute)
	}
	return s.verifyEmailLimiter
}

func (s *AuthService) portalActLimiterOrDefault() *securityRateLimiter {
	if s.portalActLimiter == nil {
		s.portalActLimiter = newSecurityRateLimiter(s.redis, "portal:act_rl:", 3, 15*time.Minute)
	}
	return s.portalActLimiter
}

func (s *AuthService) Login(ctx context.Context, req *auth.LoginRequest) (*auth.TokenPair, error) {
	return s.loginWithScope(ctx, req, false)
}

func (s *AuthService) PortalLogin(ctx context.Context, req *auth.LoginRequest) (*auth.TokenPair, error) {
	return s.loginWithScope(ctx, req, true)
}

func (s *AuthService) loginWithScope(ctx context.Context, req *auth.LoginRequest, isPortal bool) (*auth.TokenPair, error) {
	if s.supabaseAuth == nil {
		return nil, errors.New("supabase auth not configured")
	}

	emailLower := strings.ToLower(strings.TrimSpace(req.Email))
	if !s.loginLimiterOrDefault().Allowed(ctx, emailLower) {
		audit.Record(ctx, audit.Entry{
			Action:     "auth.login_rate_limited",
			EntityType: "auth",
			EntityID:   emailLower,
		})
		return nil, auth.ErrTooManyAttempts
	}

	session, err := s.supabaseAuth.SignInWithPassword(ctx, emailLower, req.Password)
	if err != nil {
		if upstream := wrapAuthUpstreamErr(err); upstream != nil {
			return nil, upstream
		}
		s.loginLimiterOrDefault().Record(ctx, emailLower)
		logger.FromContext(ctx).Warn("auth provider sign-in failed", "cause", err.Error())
		audit.Record(ctx, audit.Entry{
			Action:     "auth.login_failed",
			EntityType: "auth",
			EntityID:   emailLower,
			Metadata: map[string]any{
				"reason": "invalid_credentials",
				"portal": isPortal,
			},
		})
		return nil, errors.New("invalid credentials")
	}
	s.loginLimiterOrDefault().Reset(ctx, emailLower)

	var acc *account.Account
	if session.UserID != "" {
		acc, err = s.accountServiceRepo.GetByIDService(ctx, session.UserID)
		if err != nil {
			if upstream := wrapAuthUpstreamErr(err); upstream != nil {
				return nil, upstream
			}
			return nil, err
		}
	}
	if acc == nil && emailLower != "" {
		acc, err = s.accountServiceRepo.GetByIndividualEmailService(ctx, emailLower)
		if err != nil {
			if upstream := wrapAuthUpstreamErr(err); upstream != nil {
				return nil, upstream
			}
			return nil, err
		}
	}
	if acc == nil && session.UserID != "" {
		acc = &account.Account{
			ID:        session.UserID,
			Type:      account.AccountTypeIndividual,
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
			Individual: &user.User{
				ID:       session.UserID,
				Email:    emailLower,
				Role:     "user",
				IsActive: true,
			},
		}
		if err := s.accountServiceRepo.CreateService(ctx, acc); err != nil {
			return nil, err
		}
	}
	if acc == nil {
		return nil, errors.New("invalid credentials")
	}
	if acc.Individual != nil && !acc.Individual.IsActive {
		logger.Warn("auth.login_denied_inactive",
			"event", "auth.login_denied_inactive", "account_id", acc.ID)
		return nil, ErrAccountInactive
	}

	ensureCredentialRecord(ctx, s.credentialServiceRepo, acc)
	var cred *auth.Credential
	if s.credentialServiceRepo != nil {
		cred, _ = s.credentialServiceRepo.GetByAccountIDService(ctx, acc.ID)
	}

	if s.config != nil && s.config.RequireEmailVerification {
		if verifier, ok := s.supabaseAuth.(emailVerifier); ok {
			verified, verErr := verifier.IsEmailVerified(ctx, emailLower)
			if verErr != nil {
				return nil, ErrAuthUpstreamUnavailable
			}
			if !verified {
				if isNilOTPStore(s.redis) {
					return nil, ErrAuthUpstreamUnavailable
				}
				hasPending, _ := s.redis.Exists(ctx, codeKey(emailVerifyRedisPrefix, emailLower))
				if !hasPending && s.eventBus != nil && s.verifyEmailLimiterOrDefault().Allow(ctx, emailLower) {
					if code, codeErr := issueStoredCode(ctx, s.redis, emailVerifyRedisPrefix, emailLower, emailVerifyCodeTTL); codeErr == nil {
						_ = s.eventBus.Publish(ctx, domainEvents.EmailVerificationRequestedEvent{
							Email: emailLower,
							Code:  code,
						})
					}
				}
				audit.Record(ctx, audit.Entry{
					Action:     "auth.login_denied_unverified",
					EntityType: "auth",
					EntityID:   acc.ID,
					Metadata:   map[string]any{"reason": "email_not_verified"},
				})
				return nil, &EmailVerificationRequiredError{
					Email:       emailLower,
					MaskedEmail: maskEmailForDisplay(emailLower),
				}
			}
		}
	}

	if s.mfaSvc != nil {
		if mfaErr := s.mfaSvc.EvaluatePasswordLogin(ctx, acc, cred, session, isPortal, ""); mfaErr != nil {
			return nil, mfaErr
		}
	} else if session.ChallengeName != "" {
		return nil, auth.ErrMFARequired
	}

	tokens, err := s.issueFinalTokensFromSession(ctx, acc, session, isPortal)
	if err != nil {
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "auth.login_success",
		EntityType: "auth",
		EntityID:   acc.ID,
		Metadata:   map[string]any{"method": "password", "portal": isPortal},
	})
	return tokens, nil
}

func (s *AuthService) resolveProviderUserID(ctx context.Context, preferredID string, acc *account.Account) string {
	target := strings.TrimSpace(preferredID)
	if s != nil && s.supabaseAuth != nil && acc != nil && acc.Individual != nil && strings.TrimSpace(acc.Individual.Email) != "" {
		if resolver, ok := s.supabaseAuth.(cognitoUsernameResolver); ok {
			if resolved, found, err := resolver.ResolveCognitoUsernameByEmail(ctx, acc.Individual.Email); err == nil && found && resolved != "" {
				return resolved
			}
		}
	}
	return target
}

func (s *AuthService) issueFinalTokensFromSession(ctx context.Context, acc *account.Account, session *supabaseauth.Session, isPortal bool) (*auth.TokenPair, error) {
	if acc == nil || session == nil {
		return nil, errors.New("session required")
	}
	preferred := session.UserID
	if preferred == "" {
		preferred = acc.ID
	}
	targetUserID := s.resolveProviderUserID(ctx, preferred, acc)
	name := ""
	avatarURL := ""
	if acc.Individual != nil {
		name = acc.Individual.FullName
		avatarURL = acc.Individual.AvatarURL
	}
	appMeta := map[string]interface{}{
		"account_id":         acc.ID,
		"tenant_id":          acc.ID,
		"type":               string(acc.Type),
		"name":               name,
		"avatar_url":         avatarURL,
		"functional_role":    "",
		"permission":         "",
		"base_role":          "",
		"partner_tenant_ids": []string{},
	}
	if isPortal {
		appMeta["functional_role"] = "cliente"
		appMeta["permission"] = ""
	}
	if err := s.supabaseAuth.UpdateAppMetadata(ctx, targetUserID, appMeta); err != nil {
		if upstream := wrapAuthUpstreamErr(err); upstream != nil {
			return nil, upstream
		}
		return nil, err
	}
	refreshed, err := s.supabaseAuth.RefreshToken(ctx, session.RefreshToken)
	if err != nil {
		if upstream := wrapAuthUpstreamErr(err); upstream != nil {
			return nil, upstream
		}
		return nil, err
	}
	return &auth.TokenPair{
		AccessToken:  refreshed.AccessToken,
		RefreshToken: refreshed.RefreshToken,
	}, nil
}

func (s *AuthService) OAuthLogin(ctx context.Context, req *auth.OAuthLoginRequest) (*auth.TokenPair, error) {
	if s.supabaseAuth == nil {
		return nil, errors.New("supabase auth not configured")
	}

	session, err := s.supabaseAuth.RefreshToken(ctx, req.RefreshToken)
	if err != nil {
		if upstream := wrapAuthUpstreamErr(err); upstream != nil {
			return nil, upstream
		}
		return nil, err
	}

	acc, err := s.accountServiceRepo.GetByIDService(ctx, session.UserID)
	if err != nil {
		if upstream := wrapAuthUpstreamErr(err); upstream != nil {
			return nil, upstream
		}
		return nil, err
	}
	if acc == nil && strings.TrimSpace(session.Email) != "" {
		acc, err = s.accountServiceRepo.GetByIndividualEmailService(ctx, strings.ToLower(strings.TrimSpace(session.Email)))
		if err != nil {
			if upstream := wrapAuthUpstreamErr(err); upstream != nil {
				return nil, upstream
			}
			return nil, err
		}
	}
	if acc == nil {
		acc = &account.Account{
			ID:        session.UserID,
			Type:      account.AccountTypeIndividual,
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
			Individual: &user.User{
				ID:       session.UserID,
				Email:    session.Email,
				Role:     "user",
				IsActive: true,
			},
		}
		if err := s.accountServiceRepo.CreateService(ctx, acc); err != nil {
			return nil, err
		}
	}

	// P2/M7: mesma checagem do login por senha.
	if acc.Individual != nil && !acc.Individual.IsActive {
		logger.Warn("auth.login_denied_inactive",
			"event", "auth.login_denied_inactive", "account_id", acc.ID, "method", "oauth")
		return nil, ErrAccountInactive
	}
	ensureCredentialRecord(ctx, s.credentialServiceRepo, acc)
	var cred *auth.Credential
	if s.credentialServiceRepo != nil {
		cred, _ = s.credentialServiceRepo.GetByAccountIDService(ctx, acc.ID)
	}
	if s.mfaSvc != nil {
		if mfaErr := s.mfaSvc.EvaluatePasswordLogin(ctx, acc, cred, session, false, ""); mfaErr != nil {
			return nil, mfaErr
		}
	}

	tokens, err := s.issueFinalTokensFromSession(ctx, acc, session, false)
	if err != nil {
		return nil, err
	}

	return tokens, nil
}

// RefreshToken generates a new token pair from a valid refresh token.
// isPortal specifies if the request is coming from the portal endpoint.
// P2/M7 — sentinelas de vínculo/conta inativos. O handler mapeia para 403 (e não
// 500/400) para que a UI distinga "bloqueado" de "erro interno".
var (
	ErrAccountInactive         = auth.ErrAccountInactive
	ErrMembershipInactive      = errors.New("membership suspended")
	ErrPortalRefreshForbidden  = errors.New("portal refresh requires client role")
	ErrAuthUpstreamUnavailable = errors.New("auth upstream unavailable")
)

// PartialRefreshUpstreamError preserves a rotated TokenPair issued by GoTrue
// when a post-rotation step encounters an upstream/DB unavailability so HTTP
// handlers can still write the new cookie instead of dropping a single-use token.
type PartialRefreshUpstreamError struct {
	Tokens *auth.TokenPair
	Err    error
}

func (e *PartialRefreshUpstreamError) Error() string {
	return e.Err.Error()
}

func (e *PartialRefreshUpstreamError) Unwrap() error {
	return e.Err
}

func wrapAuthUpstreamErr(err error) error {
	if supabaseauth.IsUpstreamUnavailable(err) || database.IsTimeout(err) {
		return fmt.Errorf("%w: %v", ErrAuthUpstreamUnavailable, err)
	}
	return nil
}

func (s *AuthService) RefreshToken(ctx context.Context, refreshTokenStr string, isPortal ...bool) (*auth.TokenPair, error) {
	if s.supabaseAuth == nil {
		return nil, errors.New("supabase auth not configured")
	}

	session, err := s.supabaseAuth.RefreshToken(ctx, refreshTokenStr)
	if err != nil {
		if upstream := wrapAuthUpstreamErr(err); upstream != nil {
			return nil, upstream
		}
		return nil, err
	}

	// Checa se a conta pessoal foi anonimizada/desativada em TODOS os contextos
	// (portal e operador) antes de renovar a sessão.
	// Portal (/auth/portal/refresh) exige functional_role="cliente" e impede
	// que operadores removidos/rebaixados renovem tokens antigos ignorando
	// assertMembershipOnRefresh.
	portal := len(isPortal) > 0 && isPortal[0]
	checkErr := s.assertAccountActiveOnRefresh(ctx, session)
	if checkErr == nil && portal {
		tok, ok := accessTokenContext(session.AccessToken)
		perm := strings.ToLower(strings.TrimSpace(tok.Permission))
		role := strings.ToLower(strings.TrimSpace(tok.FunctionalRole))
		if !ok || role != "cliente" || (perm != "" && perm != "member" && perm != "cliente") {
			logger.Warn("auth.portal_refresh_denied_non_client",
				"event", "auth.portal_refresh_denied_non_client",
				"user_id", session.UserID,
				"token_role", tok.FunctionalRole,
				"token_permission", tok.Permission)
			return nil, ErrPortalRefreshForbidden
		}
	}
	if checkErr == nil && !portal {
		checkErr = s.assertMembershipOnRefresh(ctx, session)
	}
	if checkErr != nil {
		if upstream := wrapAuthUpstreamErr(checkErr); upstream != nil {
			return nil, &PartialRefreshUpstreamError{
				Tokens: &auth.TokenPair{
					AccessToken:  session.AccessToken,
					RefreshToken: session.RefreshToken,
				},
				Err: upstream,
			}
		}
		return nil, checkErr
	}

	return &auth.TokenPair{
		AccessToken:  session.AccessToken,
		RefreshToken: session.RefreshToken,
	}, nil
}

func (s *AuthService) SwitchContext(ctx context.Context, userID, companyID, refreshToken string) (*auth.TokenPair, error) {
	if s.supabaseAuth == nil {
		return nil, errors.New("supabase auth not configured")
	}

	// 1. Verify User via service pool when wired so RLS doesn't hide rows when
	// context carries no tenant or differs from the target company.
	userAcc, err := s.getAccountForRefresh(ctx, userID)
	if err != nil {
		return nil, err
	}
	if userAcc == nil {
		return nil, errors.New("user not found")
	}
	if userAcc.Individual != nil && !userAcc.Individual.IsActive {
		return nil, ErrAccountInactive
	}

	// 2 & 3. Verify company membership and persist lazy role defaults inside a
	// transaction with SELECT ... FOR UPDATE so concurrent member updates cannot be overwritten.
	var (
		permission     = "member"
		functionalRole string
	)
	switchTxFn := func(txCtx context.Context) error {
		var companyAcc *account.Account
		if s.accountServiceRepo != nil {
			companyAcc, err = getAccountForUpdateService(txCtx, s.accountServiceRepo, companyID)
		} else {
			companyAcc, err = getAccountForUpdate(txCtx, s.accountRepo, companyID)
		}
		if err != nil {
			return err
		}
		if companyAcc == nil || companyAcc.Type != account.AccountTypeCompany || companyAcc.Company == nil {
			return errors.New("company not found")
		}

		isMember := false
		memberActive := false
		memberIndex := -1
		for i, member := range companyAcc.Company.Members {
			if member.AccountID == userID {
				isMember = true
				memberActive = member.Active()
				permission = member.Profile
				functionalRole = member.FunctionalRole
				memberIndex = i
				break
			}
		}
		if !isMember && strings.TrimSpace(companyAcc.Company.OwnerID) == userID {
			isMember = true
			memberActive = true
			permission = "owner"
			functionalRole = "admin"
		}
		if !isMember {
			return errors.New("user is not a member of this company")
		}

		// P2/M7: vínculo suspenso não recebe token novo. Sem isto, o usuário
		// suspenso voltaria a entrar trocando de contexto (a marca de revogação
		// cobre o token vigente, não a emissão de um novo).
		if !memberActive {
			audit.Record(txCtx, audit.Entry{
				Action:     "auth.switch_context_denied_inactive_member",
				EntityType: "company_member",
				EntityID:   userID,
				Metadata:   map[string]any{"company_id": companyID},
			})
			logger.Warn("auth.switch_context_denied_inactive_member",
				"event", "auth.switch_context_denied_inactive_member",
				"company_id", companyID, "account_id", userID)
			return ErrMembershipInactive
		}

		dirty := false
		if permission == "owner" && functionalRole != "admin" {
			functionalRole = "admin"
			if memberIndex != -1 {
				companyAcc.Company.Members[memberIndex].FunctionalRole = "admin"
				dirty = true
			}
		}
		if functionalRole == "" {
			if s.tenantSettingsRepo != nil {
				defRole, err := s.tenantSettingsRepo.GetDefaultRole(txCtx, companyID)
				if err != nil {
					return fmt.Errorf("resolve default role: %w", err)
				}
				functionalRole = defRole
			}
			if functionalRole == "" {
				functionalRole = "corretor"
			}
			if memberIndex != -1 {
				companyAcc.Company.Members[memberIndex].FunctionalRole = functionalRole
				dirty = true
			}
		}
		if dirty {
			companyAcc.UpdatedAt = time.Now()
			if s.accountServiceRepo != nil {
				return s.accountServiceRepo.UpdateService(txCtx, companyAcc)
			}
			return s.accountRepo.Update(txCtx, companyAcc)
		}
		return nil
	}

	if s.db != nil && s.accountServiceRepo != nil {
		if err := s.db.RunInServiceContext(ctx, switchTxFn); err != nil {
			return nil, err
		}
	} else if err := runInAccountTx(ctx, s.db, switchTxFn); err != nil {
		return nil, err
	}

	// Papel BASE do perfil de acesso: quando o membro tem um perfil
	// personalizado (`cr_…`), o token leva também o papel do catálogo de onde ele
	// partiu. É o que faz um perfil "Gestor Comercial" (base gestor) enxergar o
	// tenant inteiro como o gestor enxerga — sem isso, o id do perfil não casa
	// com nenhum papel e o usuário fica recortado pela própria carteira
	// (incidente de 2026-09-21).
	baseRole := ""
	if pkgAuth.IsAccessProfileID(functionalRole) && s.tenantSettingsRepo != nil {
		resolved, err := s.tenantSettingsRepo.GetAccessProfileBaseRole(ctx, companyID, functionalRole)
		if err != nil {
			return nil, fmt.Errorf("resolve access profile base role: %w", err)
		}
		baseRole = resolved
	}

	if s.securityPolicySvc != nil && strings.ToLower(strings.TrimSpace(functionalRole)) != "cliente" {
		policy, perr := s.securityPolicySvc.Get(ctx, companyID)
		if perr != nil {
			return nil, perr
		}
		if policy.Require2FA {
			var cred *auth.Credential
			if s.credentialServiceRepo != nil {
				cred, _ = s.credentialServiceRepo.GetByAccountIDService(ctx, userID)
			}
			if cred == nil || !cred.TwoFactorEnabled {
				return nil, auth.ErrCompanyRequires2FA
			}
		}
	}

	name := ""
	avatarURL := ""
	if userAcc.Individual != nil {
		name = userAcc.Individual.FullName
		avatarURL = userAcc.Individual.AvatarURL
	}

	appMeta := map[string]interface{}{
		// P2/M9: identidade (conta local) e tenant são coisas diferentes — é
		// exatamente aqui que elas se separam para o `cliente` convidado por uma
		// empresa (antes a identidade dele virava o id da empresa).
		"account_id":         userID,
		"tenant_id":          companyID,
		"permission":         permission,
		"functional_role":    functionalRole,
		"base_role":          baseRole,
		"type":               string(userAcc.Type),
		"partner_tenant_ids": []string{},
		"name":               name,
		"avatar_url":         avatarURL,
	}
	providerTarget := s.resolveProviderUserID(ctx, userID, userAcc)
	if err := s.supabaseAuth.UpdateAppMetadata(ctx, providerTarget, appMeta); err != nil {
		if upstream := wrapAuthUpstreamErr(err); upstream != nil {
			return nil, upstream
		}
		return nil, err
	}

	refreshed, err := s.supabaseAuth.RefreshToken(ctx, refreshToken)
	if err != nil {
		return nil, err
	}

	// Audit company.switched (#468 + gap J09 #466). Multi-tenant trocando
	// de workspace — útil para reconstituir contexto de auditoria
	// ("usuário operou no tenant X às 14h, mudou para Y às 14:30").
	audit.Record(ctx, audit.Entry{
		Action:     "company.switched",
		EntityType: "auth",
		EntityID:   userID,
		After: map[string]any{
			"tenant_id":       companyID,
			"functional_role": functionalRole,
			"permission":      permission,
		},
	})

	return &auth.TokenPair{
		AccessToken:  refreshed.AccessToken,
		RefreshToken: refreshed.RefreshToken,
	}, nil
}

// UpdateProfile updates the individual user profile. FirstName/LastName are
// sanitized and validated up-front because they feed Contract.Signatories.Name
// later, which must match the Clicksign v3 signer-name rules (no digits, ≥2
// chars). Catching it here means the customer sees a clear toast at edit
// time instead of an opaque failure weeks later when the contract is sent
// for signature.
func (s *AuthService) UpdateProfile(ctx context.Context, accountID string, req *user.User) error {
	first := pkgvalidation.SanitizePersonName(req.FirstName)
	last := pkgvalidation.SanitizePersonName(req.LastName)
	if err := pkgvalidation.ValidatePersonName(first, "Nome"); err != nil {
		return err
	}
	if err := pkgvalidation.ValidatePersonName(last, "Sobrenome"); err != nil {
		return err
	}

	acc, err := s.accountRepo.GetByID(ctx, accountID)
	if err != nil {
		return err
	}
	if acc == nil || acc.Individual == nil {
		return errors.New("account not found or not an individual")
	}

	// Snapshot pré-mutação para o audit diff. Capturamos só campos não-PII
	// — phone, bio, avatar — sem documento ou banking que (quando vierem
	// no PR #463) precisam ser tratados com flag PII separada.
	beforeSnap := audit.Snapshot(acc.Individual,
		"first_name", "last_name", "phone", "bio", "avatar_url",
	)

	acc.Individual.FirstName = first
	acc.Individual.LastName = last
	acc.Individual.FullName = first + " " + last
	acc.Individual.Phone = req.Phone
	acc.Individual.Bio = req.Bio
	if req.AvatarURL != "" {
		acc.Individual.AvatarURL = req.AvatarURL
	}
	acc.UpdatedAt = time.Now()

	if err := s.accountRepo.Update(ctx, acc); err != nil {
		return err
	}

	// Audit user.profile_updated (#468). Cobre rastreio de mudanças de
	// dados básicos do perfil. Mudanças de banking (issue #463 — virão
	// no Sprint 2) terão ação separada user.banking_updated com Metadata
	// PII flag para mascaramento no frontend (#473).
	audit.Record(ctx, audit.Entry{
		Action:     "user.profile_updated",
		EntityType: "auth",
		EntityID:   accountID,
		Before:     beforeSnap,
		After: audit.Snapshot(acc.Individual,
			"first_name", "last_name", "phone", "bio", "avatar_url",
		),
	})
	return nil
}

func normalizePhone(phone string) string {
	p := strings.TrimSpace(phone)
	if p == "" {
		return ""
	}
	hasPlus := strings.HasPrefix(p, "+")

	digits := make([]rune, 0, len(p))
	for _, r := range p {
		if r >= '0' && r <= '9' {
			digits = append(digits, r)
		}
	}
	if len(digits) == 0 {
		return ""
	}
	if hasPlus {
		return "+" + string(digits)
	}
	return string(digits)
}

func (s *AuthService) lookupClientByContact(ctx context.Context, contact string) (*account.Account, error) {
	if strings.Contains(contact, "@") {
		if s.credentialServiceRepo != nil {
			cred, err := s.credentialServiceRepo.GetByEmailService(ctx, contact)
			if err != nil {
				return nil, err
			}
			if cred != nil && s.accountServiceRepo != nil {
				return s.accountServiceRepo.GetByIDService(ctx, cred.AccountID)
			}
		}
		if s.accountServiceRepo != nil {
			return s.accountServiceRepo.GetByIndividualEmailService(ctx, contact)
		}
		return nil, nil
	}
	return s.accountServiceRepo.GetByIndividualPhoneService(ctx, contact)
}

// recordUnknownContactSkip registra (log + audit) um pedido de OTP descartado
// porque o contato não tem conta de portal. A resposta HTTP continua genérica
// de sucesso — o cliente não descobre se o e-mail existe —, mas o operador
// passa a enxergar o descarte: era o único caminho do fluxo que devolvia 200 e
// não deixava rastro nenhum.
func (s *AuthService) recordUnknownContactSkip(ctx context.Context, contact, method string) {
	contactHash := contactRateLimitKey(contact)
	audit.Record(ctx, audit.Entry{
		Action:     "auth.otp_skipped_unknown_contact",
		EntityType: "auth",
		EntityID:   contactHash,
		Metadata: map[string]any{
			"method":       method,
			"reason":       "unknown_contact",
			"contact_hash": contactHash,
		},
	})
	logger.Info("auth.otp_skipped_unknown_contact",
		"event", "auth.otp_skipped_unknown_contact", "method", method,
		"contact_hash", contactHash)
}

// RequestOTP generates a 6-digit OTP, stores it in Redis, and emits an event.
func (s *AuthService) RequestOTP(ctx context.Context, contact, method string) error {
	if s.supabaseAuth == nil {
		return errors.New("supabase auth not configured")
	}

	contact = strings.TrimSpace(contact)

	// M14: cota POR CONTATO antes de qualquer envio. O limite de borda é por IP;
	// este é o que protege o titular (e o custo de envio) quando o atacante
	// rotaciona IP mantendo o alvo. `contactLimiter()` nunca devolve nil: um
	// serviço montado fora do construtor continua com a cota valendo (a proteção
	// não depende de wiring).
	if limiter := s.contactLimiter(); !limiter.Allow(ctx, contact) {
		limit, window := limiter.Limit()
		audit.Record(ctx, audit.Entry{
			Action:     "auth.otp_rate_limited",
			EntityType: "auth",
			EntityID:   contactRateLimitKey(contact),
			Metadata: map[string]any{
				"method":       method,
				"limit":        limit,
				"window":       window.String(),
				"contact_hash": contactRateLimitKey(contact),
				"reason":       "contact_rate_limit",
			},
		})
		logger.Warn("auth.otp_rate_limited",
			"event", "auth.otp_rate_limited", "method", method,
			"limit", limit, "window", window.String())
		return ErrOTPRateLimited
	}

	if method == "email" {
		emailLower := strings.ToLower(strings.TrimSpace(contact))
		acc, err := s.lookupClientByContact(ctx, emailLower)
		if err != nil {
			return errors.New("failed to process request")
		}
		if acc == nil || (acc.Individual != nil && !acc.Individual.IsActive) {
			// Contato desconhecido ou inativo: resposta genérica sem disparo de código.
			s.recordUnknownContactSkip(ctx, contact, method)
			return nil
		}
		if s.hasNonClientCompanyMembership(ctx, acc.ID) {
			contactHash := contactRateLimitKey(contact)
			audit.Record(ctx, audit.Entry{
				Action:     "auth.otp_skipped_non_client_account",
				EntityType: "auth",
				EntityID:   contactHash,
				Metadata: map[string]any{
					"method":       method,
					"reason":       "non_client_membership",
					"contact_hash": contactHash,
				},
			})
			logger.Warn("auth.otp_skipped_non_client_account",
				"event", "auth.otp_skipped_non_client_account",
				"method", method, "contact_hash", contactHash)
			return nil
		}
		if s.eventBus == nil {
			return errors.New("event bus unavailable, cannot deliver OTP")
		}
		if _, usesCognitoBridge := s.supabaseAuth.(otpSessionIssuer); usesCognitoBridge {
			code, codeErr := issueStoredCode(ctx, s.redis, portalOTPRedisPrefix, emailLower, portalOTPCodeTTL)
			if codeErr != nil {
				return codeErr
			}
			return s.eventBus.Publish(ctx, domainEvents.OTPRequestedEvent{
				Contact: emailLower,
				Method:  method,
				Code:    code,
			})
		}
		code, err := s.supabaseAuth.GenerateEmailOTP(ctx, contact)
		if err != nil {
			return err
		}
		return s.eventBus.Publish(ctx, domainEvents.OTPRequestedEvent{
			Contact: contact,
			Method:  method,
			Code:    code,
		})
	}
	if method == "whatsapp" {
		if _, usesCognitoBridge := s.supabaseAuth.(otpSessionIssuer); usesCognitoBridge {
			return errors.New("envio de código por WhatsApp indisponível neste ambiente; utilize o envio por e-mail")
		}
		phone := normalizePhone(contact)

		// M14 — gate de existência: só envia para contato que JÁ é cliente (conta
		// criada pelo convite/ensure-client). Antes, o ramo WhatsApp mandava o OTP
		// com `create_user=true` para qualquer número — o Supabase criava usuário
		// para telefone arbitrário, pagando envio e poluindo a base.
		//
		// Contato desconhecido recebe a MESMA resposta genérica de sucesso (não
		// confirma existência e não gera custo).
		acc, err := s.lookupClientByContact(ctx, phone)
		if err != nil {
			return errors.New("failed to process request")
		}
		if acc == nil || (acc.Individual != nil && !acc.Individual.IsActive) {
			s.recordUnknownContactSkip(ctx, contact, method)
			return nil
		}
		if s.hasNonClientCompanyMembership(ctx, acc.ID) {
			contactHash := contactRateLimitKey(contact)
			audit.Record(ctx, audit.Entry{
				Action:     "auth.otp_skipped_non_client_account",
				EntityType: "auth",
				EntityID:   contactHash,
				Metadata: map[string]any{
					"method":       method,
					"reason":       "non_client_membership",
					"contact_hash": contactHash,
				},
			})
			logger.Warn("auth.otp_skipped_non_client_account",
				"event", "auth.otp_skipped_non_client_account",
				"method", method, "contact_hash", contactHash)
			return nil
		}
		// `create_user=false`: a conta já existe, então o Supabase não deve criar
		// outra identidade para o mesmo telefone.
		return s.supabaseAuth.SendOTP(ctx, "", phone, "whatsapp", false)
	}
	return errors.New("unsupported otp method")
}

// VerifyOTP validates the code and returns a token.
func (s *AuthService) VerifyOTP(ctx context.Context, contact, code string) (*auth.TokenPair, error) {
	if s.supabaseAuth == nil {
		return nil, errors.New("supabase auth not configured")
	}

	var sess *supabaseauth.Session
	var err error
	var preloadedAcc *account.Account
	usedEmailOTP := false
	otpMethod := "email"

	if issuer, usesCognitoBridge := s.supabaseAuth.(otpSessionIssuer); usesCognitoBridge {
		if !strings.Contains(contact, "@") {
			return nil, errors.New("invalid or expired code")
		}
		emailLower := strings.ToLower(strings.TrimSpace(contact))
		if err = verifyStoredCodeAtomic(ctx, s.redis, portalOTPRedisPrefix, emailLower, code, portalOTPCodeTTL); err == nil {
			usedEmailOTP = true
			if s.credentialServiceRepo != nil {
				if cred, cerr := s.credentialServiceRepo.GetByEmailService(ctx, emailLower); cerr == nil && cred != nil {
					preloadedAcc, _ = s.accountServiceRepo.GetByIDService(ctx, cred.AccountID)
				}
			}
			if preloadedAcc == nil {
				preloadedAcc, _ = s.accountServiceRepo.GetByIndividualEmailService(ctx, emailLower)
			}
			if preloadedAcc != nil && preloadedAcc.Individual != nil && !preloadedAcc.Individual.IsActive {
				return nil, ErrAccountInactive
			}
			if preloadedAcc != nil && s.hasNonClientCompanyMembership(ctx, preloadedAcc.ID) {
				contactHash := contactRateLimitKey(emailLower)
				audit.Record(ctx, audit.Entry{
					Action:     "auth.otp_denied_non_client_account",
					EntityType: "auth",
					EntityID:   preloadedAcc.ID,
					Metadata: map[string]any{
						"method":       otpMethod,
						"contact_hash": contactHash,
					},
				})
				logger.Warn("auth.otp_denied_non_client_account",
					"event", "auth.otp_denied_non_client_account",
					"method", otpMethod, "contact_hash", contactHash)
				return nil, errors.New("invalid or expired code")
			}
			if verifier, ok := s.supabaseAuth.(emailVerifier); ok {
				_ = verifier.MarkEmailVerified(ctx, emailLower)
			}
			markLocalCredentialVerified(ctx, s.credentialServiceRepo, emailLower)
			if preloadedAcc != nil && s.credentialServiceRepo != nil && s.mfaSvc != nil {
				cred, _ := s.credentialServiceRepo.GetByAccountIDService(ctx, preloadedAcc.ID)
				if mfaErr := s.mfaSvc.EvaluatePortalOTPLogin(ctx, preloadedAcc, cred, otpMethod); mfaErr != nil {
					return nil, mfaErr
				}
			}
			sess, err = issuer.IssueSessionForVerifiedOTP(ctx, emailLower)
		}
	} else if strings.Contains(contact, "@") {
		usedEmailOTP = true
		sess, err = s.supabaseAuth.VerifyOTP(ctx, "email", contact, "", code)
	} else {
		otpMethod = "whatsapp"
		phone := normalizePhone(contact)
		sess, err = s.supabaseAuth.VerifyOTP(ctx, "whatsapp", "", phone, code)
		if err != nil {
			otpMethod = "sms"
			sess, err = s.supabaseAuth.VerifyOTP(ctx, "sms", "", phone, code)
		}
	}
	if err != nil || sess == nil {
		audit.Record(ctx, audit.Entry{
			Action:     "auth.otp_failed",
			EntityType: "auth",
			EntityID:   strings.ToLower(strings.TrimSpace(contact)),
			Metadata: map[string]any{
				"reason": "invalid_or_expired",
			},
		})
		return nil, errors.New("invalid or expired code")
	}

	acc := preloadedAcc
	if acc == nil {
		acc, err = s.accountServiceRepo.GetByIDService(ctx, sess.UserID)
		if err != nil {
			return nil, err
		}
	}
	if acc == nil {
		if cred, cerr := s.credentialServiceRepo.GetByEmailService(ctx, sess.Email); cerr == nil && cred != nil {
			if existing, eerr := s.accountServiceRepo.GetByIDService(ctx, cred.AccountID); eerr == nil && existing != nil {
				acc = existing
			}
		}
	}
	if acc == nil {
		audit.Record(ctx, audit.Entry{
			Action:     "auth.otp_denied_unknown_account",
			EntityType: "auth",
			EntityID:   contactRateLimitKey(contact),
			Metadata: map[string]any{
				"method": otpMethod,
			},
		})
		return nil, errors.New("invalid or expired code")
	}

	if acc.Individual != nil && !acc.Individual.IsActive {
		return nil, ErrAccountInactive
	}
	if s.hasNonClientCompanyMembership(ctx, acc.ID) {
		contactHash := contactRateLimitKey(contact)
		audit.Record(ctx, audit.Entry{
			Action:     "auth.otp_denied_non_client_account",
			EntityType: "auth",
			EntityID:   acc.ID,
			Metadata: map[string]any{
				"method":       otpMethod,
				"contact_hash": contactHash,
			},
		})
		logger.Warn("auth.otp_denied_non_client_account",
			"event", "auth.otp_denied_non_client_account",
			"method", otpMethod, "contact_hash", contactHash)
		return nil, errors.New("invalid or expired code")
	}
	passwordless := false
	ensureCredentialRecordWithPassword(ctx, s.credentialServiceRepo, acc, &passwordless)
	if usedEmailOTP && acc.Individual != nil && acc.Individual.Email != "" {
		markLocalCredentialVerified(ctx, s.credentialServiceRepo, strings.ToLower(strings.TrimSpace(acc.Individual.Email)))
	}
	if s.credentialServiceRepo != nil {
		if cred, _ := s.credentialServiceRepo.GetByAccountIDService(ctx, acc.ID); cred != nil {
			if cred.PasswordConfigured == nil && !s.ResolveHasPassword(ctx, acc, cred) {
				configured := false
				cred.PasswordConfigured = &configured
				cred.PasswordHash = "passwordless"
				_ = persistCredential(ctx, s.credentialServiceRepo, cred)
			}
			if _, usesCognitoBridge := s.supabaseAuth.(otpSessionIssuer); !usesCognitoBridge && s.mfaSvc != nil {
				if mfaErr := s.mfaSvc.EvaluatePortalOTPLogin(ctx, acc, cred, otpMethod); mfaErr != nil {
					return nil, mfaErr
				}
			}
		}
	}

	tokens, err := s.issueFinalTokensFromSession(ctx, acc, sess, true)
	if err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "auth.login_success",
		EntityType: "auth",
		EntityID:   acc.ID,
		Metadata: map[string]any{
			"email":  sess.Email,
			"method": "otp",
			"portal": true,
		},
	})

	return tokens, nil
}

const (
	portalActRedisPrefix = "auth:portal_act:"
	portalActCodeTTL     = 15 * time.Minute
)

// RequestPortalActivation envia código de 6 dígitos para clientes pré-cadastrados que ainda não configuraram senha.
// Retorna sempre sucesso (salvo 429) para impedir enumeração de contas.
func (s *AuthService) RequestPortalActivation(ctx context.Context, email string) error {
	emailLower := strings.ToLower(strings.TrimSpace(email))
	if emailLower == "" {
		return errors.New("email is required")
	}
	if !s.portalActLimiterOrDefault().Allow(ctx, emailLower) {
		return ErrOTPRateLimited
	}
	if s.accountServiceRepo == nil {
		return nil
	}
	acc, err := s.accountServiceRepo.GetByIndividualEmailService(ctx, emailLower)
	if err != nil {
		return err
	}
	if acc == nil || (acc.Individual != nil && !acc.Individual.IsActive) {
		return nil
	}
	var cred *auth.Credential
	if s.credentialServiceRepo != nil {
		cred, _ = s.credentialServiceRepo.GetByAccountIDService(ctx, acc.ID)
	}
	isClientRole := acc.Individual != nil && (strings.EqualFold(acc.Individual.Role, "client") || strings.EqualFold(acc.Individual.Role, "cliente") || strings.EqualFold(acc.Individual.Role, "user"))
	if !isClientRole || s.hasNonClientCompanyMembership(ctx, acc.ID) {
		return nil
	}
	pending := false
	if cred != nil {
		pending = !s.ResolveHasPassword(ctx, acc, cred)
	} else {
		var perr error
		pending, perr = isPasswordActivationPending(ctx, s.supabaseAuth, isClientRole, cred, emailLower)
		if perr != nil {
			return nil
		}
	}
	if !pending {
		return nil
	}
	if isNilOTPStore(s.redis) {
		return ErrAuthUpstreamUnavailable
	}
	code, err := issueStoredCode(ctx, s.redis, portalActRedisPrefix, emailLower, portalActCodeTTL)
	if err != nil {
		return err
	}
	if s.eventBus == nil {
		return errors.New("event bus unavailable")
	}
	return s.eventBus.Publish(ctx, domainEvents.PortalActivationRequestedEvent{
		Email: emailLower,
		Code:  code,
	})
}

// ConfirmPortalActivation valida o código de ativação por e-mail, define a senha definitiva do cliente e retorna sessão do Portal.
func (s *AuthService) ConfirmPortalActivation(ctx context.Context, email, code, password string) (*auth.TokenPair, error) {
	if s.supabaseAuth == nil {
		return nil, errors.New("auth provider not configured")
	}
	emailLower := strings.ToLower(strings.TrimSpace(email))
	if emailLower == "" {
		return nil, errors.New("email is required")
	}
	if !s.portalActLimiterOrDefault().Allow(ctx, emailLower) {
		return nil, ErrOTPRateLimited
	}
	if err := auth.ValidatePasswordComplexity(password); err != nil {
		return nil, err
	}
	if isNilOTPStore(s.redis) {
		return nil, ErrAuthUpstreamUnavailable
	}
	if err := verifyStoredCodeAtomic(ctx, s.redis, portalActRedisPrefix, emailLower, code, portalActCodeTTL); err != nil {
		return nil, auth.ErrInvalidVerificationCode
	}

	acc, err := s.accountServiceRepo.GetByIndividualEmailService(ctx, emailLower)
	if err != nil {
		return nil, err
	}
	if acc == nil {
		return nil, errors.New("account not eligible for activation")
	}
	if acc.Individual != nil && !acc.Individual.IsActive {
		return nil, ErrAccountInactive
	}
	var cred *auth.Credential
	if s.credentialServiceRepo != nil {
		cred, _ = s.credentialServiceRepo.GetByAccountIDService(ctx, acc.ID)
	}
	isClientRole := acc.Individual != nil && (strings.EqualFold(acc.Individual.Role, "client") || strings.EqualFold(acc.Individual.Role, "cliente") || strings.EqualFold(acc.Individual.Role, "user"))
	if !isClientRole || s.hasNonClientCompanyMembership(ctx, acc.ID) {
		return nil, errors.New("account not eligible for activation")
	}
	pending := false
	if cred != nil {
		pending = !s.ResolveHasPassword(ctx, acc, cred)
	} else {
		var perr error
		pending, perr = isPasswordActivationPending(ctx, s.supabaseAuth, isClientRole, cred, emailLower)
		if perr != nil {
			return nil, ErrAuthUpstreamUnavailable
		}
	}
	if !pending {
		return nil, errors.New("account already activated")
	}

	if act, ok := s.supabaseAuth.(userActivator); ok {
		if _, err := act.ActivateUserWithPassword(ctx, emailLower, password); err != nil {
			return nil, err
		}
	} else {
		_, signUpErr := s.supabaseAuth.SignUp(ctx, emailLower, password)
		if errors.Is(signUpErr, auth.ErrEmailAlreadyExists) {
			if err := s.supabaseAuth.UpdateUserPassword(ctx, acc.ID, password); err != nil {
				return nil, err
			}
		} else if signUpErr != nil {
			return nil, signUpErr
		}
	}

	now := time.Now()
	configured := true
	if cred == nil {
		cred = &auth.Credential{
			ID:                 acc.ID,
			AccountID:          acc.ID,
			Email:              emailLower,
			IsVerified:         true,
			PasswordConfigured: &configured,
			Role:               "user",
			CreatedAt:          now,
			UpdatedAt:          now,
		}
		if s.credentialServiceRepo != nil {
			_ = s.credentialServiceRepo.CreateService(ctx, cred)
		}
	} else {
		cred.IsVerified = true
		cred.PasswordConfigured = &configured
		cred.UpdatedAt = now
		_ = persistCredential(ctx, s.credentialServiceRepo, cred)
	}

	sess, err := s.supabaseAuth.SignInWithPassword(ctx, emailLower, password)
	if err != nil {
		return nil, err
	}
	if s.mfaSvc != nil {
		if mfaErr := s.mfaSvc.EvaluatePasswordLogin(ctx, acc, cred, sess, true, ""); mfaErr != nil {
			return nil, mfaErr
		}
	}

	tokens, err := s.issueFinalTokensFromSession(ctx, acc, sess, true)
	if err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "auth.portal_account_activated",
		EntityType: "auth",
		EntityID:   acc.ID,
		Metadata:   map[string]any{"email": maskEmailForDisplay(emailLower)},
	})
	return tokens, nil
}

// EnsureClientAccount checks if an account exists for the email/phone. If not, creates it.
func (s *AuthService) EnsureClientAccount(ctx context.Context, email, name, phone string) (string, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	// Check if exists by email
	cred, err := s.credentialServiceRepo.GetByEmailService(ctx, email)
	if err == nil && cred != nil {
		if cred.PasswordConfigured == nil && !s.ResolveHasPassword(ctx, nil, cred) {
			configured := false
			cred.PasswordConfigured = &configured
			cred.PasswordHash = "passwordless"
			_ = persistCredential(ctx, s.credentialServiceRepo, cred)
		}
		return cred.AccountID, nil
	}

	// If not exists, create Account
	nameParts := strings.Fields(name)
	firstName, lastName := "", ""
	if len(nameParts) > 0 {
		firstName = nameParts[0]
		lastName = strings.Join(nameParts[1:], " ")
	}
	acc := &account.Account{
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			FirstName: firstName,
			LastName:  lastName,
			FullName:  strings.Join(nameParts, " "),
			Email:     email,
			Phone:     normalizePhone(phone),
			Role:      "user",
			IsActive:  true,
		},
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}

	if err := s.accountServiceRepo.CreateService(ctx, acc); err != nil {
		return "", fmt.Errorf("failed to create account: %w", err)
	}

	// Create dummy credential just to reserve the email (passwordless)
	passwordConfigured := false
	newCred := &auth.Credential{
		AccountID:          acc.ID,
		Email:              email,
		PasswordHash:       "passwordless", // invalid hash, cannot be used for password login
		PasswordConfigured: &passwordConfigured,
		Role:               "user",
		CreatedAt:          time.Now(),
		UpdatedAt:          time.Now(),
	}

	if err := s.credentialServiceRepo.CreateService(ctx, newCred); err != nil {
		return "", fmt.Errorf("failed to create credential: %w", err)
	}

	return acc.ID, nil
}

type refreshTokenRevoker interface {
	RevokeRefreshToken(ctx context.Context, refreshToken string) error
}

// VerifyStepUpSecurityCode delegates step-up verification (TOTP or e-mail
// security code) for sensitive account actions such as banking updates and LGPD
// account deletion.
func (s *AuthService) VerifyStepUpSecurityCode(ctx context.Context, accountID, securityCode string) error {
	if s == nil || s.mfaSvc == nil {
		return ErrAuthUpstreamUnavailable
	}
	return s.mfaSvc.VerifyStepUpSecurityCode(ctx, accountID, securityCode)
}

func (s *AuthService) Logout(ctx context.Context, accessToken string) error {
	if strings.TrimSpace(accessToken) != "" {
		revokeAccessTokenMark(ctx, s.membershipRevoker, accessToken, pkgAuth.MembershipRevocationTTL())
	}
	if s.supabaseAuth == nil {
		return nil
	}
	return s.supabaseAuth.Logout(ctx, accessToken)
}

// LogoutPortal revokes only the portal session (refresh token when supported +
// access token revocation mark in Redis) without calling GlobalSignOut so an
// operator CRM session for the same user stays intact.
func (s *AuthService) LogoutPortal(ctx context.Context, accessToken, refreshToken string) error {
	if strings.TrimSpace(accessToken) != "" {
		revokeAccessTokenMark(ctx, s.membershipRevoker, accessToken, pkgAuth.MembershipRevocationTTL())
	}
	if s.supabaseAuth == nil {
		return nil
	}
	if revoker, ok := s.supabaseAuth.(refreshTokenRevoker); ok {
		if strings.TrimSpace(refreshToken) != "" {
			return revoker.RevokeRefreshToken(ctx, refreshToken)
		}
		return nil
	}
	if strings.TrimSpace(accessToken) != "" {
		return s.supabaseAuth.Logout(ctx, accessToken)
	}
	return nil
}

func (s *AuthService) LogoutAll(ctx context.Context, accessToken string) error {
	return s.LogoutAllForAccount(ctx, accessToken, "")
}

// LogoutAllForAccount invalida todas as sessões no provedor e marca revogação em Redis
// tanto para o `sub` do provedor quanto para o `accountID` local (quando distintos).
func (s *AuthService) LogoutAllForAccount(ctx context.Context, accessToken, accountID string) error {
	if s.supabaseAuth == nil {
		return nil
	}
	userID, _ := s.supabaseAuth.GetUser(ctx, accessToken)
	if err := s.supabaseAuth.LogoutAll(ctx, accessToken); err != nil {
		return err
	}
	revokeAccessTokenMark(ctx, s.membershipRevoker, accessToken, pkgAuth.MembershipRevocationTTL())
	if strings.TrimSpace(userID) != "" {
		revokeUserSessionsMark(ctx, s.membershipRevoker, userID)
	}
	if trimmedAcc := strings.TrimSpace(accountID); trimmedAcc != "" && trimmedAcc != strings.TrimSpace(userID) {
		revokeUserSessionsMark(ctx, s.membershipRevoker, trimmedAcc)
	}
	return nil
}

func (s *AuthService) UploadAvatar(ctx context.Context, accountID string, filename string, contentType string, reader io.Reader) (string, error) {
	if s.storage == nil {
		return "", errors.New("storage service not configured")
	}

	acc, err := s.accountRepo.GetByID(ctx, accountID)
	if err != nil {
		return "", err
	}
	if acc == nil {
		return "", errors.New("account not found")
	}

	var uploadReader io.Reader = reader
	if s.virusScanner != nil {
		scanned, serr := virusscan.ScanReader(ctx, s.virusScanner, reader)
		if serr != nil {
			return "", serr
		}
		uploadReader = scanned
	}

	path, err := s.storage.Upload(ctx, "toca-avatars", filename, contentType, uploadReader)
	if err != nil {
		return "", err
	}

	if acc.Individual != nil {
		acc.Individual.AvatarURL = path
	} else {
		return "", errors.New("account is not an individual")
	}

	if err := s.accountRepo.Update(ctx, acc); err != nil {
		return "", err
	}

	return path, nil
}

// CaptureAccountEmail retorna o e-mail atual da conta antes de operações destrutivas (ex.: LGPD).
func (s *AuthService) CaptureAccountEmail(ctx context.Context, accountID string) string {
	if s == nil || s.accountServiceRepo == nil || strings.TrimSpace(accountID) == "" {
		return ""
	}
	acc, err := s.accountServiceRepo.GetByIDService(ctx, accountID)
	if err != nil || acc == nil || acc.Individual == nil {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(acc.Individual.Email))
}

// FinalizeAccountDeletion suspends active company memberships in Redis, revokes
// active Supabase/Cognito sessions, and broadcasts an LGPD anonymization event so
// sibling microservices anonymize user-linked PII asynchronously.
func (s *AuthService) FinalizeAccountDeletion(ctx context.Context, accountID, bearerToken string, originalEmail ...string) {
	if s == nil {
		return
	}
	if s.accountRepo != nil {
		if companies, err := s.accountRepo.GetCompaniesByMemberID(ctx, accountID); err == nil {
			for _, comp := range companies {
				if comp != nil && strings.TrimSpace(comp.ID) != "" {
					suspendMembershipMark(ctx, s.membershipRevoker, comp.ID, accountID)
				}
			}
		}
	}
	if strings.TrimSpace(bearerToken) != "" {
		_ = s.LogoutAllForAccount(ctx, bearerToken, accountID)
	} else {
		revokeUserSessionsMark(ctx, s.membershipRevoker, accountID)
	}
	suspendUserAccountMark(ctx, s.membershipRevoker, accountID)
	emailTarget := ""
	if len(originalEmail) > 0 {
		emailTarget = strings.ToLower(strings.TrimSpace(originalEmail[0]))
	}
	if emailTarget == "" {
		emailTarget = s.CaptureAccountEmail(ctx, accountID)
	}
	if s.supabaseAuth != nil {
		providerTarget := accountID
		if emailTarget != "" {
			providerTarget = emailTarget
		}
		if adminOut, ok := s.supabaseAuth.(adminGlobalSignOutProvider); ok && providerTarget != "" {
			_ = adminOut.AdminGlobalSignOut(ctx, providerTarget)
		}
		if providerTarget != "" {
			_ = s.supabaseAuth.DeleteUser(ctx, providerTarget)
		}
	}
	if s.eventBus != nil {
		evt := contracts.LGPDAccountAnonymizationRequestedEvent{
			Data: contracts.LGPDAccountAnonymizationRequestedEventPayload{
				AccountID: accountID,
				Timestamp: contracts.NowRFC3339(),
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			logger.Warn("lgpd.anonymization_event_publish_failed",
				"event", "lgpd.anonymization_event_publish_failed",
				"account_id", accountID, "error", err.Error())
		}
	}
}
