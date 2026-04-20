package service

import (
"context"
"crypto/rand"
"encoding/hex"
"errors"
"fmt"
"time"

"golang.org/x/crypto/bcrypt"

"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/company"
	domainevents "github.com/oginoino/toca-auth/internal/domain/events"
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca-auth/internal/infrastructure/session"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
)

type InvitationService struct {
	accountRepo    account.Repository
	credentialRepo auth.Repository
	invitationRepo invitation.Repository
	authService    *AuthService
	regService     *RegistrationService
	eventBus       events.EventBus
	config         *app.Config
	sessionStore   *session.Store
	groupService   *GroupService
}

func NewInvitationService(
	accRepo account.Repository,
	credRepo auth.Repository,
	inviteRepo invitation.Repository,
	authSvc *AuthService,
	regSvc *RegistrationService,
	eventBus events.EventBus,
	cfg *app.Config,
	sessionStore *session.Store,
	groupService *GroupService,
) *InvitationService {
	return &InvitationService{
		accountRepo:    accRepo,
		credentialRepo: credRepo,
		invitationRepo: inviteRepo,
		authService:    authSvc,
		regService:     regSvc,
		eventBus:       eventBus,
		config:         cfg,
		sessionStore:   sessionStore,
		groupService:   groupService,
	}
}

const maxInvitationsPerDay = 20

func (s *InvitationService) CreateInvitation(ctx context.Context, requestorID, companyID string, req *invitation.CreateInvitationRequest) (*invitation.Invitation, error) {
// 0. Rate limit: max invitations per company per day
if s.sessionStore != nil {
rateLimitKey := fmt.Sprintf("invite_limit:%s", companyID)
count, _ := s.sessionStore.IncrInviteCounter(ctx, rateLimitKey)
if count > maxInvitationsPerDay {
return nil, errors.New("invitation limit exceeded: maximum 20 invitations per day per company")
}
}

// 1. Verify Company and Permissions
compAcc, err := s.accountRepo.GetByID(ctx, companyID)
if err != nil {
return nil, err
}
if compAcc == nil || compAcc.Type != account.AccountTypeCompany {
return nil, errors.New("company not found")
}

isMember := false
for _, m := range compAcc.Company.Members {
if m.AccountID == requestorID {
isMember = true
break
}
}
if !isMember {
return nil, errors.New("unauthorized")
}

// 2. Check if user already exists in system
existingUser, err := s.credentialRepo.GetByEmail(ctx, req.Email)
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
_ = s.invitationRepo.UpdateStatus(ctx, existingInvite.ID, "canceled")
}

// 4. Create Invitation
tokenBytes := make([]byte, 32)
if _, err := rand.Read(tokenBytes); err != nil {
return nil, err
}
token := hex.EncodeToString(tokenBytes)

role := req.Role
if role == "" || !pkgAuth.IsValidFunctionalRole(role) {
	if s.authService.tenantSettingsRepo != nil {
		defRole, _ := s.authService.tenantSettingsRepo.GetDefaultRole(ctx, companyID)
		if defRole != "" {
			role = defRole
		} else {
			role = "corretor"
		}
	} else {
		role = "corretor"
	}
}

invite := &invitation.Invitation{
Email:     req.Email,
CompanyID: companyID,
Role:      role,
GroupIDs:  req.GroupIDs,
Status:    "pending",
Token:     token,
CreatedBy: requestorID,
ExpiresAt: time.Now().Add(48 * time.Hour),
}

if err := s.invitationRepo.Create(ctx, invite); err != nil {
return nil, err
}

// Publish event
if s.eventBus != nil {
eventPayload := domainevents.InvitationCreatedEvent{
Email:       invite.Email,
CompanyID:   invite.CompanyID,
CompanyName: compAcc.Company.Name,
Role:        invite.Role,
Token:       invite.Token,
InviteURL:   fmt.Sprintf("%s/invite?token=%s", s.config.FrontendURL, invite.Token),
}
if err := s.eventBus.Publish(ctx, eventPayload); err != nil {
logger.Error("Failed to publish invitation created event", "error", err)
}
}

return invite, nil
}

func (s *InvitationService) ListInvitations(ctx context.Context, requestorID, companyID string) ([]*invitation.Invitation, error) {
compAcc, err := s.accountRepo.GetByID(ctx, companyID)
if err != nil {
return nil, err
}
if compAcc == nil || compAcc.Type != account.AccountTypeCompany {
return nil, errors.New("company not found")
}

isMember := false
for _, m := range compAcc.Company.Members {
if m.AccountID == requestorID {
isMember = true
break
}
}
if !isMember {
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

isMember := false
for _, m := range compAcc.Company.Members {
if m.AccountID == requestorID {
isMember = true
break
}
}
if !isMember {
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
Email:     invite.Email,
CompanyID: companyID,
Role:      invite.Role,
Status:    "pending",
Token:     newToken,
CreatedBy: requestorID,
ExpiresAt: time.Now().Add(48 * time.Hour),
}

if err := s.invitationRepo.Create(ctx, newInvite); err != nil {
return err
}
_ = s.invitationRepo.UpdateStatus(ctx, invite.ID, "canceled")

if s.eventBus != nil {
eventPayload := domainevents.InvitationCreatedEvent{
Email:       newInvite.Email,
CompanyID:   newInvite.CompanyID,
CompanyName: compAcc.Company.Name,
Role:        newInvite.Role,
Token:       newInvite.Token,
InviteURL:   fmt.Sprintf("%s/invite?token=%s", s.config.FrontendURL, newInvite.Token),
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

isMember := false
for _, m := range compAcc.Company.Members {
if m.AccountID == requestorID {
isMember = true
break
}
}
if !isMember {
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

return s.invitationRepo.UpdateStatus(ctx, invitationID, "canceled")
}

func (s *InvitationService) GetInvitation(ctx context.Context, token string) (*invitation.Invitation, bool, error) {
invite, err := s.invitationRepo.GetByToken(ctx, token)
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
cred, err := s.credentialRepo.GetByEmail(ctx, invite.Email)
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

cred, err := s.credentialRepo.GetByEmail(ctx, invite.Email)
if err != nil {
if err.Error() == "mongo: no documents in result" || err.Error() == "not found" || err.Error() == "credential not found" {
// continue below
} else {
return nil, err
}
}

var userID string
var pair *auth.TokenPair

if cred == nil {
if req.Password == "" || req.FirstName == "" {
return nil, errors.New("password and firstname are required to create account")
}

registerReq := &auth.RegisterRequest{
Email:       invite.Email,
Password:    req.Password,
Type:        string(account.AccountTypeIndividual),
FirstName:   req.FirstName,
LastName:    req.LastName,
Phone:       req.Phone,
Bio:         req.Bio,
Role:        req.Role,
}
newPair, err := s.regService.Register(ctx, registerReq)
if err != nil {
return nil, err
}
pair = newPair

newCred, err := s.credentialRepo.GetByEmail(ctx, invite.Email)
if err != nil {
return nil, err
}
userID = newCred.AccountID
} else {
userID = cred.AccountID
if req.Password == "" {
return nil, errors.New("password is required to accept invitation for an existing account")
}
if err := bcrypt.CompareHashAndPassword([]byte(cred.PasswordHash), []byte(req.Password)); err != nil {
return nil, errors.New("invalid credentials: password does not match the existing account")
}

userAcc, err := s.accountRepo.GetByID(ctx, userID)
if err != nil {
return nil, err
}
name := ""
if userAcc.Individual != nil {
name = userAcc.Individual.FullName
}
// Do not hardcode "admin". Since context isn't switched, we pass empty strings.
pair, err = s.authService.GenerateTokenPair(userID, cred.Email, name, "", cred.Role, "", "", string(userAcc.Type), "")
if err != nil {
return nil, err
}
}

acceptReq := &invitation.AcceptInvitationRequest{Token: token}
if err := s.AcceptInvitation(ctx, userID, acceptReq); err != nil {
return nil, err
}

return pair, nil
}

func (s *InvitationService) AcceptInvitation(ctx context.Context, userID string, req *invitation.AcceptInvitationRequest) error {
invite, err := s.invitationRepo.GetByToken(ctx, req.Token)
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
s.invitationRepo.UpdateStatus(ctx, invite.ID, "expired")
return errors.New("invitation expired")
}

userAcc, err := s.accountRepo.GetByID(ctx, userID)
if err != nil {
return err
}
if userAcc == nil {
return errors.New("user not found")
}

cred, err := s.credentialRepo.GetByAccountID(ctx, userID)
if err != nil {
return err
}
if cred.Email != invite.Email {
return errors.New("email mismatch")
}

compAcc, err := s.accountRepo.GetByID(ctx, invite.CompanyID)
if err != nil {
return err
}
if compAcc == nil {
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
functionalRole := invite.Role
if !pkgAuth.IsValidFunctionalRole(functionalRole) {
// Fallback if invalid or empty
if s.authService.tenantSettingsRepo != nil {
defRole, _ := s.authService.tenantSettingsRepo.GetDefaultRole(ctx, invite.CompanyID)
if defRole != "" {
functionalRole = defRole
} else {
functionalRole = "corretor"
}
} else {
functionalRole = "corretor"
}
}

// Map profile based on functional role
profile := "member"
if functionalRole == pkgAuth.FunctionalRoleAdmin {
profile = "admin"
}

compAcc.Company.Members = append(compAcc.Company.Members, company.CompanyMember{
AccountID: userID,
Profile:   profile,
FunctionalRole: functionalRole,
})
if err := s.accountRepo.Update(ctx, compAcc); err != nil {
return err
}
}

	if err := s.invitationRepo.UpdateStatus(ctx, invite.ID, "accepted"); err != nil {
		return err
	}

	if s.groupService != nil {
		if err := s.groupService.EnsureDefaultGroupForMember(ctx, invite.CompanyID, userID); err != nil {
			logger.Warn("Failed to ensure default group for member upon invitation acceptance", "companyID", invite.CompanyID, "userID", userID, "error", err)
		}
	}

	return nil
}
