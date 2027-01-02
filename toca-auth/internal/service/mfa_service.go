package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/company"
	domainevents "github.com/oginoino/toca-auth/internal/domain/events"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/pii"
)

const (
	mfaChallengeRedisPrefix       = "mfa:challenge:"
	mfaChallengeTTL               = 5 * time.Minute
	mfaEmailCodeRedisPrefix       = "mfa:email:"
	mfaStepUpEmailCodeRedisPrefix = "mfa:stepup:"
	mfaEnableEmailRedisPrefix     = "mfa:enable_email:"
	mfaTOTPPendingPrefix      = "mfa:totp_pending:"
	mfaTOTPUsedPrefix         = "mfa:totp_used:"
	mfaReconfigurePrefix      = "mfa:reconfigure:"
	mfaCodeTTL                = 10 * time.Minute
	mfaRecoveryCodeCount      = 8
	maxMFAChallengeAttempts   = 5
)

// LoginResult representa o resultado estendido de login/ativação/2FA.
type LoginResult struct {
	Status           string          `json:"status"`
	Tokens           *auth.TokenPair `json:"-"`
	ChallengeToken   string          `json:"challenge_token,omitempty"`
	SetupToken       string          `json:"setup_token,omitempty"`
	PreferredMethod  string          `json:"preferred_method,omitempty"`
	AvailableMethods []string        `json:"available_methods,omitempty"`
	MaskedEmail      string          `json:"masked_email,omitempty"`
	Reason           string          `json:"reason,omitempty"`
	CompanyID        string          `json:"company_id,omitempty"`
	ExpiresIn        int             `json:"expires_in,omitempty"`
}

// MFAChallengeError sinaliza ao handler HTTP que a senha/OTP passou, mas 2FA é necessário.
type MFAChallengeError struct {
	Result *LoginResult
}

func (e *MFAChallengeError) Error() string {
	if e != nil && e.Result != nil && e.Result.Status == "mfa_setup_required" {
		return auth.ErrMFASetupRequired.Error()
	}
	return auth.ErrMFARequired.Error()
}

func (e *MFAChallengeError) Unwrap() error {
	if e != nil && e.Result != nil && e.Result.Status == "mfa_setup_required" {
		return auth.ErrMFASetupRequired
	}
	return auth.ErrMFARequired
}

// EmailVerificationRequiredError sinaliza ao handler HTTP que o e-mail ainda precisa de confirmação.
type EmailVerificationRequiredError struct {
	Email       string
	MaskedEmail string
}

func (e *EmailVerificationRequiredError) Error() string { return auth.ErrEmailNotVerified.Error() }
func (e *EmailVerificationRequiredError) Unwrap() error { return auth.ErrEmailNotVerified }

type mfaChallengeRecord struct {
	Action              string    `json:"action"` // "verify" | "setup"
	AccountID           string    `json:"account_id"`
	Email               string    `json:"email"`
	CognitoSession      string    `json:"cognito_session,omitempty"`
	AccessToken         string    `json:"access_token,omitempty"`
	RefreshToken        string    `json:"refresh_token,omitempty"`
	AuthMethod          string    `json:"auth_method"` // "password" | "portal_otp" | "invite"
	IsPortal            bool      `json:"is_portal,omitempty"`
	CompanyID           string    `json:"company_id,omitempty"`
	PreferredMethod     string    `json:"preferred_method,omitempty"`
	AvailableMethods    []string  `json:"available_methods,omitempty"`
	PendingInviteToken  string    `json:"pending_invite_token,omitempty"`
	TOTPPendingSecret   string    `json:"totp_pending_secret,omitempty"`
	CognitoSetupSession string    `json:"cognito_setup_session,omitempty"`
	Attempts            int       `json:"attempts"`
	CreatedAt           time.Time `json:"created_at"`
	CognitoSub          string    `json:"cognito_sub,omitempty"`
}

type totpPendingState struct {
	Secret         string `json:"secret"`
	SetupSession   string `json:"setup_session,omitempty"`
	SetupChallenge string `json:"setup_challenge,omitempty"`
}

// TOTPSetupInitResult contém o segredo manual e URI otpauth:// para o QR Code.
type TOTPSetupInitResult struct {
	Secret      string `json:"secret"`
	OTPAuthURI  string `json:"otpauth_uri"`
	Issuer      string `json:"issuer"`
	AccountName string `json:"account_name"`
}

// MFAStatusResponse resume a configuração de 2FA do usuário logado.
type MFAStatusResponse struct {
	Enabled                bool     `json:"enabled"`
	Method                 string   `json:"method,omitempty"`
	HasTOTP                bool     `json:"has_totp"`
	HasPassword            bool     `json:"has_password"`
	EmailVerified          bool     `json:"email_verified"`
	RecoveryCodesRemaining int      `json:"recovery_codes_remaining"`
	EnforcedByCompany      bool     `json:"enforced_by_company"`
	EnforcingCompanyNames  []string `json:"enforcing_company_names,omitempty"`
}

// SetupConfirmResponse é devolvida ao concluir TOTP ou 2FA por e-mail.
type SetupConfirmResponse struct {
	Enabled       bool            `json:"enabled"`
	Method        string          `json:"method"`
	RecoveryCodes []string        `json:"recovery_codes,omitempty"`
	Tokens        *auth.TokenPair `json:"-"`
	IsPortal      bool            `json:"-"`
}

// MFAService centraliza 2FA (TOTP Cognito/RFC-6238, código por e-mail via Resend e recovery codes).
type MFAService struct {
	authSvc            *AuthService
	credServiceRepo    auth.ServiceRepository
	accountRepo        account.Repository
	accountServiceRepo account.ServiceRepository
	securityPolicySvc  *SecurityPolicyService
	store              otpStore
	eventBus           events.EventBus
	sendLimiter        *securityRateLimiter
	pendingInviteFn    func(ctx context.Context, userID, token string) error
	challengeMu        sync.Mutex
	usedTOTPMu         sync.Mutex
	usedTOTPInMem      map[string]time.Time
}

type companiesByMemberServiceFinder interface {
	GetCompaniesByMemberIDService(ctx context.Context, memberID string) ([]*account.Account, error)
}

func NewMFAService(
	authSvc *AuthService,
	credServiceRepo auth.ServiceRepository,
	accountRepo account.Repository,
	accountServiceRepo account.ServiceRepository,
	securityPolicySvc *SecurityPolicyService,
	store otpStore,
	eventBus events.EventBus,
) *MFAService {
	return &MFAService{
		authSvc:            authSvc,
		credServiceRepo:    credServiceRepo,
		accountRepo:        accountRepo,
		accountServiceRepo: accountServiceRepo,
		securityPolicySvc:  securityPolicySvc,
		store:              store,
		eventBus:           eventBus,
		sendLimiter:        newSecurityRateLimiter(store, "mfa:send:rl:", 5, 15*time.Minute),
		usedTOTPInMem:      make(map[string]time.Time),
	}
}

func (s *MFAService) totpEncryptionKey() (string, error) {
	candidates := []string{
		strings.TrimSpace(os.Getenv("TOTP_ENCRYPTION_KEY")),
	}
	if s != nil && s.authSvc != nil && s.authSvc.config != nil {
		candidates = append(candidates,
			strings.TrimSpace(s.authSvc.config.PasswordResetSigningKey),
		)
	}
	candidates = append(candidates,
		strings.TrimSpace(os.Getenv("JWT_SECRET")),
		strings.TrimSpace(os.Getenv("INTERNAL_API_KEY")),
		strings.TrimSpace(os.Getenv("COGNITO_OTP_BRIDGE_SECRET")),
	)
	for _, c := range candidates {
		if c != "" {
			return c, nil
		}
	}
	appEnv := strings.TrimSpace(os.Getenv("APP_ENV"))
	appMode := ""
	if s != nil && s.authSvc != nil && s.authSvc.config != nil {
		appMode = s.authSvc.config.AppMode
	}
	if config.IsReleaseEnv(appEnv, appMode) {
		return "", errors.New("TOTP_ENCRYPTION_KEY (or server secret) must be configured in production")
	}
	return "toca-local-dev-totp-key", nil
}

// EvaluatePasswordLogin decide se o login exige desafio 2FA ou setup obrigatório da empresa.
func (s *MFAService) EvaluatePasswordLogin(
	ctx context.Context,
	acc *account.Account,
	cred *auth.Credential,
	sess *supabaseauth.Session,
	isPortal bool,
	targetCompanyID string,
) error {
	if s == nil || acc == nil {
		return nil
	}
	email := ""
	if acc.Individual != nil {
		email = strings.ToLower(strings.TrimSpace(acc.Individual.Email))
	}
	if email == "" && sess != nil {
		email = strings.ToLower(strings.TrimSpace(sess.Email))
	}
	cognitoMFA := sess != nil && (sess.ChallengeName == "SOFTWARE_TOKEN_MFA" || sess.ChallengeName == "MFA_SETUP")
	has2FA := (cred != nil && cred.TwoFactorEnabled) || (sess != nil && sess.ChallengeName == "SOFTWARE_TOKEN_MFA")

	if has2FA {
		if isNilOTPStore(s.store) {
			return ErrAuthUpstreamUnavailable
		}
		preferred := "totp"
		methods := []string{}
		hasTOTP := (cred != nil && (cred.TwoFactorMethod == "totp" || cred.LocalTOTPSecretEnc != "")) ||
			(sess != nil && sess.ChallengeName == "SOFTWARE_TOKEN_MFA")
		if cred != nil && cred.TwoFactorMethod == "email" && !hasTOTP {
			preferred = "email"
		}
		if hasTOTP {
			methods = append(methods, "totp")
		}
		methods = append(methods, "email")
		if cred != nil && len(cred.RecoveryCodeHashes) > 0 {
			methods = append(methods, "recovery")
		}

		token, err := generateOpaqueToken(32)
		if err != nil {
			return err
		}
		rec := mfaChallengeRecord{
			Action:           "verify",
			AccountID:        acc.ID,
			Email:            email,
			CognitoSub:       safeSessionStr(sess, "user_id"),
			CognitoSession:   safeSessionStr(sess, "challenge_session"),
			AccessToken:      safeSessionStr(sess, "access_token"),
			RefreshToken:     safeSessionStr(sess, "refresh_token"),
			AuthMethod:       "password",
			IsPortal:         isPortal,
			PreferredMethod:  preferred,
			AvailableMethods: methods,
			CreatedAt:        time.Now(),
		}
		if err := s.saveChallenge(ctx, token, rec); err != nil {
			return err
		}
		if preferred == "email" {
			if sendErr := s.issueAndSendEmailCode(ctx, acc.ID, email, "login"); sendErr != nil {
				logger.Warn("mfa.auto_email_code_failed", "account_id", acc.ID, "error", sendErr.Error())
			}
		}
		return &MFAChallengeError{
			Result: &LoginResult{
				Status:           "mfa_required",
				ChallengeToken:   token,
				PreferredMethod:  preferred,
				AvailableMethods: methods,
				MaskedEmail:      maskEmailForDisplay(email),
				ExpiresIn:        int(mfaChallengeTTL.Seconds()),
			},
		}
	}

	if cognitoMFA && sess.ChallengeName == "MFA_SETUP" {
		return s.startMandatorySetupChallenge(ctx, acc, email, sess, isPortal, targetCompanyID, "Autenticação em duas etapas exigida.")
	}

	if !isPortal {
		required, compID, compName, err := s.checkLoginMandatory2FA(ctx, acc.ID, targetCompanyID)
		if err != nil {
			return err
		}
		if required {
			reason := "Sua empresa exige verificação em duas etapas para acessar o painel."
			if compName != "" {
				reason = fmt.Sprintf("A empresa %s exige verificação em duas etapas (2FA) ativa.", compName)
			}
			return s.startMandatorySetupChallenge(ctx, acc, email, sess, false, compID, reason)
		}
	}

	return nil
}

// EvaluatePortalOTPLogin exige 2º fator quando usuário OTP do Portal possui TOTP
// configurado ou quando entrou por canal distinto (ex.: WhatsApp/SMS) tendo 2FA por e-mail ativo.
func (s *MFAService) EvaluatePortalOTPLogin(ctx context.Context, acc *account.Account, cred *auth.Credential, otpMethod ...string) error {
	if s == nil || acc == nil || cred == nil || !cred.TwoFactorEnabled {
		return nil
	}
	entryMethod := "email"
	if len(otpMethod) > 0 && strings.TrimSpace(otpMethod[0]) != "" {
		entryMethod = strings.ToLower(strings.TrimSpace(otpMethod[0]))
	}
	hasTOTP := cred.TwoFactorMethod == "totp" || cred.LocalTOTPSecretEnc != ""
	needsEmailChallenge := cred.TwoFactorMethod == "email" && entryMethod != "email"
	if !hasTOTP && !needsEmailChallenge {
		return nil
	}
	if isNilOTPStore(s.store) {
		return ErrAuthUpstreamUnavailable
	}
	email := strings.ToLower(strings.TrimSpace(cred.Email))
	if email == "" && acc.Individual != nil {
		email = strings.ToLower(strings.TrimSpace(acc.Individual.Email))
	}
	preferred := "totp"
	var methods []string
	if hasTOTP {
		methods = append(methods, "totp")
	}
	if needsEmailChallenge || !hasTOTP {
		if !hasTOTP {
			preferred = "email"
		}
		methods = append(methods, "email")
	}
	if len(cred.RecoveryCodeHashes) > 0 {
		methods = append(methods, "recovery")
	}
	token, err := generateOpaqueToken(32)
	if err != nil {
		return err
	}
	rec := mfaChallengeRecord{
		Action:           "verify",
		AccountID:        acc.ID,
		Email:            email,
		AuthMethod:       "portal_otp",
		IsPortal:         true,
		PreferredMethod:  preferred,
		AvailableMethods: methods,
		CreatedAt:        time.Now(),
	}
	if err := s.saveChallenge(ctx, token, rec); err != nil {
		return err
	}
	if preferred == "email" {
		if sendErr := s.issueAndSendEmailCode(ctx, acc.ID, email, "login"); sendErr != nil {
			logger.Warn("mfa.portal_otp_email_code_failed", "account_id", acc.ID, "error", sendErr.Error())
		}
	}
	return &MFAChallengeError{
		Result: &LoginResult{
			Status:           "mfa_required",
			ChallengeToken:   token,
			PreferredMethod:  preferred,
			AvailableMethods: methods,
			MaskedEmail:      maskEmailForDisplay(email),
			ExpiresIn:        int(mfaChallengeTTL.Seconds()),
		},
	}
}

func (s *MFAService) startMandatorySetupChallenge(
	ctx context.Context,
	acc *account.Account,
	email string,
	sess *supabaseauth.Session,
	isPortal bool,
	companyID string,
	reason string,
) error {
	if isNilOTPStore(s.store) {
		return ErrAuthUpstreamUnavailable
	}
	token, err := generateOpaqueToken(32)
	if err != nil {
		return err
	}
	rec := mfaChallengeRecord{
		Action:              "setup",
		AccountID:           acc.ID,
		Email:               email,
		CognitoSub:          safeSessionStr(sess, "user_id"),
		AccessToken:         safeSessionStr(sess, "access_token"),
		RefreshToken:        safeSessionStr(sess, "refresh_token"),
		CognitoSetupSession: safeSessionStr(sess, "challenge_session"),
		AuthMethod:          "password",
		IsPortal:            isPortal,
		CompanyID:           companyID,
		AvailableMethods:    []string{"totp", "email"},
		CreatedAt:           time.Now(),
	}
	if err := s.saveChallenge(ctx, token, rec); err != nil {
		return err
	}
	return &MFAChallengeError{
		Result: &LoginResult{
			Status:           "mfa_setup_required",
			SetupToken:       token,
			AvailableMethods: []string{"totp", "email"},
			MaskedEmail:      maskEmailForDisplay(email),
			Reason:           reason,
			CompanyID:        companyID,
			ExpiresIn:        int(mfaChallengeTTL.Seconds()),
		},
	}
}

// SendChallengeEmailCode envia (ou reenvia) o código de segurança de 6 dígitos por e-mail para um desafio 2FA ativo.
func (s *MFAService) SendChallengeEmailCode(ctx context.Context, challengeToken string) error {
	rec, _, err := s.getChallenge(ctx, challengeToken)
	if err != nil {
		return err
	}
	if !containsString(rec.AvailableMethods, "email") {
		return auth.ErrInvalidMFACode
	}
	purpose := "login"
	if rec.Action == "setup" {
		purpose = "configuração de segurança"
	}
	return s.issueAndSendEmailCode(ctx, rec.AccountID, rec.Email, purpose)
}

// RequestStepUpSecurityCode envia um código de segurança para o usuário já autenticado confirmar alterações sensíveis.
func (s *MFAService) RequestStepUpSecurityCode(ctx context.Context, accountID string) error {
	if s == nil || s.accountServiceRepo == nil {
		return errors.New("service unavailable")
	}
	acc, err := s.accountServiceRepo.GetByIDService(ctx, accountID)
	if err != nil {
		return err
	}
	if acc == nil || acc.Individual == nil || strings.TrimSpace(acc.Individual.Email) == "" {
		return errors.New("account email not found")
	}
	return s.issueAndSendEmailCode(ctx, acc.ID, acc.Individual.Email, "confirmação de segurança")
}

func (s *MFAService) issueAndSendEmailCode(ctx context.Context, accountID, email, purpose string) error {
	if isNilOTPStore(s.store) {
		return ErrAuthUpstreamUnavailable
	}
	if !s.sendLimiter.Allow(ctx, accountID) {
		return ErrOTPRateLimited
	}
	code, err := issueStoredCode(ctx, s.store, mfaEmailCodeRedisPrefix, accountID, mfaCodeTTL)
	if err != nil {
		return err
	}
	if s.eventBus == nil {
		return errors.New("event bus unavailable to dispatch security code")
	}
	evt := domainevents.MFACodeRequestedEvent{
		Email:   strings.ToLower(strings.TrimSpace(email)),
		Code:    code,
		Purpose: purpose,
	}
	if err := s.eventBus.Publish(ctx, evt); err != nil {
		return err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "auth.mfa_code_sent",
		EntityType: "auth",
		EntityID:   accountID,
		Metadata: map[string]any{
			"purpose":    purpose,
			"email_mask": pii.MaskString(pii.KindEmail, email),
		},
	})
	return nil
}

// VerifyLoginChallenge valida TOTP, código por e-mail ou recovery code e conclui o login emitindo tokens.
func (s *MFAService) VerifyLoginChallenge(ctx context.Context, challengeToken, method, code string) (*auth.TokenPair, error) {
	tokens, _, err := s.VerifyLoginChallengeWithScope(ctx, challengeToken, method, code)
	return tokens, err
}

// VerifyLoginChallengeWithScope também devolve se o desafio pertence ao Portal do Cliente.
func (s *MFAService) VerifyLoginChallengeWithScope(ctx context.Context, challengeToken, method, code string) (*auth.TokenPair, bool, error) {
	if isNilOTPStore(s.store) {
		return nil, false, ErrAuthUpstreamUnavailable
	}
	method = strings.ToLower(strings.TrimSpace(method))
	code = strings.TrimSpace(code)
	if method == "" || code == "" {
		return nil, false, auth.ErrInvalidMFACode
	}

	s.challengeMu.Lock()
	rec, key, err := s.getChallenge(ctx, challengeToken)
	if err != nil {
		s.challengeMu.Unlock()
		return nil, false, err
	}
	if rec.Action != "verify" {
		s.challengeMu.Unlock()
		return nil, false, auth.ErrMFAChallengeExpired
	}
	if !containsString(rec.AvailableMethods, method) {
		s.challengeMu.Unlock()
		return nil, false, auth.ErrInvalidMFACode
	}
	s.challengeMu.Unlock()

	acc, err := s.accountServiceRepo.GetByIDService(ctx, rec.AccountID)
	if err != nil {
		return nil, false, err
	}
	if acc == nil {
		return nil, false, errors.New("account not found")
	}
	if acc.Individual != nil && !acc.Individual.IsActive {
		return nil, false, ErrAccountInactive
	}
	cred, err := s.credServiceRepo.GetByAccountIDService(ctx, acc.ID)
	if err != nil {
		return nil, false, err
	}

	var completedSess *supabaseauth.Session
	var verifyErr error

	switch method {
	case "totp":
		if totpCli, ok := s.authSvc.supabaseAuth.(totpProvider); ok && rec.CognitoSession != "" {
			completedSess, verifyErr = totpCli.RespondToSoftwareTokenChallenge(ctx, rec.CognitoSession, rec.Email, code)
		} else {
			verifyErr = s.verifyLocalTOTPForAccount(ctx, cred, code)
			if verifyErr == nil {
				completedSess, verifyErr = s.issueVerifiedSession(ctx, rec.Email, rec)
			}
		}
	case "email":
		verifyErr = verifyStoredCodeAtomic(ctx, s.store, mfaEmailCodeRedisPrefix, acc.ID, code, mfaCodeTTL)
		if verifyErr == nil {
			completedSess, verifyErr = s.issueVerifiedSession(ctx, rec.Email, rec)
		}
	case "recovery":
		if cred == nil {
			verifyErr = auth.ErrInvalidMFACode
		} else {
			nextHashes, matched := consumeRecoveryCodeHash(cred.RecoveryCodeHashes, acc.ID, code)
			if !matched {
				verifyErr = auth.ErrInvalidMFACode
			} else {
				cred.RecoveryCodeHashes = nextHashes
				cred.UpdatedAt = time.Now()
				if perr := persistCredential(ctx, s.credServiceRepo, cred); perr != nil {
					return nil, false, perr
				}
				completedSess, verifyErr = s.issueVerifiedSession(ctx, rec.Email, rec)
			}
		}
	default:
		verifyErr = auth.ErrInvalidMFACode
	}

	if verifyErr != nil {
		s.recordChallengeFailure(ctx, key, rec)
		audit.Record(ctx, audit.Entry{
			Action:     "auth.mfa_failed",
			EntityType: "auth",
			EntityID:   acc.ID,
			Metadata:   map[string]any{"method": method},
		})
		if errors.Is(verifyErr, errInvalidOrExpiredCode) {
			return nil, false, auth.ErrInvalidMFACode
		}
		return nil, false, verifyErr
	}

	// Single-use: consume challenge atomically immediately after verification succeeds.
	if _, ok, cerr := consumeKeyOnceAtomic(ctx, s.store, key); cerr != nil || !ok {
		return nil, false, auth.ErrMFAChallengeExpired
	}

	if cred != nil {
		now := time.Now()
		cred.TwoFactorVerifiedAt = &now
		cred.UpdatedAt = now
		_ = persistCredential(ctx, s.credServiceRepo, cred)
	}

	tokens, err := s.authSvc.issueFinalTokensFromSession(ctx, acc, completedSess, rec.IsPortal)
	if err != nil {
		return nil, false, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "auth.mfa_verified",
		EntityType: "auth",
		EntityID:   acc.ID,
		Metadata: map[string]any{
			"method":      method,
			"auth_method": rec.AuthMethod,
			"portal":      rec.IsPortal,
		},
	})
	if rec.PendingInviteToken != "" && s.pendingInviteFn != nil {
		if ierr := s.pendingInviteFn(ctx, acc.ID, rec.PendingInviteToken); ierr != nil {
			return nil, false, ierr
		}
		if rec.CompanyID != "" && completedSess != nil && completedSess.RefreshToken != "" {
			ctxTokens, cerr := s.authSvc.SwitchContext(ctx, acc.ID, rec.CompanyID, completedSess.RefreshToken)
			if cerr != nil {
				return nil, false, cerr
			}
			return ctxTokens, false, nil
		}
	}
	return tokens, rec.IsPortal, nil
}

// attachInviteTokenToChallenge vincula um convite pendente a um desafio 2FA criado no login de usuário existente.
func (s *MFAService) attachInviteTokenToChallenge(ctx context.Context, challengeToken, inviteToken, companyID string) error {
	rec, key, err := s.getChallenge(ctx, challengeToken)
	if err != nil {
		return err
	}
	rec.PendingInviteToken = strings.TrimSpace(inviteToken)
	rec.CompanyID = strings.TrimSpace(companyID)
	raw, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	return s.store.Set(ctx, key, string(raw), mfaChallengeTTL)
}

func (s *MFAService) WithPendingInviteHandler(fn func(ctx context.Context, userID, token string) error) *MFAService {
	s.pendingInviteFn = fn
	return s
}

// Authorize2FAReconfigure valida step-up (senha atual ou código 2FA) e libera
// uma única reconfiguração do método 2FA pelos próximos 10 minutos.
func (s *MFAService) Authorize2FAReconfigure(ctx context.Context, accountID, currentPassword, securityCode string) error {
	if isNilOTPStore(s.store) {
		return ErrAuthUpstreamUnavailable
	}
	acc, cred, err := s.verifyStepUp(ctx, accountID, currentPassword, securityCode, true)
	if err != nil {
		return err
	}
	if cred == nil || !cred.TwoFactorEnabled {
		return nil
	}
	if err := s.store.Set(ctx, mfaReconfigurePrefix+acc.ID, "1", mfaCodeTTL); err != nil {
		return err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "auth.mfa_reconfigure_authorized",
		EntityType: "auth",
		EntityID:   acc.ID,
	})
	return nil
}

func (s *MFAService) ensureReconfigureStepUp(ctx context.Context, targetAccID, setupToken string) error {
	if strings.TrimSpace(setupToken) != "" {
		return nil
	}
	cred, cErr := s.credServiceRepo.GetByAccountIDService(ctx, targetAccID)
	if cErr != nil {
		return cErr
	}
	if cred == nil || !cred.TwoFactorEnabled {
		return nil
	}
	if v, err := s.store.Get(ctx, mfaReconfigurePrefix+targetAccID); err == nil && strings.TrimSpace(v) == "1" {
		return nil
	}
	return auth.ErrStepUpRequired
}

// InitTOTPSetup inicia a configuração do aplicativo autenticador (logado ou via setup_token obrigatório).
func (s *MFAService) InitTOTPSetup(ctx context.Context, accountID, accessToken, setupToken string) (*TOTPSetupInitResult, error) {
	if isNilOTPStore(s.store) {
		return nil, ErrAuthUpstreamUnavailable
	}
	targetAccID, email, effAccess, setupSess, err := s.resolveSetupActor(ctx, accountID, accessToken, setupToken)
	if err != nil {
		return nil, err
	}
	if err := s.ensureReconfigureStepUp(ctx, targetAccID, setupToken); err != nil {
		return nil, err
	}

	var secret, nextSetupSess string
	if totpCli, ok := s.authSvc.supabaseAuth.(totpProvider); ok && (effAccess != "" || setupSess != "") {
		secret, nextSetupSess, err = totpCli.AssociateSoftwareToken(ctx, effAccess, setupSess)
		if err != nil {
			return nil, err
		}
	} else {
		secret, err = generateBase32Secret()
		if err != nil {
			return nil, err
		}
	}

	pending := totpPendingState{
		Secret:         secret,
		SetupSession:   nextSetupSess,
		SetupChallenge: strings.TrimSpace(setupToken),
	}
	raw, err := json.Marshal(pending)
	if err != nil {
		return nil, err
	}
	if err := s.store.Set(ctx, mfaTOTPPendingPrefix+targetAccID, string(raw), mfaCodeTTL); err != nil {
		return nil, err
	}

	return &TOTPSetupInitResult{
		Secret:      secret,
		OTPAuthURI:  buildTOTPURI("Suitee", email, secret),
		Issuer:      "Suitee",
		AccountName: email,
	}, nil
}

// ConfirmTOTPSetup valida o primeiro código do autenticador, ativa 2FA e gera 8 códigos de recuperação.
func (s *MFAService) ConfirmTOTPSetup(ctx context.Context, accountID, accessToken, setupToken, code, deviceName string) (*SetupConfirmResponse, error) {
	if isNilOTPStore(s.store) {
		return nil, ErrAuthUpstreamUnavailable
	}
	targetAccID, email, effAccess, setupSess, err := s.resolveSetupActor(ctx, accountID, accessToken, setupToken)
	if err != nil {
		return nil, err
	}
	if err := s.ensureReconfigureStepUp(ctx, targetAccID, setupToken); err != nil {
		return nil, err
	}

	pendingRaw, err := s.store.Get(ctx, mfaTOTPPendingPrefix+targetAccID)
	if err != nil || strings.TrimSpace(pendingRaw) == "" {
		return nil, auth.ErrMFAChallengeExpired
	}
	var pending totpPendingState
	if err := json.Unmarshal([]byte(pendingRaw), &pending); err != nil {
		return nil, auth.ErrMFAChallengeExpired
	}

	if pending.SetupSession != "" {
		setupSess = pending.SetupSession
	}
	setupAttKey := "mfa:setup_att:" + targetAccID
	recordSetupFailure := func() error {
		if isNilOTPStore(s.store) {
			return nil
		}
		ttl := mfaCodeTTL
		if strings.TrimSpace(setupToken) != "" {
			ttl = mfaChallengeTTL
		}
		attempts := incrementFailureAttemptAtomic(ctx, s.store, setupAttKey, ttl)
		if attempts >= maxMFAChallengeAttempts {
			_ = s.store.Delete(ctx, mfaTOTPPendingPrefix+targetAccID)
			_ = s.store.Delete(ctx, setupAttKey)
			if strings.TrimSpace(setupToken) != "" {
				_ = s.store.Delete(ctx, mfaChallengeRedisPrefix+strings.TrimSpace(setupToken))
				return auth.ErrMFAChallengeExpired
			}
			return auth.ErrTooManyAttempts
		}
		return nil
	}

	if totpCli, ok := s.authSvc.supabaseAuth.(totpProvider); ok && (effAccess != "" || setupSess != "") {
		if _, err := totpCli.VerifySoftwareToken(ctx, effAccess, setupSess, code, deviceName); err != nil {
			if capErr := recordSetupFailure(); capErr != nil {
				return nil, capErr
			}
			return nil, err
		}
		if err := totpCli.SetUserTOTPMFA(ctx, email, true); err != nil {
			return nil, err
		}
		_ = s.claimUsedTOTPCode(ctx, targetAccID, code)
	} else {
		if !verifyTOTPCode(pending.Secret, code, time.Now()) {
			if capErr := recordSetupFailure(); capErr != nil {
				return nil, capErr
			}
			return nil, auth.ErrInvalidMFACode
		}
		_ = s.claimUsedTOTPCode(ctx, targetAccID, code)
	}

	_ = s.store.Delete(ctx, setupAttKey)
	_ = s.store.Delete(ctx, mfaTOTPPendingPrefix+targetAccID)

	plainCodes, hashes, err := generateRecoveryCodes(mfaRecoveryCodeCount, targetAccID)
	if err != nil {
		return nil, err
	}
	encKey, err := s.totpEncryptionKey()
	if err != nil {
		return nil, err
	}
	encSecret, err := encryptSecretAESGCM(pending.Secret, encKey)
	if err != nil {
		return nil, err
	}

	if err := s.persistEnabled2FA(ctx, targetAccID, email, "totp", hashes, encSecret); err != nil {
		return nil, err
	}
	_ = s.store.Delete(ctx, mfaReconfigurePrefix+targetAccID)

	resp := &SetupConfirmResponse{
		Enabled:       true,
		Method:        "totp",
		RecoveryCodes: plainCodes,
	}
	if strings.TrimSpace(setupToken) != "" {
		tokens, isPortal, cerr := s.completeSetupChallengeTokens(ctx, setupToken)
		if cerr != nil {
			return nil, cerr
		}
		resp.Tokens = tokens
		resp.IsPortal = isPortal
	}

	audit.Record(ctx, audit.Entry{
		Action:     "auth.mfa_enabled",
		EntityType: "auth",
		EntityID:   targetAccID,
		Metadata:   map[string]any{"method": "totp", "via_setup_token": strings.TrimSpace(setupToken) != ""},
	})
	return resp, nil
}

// RequestEmail2FAEnable envia código de 6 dígitos para ativar 2FA via e-mail.
func (s *MFAService) RequestEmail2FAEnable(ctx context.Context, accountID, accessToken, setupToken string) error {
	if isNilOTPStore(s.store) {
		return ErrAuthUpstreamUnavailable
	}
	targetAccID, email, _, _, err := s.resolveSetupActor(ctx, accountID, accessToken, setupToken)
	if err != nil {
		return err
	}
	if err := s.ensureReconfigureStepUp(ctx, targetAccID, setupToken); err != nil {
		return err
	}
	if !s.sendLimiter.Allow(ctx, targetAccID) {
		return ErrOTPRateLimited
	}
	code, err := issueStoredCode(ctx, s.store, mfaEnableEmailRedisPrefix, targetAccID, mfaCodeTTL)
	if err != nil {
		return err
	}
	if s.eventBus == nil {
		return errors.New("event bus unavailable")
	}
	return s.eventBus.Publish(ctx, domainevents.MFACodeRequestedEvent{
		Email:   email,
		Code:    code,
		Purpose: "ativação da verificação em duas etapas",
	})
}

// ConfirmEmail2FAEnable valida o código de e-mail, ativa 2FA por e-mail e gera recovery codes.
func (s *MFAService) ConfirmEmail2FAEnable(ctx context.Context, accountID, accessToken, setupToken, code string) (*SetupConfirmResponse, error) {
	if isNilOTPStore(s.store) {
		return nil, ErrAuthUpstreamUnavailable
	}
	targetAccID, email, _, _, err := s.resolveSetupActor(ctx, accountID, accessToken, setupToken)
	if err != nil {
		return nil, err
	}
	if err := s.ensureReconfigureStepUp(ctx, targetAccID, setupToken); err != nil {
		return nil, err
	}
	if err := verifyStoredCodeAtomic(ctx, s.store, mfaEnableEmailRedisPrefix, targetAccID, code, mfaCodeTTL); err != nil {
		return nil, auth.ErrInvalidMFACode
	}

	plainCodes, hashes, err := generateRecoveryCodes(mfaRecoveryCodeCount, targetAccID)
	if err != nil {
		return nil, err
	}
	// Switching to email method disables Cognito SOFTWARE_TOKEN_MFA so Cognito doesn't enforce an unwanted TOTP gate.
	if totpCli, ok := s.authSvc.supabaseAuth.(totpProvider); ok {
		if derr := totpCli.SetUserTOTPMFA(ctx, email, false); derr != nil {
			return nil, derr
		}
	}
	if err := s.persistEnabled2FA(ctx, targetAccID, email, "email", hashes, ""); err != nil {
		return nil, err
	}
	_ = s.store.Delete(ctx, mfaReconfigurePrefix+targetAccID)

	resp := &SetupConfirmResponse{
		Enabled:       true,
		Method:        "email",
		RecoveryCodes: plainCodes,
	}
	if strings.TrimSpace(setupToken) != "" {
		tokens, isPortal, cerr := s.completeSetupChallengeTokens(ctx, setupToken)
		if cerr != nil {
			return nil, cerr
		}
		resp.Tokens = tokens
		resp.IsPortal = isPortal
	}

	audit.Record(ctx, audit.Entry{
		Action:     "auth.mfa_enabled",
		EntityType: "auth",
		EntityID:   targetAccID,
		Metadata:   map[string]any{"method": "email", "via_setup_token": strings.TrimSpace(setupToken) != ""},
	})
	return resp, nil
}

// GetMFAStatus devolve o status atual do 2FA do usuário e eventuais empresas que o exigem.
func (s *MFAService) GetMFAStatus(ctx context.Context, accountID string) (*MFAStatusResponse, error) {
	acc, err := s.accountServiceRepo.GetByIDService(ctx, accountID)
	if err != nil {
		return nil, err
	}
	if acc == nil {
		return nil, errors.New("account not found")
	}
	cred, err := s.credServiceRepo.GetByAccountIDService(ctx, accountID)
	if err != nil {
		return nil, err
	}

	resp := &MFAStatusResponse{}
	if cred != nil {
		resp.Enabled = cred.TwoFactorEnabled
		resp.Method = cred.TwoFactorMethod
		resp.HasTOTP = cred.TwoFactorMethod == "totp" || cred.LocalTOTPSecretEnc != ""
		if s.authSvc != nil {
			resp.HasPassword = s.authSvc.ResolveHasPassword(ctx, acc, cred)
		} else {
			resp.HasPassword = cred.HasPassword()
		}
		resp.EmailVerified = cred.IsVerified
		resp.RecoveryCodesRemaining = len(cred.RecoveryCodeHashes)
	}

	if acc.Individual != nil && acc.Individual.Email != "" {
		if verifier, ok := s.authSvc.supabaseAuth.(emailVerifier); ok {
			if verified, verr := verifier.IsEmailVerified(ctx, strings.ToLower(strings.TrimSpace(acc.Individual.Email))); verr == nil {
				resp.EmailVerified = verified
			}
		}
	}

	enforcing, err := s.getEnforcingCompanyNames(ctx, accountID)
	if err == nil && len(enforcing) > 0 {
		resp.EnforcedByCompany = true
		resp.EnforcingCompanyNames = enforcing
	}

	return resp, nil
}

// RegenerateRecoveryCodes substitui os códigos de recuperação mediante confirmação de senha ou código 2FA.
func (s *MFAService) RegenerateRecoveryCodes(ctx context.Context, accountID, currentPassword, securityCode string) ([]string, error) {
	acc, cred, err := s.verifyStepUp(ctx, accountID, currentPassword, securityCode, true)
	if err != nil {
		return nil, err
	}
	if cred == nil || !cred.TwoFactorEnabled {
		return nil, errors.New("two-factor authentication is not enabled")
	}
	plainCodes, hashes, err := generateRecoveryCodes(mfaRecoveryCodeCount, acc.ID)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	cred.RecoveryCodeHashes = hashes
	cred.RecoveryCodesGeneratedAt = &now
	cred.UpdatedAt = now
	if err := persistCredential(ctx, s.credServiceRepo, cred); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "auth.mfa_recovery_regenerated",
		EntityType: "auth",
		EntityID:   acc.ID,
	})
	return plainCodes, nil
}

// Disable2FA desativa o 2FA após step-up, exceto se alguma empresa do usuário exigir require_2fa.
func (s *MFAService) Disable2FA(ctx context.Context, accountID, currentPassword, securityCode string) error {
	enforcing, err := s.getEnforcingCompanyNames(ctx, accountID)
	if err != nil {
		return err
	}
	if len(enforcing) > 0 {
		return auth.ErrCompanyRequires2FA
	}
	acc, cred, err := s.verifyStepUp(ctx, accountID, currentPassword, securityCode, true)
	if err != nil {
		return err
	}
	email := credEmail(acc, cred)
	if totpCli, ok := s.authSvc.supabaseAuth.(totpProvider); ok && email != "" {
		if err := totpCli.SetUserTOTPMFA(ctx, email, false); err != nil {
			return err
		}
	}
	if cred != nil {
		cred.TwoFactorEnabled = false
		cred.TwoFactorMethod = ""
		cred.RecoveryCodeHashes = nil
		cred.RecoveryCodesGeneratedAt = nil
		cred.LocalTOTPSecretEnc = ""
		cred.UpdatedAt = time.Now()
		if err := persistCredential(ctx, s.credServiceRepo, cred); err != nil {
			return err
		}
	}

	audit.Record(ctx, audit.Entry{
		Action:     "auth.mfa_disabled",
		EntityType: "auth",
		EntityID:   accountID,
	})
	return nil
}

// VerifyStepUpSecurityCode confirma um código TOTP ou código de segurança enviado por e-mail para ações sensíveis da conta.
func (s *MFAService) VerifyStepUpSecurityCode(ctx context.Context, accountID, securityCode string) error {
	if s == nil {
		return ErrAuthUpstreamUnavailable
	}
	_, _, err := s.verifyStepUp(ctx, accountID, "", securityCode, false)
	return err
}

// verifyExactCodeLuaScript compares ONLY the current expected hash (no prevHash
// grace window), preserving PTTL on mismatch and deleting on success/lockout.
const verifyExactCodeLuaScript = `
local raw = redis.call('GET', KEYS[1])
if not raw then
  return 'missing'
end
local sep = string.find(raw, '|')
local expected = raw
local attempts = 0
if sep then
  expected = string.sub(raw, 1, sep - 1)
  local rest = string.sub(raw, sep + 1)
  local sep2 = string.find(rest, '|')
  if sep2 then
    attempts = tonumber(string.sub(rest, 1, sep2 - 1)) or 0
  else
    attempts = tonumber(rest) or 0
  end
end
if attempts >= tonumber(ARGV[2]) then
  redis.call('DEL', KEYS[1])
  return 'locked'
end
if expected == ARGV[1] then
  redis.call('DEL', KEYS[1])
  return 'ok'
end
attempts = attempts + 1
if attempts >= tonumber(ARGV[2]) then
  redis.call('DEL', KEYS[1])
  return 'locked'
end
local pttl = redis.call('PTTL', KEYS[1])
if pttl < 1000 then
  pttl = 600000
end
redis.call('SET', KEYS[1], expected .. '|' .. tostring(attempts), 'PX', pttl)
return 'bad'
`

func scopedStepUpIdentifier(accountID, tenantID, action, resourceID string) string {
	return strings.Join([]string{
		strings.TrimSpace(accountID),
		strings.TrimSpace(tenantID),
		strings.ToLower(strings.TrimSpace(action)),
		strings.TrimSpace(resourceID),
	}, ":")
}

// VerifyScopedStepUp enforces a purpose-, tenant-, and resource-bound step-up
// check for sensitive operations (e.g. production payment gateway mutations).
// It never shares Redis keys with login MFA challenges (no cross-purpose replay),
// rejects prevHash codes, requires TwoFactorEnabled for production actions, and
// fails closed when Redis is unavailable in release mode.
func (s *MFAService) VerifyScopedStepUp(ctx context.Context, accountID, tenantID, action, resourceID, securityCode string) error {
	if s == nil {
		return ErrAuthUpstreamUnavailable
	}
	isRelease := config.IsReleaseEnv(os.Getenv("APP_ENV"), os.Getenv("APP_MODE"))
	if isRelease && isNilOTPStore(s.store) {
		return ErrAuthUpstreamUnavailable
	}
	accountID = strings.TrimSpace(accountID)
	tenantID = strings.TrimSpace(tenantID)
	action = strings.ToLower(strings.TrimSpace(action))
	resourceID = strings.TrimSpace(resourceID)
	securityCode = strings.TrimSpace(securityCode)
	if accountID == "" || tenantID == "" || action == "" || securityCode == "" {
		return auth.ErrStepUpRequired
	}
	acc, err := s.accountServiceRepo.GetByIDService(ctx, accountID)
	if err != nil {
		return err
	}
	if acc == nil || acc.Individual == nil {
		return errors.New("account not found")
	}
	cred, err := s.credServiceRepo.GetByAccountIDService(ctx, accountID)
	if err != nil {
		return err
	}
	if strings.Contains(action, "production") && (cred == nil || !cred.TwoFactorEnabled) {
		return auth.ErrStepUpRequired
	}
	scopeID := scopedStepUpIdentifier(accountID, tenantID, action, resourceID)
	scopeHash := sha256.Sum256([]byte(scopeID))
	attKey := "mfa:stepup_scoped_att:" + hex.EncodeToString(scopeHash[:16])
	if !isNilOTPStore(s.store) {
		if rawAtt, rerr := s.store.Get(ctx, attKey); rerr == nil && strings.TrimSpace(rawAtt) != "" {
			if cnt, cerr := strconv.Atoi(strings.TrimSpace(rawAtt)); cerr == nil && cnt >= maxMFAChallengeAttempts {
				return auth.ErrTooManyAttempts
			}
		}
	}
	// 1. Local TOTP (replay-guarded via Redis in release mode)
	if cred != nil && cred.LocalTOTPSecretEnc != "" && s.verifyLocalTOTPForAccount(ctx, cred, securityCode) == nil {
		if !isNilOTPStore(s.store) {
			_ = s.store.Delete(ctx, attKey)
		}
		return nil
	}
	// 2. Purpose-bound single-hash email code (NO mfa:email fallback, NO prevHash)
	if !isNilOTPStore(s.store) && verifyExactStoredCodeAtomic(ctx, s.store, mfaStepUpEmailCodeRedisPrefix, scopeID, securityCode, mfaCodeTTL) == nil {
		_ = s.store.Delete(ctx, attKey)
		return nil
	}
	if !isNilOTPStore(s.store) {
		if attempts := incrementFailureAttemptAtomic(ctx, s.store, attKey, mfaCodeTTL); attempts >= maxMFAChallengeAttempts {
			return auth.ErrTooManyAttempts
		}
	}
	return auth.ErrInvalidMFACode
}

func verifyExactStoredCodeAtomic(ctx context.Context, store otpStore, prefix, identifier, code string, ttl time.Duration) error {
	if isNilOTPStore(store) {
		return errInvalidOrExpiredCode
	}
	code = strings.TrimSpace(code)
	if code == "" {
		return errInvalidOrExpiredCode
	}
	key := codeKey(prefix, identifier)
	gotHash := hashVerificationCode(code)

	if es, ok := store.(evalStore); ok {
		res, err := es.Eval(ctx, verifyExactCodeLuaScript, []string{key}, gotHash, maxOTPVerifyAttempts)
		if err != nil {
			logger.Warn("otp.stepup_redis_eval_failed", "prefix", prefix, "error", err)
			return errInvalidOrExpiredCode
		}
		if fmt.Sprint(res) == "ok" {
			return nil
		}
		return errInvalidOrExpiredCode
	}

	otpCodeStoreMu.Lock()
	defer otpCodeStoreMu.Unlock()
	raw, err := store.Get(ctx, key)
	if err != nil || strings.TrimSpace(raw) == "" {
		return errInvalidOrExpiredCode
	}
	expectedHash, attempts, _, ok := parseStoredCodeRecord(raw)
	if !ok || attempts >= maxOTPVerifyAttempts {
		_ = store.Delete(ctx, key)
		return errInvalidOrExpiredCode
	}
	if subtleCompareHex(expectedHash, gotHash) {
		_ = store.Delete(ctx, key)
		return nil
	}
	nextAttempts := attempts + 1
	if nextAttempts >= maxOTPVerifyAttempts {
		_ = store.Delete(ctx, key)
		return errInvalidOrExpiredCode
	}
	if ttl <= 0 {
		ttl = mfaCodeTTL
	}
	_ = store.Set(ctx, key, formatStoredCodeRecord(expectedHash, nextAttempts, ""), ttl)
	return errInvalidOrExpiredCode
}

func subtleCompareHex(a, b string) bool {
	if len(a) != len(b) || len(a) == 0 {
		return false
	}
	var diff byte
	for i := 0; i < len(a); i++ {
		diff |= a[i] ^ b[i]
	}
	return diff == 0
}

func (s *MFAService) verifyStepUp(ctx context.Context, accountID, currentPassword, securityCode string, allowRecovery bool) (*account.Account, *auth.Credential, error) {
	acc, err := s.accountServiceRepo.GetByIDService(ctx, accountID)
	if err != nil {
		return nil, nil, err
	}
	if acc == nil || acc.Individual == nil {
		return nil, nil, errors.New("account not found")
	}
	cred, err := s.credServiceRepo.GetByAccountIDService(ctx, accountID)
	if err != nil {
		return nil, nil, err
	}
	currentPassword = strings.TrimSpace(currentPassword)
	securityCode = strings.TrimSpace(securityCode)
	if currentPassword == "" && securityCode == "" {
		return nil, nil, auth.ErrStepUpRequired
	}
	if currentPassword != "" {
		limiter := (*securityRateLimiter)(nil)
		if s.authSvc != nil {
			limiter = s.authSvc.loginLimiterOrDefault()
		}
		if limiter != nil && !limiter.Allowed(ctx, acc.Individual.Email) {
			return nil, nil, auth.ErrTooManyAttempts
		}
		if _, err := s.authSvc.supabaseAuth.SignInWithPassword(ctx, acc.Individual.Email, currentPassword); err != nil {
			if limiter != nil {
				limiter.Record(ctx, acc.Individual.Email)
			}
			return nil, nil, auth.ErrStepUpRequired
		}
		if limiter != nil {
			limiter.Reset(ctx, acc.Individual.Email)
		}
		return acc, cred, nil
	}
	stepUpAttKey := "mfa:stepup_att:" + accountID
	if !isNilOTPStore(s.store) {
		if rawAtt, rerr := s.store.Get(ctx, stepUpAttKey); rerr == nil && strings.TrimSpace(rawAtt) != "" {
			if cnt, cerr := strconv.Atoi(strings.TrimSpace(rawAtt)); cerr == nil && cnt >= maxMFAChallengeAttempts {
				return nil, nil, auth.ErrTooManyAttempts
			}
		}
	}
	if cred != nil && cred.LocalTOTPSecretEnc != "" && s.verifyLocalTOTPForAccount(ctx, cred, securityCode) == nil {
		if !isNilOTPStore(s.store) {
			_ = s.store.Delete(ctx, stepUpAttKey)
		}
		return acc, cred, nil
	}
	if !isNilOTPStore(s.store) && verifyStoredCodeAtomic(ctx, s.store, mfaEmailCodeRedisPrefix, accountID, securityCode, mfaCodeTTL) == nil {
		_ = s.store.Delete(ctx, stepUpAttKey)
		return acc, cred, nil
	}
	if allowRecovery && cred != nil && len(cred.RecoveryCodeHashes) > 0 {
		if nextHashes, ok := consumeRecoveryCodeHash(cred.RecoveryCodeHashes, accountID, securityCode); ok {
			cred.RecoveryCodeHashes = nextHashes
			cred.UpdatedAt = time.Now()
			if perr := persistCredential(ctx, s.credServiceRepo, cred); perr != nil {
				return nil, nil, perr
			}
			if !isNilOTPStore(s.store) {
				_ = s.store.Delete(ctx, stepUpAttKey)
			}
			return acc, cred, nil
		}
	}
	if !isNilOTPStore(s.store) {
		if attempts := incrementFailureAttemptAtomic(ctx, s.store, stepUpAttKey, mfaCodeTTL); attempts >= maxMFAChallengeAttempts {
			return nil, nil, auth.ErrTooManyAttempts
		}
	}
	return nil, nil, auth.ErrInvalidMFACode
}

func (s *MFAService) persistEnabled2FA(ctx context.Context, accountID, email, method string, recoveryHashes []string, encSecret string) error {
	cred, err := s.credServiceRepo.GetByAccountIDService(ctx, accountID)
	if err != nil {
		return err
	}
	now := time.Now()
	if cred == nil {
		pwdConfigured := false
		cred = &auth.Credential{
			ID:                 accountID,
			AccountID:          accountID,
			Email:              email,
			PasswordHash:       "passwordless",
			IsVerified:         true,
			PasswordConfigured: &pwdConfigured,
			CreatedAt:          now,
		}
		cred.TwoFactorEnabled = true
		cred.TwoFactorMethod = method
		cred.TwoFactorVerifiedAt = &now
		cred.RecoveryCodeHashes = recoveryHashes
		cred.RecoveryCodesGeneratedAt = &now
		cred.LocalTOTPSecretEnc = encSecret
		cred.UpdatedAt = now
		return s.credServiceRepo.CreateService(ctx, cred)
	}
	cred.TwoFactorEnabled = true
	cred.TwoFactorMethod = method
	cred.TwoFactorVerifiedAt = &now
	cred.RecoveryCodeHashes = recoveryHashes
	cred.RecoveryCodesGeneratedAt = &now
	if cred.PasswordConfigured == nil && s.authSvc != nil && !s.authSvc.ResolveHasPassword(ctx, nil, cred) {
		pwdConfigured := false
		cred.PasswordConfigured = &pwdConfigured
		cred.PasswordHash = "passwordless"
	}
	if method == "totp" {
		cred.LocalTOTPSecretEnc = encSecret
	} else {
		cred.LocalTOTPSecretEnc = ""
	}
	cred.UpdatedAt = now
	return persistCredential(ctx, s.credServiceRepo, cred)
}

func (s *MFAService) resolveSetupActor(ctx context.Context, accountID, accessToken, setupToken string) (targetAccID, email, effAccess, setupSess string, err error) {
	if strings.TrimSpace(setupToken) != "" {
		rec, _, cerr := s.getChallenge(ctx, setupToken)
		if cerr != nil {
			return "", "", "", "", cerr
		}
		if rec.Action != "setup" {
			return "", "", "", "", auth.ErrMFAChallengeExpired
		}
		return rec.AccountID, rec.Email, rec.AccessToken, rec.CognitoSetupSession, nil
	}
	acc, err := s.accountServiceRepo.GetByIDService(ctx, accountID)
	if err != nil {
		return "", "", "", "", err
	}
	if acc == nil || acc.Individual == nil {
		return "", "", "", "", errors.New("account not found")
	}
	return acc.ID, strings.ToLower(strings.TrimSpace(acc.Individual.Email)), strings.TrimSpace(accessToken), "", nil
}

func (s *MFAService) completeSetupChallengeTokens(ctx context.Context, setupToken string) (*auth.TokenPair, bool, error) {
	rec, key, err := s.getChallenge(ctx, setupToken)
	if err != nil {
		return nil, false, err
	}
	if rec.Action != "setup" {
		return nil, false, auth.ErrMFAChallengeExpired
	}
	if _, ok, cerr := consumeKeyOnceAtomic(ctx, s.store, key); cerr != nil || !ok {
		return nil, false, auth.ErrMFAChallengeExpired
	}

	acc, err := s.accountServiceRepo.GetByIDService(ctx, rec.AccountID)
	if err != nil || acc == nil {
		return nil, false, errors.New("account not found")
	}
	targetSessUserID := rec.CognitoSub
	if targetSessUserID == "" {
		targetSessUserID = acc.ID
	}
	var sess *supabaseauth.Session
	if rec.AccessToken != "" && rec.RefreshToken != "" {
		sess = &supabaseauth.Session{
			AccessToken:  rec.AccessToken,
			RefreshToken: rec.RefreshToken,
			UserID:       targetSessUserID,
			Email:        rec.Email,
		}
	} else {
		sess, err = s.issueVerifiedSession(ctx, rec.Email, rec)
		if err != nil {
			return nil, false, err
		}
	}
	if !rec.IsPortal && strings.TrimSpace(rec.CompanyID) != "" && sess.RefreshToken != "" {
		ctxTokens, cerr := s.authSvc.SwitchContext(ctx, acc.ID, rec.CompanyID, sess.RefreshToken)
		if cerr != nil {
			return nil, false, cerr
		}
		return ctxTokens, false, nil
	}
	tokens, err := s.authSvc.issueFinalTokensFromSession(ctx, acc, sess, rec.IsPortal)
	return tokens, rec.IsPortal, err
}

func (s *MFAService) issueVerifiedSession(ctx context.Context, email string, rec mfaChallengeRecord) (*supabaseauth.Session, error) {
	if issuer, ok := s.authSvc.supabaseAuth.(otpSessionIssuer); ok {
		return issuer.IssueSessionForVerifiedOTP(ctx, email)
	}
	otp, err := s.authSvc.supabaseAuth.GenerateEmailOTP(ctx, email)
	if err != nil {
		if rec.AccessToken != "" && rec.RefreshToken != "" {
			return &supabaseauth.Session{
				AccessToken:  rec.AccessToken,
				RefreshToken: rec.RefreshToken,
				UserID:       rec.AccountID,
				Email:        email,
			}, nil
		}
		return nil, err
	}
	return s.authSvc.supabaseAuth.VerifyOTP(ctx, "magiclink", email, "", otp)
}

func (s *MFAService) verifyLocalTOTPForAccount(ctx context.Context, cred *auth.Credential, code string) error {
	if cred == nil || strings.TrimSpace(cred.LocalTOTPSecretEnc) == "" {
		return auth.ErrInvalidMFACode
	}
	encKey, err := s.totpEncryptionKey()
	if err != nil {
		return err
	}
	secret, err := decryptSecretAESGCM(cred.LocalTOTPSecretEnc, encKey)
	if err != nil {
		return auth.ErrInvalidMFACode
	}
	if !verifyTOTPCode(secret, code, time.Now()) {
		return auth.ErrInvalidMFACode
	}
	if !s.claimUsedTOTPCode(ctx, cred.AccountID, code) {
		return auth.ErrInvalidMFACode
	}
	return nil
}

func (s *MFAService) claimUsedTOTPCode(ctx context.Context, accountID, code string) bool {
	norm := strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(code), " ", ""), "-", "")
	sum := sha256.Sum256([]byte(accountID + ":" + norm))
	key := mfaTOTPUsedPrefix + hex.EncodeToString(sum[:16])

	if !isNilOTPStore(s.store) {
		claimed, err := claimKeyOnceAtomic(ctx, s.store, key, "1", 90*time.Second)
		if err != nil {
			return false
		}
		return claimed
	}
	// Release mode must not rely on per-replica in-memory TOTP replay state.
	if config.IsReleaseEnv(os.Getenv("APP_ENV"), os.Getenv("APP_MODE")) {
		return false
	}

	s.usedTOTPMu.Lock()
	defer s.usedTOTPMu.Unlock()
	now := time.Now()
	if exp, ok := s.usedTOTPInMem[key]; ok && now.Before(exp) {
		return false
	}
	s.usedTOTPInMem[key] = now.Add(90 * time.Second)
	return true
}

func (s *MFAService) saveChallenge(ctx context.Context, token string, rec mfaChallengeRecord) error {
	raw, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	return s.store.Set(ctx, mfaChallengeRedisPrefix+token, string(raw), mfaChallengeTTL)
}

func (s *MFAService) getChallenge(ctx context.Context, token string) (mfaChallengeRecord, string, error) {
	token = strings.TrimSpace(token)
	if token == "" || isNilOTPStore(s.store) {
		return mfaChallengeRecord{}, "", auth.ErrMFAChallengeExpired
	}
	key := mfaChallengeRedisPrefix + token
	raw, err := s.store.Get(ctx, key)
	if err != nil || strings.TrimSpace(raw) == "" {
		return mfaChallengeRecord{}, "", auth.ErrMFAChallengeExpired
	}
	var rec mfaChallengeRecord
	if err := json.Unmarshal([]byte(raw), &rec); err != nil {
		return mfaChallengeRecord{}, "", auth.ErrMFAChallengeExpired
	}
	return rec, key, nil
}

func (s *MFAService) recordChallengeFailure(ctx context.Context, key string, _ mfaChallengeRecord) {
	attKey := "mfa:ch_att:" + key
	attempts := incrementFailureAttemptAtomic(ctx, s.store, attKey, mfaChallengeTTL)
	if attempts >= maxMFAChallengeAttempts {
		_ = s.store.Delete(ctx, key)
		_ = s.store.Delete(ctx, attKey)
	}
}

func (s *MFAService) checkLoginMandatory2FA(ctx context.Context, accountID, targetCompanyID string) (bool, string, string, error) {
	if s.securityPolicySvc == nil || s.accountServiceRepo == nil {
		return false, "", "", nil
	}
	if strings.TrimSpace(targetCompanyID) != "" {
		pol, err := s.securityPolicySvc.Get(ctx, targetCompanyID)
		if err != nil {
			return false, "", "", err
		}
		return pol.Require2FA, targetCompanyID, "", nil
	}
	companies, err := s.listCompaniesForMember(ctx, accountID)
	if err != nil {
		return false, "", "", err
	}
	if len(companies) == 0 {
		return false, "", "", nil
	}
	panelCompanies := make([]*account.Account, 0, len(companies))
	for _, c := range companies {
		if c == nil || c.Company == nil || !c.Company.IsActive {
			continue
		}
		if isClientMemberInCompany(c.Company, accountID) {
			continue
		}
		panelCompanies = append(panelCompanies, c)
	}
	if len(panelCompanies) == 0 {
		return false, "", "", nil
	}
	enforcingCount := 0
	var firstCompID, firstCompName string
	for _, c := range panelCompanies {
		pol, perr := s.securityPolicySvc.Get(ctx, c.ID)
		if perr != nil {
			return false, "", "", perr
		}
		if pol.Require2FA {
			enforcingCount++
			if firstCompID == "" {
				firstCompID = c.ID
				firstCompName = c.Company.Name
			}
		}
	}
	// If all active panel workspaces (or the user's single company) require 2FA, prompt immediately before granting a panel session.
	if enforcingCount == len(panelCompanies) {
		return true, firstCompID, firstCompName, nil
	}
	return false, "", "", nil
}

func (s *MFAService) getEnforcingCompanyNames(ctx context.Context, accountID string) ([]string, error) {
	if s.securityPolicySvc == nil {
		return nil, nil
	}
	companies, err := s.listCompaniesForMember(ctx, accountID)
	if err != nil {
		return nil, err
	}
	var names []string
	for _, c := range companies {
		if c == nil || c.Company == nil || !c.Company.IsActive {
			continue
		}
		if isClientMemberInCompany(c.Company, accountID) {
			continue
		}
		pol, perr := s.securityPolicySvc.Get(ctx, c.ID)
		if perr != nil {
			return nil, perr
		}
		if pol.Require2FA {
			names = append(names, c.Company.Name)
		}
	}
	return names, nil
}

func isClientMemberInCompany(comp *company.Company, accountID string) bool {
	if comp == nil {
		return false
	}
	for _, m := range comp.Members {
		if m.AccountID == accountID {
			role := strings.ToLower(strings.TrimSpace(m.FunctionalRole))
			return role == "cliente" || role == "client"
		}
	}
	return false
}

func (s *MFAService) listCompaniesForMember(ctx context.Context, accountID string) ([]*account.Account, error) {
	if s.accountServiceRepo != nil {
		if finder, ok := s.accountServiceRepo.(companiesByMemberServiceFinder); ok {
			return finder.GetCompaniesByMemberIDService(ctx, accountID)
		}
	}
	if s.accountRepo != nil {
		return s.accountRepo.GetCompaniesByMemberID(ctx, accountID)
	}
	return nil, nil
}

func persistCredential(ctx context.Context, repo interface{}, cred *auth.Credential) error {
	if repo == nil || cred == nil {
		return nil
	}
	if updater, ok := repo.(credentialServiceUpdater); ok {
		return updater.UpdateCredentialService(ctx, cred)
	}
	if sr, ok := repo.(auth.ServiceRepository); ok {
		if existing, err := sr.GetByAccountIDService(ctx, cred.AccountID); err == nil && existing != nil {
			*existing = *cred
			return nil
		}
		return sr.CreateService(ctx, cred)
	}
	return nil
}

func maskEmailForDisplay(email string) string {
	return pii.MaskString(pii.KindEmail, strings.TrimSpace(strings.ToLower(email)))
}

func credEmail(acc *account.Account, cred *auth.Credential) string {
	if acc != nil && acc.Individual != nil && strings.TrimSpace(acc.Individual.Email) != "" {
		return strings.ToLower(strings.TrimSpace(acc.Individual.Email))
	}
	if cred != nil {
		return strings.ToLower(strings.TrimSpace(cred.Email))
	}
	return ""
}

func safeSessionStr(sess *supabaseauth.Session, field string) string {
	if sess == nil {
		return ""
	}
	switch field {
	case "user_id":
		return sess.UserID
	case "challenge_session":
		return sess.ChallengeSession
	case "access_token":
		return sess.AccessToken
	case "refresh_token":
		return sess.RefreshToken
	default:
		return ""
	}
}

func containsString(items []string, target string) bool {
	for _, item := range items {
		if item == target {
			return true
		}
	}
	return false
}
