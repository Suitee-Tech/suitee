package service

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"

	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/company"
	domainevents "github.com/oginoino/toca-auth/internal/domain/events"
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca-auth/internal/domain/preferences"
	"github.com/oginoino/toca-auth/internal/domain/user"
	"github.com/oginoino/toca-auth/internal/infrastructure/session"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/storage"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/bson"
)

type AuthService struct {
	accountRepo       account.Repository
	credentialRepo    auth.Repository
	invitationRepo    invitation.Repository
	passwordResetRepo auth.PasswordResetRepository
	preferencesRepo   preferences.Repository
	storage           storage.Service
	eventBus          events.EventBus
	config            *app.Config
	sessionStore      *session.Store
	blacklist         *session.Blacklist
}

func NewAuthService(
	accRepo account.Repository,
	credRepo auth.Repository,
	inviteRepo invitation.Repository,
	pwdResetRepo auth.PasswordResetRepository,
	prefsRepo preferences.Repository,
	storageService storage.Service,
	eventBus events.EventBus,
	cfg *app.Config,
	sessionStore *session.Store,
	blacklist *session.Blacklist,
) *AuthService {
	return &AuthService{
		accountRepo:       accRepo,
		credentialRepo:    credRepo,
		invitationRepo:    inviteRepo,
		passwordResetRepo: pwdResetRepo,
		preferencesRepo:   prefsRepo,
		storage:           storageService,
		eventBus:          eventBus,
		config:            cfg,
		sessionStore:      sessionStore,
		blacklist:         blacklist,
	}
}

func (s *AuthService) GetUserInfo(ctx context.Context, userID string) (*account.Account, error) {
	return s.accountRepo.GetByID(ctx, userID)
}

func (s *AuthService) GetCompany(ctx context.Context, id string) (*account.Account, error) {
	acc, err := s.accountRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if acc == nil || acc.Type != account.AccountTypeCompany {
		return nil, errors.New("company not found")
	}
	return acc, nil
}

func (s *AuthService) Register(ctx context.Context, req *auth.RegisterRequest) (*auth.TokenPair, error) {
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

	pair, err := s.GenerateTokenPair(acc.ID, cred.Email, name, avatarURL, cred.Role, "admin", string(acc.Type), "")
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

func (s *AuthService) Login(ctx context.Context, req *auth.LoginRequest) (*auth.TokenPair, error) {
	cred, err := s.credentialRepo.GetByEmail(ctx, req.Email)
	if err != nil {
		return nil, err
	}
	if cred == nil {
		return nil, errors.New("invalid credentials")
	}

	if err := bcrypt.CompareHashAndPassword([]byte(cred.PasswordHash), []byte(req.Password)); err != nil {
		return nil, errors.New("invalid credentials")
	}

	// Get Account to get Type
	acc, err := s.accountRepo.GetByID(ctx, cred.AccountID)
	if err != nil {
		return nil, err
	}
	if acc == nil {
		return nil, errors.New("account not found")
	}

	name := ""
	avatarURL := ""
	if acc.Individual != nil {
		name = acc.Individual.FullName
		avatarURL = acc.Individual.AvatarURL
	} else if acc.Company != nil {
		name = acc.Company.Name
	}
	return s.GenerateTokenPair(cred.AccountID, cred.Email, name, avatarURL, cred.Role, "admin", string(acc.Type), "")
}

// generateJTI creates a random JWT ID.
func generateJTI() (string, error) {
	b := make([]byte, 16)
	if _, err := io.ReadFull(rand.Reader, b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// GenerateTokenPairWithSession creates an access/refresh token pair backed by a server-side session.
// It also creates a Redis session and stores the token family for rotation detection.
func (s *AuthService) GenerateTokenPairWithSession(ctx context.Context, accountID, email, name, avatarURL, role, permission, accType, tenantID, deviceInfo, ip string) (*auth.TokenPair, string, error) {
	now := time.Now()
	accessExp := s.config.JWT.AccessTokenExpiration
	refreshExp := s.config.JWT.RefreshTokenExpiration

	accessJTI, err := generateJTI()
	if err != nil {
		return nil, "", fmt.Errorf("generate access jti: %w", err)
	}
	refreshJTI, err := generateJTI()
	if err != nil {
		return nil, "", fmt.Errorf("generate refresh jti: %w", err)
	}

	sessionID, err := session.GenerateID()
	if err != nil {
		return nil, "", fmt.Errorf("generate session id: %w", err)
	}
	familyID, err := session.GenerateID()
	if err != nil {
		return nil, "", fmt.Errorf("generate family id: %w", err)
	}

	// Create server-side session
	if s.sessionStore != nil {
		sess := &session.Session{
			ID:           sessionID,
			AccountID:    accountID,
			TenantID:     tenantID,
			TokenFamily:  familyID,
			DeviceInfo:   deviceInfo,
			IP:           ip,
			CreatedAt:    now,
			LastActiveAt: now,
			ExpiresAt:    now.Add(refreshExp),
		}
		if err := s.sessionStore.Create(ctx, sess); err != nil {
			return nil, "", fmt.Errorf("create session: %w", err)
		}
		// Store latest refresh JTI for family
		if err := s.sessionStore.SetFamilyLatestJTI(ctx, familyID, refreshJTI, refreshExp); err != nil {
			return nil, "", fmt.Errorf("set family jti: %w", err)
		}
	}

	// Access Token (short-lived)
	accessClaims := auth.Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        accessJTI,
			ExpiresAt: jwt.NewNumericDate(now.Add(accessExp)),
			IssuedAt:  jwt.NewNumericDate(now),
			NotBefore: jwt.NewNumericDate(now),
			Issuer:    s.config.JWT.Issuer,
			Audience:  jwt.ClaimStrings{s.config.JWT.Audience},
			Subject:   accountID,
		},
		AccountID:  accountID,
		Email:      email,
		Name:       name,
		AvatarURL:  avatarURL,
		Role:       role,
		Permission: permission,
		Type:       accType,
		TenantID:   tenantID,
		TokenType:  auth.TokenTypeAccess,
		SessionID:  sessionID,
	}

	accessTokenObj := jwt.NewWithClaims(jwt.SigningMethodHS256, accessClaims)
	accessToken, err := accessTokenObj.SignedString([]byte(s.config.JWT.Secret))
	if err != nil {
		return nil, "", err
	}

	// Refresh Token (long-lived, carries family ID for rotation)
	refreshClaims := auth.Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        refreshJTI,
			ExpiresAt: jwt.NewNumericDate(now.Add(refreshExp)),
			IssuedAt:  jwt.NewNumericDate(now),
			NotBefore: jwt.NewNumericDate(now),
			Issuer:    s.config.JWT.Issuer,
			Subject:   accountID,
		},
		AccountID:  accountID,
		Email:      email,
		Role:       role,
		Permission: permission,
		Type:       accType,
		TenantID:   tenantID,
		TokenType:  auth.TokenTypeRefresh,
		SessionID:  sessionID,
		FamilyID:   familyID,
	}

	refreshTokenObj := jwt.NewWithClaims(jwt.SigningMethodHS256, refreshClaims)
	refreshToken, err := refreshTokenObj.SignedString([]byte(s.config.JWT.Secret))
	if err != nil {
		return nil, "", err
	}

	return &auth.TokenPair{
		AccessToken:  accessToken,
		RefreshToken: refreshToken,
	}, sessionID, nil
}

// GenerateTokenPair is the legacy-compatible wrapper that creates tokens with sessions when Redis is available.
func (s *AuthService) GenerateTokenPair(accountID, email, name, avatarURL, role, permission, accType, tenantID string) (*auth.TokenPair, error) {
	pair, _, err := s.GenerateTokenPairWithSession(context.Background(), accountID, email, name, avatarURL, role, permission, accType, tenantID, "", "")
	return pair, err
}

func (s *AuthService) RefreshToken(ctx context.Context, refreshTokenStr string) (*auth.TokenPair, error) {
	token, err := jwt.ParseWithClaims(refreshTokenStr, &auth.Claims{}, func(token *jwt.Token) (interface{}, error) {
		return []byte(s.config.JWT.Secret), nil
	})
	if err != nil {
		return nil, fmt.Errorf("invalid refresh token: %w", err)
	}

	claims, ok := token.Claims.(*auth.Claims)
	if !ok || !token.Valid {
		return nil, errors.New("invalid refresh token claims")
	}

	// Reject access tokens being used as refresh tokens
	if claims.TokenType == auth.TokenTypeAccess {
		return nil, errors.New("access token cannot be used as refresh token")
	}

	jti := claims.ID // RegisteredClaims.ID = JTI

	// Check blacklist (if Redis available)
	if s.blacklist != nil && jti != "" {
		blacklisted, err := s.blacklist.IsBlacklisted(ctx, jti)
		if err != nil {
			logger.Error("blacklist check failed", "error", err)
		}
		if blacklisted {
			// Token was already rotated — possible theft. Revoke entire family.
			if claims.FamilyID != "" && s.sessionStore != nil {
				_ = s.sessionStore.DeleteFamily(ctx, claims.FamilyID)
				if claims.SessionID != "" {
					_ = s.sessionStore.Delete(ctx, claims.SessionID)
				}
			}
			return nil, errors.New("refresh token has been revoked (possible token theft detected)")
		}
	}

	// Token family reuse detection (if Redis available)
	if s.sessionStore != nil && claims.FamilyID != "" && jti != "" {
		latestJTI, err := s.sessionStore.GetFamilyLatestJTI(ctx, claims.FamilyID)
		if err == nil && latestJTI != jti {
			// JTI mismatch — this refresh token was already rotated. Revoke entire family.
			logger.Warn("refresh token reuse detected, revoking family",
				"family_id", claims.FamilyID, "account_id", claims.AccountID)
			_ = s.sessionStore.DeleteFamily(ctx, claims.FamilyID)
			if claims.SessionID != "" {
				_ = s.sessionStore.Delete(ctx, claims.SessionID)
			}
			return nil, errors.New("refresh token reuse detected — session revoked")
		}
	}

	// Verify user still exists/active
	cred, err := s.credentialRepo.GetByAccountID(ctx, claims.AccountID)
	if err != nil || cred == nil {
		return nil, errors.New("user not found")
	}

	// Blacklist old refresh token JTI
	if s.blacklist != nil && jti != "" && claims.ExpiresAt != nil {
		_ = s.blacklist.Add(ctx, jti, claims.ExpiresAt.Time)
	}

	// Generate new token pair reusing the same session and family
	now := time.Now()
	accessExp := s.config.JWT.AccessTokenExpiration
	refreshExp := s.config.JWT.RefreshTokenExpiration

	newAccessJTI, _ := generateJTI()
	newRefreshJTI, _ := generateJTI()

	// Update family latest JTI
	if s.sessionStore != nil && claims.FamilyID != "" {
		_ = s.sessionStore.SetFamilyLatestJTI(ctx, claims.FamilyID, newRefreshJTI, refreshExp)
		if claims.SessionID != "" {
			_ = s.sessionStore.UpdateLastActive(ctx, claims.SessionID)
		}
	}

	accessClaims := auth.Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        newAccessJTI,
			ExpiresAt: jwt.NewNumericDate(now.Add(accessExp)),
			IssuedAt:  jwt.NewNumericDate(now),
			NotBefore: jwt.NewNumericDate(now),
			Issuer:    s.config.JWT.Issuer,
			Audience:  jwt.ClaimStrings{s.config.JWT.Audience},
			Subject:   claims.AccountID,
		},
		AccountID:  claims.AccountID,
		Email:      claims.Email,
		Name:       claims.Name,
		AvatarURL:  claims.AvatarURL,
		Role:       claims.Role,
		Permission: claims.Permission,
		Type:       claims.Type,
		TenantID:   claims.TenantID,
		TokenType:  auth.TokenTypeAccess,
		SessionID:  claims.SessionID,
	}

	refreshClaims := auth.Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        newRefreshJTI,
			ExpiresAt: jwt.NewNumericDate(now.Add(refreshExp)),
			IssuedAt:  jwt.NewNumericDate(now),
			NotBefore: jwt.NewNumericDate(now),
			Issuer:    s.config.JWT.Issuer,
			Subject:   claims.AccountID,
		},
		AccountID:  claims.AccountID,
		Email:      claims.Email,
		Role:       claims.Role,
		Permission: claims.Permission,
		Type:       claims.Type,
		TenantID:   claims.TenantID,
		TokenType:  auth.TokenTypeRefresh,
		SessionID:  claims.SessionID,
		FamilyID:   claims.FamilyID,
	}

	accessTokenObj := jwt.NewWithClaims(jwt.SigningMethodHS256, accessClaims)
	accessToken, err := accessTokenObj.SignedString([]byte(s.config.JWT.Secret))
	if err != nil {
		return nil, err
	}

	refreshTokenObj := jwt.NewWithClaims(jwt.SigningMethodHS256, refreshClaims)
	refreshToken, err := refreshTokenObj.SignedString([]byte(s.config.JWT.Secret))
	if err != nil {
		return nil, err
	}

	return &auth.TokenPair{
		AccessToken:  accessToken,
		RefreshToken: refreshToken,
	}, nil
}

func (s *AuthService) SwitchContext(ctx context.Context, userID, companyID string) (*auth.TokenPair, error) {
	// 1. Verify User
	userAcc, err := s.accountRepo.GetByID(ctx, userID)
	if err != nil {
		return nil, err
	}
	if userAcc == nil {
		return nil, errors.New("user not found")
	}

	// 2. Verify Company Membership
	companyAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return nil, err
	}
	if companyAcc == nil || companyAcc.Type != account.AccountTypeCompany {
		return nil, errors.New("company not found")
	}

	isMember := false
	for _, member := range companyAcc.Company.Members {
		if member.AccountID == userID {
			isMember = true
			break
		}
	}

	if !isMember {
		return nil, errors.New("user is not a member of this company")
	}

	// 3. Get Credentials to reuse email/role (or fetch specific role in company if implemented)
	cred, err := s.credentialRepo.GetByAccountID(ctx, userID)
	if err != nil {
		return nil, err
	}

	// 4. Generate Token with TenantID
	// Get role in the specific company
	permission := "member" // default
	for _, member := range companyAcc.Company.Members {
		if member.AccountID == userID {
			permission = member.Profile
			break
		}
	}

	name := ""
	avatarURL := ""
	if userAcc.Individual != nil {
		name = userAcc.Individual.FullName
		avatarURL = userAcc.Individual.AvatarURL
	}
	return s.GenerateTokenPair(userID, cred.Email, name, avatarURL, cred.Role, permission, string(userAcc.Type), companyID)
}

func (s *AuthService) CreateCompany(ctx context.Context, userID string, req *auth.CreateCompanyRequest) (*account.Account, error) {
	logger.Info("Attempting to create company", "user_id", userID, "company_name", req.Name, "tax_id", req.TaxID)

	// 1. Verify user exists
	userAcc, err := s.accountRepo.GetByID(ctx, userID)
	if err != nil {
		logger.Error("Failed to get user", "error", err)
		return nil, err
	}
	if userAcc == nil || userAcc.Type != account.AccountTypeIndividual {
		logger.Warn("Invalid user type for company creation", "user_id", userID)
		return nil, errors.New("only individual accounts can create companies")
	}

	// 2. Check for duplicates
	existingComp, err := s.accountRepo.GetCompanyByTaxIDOrEmail(ctx, req.TaxID, req.Email)
	if err != nil {
		logger.Error("Failed to check for duplicate company", "error", err)
		return nil, err
	}
	if existingComp != nil {
		logger.Warn("Duplicate company found", "tax_id", req.TaxID, "email", req.Email)
		return nil, errors.New("company with this tax_id or email already exists")
	}

	// 3. Create Company Account
	compAcc := &account.Account{
		ID:        bson.NewObjectID().Hex(),
		Type:      account.AccountTypeCompany,
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
		Company: &company.Company{
			ID:        bson.NewObjectID().Hex(),
			Name:      req.Name,
			LegalName: req.LegalName,
			TaxID:     req.TaxID,
			Email:     req.Email,
			Phone:     req.Phone,
			Address: company.Address{
				Street:     req.Address.Street,
				Number:     req.Address.Number,
				Complement: req.Address.Complement,
				District:   req.Address.District,
				City:       req.Address.City,
				State:      req.Address.State,
				ZipCode:    req.Address.ZipCode,
			},
			Type:     req.Type,
			IsActive: true,
			OwnerID:  userID,
			Members:  []company.CompanyMember{{AccountID: userID, Profile: "owner"}},
		},
	}

	if err := s.accountRepo.Create(ctx, compAcc); err != nil {
		logger.Error("Failed to persist company", "error", err)
		return nil, err
	}

	logger.Info("Company created successfully", "company_id", compAcc.ID, "user_id", userID)
	return compAcc, nil
}

func (s *AuthService) AddUserToCompany(ctx context.Context, companyID, requestorID string, req *auth.AddUserRequest) (*account.Account, error) {
	// 1. Verify Company and Permissions
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return nil, err
	}
	if compAcc == nil || compAcc.Type != account.AccountTypeCompany {
		return nil, errors.New("company not found")
	}

	// Check if requestor is Owner or Member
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

	// 2. Check if new user email already exists
	existing, err := s.credentialRepo.GetByEmail(ctx, req.Email)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, errors.New("email already exists")
	}

	// 3. Validate and hash password
	if err := auth.ValidatePasswordComplexity(req.Password); err != nil {
		return nil, err
	}
	hashedPassword, err := bcrypt.GenerateFromPassword([]byte(req.Password), s.config.BcryptCost)
	if err != nil {
		return nil, fmt.Errorf("failed to hash password: %w", err)
	}

	userAcc := &account.Account{
		ID:        bson.NewObjectID().Hex(),
		Type:      account.AccountTypeIndividual,
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
		Individual: &user.User{
			ID:        bson.NewObjectID().Hex(),
			FirstName: req.FirstName,
			LastName:  req.LastName,
			FullName:  fmt.Sprintf("%s %s", req.FirstName, req.LastName),
			Email:     req.Email,
			Role:      req.Role,
			IsActive:  true,
		},
	}

	if err := s.accountRepo.Create(ctx, userAcc); err != nil {
		return nil, err
	}

	// 4. Create Credential
	cred := &auth.Credential{
		ID:           bson.NewObjectID().Hex(),
		AccountID:    userAcc.ID,
		Email:        req.Email,
		PasswordHash: string(hashedPassword),
		Role:         req.Role,
		CreatedAt:    time.Now(),
		UpdatedAt:    time.Now(),
	}

	if err := s.credentialRepo.Create(ctx, cred); err != nil {
		return nil, err
	}

	// 5. Add User to Company Members
	profile := req.Profile
	if profile == "" {
		profile = "member"
	}
	compAcc.Company.Members = append(compAcc.Company.Members, company.CompanyMember{
		AccountID: userAcc.ID,
		Profile:   profile,
	})
	if err := s.accountRepo.Update(ctx, compAcc); err != nil {
		return nil, fmt.Errorf("failed to add user to company members: %w", err)
	}

	return userAcc, nil
}

func (s *AuthService) GetUserCompanies(ctx context.Context, userID string) ([]*account.Account, error) {
	return s.accountRepo.GetCompaniesByMemberID(ctx, userID)
}

const maxInvitationsPerDay = 20

func (s *AuthService) CreateInvitation(ctx context.Context, requestorID, companyID string, req *invitation.CreateInvitationRequest) (*invitation.Invitation, error) {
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
		// If user exists, check if already member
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
		return nil, errors.New("invitation already pending")
	}

	// 3.1 Check if user is already a member
	cred, err := s.credentialRepo.GetByEmail(ctx, req.Email)
	if err == nil && cred != nil {
		// User exists, let's check if they are in the company
		for _, m := range compAcc.Company.Members {
			if m.AccountID == cred.AccountID {
				return nil, errors.New("user is already a member")
			}
		}
	}

	// 4. Create Invitation
	tokenBytes := make([]byte, 32)
	if _, err := rand.Read(tokenBytes); err != nil {
		return nil, err
	}
	token := hex.EncodeToString(tokenBytes)

	invite := &invitation.Invitation{
		Email:     req.Email,
		CompanyID: companyID,
		Role:      req.Role,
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

func (s *AuthService) ListInvitations(ctx context.Context, requestorID, companyID string) ([]*invitation.Invitation, error) {
	// Verify Company and Permissions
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

func (s *AuthService) ResendInvitation(ctx context.Context, requestorID, companyID, invitationID string) error {
	// Verify Company and Permissions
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

	// Fetch invitation (need a way to fetch by ID or we just fetch by Company and filter)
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

	// Create new token
	tokenBytes := make([]byte, 32)
	if _, err := rand.Read(tokenBytes); err != nil {
		return err
	}
	newToken := hex.EncodeToString(tokenBytes)

	// We can cheat here: create a new invitation and cancel the old one, or just update it.
	// Since we only have UpdateStatus in repo, let's create a new one and cancel the old one.
	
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

	// Cancel old one
	_ = s.invitationRepo.UpdateStatus(ctx, invite.ID, "canceled")

	// Publish event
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

func (s *AuthService) CancelInvitation(ctx context.Context, requestorID, companyID, invitationID string) error {
	// Verify Company and Permissions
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

	// Fetch invitation to ensure it belongs to the company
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

func (s *AuthService) GetInvitation(ctx context.Context, token string) (*invitation.Invitation, bool, error) {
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

func (s *AuthService) AcceptPublicInvitation(ctx context.Context, token string, req *auth.RegisterRequest) (*auth.TokenPair, error) {
	// 1. Get Invitation
	invite, _, err := s.GetInvitation(ctx, token)
	if err != nil {
		return nil, err
	}

	// 2. Check if user already exists
	cred, err := s.credentialRepo.GetByEmail(ctx, invite.Email)
	if err != nil && !errors.Is(err, mongo.ErrNoDocuments) {
		return nil, err
	}

	var userID string
	var pair *auth.TokenPair

	if cred == nil {
		// Create new user
		if req.Password == "" || req.FirstName == "" {
			return nil, errors.New("password and firstname are required to create account")
		}
		
		// Use Register logic or duplicate it. To keep it simple, we can call Register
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
		newPair, err := s.Register(ctx, registerReq)
		if err != nil {
			return nil, err
		}
		pair = newPair
		
		// Get the newly created user to find ID
		newCred, err := s.credentialRepo.GetByEmail(ctx, invite.Email)
		if err != nil {
			return nil, err
		}
		userID = newCred.AccountID
	} else {
		userID = cred.AccountID
		// VERIFY PASSWORD BEFORE ACCEPTING INVITATION FOR EXISTING USER
		if req.Password == "" {
			return nil, errors.New("password is required to accept invitation for an existing account")
		}
		if err := bcrypt.CompareHashAndPassword([]byte(cred.PasswordHash), []byte(req.Password)); err != nil {
			return nil, errors.New("invalid credentials: password does not match the existing account")
		}

		// Generate tokens for existing user since they just accepted via public link
		// Or we can just let them login later. Let's provide tokens anyway.
		// Need to get user details
		userAcc, err := s.accountRepo.GetByID(ctx, userID)
		if err != nil {
			return nil, err
		}
		name := ""
		if userAcc.Individual != nil {
			name = userAcc.Individual.FullName
		}
		pair, err = s.GenerateTokenPair(userID, cred.Email, name, "", cred.Role, "admin", string(userAcc.Type), "")
		if err != nil {
			return nil, err
		}
	}

	// 3. Use existing AcceptInvitation logic
	acceptReq := &invitation.AcceptInvitationRequest{Token: token}
	if err := s.AcceptInvitation(ctx, userID, acceptReq); err != nil {
		return nil, err
	}

	return pair, nil
}

func (s *AuthService) AcceptInvitation(ctx context.Context, userID string, req *invitation.AcceptInvitationRequest) error {
	// 1. Get Invitation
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

	// 2. Get User
	userAcc, err := s.accountRepo.GetByID(ctx, userID)
	if err != nil {
		return err
	}
	if userAcc == nil {
		return errors.New("user not found")
	}

	// Verify email match (optional, but safer)
	cred, err := s.credentialRepo.GetByAccountID(ctx, userID)
	if err != nil {
		return err
	}
	if cred.Email != invite.Email {
		return errors.New("email mismatch")
	}

	// 3. Add User to Company
	compAcc, err := s.accountRepo.GetByID(ctx, invite.CompanyID)
	if err != nil {
		return err
	}
	if compAcc == nil {
		return errors.New("company not found")
	}

	// Check if already member
	isMember := false
	for _, m := range compAcc.Company.Members {
		if m.AccountID == userID {
			isMember = true
			break
		}
	}

	if !isMember {
		compAcc.Company.Members = append(compAcc.Company.Members, company.CompanyMember{
			AccountID: userID,
			Profile:   invite.Role, // or whatever permission it holds
		})
		if err := s.accountRepo.Update(ctx, compAcc); err != nil {
			return err
		}
	}

	// 4. Update Invitation Status
	if err := s.invitationRepo.UpdateStatus(ctx, invite.ID, "accepted"); err != nil {
		return err
	}

	return nil
}

func (s *AuthService) ForgotPassword(ctx context.Context, req *auth.ForgotPasswordRequest) error {
	// 1. Check if user exists
	cred, err := s.credentialRepo.GetByEmail(ctx, req.Email)
	if err != nil {
		return err
	}
	if cred == nil {
		// Return nil to avoid email enumeration
		return nil
	}

	// 2. Generate Token
	tokenBytes := make([]byte, 32)
	if _, err := rand.Read(tokenBytes); err != nil {
		return err
	}
	token := hex.EncodeToString(tokenBytes)

	// 3. Save Token
	resetToken := &auth.PasswordResetToken{
		Email:     req.Email,
		Token:     token,
		ExpiresAt: time.Now().Add(1 * time.Hour),
		Used:      false,
	}

	if err := s.passwordResetRepo.Create(ctx, resetToken); err != nil {
		return err
	}

	logger.Info("Password reset token generated", "email", req.Email, "token", token)

	// Publish event
	if s.eventBus != nil {
		eventPayload := domainevents.PasswordResetRequestedEvent{
			Email:    resetToken.Email,
			Token:    resetToken.Token,
			ResetURL: fmt.Sprintf("%s/reset-password?token=%s", s.config.FrontendURL, resetToken.Token),
		}
		if err := s.eventBus.Publish(ctx, eventPayload); err != nil {
			logger.Error("Failed to publish password reset event", "error", err)
		}
	}

	return nil
}

func (s *AuthService) ResetPassword(ctx context.Context, req *auth.ResetPasswordRequest) error {
	// 1. Get Token
	resetToken, err := s.passwordResetRepo.GetByToken(ctx, req.Token)
	if err != nil {
		return err
	}
	if resetToken == nil {
		return errors.New("invalid token")
	}

	// 2. Validate Token
	if resetToken.Used {
		return errors.New("token already used")
	}
	if time.Now().After(resetToken.ExpiresAt) {
		return errors.New("token expired")
	}

	// 3. Validate password complexity and update
	if err := auth.ValidatePasswordComplexity(req.NewPassword); err != nil {
		return err
	}
	hashedPassword, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), s.config.BcryptCost)
	if err != nil {
		return fmt.Errorf("failed to hash password: %w", err)
	}

	if err := s.credentialRepo.UpdatePassword(ctx, resetToken.Email, string(hashedPassword)); err != nil {
		return err
	}

	// 4. Mark Token as Used
	if err := s.passwordResetRepo.MarkAsUsed(ctx, req.Token); err != nil {
		return err
	}

	// 5. Invalidate all existing sessions (security: password was reset)
	cred, credErr := s.credentialRepo.GetByEmail(ctx, resetToken.Email)
	if credErr == nil && cred != nil {
		_ = s.LogoutAll(ctx, cred.AccountID)
	}

	return nil
}

func (s *AuthService) VerifyPasswordResetToken(ctx context.Context, token string) (bool, error) {
	resetReq, err := s.passwordResetRepo.GetByToken(ctx, token)
	if err != nil {
		return false, err
	}
	if resetReq == nil {
		return false, nil
	}

	if resetReq.ExpiresAt.Before(time.Now()) {
		return false, nil
	}
	if resetReq.Used {
		return false, nil
	}

	return true, nil
}

// UpdateProfile updates the individual user profile
func (s *AuthService) UpdateProfile(ctx context.Context, accountID string, req *user.User) error {
	acc, err := s.accountRepo.GetByID(ctx, accountID)
	if err != nil {
		return err
	}
	if acc == nil || acc.Individual == nil {
		return errors.New("account not found or not an individual")
	}

	acc.Individual.FirstName = req.FirstName
	acc.Individual.LastName = req.LastName
	acc.Individual.FullName = fmt.Sprintf("%s %s", req.FirstName, req.LastName)
	acc.Individual.Phone = req.Phone
	acc.Individual.Bio = req.Bio
	if req.AvatarURL != "" {
		acc.Individual.AvatarURL = req.AvatarURL
	}
	acc.UpdatedAt = time.Now()

	return s.accountRepo.Update(ctx, acc)
}

// ChangePassword updates the user's password and invalidates all other sessions.
func (s *AuthService) ChangePassword(ctx context.Context, accountID, currentPwd, newPwd string) error {
	cred, err := s.credentialRepo.GetByAccountID(ctx, accountID)
	if err != nil {
		return err
	}
	if cred == nil {
		return errors.New("credential not found")
	}

	if err := bcrypt.CompareHashAndPassword([]byte(cred.PasswordHash), []byte(currentPwd)); err != nil {
		return errors.New("invalid current password")
	}

	if err := auth.ValidatePasswordComplexity(newPwd); err != nil {
		return err
	}

	hashedPassword, err := bcrypt.GenerateFromPassword([]byte(newPwd), s.config.BcryptCost)
	if err != nil {
		return fmt.Errorf("failed to hash new password: %w", err)
	}

	if err := s.credentialRepo.UpdatePassword(ctx, cred.Email, string(hashedPassword)); err != nil {
		return err
	}

	// Invalidate all sessions after password change
	_ = s.LogoutAll(ctx, accountID)
	return nil
}

// GetPreferences gets the user preferences
func (s *AuthService) GetPreferences(ctx context.Context, accountID string) (*preferences.UserPreferences, error) {
	prefs, err := s.preferencesRepo.GetByAccountID(ctx, accountID)
	if err != nil {
		return nil, err
	}
	if prefs == nil {
		// return default preferences
		return &preferences.UserPreferences{
			AccountID:        accountID,
			Language:         "pt-BR",
			Timezone:         "America/Sao_Paulo",
			DateFormat:       "DD/MM/YYYY",
			SessionTimeout:   30,
			TwoFactorEnabled: false,
			FocusMode:        false,
		}, nil
	}
	return prefs, nil
}

type CompanyMemberDetail struct {
	AccountID string `json:"account_id"`
	Email     string `json:"email"`
	Name      string `json:"name"`
	AvatarURL string `json:"avatar_url"`
	Profile   string `json:"profile"`
}

func (s *AuthService) ListCompanyMembers(ctx context.Context, requestorID, companyID string) ([]CompanyMemberDetail, error) {
	// Verify company
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return nil, err
	}
	if compAcc == nil || compAcc.Type != account.AccountTypeCompany {
		return nil, errors.New("company not found")
	}

	// Verify requestor is member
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

	var details []CompanyMemberDetail
	for _, m := range compAcc.Company.Members {
		userAcc, err := s.accountRepo.GetByID(ctx, m.AccountID)
		if err != nil || userAcc == nil || userAcc.Individual == nil {
			continue // Skip if corrupted
		}
		
		cred, err := s.credentialRepo.GetByAccountID(ctx, m.AccountID)
		email := ""
		if err == nil && cred != nil {
			email = cred.Email
		}

		details = append(details, CompanyMemberDetail{
			AccountID: m.AccountID,
			Email:     email,
			Name:      userAcc.Individual.FullName,
			AvatarURL: userAcc.Individual.AvatarURL,
			Profile:   m.Profile,
		})
	}
	return details, nil
}

func (s *AuthService) RemoveMemberFromCompany(ctx context.Context, requestorID, companyID, memberID string) error {
	// Verify company
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return err
	}
	if compAcc == nil || compAcc.Type != account.AccountTypeCompany {
		return errors.New("company not found")
	}

	// Verify requestor is admin/owner
	isAdmin := false
	if compAcc.Company.OwnerID == requestorID {
		isAdmin = true
	} else {
		for _, m := range compAcc.Company.Members {
			if m.AccountID == requestorID && m.Profile == "admin" {
				isAdmin = true
				break
			}
		}
	}
	if !isAdmin {
		return errors.New("unauthorized")
	}

	if requestorID == memberID {
		return errors.New("cannot remove yourself")
	}

	// Filter out the member
	var newMembers []company.CompanyMember
	found := false
	for _, m := range compAcc.Company.Members {
		if m.AccountID == memberID {
			found = true
			continue
		}
		newMembers = append(newMembers, m)
	}

	if !found {
		return errors.New("member not found in company")
	}

	compAcc.Company.Members = newMembers
	return s.accountRepo.Update(ctx, compAcc)
}

// Logout invalidates a single session and blacklists its tokens.
func (s *AuthService) Logout(ctx context.Context, sessionID, accessJTI string, accessExp time.Time) error {
	if s.sessionStore == nil {
		return nil // no-op if Redis not available
	}

	sess, err := s.sessionStore.Get(ctx, sessionID)
	if err != nil {
		// Session may already be gone
		return nil
	}

	// Blacklist current access token
	if s.blacklist != nil && accessJTI != "" {
		_ = s.blacklist.Add(ctx, accessJTI, accessExp)
	}

	// Delete token family
	if sess.TokenFamily != "" {
		_ = s.sessionStore.DeleteFamily(ctx, sess.TokenFamily)
	}

	return s.sessionStore.Delete(ctx, sessionID)
}

// LogoutAll invalidates all sessions for an account.
func (s *AuthService) LogoutAll(ctx context.Context, accountID string) error {
	if s.sessionStore == nil {
		return nil
	}

	sessionIDs, err := s.sessionStore.DeleteAllByAccountID(ctx, accountID)
	if err != nil {
		return err
	}

	// Best-effort: delete token families for each session
	for _, sid := range sessionIDs {
		// Sessions are already deleted, but we stored family IDs in them
		// The family keys are cleaned up by TTL eventually
		_ = sid
	}
	return nil
}

// UpdatePreferences updates the user preferences
func (s *AuthService) UpdatePreferences(ctx context.Context, accountID string, req *preferences.UserPreferences) error {
	req.AccountID = accountID
	return s.preferencesRepo.Upsert(ctx, req)
}

func (s *AuthService) UploadAvatar(ctx context.Context, accountID string, filename string, reader io.Reader) (string, error) {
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

	path, err := s.storage.Upload(ctx, "avatars", filename, "image/*", reader)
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

// UpdateCompanyAccount updates company information
func (s *AuthService) UpdateCompanyAccount(ctx context.Context, companyID string, req *company.Company) error {
	acc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return err
	}
	if acc == nil || acc.Company == nil {
		return errors.New("company account not found")
	}

	acc.Company.Name = req.Name
	acc.Company.LegalName = req.LegalName
	acc.Company.TaxID = req.TaxID
	acc.Company.Email = req.Email
	acc.Company.Phone = req.Phone
	acc.Company.Address = req.Address
	acc.UpdatedAt = time.Now()

	return s.accountRepo.Update(ctx, acc)
}
