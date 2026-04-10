package service

import (
"context"
"errors"
"fmt"
"time"

"golang.org/x/crypto/bcrypt"
"go.mongodb.org/mongo-driver/v2/bson"

"github.com/oginoino/toca-auth/internal/app"
"github.com/oginoino/toca-auth/internal/domain/account"
"github.com/oginoino/toca-auth/internal/domain/auth"
"github.com/oginoino/toca-auth/internal/domain/company"
domainevents "github.com/oginoino/toca-auth/internal/domain/events"
"github.com/oginoino/toca-auth/internal/domain/user"
"github.com/oginoino/toca/pkg/events"
"github.com/oginoino/toca/pkg/logger"
)

type RegistrationService struct {
accountRepo    account.Repository
credentialRepo auth.Repository
authService    *AuthService
eventBus       events.EventBus
config         *app.Config
}

func NewRegistrationService(
accRepo account.Repository,
credRepo auth.Repository,
authSvc *AuthService,
eventBus events.EventBus,
cfg *app.Config,
) *RegistrationService {
return &RegistrationService{
accountRepo:    accRepo,
credentialRepo: credRepo,
authService:    authSvc,
eventBus:       eventBus,
config:         cfg,
}
}

func (s *RegistrationService) Register(ctx context.Context, req *auth.RegisterRequest) (*auth.TokenPair, error) {
// 1. Check if user exists
existing, err := s.credentialRepo.GetByEmail(ctx, req.Email)
if err != nil {
return nil, err
}
if existing != nil {
return nil, errors.New("email already exists")
}

// 2. Validate password complexity and hash
if err := auth.ValidatePasswordComplexity(req.Password); err != nil {
return nil, err
}
hashedPassword, err := bcrypt.GenerateFromPassword([]byte(req.Password), s.config.BcryptCost)
if err != nil {
return nil, fmt.Errorf("failed to hash password: %w", err)
}

// 3. Create Account
acc := &account.Account{
ID:        bson.NewObjectID().Hex(),
Type:      account.AccountType(req.Type),
CreatedAt: time.Now(),
UpdatedAt: time.Now(),
}

var credRole string
if req.Role != "" {
credRole = req.Role
} else {
credRole = "user"
}

switch req.Type {
case "individual":
acc.Individual = &user.User{
ID:        bson.NewObjectID().Hex(),
FirstName: req.FirstName,
LastName:  req.LastName,
FullName:  fmt.Sprintf("%s %s", req.FirstName, req.LastName),
Email:     req.Email,
Role:      credRole,
Phone:     req.Phone,
Bio:       req.Bio,
IsActive:  true,
}
case "company":
acc.Company = &company.Company{
ID:       bson.NewObjectID().Hex(),
Name:     req.CompanyName,
TaxID:    req.TaxID,
Email:    req.Email,
Type:     "franchisee", // Default or need input
IsActive: true,
}
}

if err := s.accountRepo.Create(ctx, acc); err != nil {
return nil, err
}

// 4. Create Credential
cred := &auth.Credential{
ID:           bson.NewObjectID().Hex(),
AccountID:    acc.ID,
Email:        req.Email,
PasswordHash: string(hashedPassword),
Role:         credRole,
CreatedAt:    time.Now(),
UpdatedAt:    time.Now(),
}

if err := s.credentialRepo.Create(ctx, cred); err != nil {
// Rollback account creation? Ideally yes, but for now simple
return nil, err
}

// 5. Generate Tokens
	name := ""
	avatarURL := ""
	if acc.Individual != nil {
		name = acc.Individual.FullName
		avatarURL = acc.Individual.AvatarURL
	} else if acc.Company != nil {
		name = acc.Company.Name
	}

	// Give the company creator the admin profile and admin functional role immediately
	initialPermission := ""
	initialFunctionalRole := ""
	if acc.Type == "company" {
		initialPermission = "admin"
		initialFunctionalRole = "admin"
	}

	pair, err := s.authService.GenerateTokenPair(acc.ID, cred.Email, name, avatarURL, cred.Role, initialPermission, initialFunctionalRole, string(acc.Type), "")
	if err != nil {
		return nil, err
	}

// Publish event if eventBus is configured
if s.eventBus != nil && acc.Individual != nil {
eventPayload := domainevents.UserRegisteredEvent{
Email:     cred.Email,
FirstName: acc.Individual.FirstName,
TenantID:  acc.ID,
AppURL:    s.config.FrontendURL,
}
if err := s.eventBus.Publish(ctx, eventPayload); err != nil {
logger.Error("Failed to publish user registered event", "error", err)
}
}

return pair, nil
}
