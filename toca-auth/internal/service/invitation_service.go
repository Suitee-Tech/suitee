package service

import (
	"context"
	"crypto/rand"
	"encoding/hex"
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
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca-auth/internal/domain/user"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/oginoino/toca/pkg/audit"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/pii"
)

type InvitationService struct {
	accountRepo    account.Repository
	credentialRepo auth.Repository
	invitationRepo invitation.Repository
	authService    *AuthService
	regService     *RegistrationService
	eventBus       events.EventBus
	config         *app.Config
	groupService   *GroupService
	db             *database.PostgresDB
	// Service-role (BYPASSRLS) surfaces for the public invite flow, which runs
	// before/outside a JWT for the target company (no tenant_id claim).
	accountServiceRepo    account.ServiceRepository
	credentialServiceRepo auth.ServiceRepository
	invitationServiceRepo invitation.ServiceRepository
	verifyCodeLimiter     *securityRateLimiter
	financialClient       *clients.FinancialClient
}

// WithFinancialClient configures plan seat quota checks for team invitations.
func (s *InvitationService) WithFinancialClient(c *clients.FinancialClient) *InvitationService {
	s.financialClient = c
	return s
}

const inviteVerifyRedisPrefix = "invite:verify:"

// WithDB attaches the Postgres runner used to execute multi-step invitation
// acceptance atomically inside a service-role transaction.
func (s *InvitationService) WithDB(db *database.PostgresDB) *InvitationService {
	s.db = db
	return s
}

type pendingInvitationAccepter interface {
	AcceptPendingService(ctx context.Context, companyID, id string) error
}

func NewInvitationService(
	accRepo account.Repository,
	credRepo auth.Repository,
	inviteRepo invitation.Repository,
	authSvc *AuthService,
	regSvc *RegistrationService,
	eventBus events.EventBus,
	cfg *app.Config,
	groupService *GroupService,
	accountServiceRepo account.ServiceRepository,
	credentialServiceRepo auth.ServiceRepository,
	invitationServiceRepo invitation.ServiceRepository,
) *InvitationService {
	return &InvitationService{
		accountRepo:           accRepo,
		credentialRepo:        credRepo,
		invitationRepo:        inviteRepo,
		authService:           authSvc,
		regService:            regSvc,
		eventBus:              eventBus,
		config:                cfg,
		groupService:          groupService,
		accountServiceRepo:    accountServiceRepo,
		credentialServiceRepo: credentialServiceRepo,
		invitationServiceRepo: invitationServiceRepo,
	}
}

const maxInvitationsPerDay = 20

func (s *InvitationService) CreateInvitation(ctx context.Context, requestorID, companyID string, req *invitation.CreateInvitationRequest) (*invitation.Invitation, error) {
	// 0. Verify Company and Permissions
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return nil, err
	}
	if compAcc == nil || compAcc.Type != account.AccountTypeCompany {
		return nil, errors.New("company not found")
	}

	requestorProfile := ""
	if compAcc.Company.OwnerID == requestorID {
		requestorProfile = "owner"
	} else {
		for _, m := range compAcc.Company.Members {
			if m.AccountID == requestorID && m.Active() {
				requestorProfile = m.Profile
				break
			}
		}
	}
	if requestorProfile == "" || (requestorProfile != "owner" && requestorProfile != "admin") {
		return nil, errors.New("unauthorized")
	}

	requestedRole := strings.ToLower(strings.TrimSpace(req.Role))
	if requestedRole == pkgAuth.FunctionalRoleAdmin && requestorProfile != "owner" {
		return nil, errors.New("only the company owner can invite an admin")
	}

	if s.financialClient != nil {
		if err := s.financialClient.EnsureQuota(ctx, companyID, "users"); err != nil {
			return nil, err
		}
	}

	// 1. Rate limit: max invitations per company per day
	invites, err := s.invitationRepo.ListByCompany(ctx, companyID)
	if err != nil {
		return nil, err
	}
	cutoff := time.Now().Add(-24 * time.Hour)
	count := 0
	for _, inv := range invites {
		if inv != nil && inv.CreatedAt.After(cutoff) {
			count++
		}
	}
	if count >= maxInvitationsPerDay {
		return nil, errors.New("invitation limit exceeded: maximum 20 invitations per day per company")
	}

	// 2. Check if user already exists in system (cross-tenant credential check via service pool)
	var existingUser *auth.Credential
	if svcCred, ok := s.credentialRepo.(auth.ServiceRepository); ok {
		existingUser, err = svcCred.GetByEmailService(ctx, req.Email)
	} else {
		existingUser, err = s.credentialRepo.GetByEmail(ctx, req.Email)
	}
	if err != nil {
		return nil, err
	}
	if existingUser != nil {
		for _, m := range compAcc.Company.Members {
			if m.AccountID == existingUser.AccountID {
				return nil, errors.New("user is already a member")
			}
		}
	}

	// 3. Check for existing pending invitation
	existingInvite, err := s.invitationRepo.GetByEmailAndCompany(ctx, req.Email, companyID)
	if err != nil {
		return nil, err
	}
	if existingInvite != nil && existingInvite.Status == "pending" {
		// Cancel the old pending invitation instead of returning an error
		_ = s.invitationRepo.UpdateStatus(ctx, existingInvite.CompanyID, existingInvite.ID, "canceled")
	}

	// 4. Create Invitation
	tokenBytes := make([]byte, 32)
	if _, err := rand.Read(tokenBytes); err != nil {
		return nil, err
	}
	token := hex.EncodeToString(tokenBytes)

	role := requestedRole
	if role == "" || !pkgAuth.IsAssignableRole(role) {
		role = s.resolveDefaultRoleForCompany(ctx, companyID)
		if role == pkgAuth.FunctionalRoleAdmin && requestorProfile != "owner" {
			role = "corretor"
		}
	}

	invite := &invitation.Invitation{
		ID:        uuid.New().String(),
		Name:      strings.TrimSpace(req.Name),
		Email:     req.Email,
		CompanyID: companyID,
		Role:      role,
		GroupIDs:  req.GroupIDs,
		Status:    "pending",
		Token:     token,
		CreatedBy: requestorID,
		CreatedAt: time.Now(),
		ExpiresAt: time.Now().Add(48 * time.Hour),
	}

	if err := s.invitationRepo.Create(ctx, invite); err != nil {
		return nil, err
	}

	// Achado M5 (P2): convite é criação de acesso — auditado SEM o token (o
	// segredo de aceite não vai para a trilha) e com o e-mail mascarado (PII,
	// retenção de 5 anos).
	audit.Record(ctx, audit.Entry{
		Action:     "company.invitation_created",
		EntityType: "company_invitation",
		EntityID:   invite.ID,
		After: map[string]any{
			"email":      pii.MaskString(pii.KindEmail, invite.Email),
			"role":       invite.Role,
			"group_ids":  invite.GroupIDs,
			"expires_at": invite.ExpiresAt,
		},
		Metadata: map[string]any{"company_id": companyID, "actor_id": requestorID},
	})

	// Publish event
	if s.eventBus != nil {
		base := strings.TrimRight(s.config.FrontendURL, "/")
		if base == "" {
			base = s.config.FrontendURL
		}
		eventPayload := domainevents.InvitationCreatedEvent{
			Email:       invite.Email,
			CompanyID:   invite.CompanyID,
			CompanyName: compAcc.Company.Name,
			Role:        invite.Role,
			Token:       invite.Token,
			InviteURL:   fmt.Sprintf("%s/invite?token=%s", base, invite.Token),
		}
		if err := s.eventBus.Publish(ctx, eventPayload); err != nil {
			logger.Error("Failed to publish invitation created event", "error", err)
		}
	}

	return invite, nil
}

// ListInvitations devolve os convites da empresa.
//
// SECURITY (achado C2 da revisão de permissões de 2026-09-19): antes bastava
// ser MEMBRO para listar, e o objeto devolvido incluía o `Token` do convite —
// um bearer de uso único que cria conta para o e-mail convidado e, quando o
// papel do convite é `admin`, um principal root no tenant. Qualquer membro
// (corretor, auditor, membro removido com token ainda válido) podia ler os
// tokens pendentes e aceitá-los por conta própria. Agora só proprietário/admin
// listam, e o token nunca sai daqui (ver handler, que projeta sem Token).
func (s *InvitationService) ListInvitations(ctx context.Context, requestorID, companyID string) ([]*invitation.Invitation, error) {
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return nil, err
	}
	if compAcc == nil || compAcc.Type != account.AccountTypeCompany {
		return nil, errors.New("company not found")
	}

	requestorProfile := ""
	if compAcc.Company.OwnerID == requestorID {
		requestorProfile = "owner"
	} else {
		for _, m := range compAcc.Company.Members {
			if m.AccountID == requestorID {
				requestorProfile = m.Profile
				break
			}
		}
	}
	if requestorProfile != "owner" && requestorProfile != "admin" {
		return nil, errors.New("unauthorized")
	}

	return s.invitationRepo.ListByCompany(ctx, companyID)
}

func (s *InvitationService) ResendInvitation(ctx context.Context, requestorID, companyID, invitationID string) error {
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return err
	}
	if compAcc == nil || compAcc.Type != account.AccountTypeCompany {
		return errors.New("company not found")
	}

	requestorProfile := ""
	if compAcc.Company.OwnerID == requestorID {
		requestorProfile = "owner"
	} else {
		for _, m := range compAcc.Company.Members {
			if m.AccountID == requestorID {
				requestorProfile = m.Profile
				break
			}
		}
	}
	if requestorProfile == "" || (requestorProfile != "owner" && requestorProfile != "admin") {
		return errors.New("unauthorized")
	}

	invites, err := s.invitationRepo.ListByCompany(ctx, companyID)
	if err != nil {
		return err
	}

	var invite *invitation.Invitation
	for _, inv := range invites {
		if inv.ID == invitationID {
			invite = inv
			break
		}
	}

	if invite == nil {
		return errors.New("invitation not found")
	}
	if invite.Status == "accepted" {
		return errors.New("invitation already accepted")
	}

	tokenBytes := make([]byte, 32)
	if _, err := rand.Read(tokenBytes); err != nil {
		return err
	}
	newToken := hex.EncodeToString(tokenBytes)

	newInvite := &invitation.Invitation{
		ID:        uuid.New().String(),
		Name:      invite.Name,
		Email:     invite.Email,
		CompanyID: companyID,
		Role:      invite.Role,
		Status:    "pending",
		Token:     newToken,
		CreatedBy: requestorID,
		CreatedAt: time.Now(),
		ExpiresAt: time.Now().Add(48 * time.Hour),
	}

	if err := s.invitationRepo.Create(ctx, newInvite); err != nil {
		return err
	}
	_ = s.invitationRepo.UpdateStatus(ctx, invite.CompanyID, invite.ID, "canceled")

	audit.Record(ctx, audit.Entry{
		Action:     "company.invitation_resent",
		EntityType: "company_invitation",
		EntityID:   newInvite.ID,
		Before:     map[string]any{"invitation_id": invite.ID, "status": "canceled"},
		After:      map[string]any{"invitation_id": newInvite.ID, "status": "pending", "email": pii.MaskString(pii.KindEmail, newInvite.Email)},
		Metadata:   map[string]any{"company_id": companyID, "actor_id": requestorID},
	})

	if s.eventBus != nil {
		base := strings.TrimRight(s.config.FrontendURL, "/")
		if base == "" {
			base = s.config.FrontendURL
		}
		eventPayload := domainevents.InvitationCreatedEvent{
			Email:       newInvite.Email,
			CompanyID:   newInvite.CompanyID,
			CompanyName: compAcc.Company.Name,
			Role:        newInvite.Role,
			Token:       newInvite.Token,
			InviteURL:   fmt.Sprintf("%s/invite?token=%s", base, newInvite.Token),
		}
		if err := s.eventBus.Publish(ctx, eventPayload); err != nil {
			logger.Error("Failed to publish invitation created event", "error", err)
		}
	}

	return nil
}

func (s *InvitationService) CancelInvitation(ctx context.Context, requestorID, companyID, invitationID string) error {
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return err
	}
	if compAcc == nil || compAcc.Type != account.AccountTypeCompany {
		return errors.New("company not found")
	}

	// SECURITY (achado C2/M6): cancelar convite é ação administrativa —
	// `ResendInvitation` já exigia owner/admin e o cancel aceitava qualquer
	// membro. Alinhado com M6 da revisão.
	requestorProfile := ""
	if compAcc.Company.OwnerID == requestorID {
		requestorProfile = "owner"
	} else {
		for _, m := range compAcc.Company.Members {
			if m.AccountID == requestorID {
				requestorProfile = m.Profile
				break
			}
		}
	}
	if requestorProfile != "owner" && requestorProfile != "admin" {
		return errors.New("unauthorized")
	}

	invites, err := s.invitationRepo.ListByCompany(ctx, companyID)
	if err != nil {
		return err
	}

	var invite *invitation.Invitation
	for _, inv := range invites {
		if inv.ID == invitationID {
			invite = inv
			break
		}
	}

	if invite == nil {
		return errors.New("invitation not found")
	}
	if invite.Status == "accepted" {
		return errors.New("cannot cancel an accepted invitation")
	}

	if err := s.invitationRepo.UpdateStatus(ctx, companyID, invitationID, "canceled"); err != nil {
		return err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "company.invitation_canceled",
		EntityType: "company_invitation",
		EntityID:   invitationID,
		After:      map[string]any{"status": "canceled"},
		Metadata:   map[string]any{"company_id": companyID, "actor_id": requestorID},
	})
	return nil
}

func (s *InvitationService) GetInvitation(ctx context.Context, token string) (*invitation.Invitation, bool, error) {
	invite, err := s.invitationServiceRepo.GetByTokenService(ctx, token)
	if err != nil {
		return nil, false, err
	}
	if invite == nil {
		return nil, false, errors.New("invalid invitation token")
	}
	if invite.Status != "pending" {
		return nil, false, errors.New("invitation is not pending")
	}
	if time.Now().After(invite.ExpiresAt) {
		return nil, false, errors.New("invitation expired")
	}

	isRegistered := false
	cred, err := s.credentialServiceRepo.GetByEmailService(ctx, invite.Email)
	if err == nil && cred != nil {
		var acc *account.Account
		if s.accountServiceRepo != nil {
			acc, _ = s.accountServiceRepo.GetByIDService(ctx, cred.AccountID)
		}
		hasPassword := true
		if s.authService != nil {
			hasPassword = s.authService.ResolveHasPassword(ctx, acc, cred)
		} else if cred.PasswordConfigured != nil {
			hasPassword = *cred.PasswordConfigured
		} else if cred.PasswordHash == "" || cred.PasswordHash == "passwordless" {
			hasPassword = false
		}
		if hasPassword {
			if cred.IsVerified {
				isRegistered = true
			} else if s.accountServiceRepo != nil {
				if compFinder, ok := s.accountServiceRepo.(companiesByMemberServiceFinder); ok {
					if comps, cerr := compFinder.GetCompaniesByMemberIDService(ctx, cred.AccountID); cerr == nil && len(comps) > 0 {
						isRegistered = true
					}
				} else {
					isRegistered = true
				}
			} else {
				isRegistered = true
			}
		}
	}

	return invite, isRegistered, nil
}

func (s *InvitationService) inviteSendLimiter() *securityRateLimiter {
	if s.verifyCodeLimiter == nil && s.authService != nil {
		s.verifyCodeLimiter = newSecurityRateLimiter(s.authService.redis, "inv:ev_rl:", 5, 15*time.Minute)
	}
	return s.verifyCodeLimiter
}

func inviteVerifyIdentifier(token, email string) string {
	return strings.TrimSpace(token) + ":" + strings.ToLower(strings.TrimSpace(email))
}

// SendInvitationVerificationCode envia código de 6 dígitos para o e-mail do convite validar a caixa postal.
func (s *InvitationService) SendInvitationVerificationCode(ctx context.Context, token string) error {
	invite, _, err := s.GetInvitation(ctx, token)
	if err != nil {
		return err
	}
	if s.authService == nil || isNilOTPStore(s.authService.redis) {
		return ErrAuthUpstreamUnavailable
	}
	emailLower := strings.ToLower(strings.TrimSpace(invite.Email))
	if !s.inviteSendLimiter().Allow(ctx, inviteVerifyIdentifier(token, emailLower)) {
		return ErrOTPRateLimited
	}
	code, err := issueStoredCode(ctx, s.authService.redis, inviteVerifyRedisPrefix, inviteVerifyIdentifier(token, emailLower), emailVerifyCodeTTL)
	if err != nil {
		return err
	}
	if s.eventBus == nil {
		return errors.New("event bus unavailable")
	}
	return s.eventBus.Publish(ctx, domainevents.EmailVerificationRequestedEvent{
		Email: emailLower,
		Code:  code,
	})
}

func (s *InvitationService) AcceptPublicInvitation(ctx context.Context, token string, req *auth.RegisterRequest) (*auth.TokenPair, error) {
	invite, isRegistered, err := s.GetInvitation(ctx, token)
	if err != nil {
		return nil, err
	}
	if s.authService == nil || s.authService.supabaseAuth == nil {
		return nil, errors.New("supabase auth not configured")
	}
	if req == nil || req.Password == "" {
		return nil, errors.New("password is required")
	}

	emailLower := strings.ToLower(strings.TrimSpace(invite.Email))
	var existingAcc *account.Account
	var existingCred *auth.Credential
	if s.accountServiceRepo != nil {
		existingAcc, _ = s.accountServiceRepo.GetByIndividualEmailService(ctx, emailLower)
	}
	if existingAcc == nil && s.credentialServiceRepo != nil {
		if c, err := s.credentialServiceRepo.GetByEmailService(ctx, emailLower); err == nil && c != nil {
			existingCred = c
			if s.accountServiceRepo != nil {
				existingAcc, _ = s.accountServiceRepo.GetByIDService(ctx, c.AccountID)
			}
		}
	}
	if existingCred == nil && existingAcc != nil && s.credentialServiceRepo != nil {
		existingCred, _ = s.credentialServiceRepo.GetByAccountIDService(ctx, existingAcc.ID)
	}

	// Cliente pré-cadastrado sem senha OU cadastro direto órfão ainda não verificado deve poder definir senha + validar e-mail.
	needsPasswordSetup := !isRegistered
	if existingCred != nil && !existingCred.IsVerified && existingAcc != nil {
		if compFinder, ok := s.accountServiceRepo.(companiesByMemberServiceFinder); ok {
			if comps, cerr := compFinder.GetCompaniesByMemberIDService(ctx, existingAcc.ID); cerr == nil && len(comps) == 0 {
				needsPasswordSetup = true
			}
		}
	}
	if !needsPasswordSetup && existingCred != nil && s.authService != nil {
		needsPasswordSetup = !s.authService.ResolveHasPassword(ctx, existingAcc, existingCred)
	} else if !needsPasswordSetup && existingCred != nil && existingCred.PasswordConfigured != nil {
		needsPasswordSetup = !*existingCred.PasswordConfigured
	} else if !needsPasswordSetup {
		isClientRole := existingAcc != nil && existingAcc.Individual != nil && (strings.EqualFold(existingAcc.Individual.Role, "client") || strings.EqualFold(existingAcc.Individual.Role, "cliente"))
		if isClientRole {
			pend, pendErr := isPasswordActivationPending(ctx, s.authService.supabaseAuth, true, existingCred, emailLower)
			if pendErr != nil {
				return nil, ErrAuthUpstreamUnavailable
			}
			needsPasswordSetup = pend
		}
	}

	var sess *supabaseauth.Session
	createdNewProviderUser := false
	useExistingSignIn := (isRegistered && !needsPasswordSetup) || (req.FirstName == "" && (existingAcc == nil || !needsPasswordSetup))
	if useExistingSignIn {
		limiter := s.authService.loginLimiterOrDefault()
		if !limiter.Allowed(ctx, emailLower) {
			return nil, auth.ErrTooManyAttempts
		}
		sess, err = s.authService.supabaseAuth.SignInWithPassword(ctx, emailLower, req.Password)
		if err != nil {
			if upstream := wrapAuthUpstreamErr(err); upstream != nil {
				return nil, upstream
			}
			if !isRegistered && req.FirstName == "" {
				return nil, errors.New("firstname is required to create account")
			}
			limiter.Record(ctx, emailLower)
			return nil, errors.New("invalid credentials")
		}
		limiter.Reset(ctx, emailLower)
		if existingAcc != nil && existingAcc.Individual != nil && !existingAcc.Individual.IsActive {
			return nil, ErrAccountInactive
		}
		// Usuário existente com 2FA ativo precisa validar o 2º fator (TOTP ou código de recuperação) no desafio 2FA.
		requiresMFA := (sess != nil && sess.ChallengeName == "SOFTWARE_TOKEN_MFA") || (existingCred != nil && existingCred.TwoFactorEnabled)
		if requiresMFA {
			switch {
			case strings.TrimSpace(req.MFACode) != "":
				if totpCli, ok := s.authService.supabaseAuth.(totpProvider); ok && sess != nil && sess.ChallengeSession != "" {
					sess, err = totpCli.RespondToSoftwareTokenChallenge(ctx, sess.ChallengeSession, emailLower, req.MFACode)
					if err != nil {
						return nil, err
					}
				} else if s.authService.mfaSvc != nil {
					if verifyErr := s.authService.mfaSvc.verifyLocalTOTPForAccount(ctx, existingCred, req.MFACode); verifyErr != nil {
						if existingCred == nil || len(existingCred.RecoveryCodeHashes) == 0 {
							return nil, auth.ErrInvalidMFACode
						}
						nextHashes, matched := consumeRecoveryCodeHash(existingCred.RecoveryCodeHashes, existingAcc.ID, req.MFACode)
						if !matched {
							return nil, auth.ErrInvalidMFACode
						}
						existingCred.RecoveryCodeHashes = nextHashes
						_ = persistCredential(ctx, s.credentialServiceRepo, existingCred)
					}
					sess, err = s.authService.mfaSvc.issueVerifiedSession(ctx, emailLower, mfaChallengeRecord{AccountID: existingAcc.ID})
					if err != nil {
						return nil, err
					}
				}
			default:
				if s.authService.mfaSvc != nil && existingAcc != nil {
					// Aceita somente após o usuário concluir o desafio 2FA no fluxo público.
					challengeErr := s.authService.mfaSvc.EvaluatePasswordLogin(ctx, existingAcc, existingCred, sess, false, invite.CompanyID)
					var mfaErr *MFAChallengeError
					if errors.As(challengeErr, &mfaErr) && mfaErr.Result != nil && mfaErr.Result.ChallengeToken != "" {
						_ = s.authService.mfaSvc.attachInviteTokenToChallenge(ctx, mfaErr.Result.ChallengeToken, token, invite.CompanyID)
						return nil, challengeErr
					}
					if challengeErr != nil {
						return nil, challengeErr
					}
				}
				return nil, auth.ErrMFARequired
			}
		}
	} else {
		if req.FirstName == "" && (existingAcc == nil || existingAcc.Individual == nil || existingAcc.Individual.FirstName == "") {
			return nil, errors.New("firstname is required to create account")
		}
		if err := auth.ValidatePasswordComplexity(req.Password); err != nil {
			return nil, err
		}
		if s.authService.config != nil && s.authService.config.RequireEmailVerification {
			if isNilOTPStore(s.authService.redis) {
				return nil, ErrAuthUpstreamUnavailable
			}
			if verr := verifyStoredCodeAtomic(ctx, s.authService.redis, inviteVerifyRedisPrefix, inviteVerifyIdentifier(token, emailLower), req.VerificationCode, emailVerifyCodeTTL); verr != nil {
				return nil, auth.ErrInvalidVerificationCode
			}
		}

		regReq := *req
		if strings.TrimSpace(regReq.Email) == "" {
			regReq.Email = emailLower
		}
		if regReq.ConfirmPassword == "" {
			regReq.ConfirmPassword = regReq.Password
		}
		if regReq.Type == "" {
			regReq.Type = "individual"
		}
		if err := regReq.Validate(); err != nil {
			return nil, err
		}

		if needsPasswordSetup && existingAcc != nil {
			if act, ok := s.authService.supabaseAuth.(userActivator); ok {
				if _, actErr := act.ActivateUserWithPassword(ctx, emailLower, req.Password); actErr != nil {
					return nil, actErr
				}
			} else {
				_, signUpErr := s.authService.supabaseAuth.SignUp(ctx, emailLower, req.Password)
				if errors.Is(signUpErr, auth.ErrEmailAlreadyExists) {
					if uerr := s.authService.supabaseAuth.UpdateUserPassword(ctx, existingAcc.ID, req.Password); uerr != nil {
						return nil, uerr
					}
				} else if signUpErr != nil {
					return nil, signUpErr
				}
			}
			sess, err = s.authService.supabaseAuth.SignInWithPassword(ctx, emailLower, req.Password)
			if err != nil {
				return nil, err
			}
		} else {
			sess, err = s.authService.supabaseAuth.SignUp(ctx, emailLower, req.Password)
			if err != nil {
				return nil, err
			}
			createdNewProviderUser = true
		}
	}

	userID := sess.UserID
	if userID == "" && existingAcc != nil {
		userID = existingAcc.ID
	}
	rollbackProviderUser := func() {
		if createdNewProviderUser && userID != "" {
			cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			_ = s.authService.supabaseAuth.DeleteUser(cleanupCtx, userID)
		}
	}

	userAcc, err := s.accountServiceRepo.GetByIDService(ctx, userID)
	if err != nil {
		rollbackProviderUser()
		return nil, err
	}
	if userAcc == nil && existingAcc != nil {
		userAcc = existingAcc
		userID = existingAcc.ID
	}
	if userAcc == nil {
		userAcc = &account.Account{
			ID:        userID,
			Type:      account.AccountTypeIndividual,
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
			Individual: &user.User{
				ID:        userID,
				FirstName: req.FirstName,
				LastName:  req.LastName,
				FullName:  strings.TrimSpace(req.FirstName + " " + req.LastName),
				Email:     emailLower,
				Phone:     req.Phone,
				Bio:       req.Bio,
				Role:      "user",
				IsActive:  true,
			},
		}
		if err := s.accountServiceRepo.CreateService(ctx, userAcc); err != nil {
			rollbackProviderUser()
			return nil, err
		}
	}
	ensureCredentialRecord(ctx, s.credentialServiceRepo, userAcc)

	acceptReq := &invitation.AcceptInvitationRequest{Token: token}
	if err := s.AcceptInvitation(ctx, userID, acceptReq); err != nil {
		rollbackProviderUser()
		return nil, err
	}

	functionalRole, profile := s.resolveAcceptedMemberRoleAndProfile(ctx, invite, "")
	if compAcc, err := s.accountServiceRepo.GetByIDService(ctx, invite.CompanyID); err == nil && compAcc != nil && compAcc.Company != nil {
		functionalRole, profile = s.resolveAcceptedMemberRoleAndProfile(ctx, invite, compAcc.Company.OwnerID)
	}

	appMeta := map[string]interface{}{
		"account_id":      userAcc.ID,
		"tenant_id":       invite.CompanyID,
		"permission":      profile,
		"functional_role": functionalRole,
		"type":            string(userAcc.Type),
	}
	providerUserID := s.authService.resolveProviderUserID(ctx, sess.UserID, userAcc)
	rollbackInviteAndProvider := func() {
		rollbackProviderUser()
		if s.invitationServiceRepo != nil {
			_ = s.invitationServiceRepo.UpdateStatusService(ctx, invite.CompanyID, invite.ID, "pending")
		}
	}
	if err := s.authService.supabaseAuth.UpdateAppMetadata(ctx, providerUserID, appMeta); err != nil {
		rollbackInviteAndProvider()
		return nil, err
	}
	if verifier, ok := s.authService.supabaseAuth.(emailVerifier); ok {
		if verr := verifier.MarkEmailVerified(ctx, emailLower); verr != nil && s.authService.config != nil && s.authService.config.RequireEmailVerification {
			rollbackInviteAndProvider()
			return nil, fmt.Errorf("confirm email verification in provider: %w", verr)
		}
	}
	markLocalCredentialVerified(ctx, s.credentialServiceRepo, emailLower)
	if s.credentialServiceRepo != nil {
		if cred, cerr := s.credentialServiceRepo.GetByAccountIDService(ctx, userID); cerr == nil && cred != nil {
			configured := true
			cred.PasswordConfigured = &configured
			cred.IsVerified = true
			cred.UpdatedAt = time.Now()
			_ = persistCredential(ctx, s.credentialServiceRepo, cred)

			// Se a empresa exige 2FA ativo e o novo membro ainda não configurou, retém o JWT até concluir o setup.
			if s.authService.securityPolicySvc != nil && !cred.TwoFactorEnabled && s.authService.mfaSvc != nil {
				pol, perr := s.authService.securityPolicySvc.Get(ctx, invite.CompanyID)
				if perr != nil {
					return nil, perr
				}
				if pol.Require2FA {
					return nil, s.authService.mfaSvc.EvaluatePasswordLogin(ctx, userAcc, cred, sess, false, invite.CompanyID)
				}
			}
		}
	}

	refreshed, err := s.authService.supabaseAuth.RefreshToken(ctx, sess.RefreshToken)
	if err != nil {
		return nil, err
	}

	return &auth.TokenPair{
		AccessToken:  refreshed.AccessToken,
		RefreshToken: refreshed.RefreshToken,
	}, nil
}

func (s *InvitationService) AcceptInvitation(ctx context.Context, userID string, req *invitation.AcceptInvitationRequest) error {
	acceptFn := func(workCtx context.Context) error {
		invite, err := s.invitationServiceRepo.GetByTokenService(workCtx, req.Token)
		if err != nil {
			return err
		}
		if invite == nil {
			return errors.New("invalid invitation token")
		}
		if invite.Status != "pending" {
			return errors.New("invitation is not pending")
		}
		if time.Now().After(invite.ExpiresAt) {
			_ = s.invitationServiceRepo.UpdateStatusService(workCtx, invite.CompanyID, invite.ID, "expired")
			return errors.New("invitation expired")
		}

		userAcc, err := s.accountServiceRepo.GetByIDService(workCtx, userID)
		if err != nil {
			return err
		}
		if userAcc == nil {
			return errors.New("user not found")
		}
		userEmail := ""
		if userAcc.Individual != nil {
			userEmail = userAcc.Individual.Email
		}
		if strings.TrimSpace(strings.ToLower(userEmail)) != strings.TrimSpace(strings.ToLower(invite.Email)) {
			return errors.New("email mismatch")
		}

		if s.financialClient != nil {
			if err := s.financialClient.EnsureQuota(workCtx, invite.CompanyID, "users"); err != nil {
				return err
			}
		}

		// Claim the invitation with WHERE status = 'pending' before mutating the
		// company member list so concurrent accepts cannot race. Inside
		// RunInServiceContext, a downstream failure rolls back the status update.
		if accepter, ok := s.invitationServiceRepo.(pendingInvitationAccepter); ok {
			if err := accepter.AcceptPendingService(workCtx, invite.CompanyID, invite.ID); err != nil {
				return err
			}
		} else {
			if err := s.invitationServiceRepo.UpdateStatusService(workCtx, invite.CompanyID, invite.ID, "accepted"); err != nil {
				return err
			}
		}

		compAcc, err := getAccountForUpdateService(workCtx, s.accountServiceRepo, invite.CompanyID)
		if err != nil {
			return err
		}
		if compAcc == nil || compAcc.Type != account.AccountTypeCompany || compAcc.Company == nil {
			return errors.New("company not found")
		}

		isMember := false
		for _, m := range compAcc.Company.Members {
			if m.AccountID == userID {
				isMember = true
				break
			}
		}

		if !isMember {
			functionalRole, profile := s.resolveAcceptedMemberRoleAndProfile(workCtx, invite, compAcc.Company.OwnerID)

			compAcc.Company.Members = append(compAcc.Company.Members, company.CompanyMember{
				AccountID:      userID,
				Profile:        profile,
				FunctionalRole: functionalRole,
			})
			if err := s.accountServiceRepo.UpdateService(workCtx, compAcc); err != nil {
				return err
			}
		}

		if s.groupService != nil {
			if err := s.groupService.EnsureDefaultGroupForMember(workCtx, invite.CompanyID, userID); err != nil {
				logger.Warn("Failed to ensure default group for member upon invitation acceptance", "companyID", invite.CompanyID, "userID", userID, "error", err)
			}
		}

		return nil
	}

	if s.db != nil {
		if err := s.db.RunInServiceContext(ctx, acceptFn); err != nil {
			return err
		}
	} else {
		if err := acceptFn(ctx); err != nil {
			return err
		}
	}

	return nil
}

// AcceptInvitationByToken aceita um convite pelo token para o usuário informado (ex.: conclusão pós-2FA).
func (s *InvitationService) AcceptInvitationByToken(ctx context.Context, userID, token string) error {
	return s.AcceptInvitation(ctx, userID, &invitation.AcceptInvitationRequest{Token: token})
}

func (s *InvitationService) resolveDefaultRoleForCompany(ctx context.Context, companyID string) string {
	if s.authService != nil && s.authService.tenantSettingsRepo != nil {
		if defRole, err := s.authService.tenantSettingsRepo.GetDefaultRole(ctx, companyID); err == nil && defRole != "" {
			return defRole
		}
	}
	return "corretor"
}

func (s *InvitationService) resolveAcceptedMemberRoleAndProfile(ctx context.Context, inv *invitation.Invitation, companyOwnerID string) (functionalRole, profile string) {
	functionalRole = strings.ToLower(strings.TrimSpace(inv.Role))
	if !pkgAuth.IsAssignableRole(functionalRole) {
		functionalRole = s.resolveDefaultRoleForCompany(ctx, inv.CompanyID)
	}
	// Only invitations created by the company owner may grant the "admin" root profile;
	// otherwise non-owner admins could bypass AddUserToCompany's owner-only check via invites.
	if functionalRole == pkgAuth.FunctionalRoleAdmin && (companyOwnerID == "" || inv.CreatedBy != companyOwnerID) {
		return "gestor", "member"
	}
	if functionalRole == pkgAuth.FunctionalRoleAdmin {
		return functionalRole, "admin"
	}
	return functionalRole, "member"
}
