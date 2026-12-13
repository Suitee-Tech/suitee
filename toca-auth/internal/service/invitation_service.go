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
}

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
		isRegistered = true
	}

	return invite, isRegistered, nil
}

func (s *InvitationService) AcceptPublicInvitation(ctx context.Context, token string, req *auth.RegisterRequest) (*auth.TokenPair, error) {
	invite, _, err := s.GetInvitation(ctx, token)
	if err != nil {
		return nil, err
	}
	if s.authService == nil || s.authService.supabaseAuth == nil {
		return nil, errors.New("supabase auth not configured")
	}
	if req == nil || req.Password == "" {
		return nil, errors.New("password is required")
	}

	var sess *supabaseauth.Session
	sess, err = s.authService.supabaseAuth.SignInWithPassword(ctx, invite.Email, req.Password)
	if err != nil {
		if req.FirstName == "" {
			return nil, errors.New("firstname is required to create account")
		}
		regReq := *req
		if strings.TrimSpace(regReq.Email) == "" {
			regReq.Email = invite.Email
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
		sess, err = s.authService.supabaseAuth.SignUp(ctx, invite.Email, req.Password)
		if err != nil {
			return nil, err
		}
	}

	userID := sess.UserID
	userAcc, err := s.accountServiceRepo.GetByIDService(ctx, userID)
	if err != nil {
		return nil, err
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
				Email:     invite.Email,
				Phone:     req.Phone,
				Bio:       req.Bio,
				Role:      "user",
				IsActive:  true,
			},
		}
		if err := s.accountServiceRepo.CreateService(ctx, userAcc); err != nil {
			return nil, err
		}
	}
	ensureCredentialRecord(ctx, s.credentialServiceRepo, userAcc)

	acceptReq := &invitation.AcceptInvitationRequest{Token: token}
	if err := s.AcceptInvitation(ctx, userID, acceptReq); err != nil {
		return nil, err
	}

	functionalRole, profile := s.resolveAcceptedMemberRoleAndProfile(ctx, invite, "")
	if compAcc, err := s.accountServiceRepo.GetByIDService(ctx, invite.CompanyID); err == nil && compAcc != nil && compAcc.Company != nil {
		functionalRole, profile = s.resolveAcceptedMemberRoleAndProfile(ctx, invite, compAcc.Company.OwnerID)
	}

	appMeta := map[string]interface{}{
		// P2/M9: `account_id` é a identidade (conta local criada/reutilizada pelo
		// convite); `tenant_id` é a EMPRESA que convidou. Antes o cliente
		// convidado não tinha identidade própria e o middleware usava o
		// `tenant_id` como se fosse conta — `/me`, `/lgpd/me/account` e checagem
		// de vínculo passavam a operar sobre o id da empresa.
		"account_id":      userAcc.ID,
		"tenant_id":       invite.CompanyID,
		"permission":      profile,
		"functional_role": functionalRole,
		"type":            string(userAcc.Type),
	}
	if err := s.authService.supabaseAuth.UpdateAppMetadata(ctx, userID, appMeta); err != nil {
		return nil, err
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
