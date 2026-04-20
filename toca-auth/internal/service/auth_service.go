package service

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"

	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	domainEvents "github.com/oginoino/toca-auth/internal/domain/events"
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca-auth/internal/domain/preferences"
	"github.com/oginoino/toca-auth/internal/domain/user"
	"github.com/oginoino/toca-auth/internal/infrastructure/session"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/storage"
)

type TenantSettingsRepository interface {
	GetByTenantID(ctx context.Context, tenantID string) (map[string]interface{}, error)
	GetDefaultRole(ctx context.Context, tenantID string) (string, error)
}

type AuthService struct {
	accountRepo        account.Repository
	credentialRepo     auth.Repository
	invitationRepo     invitation.Repository
	passwordResetRepo  auth.PasswordResetRepository
	preferencesRepo    preferences.Repository
	tenantSettingsRepo TenantSettingsRepository
	storage            storage.Service
	eventBus           events.EventBus
	config             *app.Config
	sessionStore       *session.Store
	blacklist          *session.Blacklist
	redis              otpStore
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
	pwdResetRepo auth.PasswordResetRepository,
	prefsRepo preferences.Repository,
	tenantSettingsRepo TenantSettingsRepository,
	storageService storage.Service,
	eventBus events.EventBus,
	cfg *app.Config,
	sessionStore *session.Store,
	blacklist *session.Blacklist,
	redis otpStore,
) *AuthService {
	return &AuthService{
		accountRepo:        accRepo,
		credentialRepo:     credRepo,
		invitationRepo:     inviteRepo,
		passwordResetRepo:  pwdResetRepo,
		preferencesRepo:    prefsRepo,
		tenantSettingsRepo: tenantSettingsRepo,
		storage:            storageService,
		eventBus:           eventBus,
		config:             cfg,
		sessionStore:       sessionStore,
		blacklist:          blacklist,
		redis:              redis,
	}
}

func (s *AuthService) GetUserInfo(ctx context.Context, userID string) (*account.Account, error) {
	return s.accountRepo.GetByID(ctx, userID)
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

	// Currently, the account repository only has an Update method that takes a full account object
	// We'll update the fields on the object and save it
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
		// FullName logic
		acc.Individual.FullName = strings.TrimSpace(acc.Individual.FirstName + " " + acc.Individual.LastName)
	}

	return s.accountRepo.Update(ctx, acc)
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
	// Pass empty string for permission and functionalRole since context is not switched yet
	return s.GenerateTokenPair(cred.AccountID, cred.Email, name, avatarURL, cred.Role, "", "", string(acc.Type), "")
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
func (s *AuthService) GenerateTokenPairWithSession(ctx context.Context, accountID, email, name, avatarURL, role, permission, functionalRole, accType, tenantID, deviceInfo, ip string) (*auth.TokenPair, string, error) {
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
		FunctionalRole: functionalRole,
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
		FunctionalRole: functionalRole,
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
func (s *AuthService) GenerateTokenPair(accountID, email, name, avatarURL, role, permission, functionalRole, accType, tenantID string) (*auth.TokenPair, error) {
	pair, _, err := s.GenerateTokenPairWithSession(context.Background(), accountID, email, name, avatarURL, role, permission, functionalRole, accType, tenantID, "", "")
	return pair, err
}

// RefreshToken generates a new token pair from a valid refresh token.
// isPortal specifies if the request is coming from the portal endpoint.
func (s *AuthService) RefreshToken(ctx context.Context, refreshTokenStr string, isPortal ...bool) (*auth.TokenPair, error) {
	portal := false
	if len(isPortal) > 0 {
		portal = isPortal[0]
	}

	token, err := jwt.ParseWithClaims(refreshTokenStr, &auth.Claims{}, func(token *jwt.Token) (interface{}, error) {
		if token.Method == nil || token.Method.Alg() != jwt.SigningMethodHS256.Alg() {
			return nil, fmt.Errorf("unexpected signing method: %v", token.Header["alg"])
		}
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

	// Strict separation: admin refresh endpoint cannot refresh portal tokens, and vice versa.
	if portal && claims.FunctionalRole != "cliente" {
		return nil, errors.New("portal refresh endpoint can only refresh portal tokens")
	}
	if !portal && claims.FunctionalRole == "cliente" {
		return nil, errors.New("admin refresh endpoint cannot refresh portal tokens")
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
		FunctionalRole: claims.FunctionalRole,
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
		FunctionalRole: claims.FunctionalRole,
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
	functionalRole := ""
	memberIndex := -1
	for i, member := range companyAcc.Company.Members {
		if member.AccountID == userID {
			permission = member.Profile
			functionalRole = member.FunctionalRole
			memberIndex = i
			break
		}
	}

	// Immediate upgrade if user is owner
	if permission == "owner" && functionalRole != "admin" {
		functionalRole = "admin"
		if memberIndex != -1 {
			companyAcc.Company.Members[memberIndex].FunctionalRole = "admin"
			_ = s.accountRepo.Update(ctx, companyAcc)
		}
	}

	// Lazy migration: if FunctionalRole is empty, fetch default and save it
	if functionalRole == "" {
		if s.tenantSettingsRepo != nil {
			defRole, err := s.tenantSettingsRepo.GetDefaultRole(ctx, companyID)
			if err != nil || defRole == "" {
				functionalRole = "corretor" // fallback
			} else {
				functionalRole = defRole
			}
		} else {
			functionalRole = "corretor" // fallback
		}

		if memberIndex != -1 {
			companyAcc.Company.Members[memberIndex].FunctionalRole = functionalRole
			// Save the updated company member
			_ = s.accountRepo.Update(ctx, companyAcc)
		}
	}

	name := ""
	avatarURL := ""
	if userAcc.Individual != nil {
		name = userAcc.Individual.FullName
		avatarURL = userAcc.Individual.AvatarURL
	}
	return s.GenerateTokenPair(userID, cred.Email, name, avatarURL, cred.Role, permission, functionalRole, string(userAcc.Type), companyID)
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
		cred, err := s.credentialRepo.GetByEmail(ctx, contact)
		if err != nil || cred == nil {
			return nil, err
		}
		return s.accountRepo.GetByID(ctx, cred.AccountID)
	}
	return s.accountRepo.GetByIndividualPhone(ctx, contact)
}

// RequestOTP generates a 6-digit OTP, stores it in Redis, and emits an event.
func (s *AuthService) RequestOTP(ctx context.Context, contact, method string) error {
	if s.redis == nil {
		return errors.New("redis is not available, cannot process OTP")
	}

	// Simple anti-abuse rate limit
	rlKey := fmt.Sprintf("otp:rate_limit:%s", contact)
	exists, err := s.redis.Exists(ctx, rlKey)
	if err == nil && exists {
		return errors.New("please wait before requesting another code")
	}
	_ = s.redis.Set(ctx, rlKey, "1", 1*time.Minute)

	acc, err := s.lookupClientByContact(ctx, contact)
	if err != nil {
		logger.Error("failed to look up contact for OTP", "error", err)
		return errors.New("failed to process request")
	}
	if acc == nil {
		logger.Info("OTP requested for unregistered contact, silently dropped", "method", method)
		return nil
	}

	// Generate 6-digit code
	codeBytes := make([]byte, 3)
	_, _ = rand.Read(codeBytes)
	code := fmt.Sprintf("%06d", int(codeBytes[0])<<16|int(codeBytes[1])<<8|int(codeBytes[2]))
	code = code[len(code)-6:]

	otpKey := fmt.Sprintf("otp:client:%s", contact)
	if err := s.redis.Set(ctx, otpKey, code, 10*time.Minute); err != nil {
		return fmt.Errorf("failed to store OTP: %w", err)
	}

	event := domainEvents.OTPRequestedEvent{
		Contact: contact,
		Method:  method,
		Code:    code,
	}

	if s.eventBus == nil {
		return errors.New("event bus unavailable, cannot deliver OTP")
	}

	return s.eventBus.Publish(ctx, event)
}

// VerifyOTP validates the code and returns a token.
func (s *AuthService) VerifyOTP(ctx context.Context, contact, code string) (*auth.TokenPair, error) {
	if s.redis == nil {
		return nil, errors.New("redis is not available")
	}

	otpKey := fmt.Sprintf("otp:client:%s", contact)
	storedCode, err := s.redis.Get(ctx, otpKey)
	if err != nil || storedCode == "" || storedCode != code {
		return nil, errors.New("invalid or expired code")
	}

	// Delete the OTP once verified
	_ = s.redis.Delete(ctx, otpKey)

	acc, err := s.lookupClientByContact(ctx, contact)
	if err != nil || acc == nil || acc.Individual == nil {
		logger.Warn("OTP verified but account not found")
		return nil, errors.New("invalid or expired code")
	}

	// For clients, we don't have a specific TenantID in this context.
	// FunctionalRole is "cliente".
	return s.GenerateTokenPair(
		acc.ID,
		contact,
		acc.Individual.FullName,
		acc.Individual.AvatarURL,
		"user", // base role
		"",     // permission
		"cliente", // functionalRole
		string(acc.Type),
		"", // tenantID empty for portal access
	)
}

// EnsureClientAccount checks if an account exists for the email/phone. If not, creates it.
func (s *AuthService) EnsureClientAccount(ctx context.Context, email, name, phone string) (string, error) {
	// Check if exists by email
	cred, err := s.credentialRepo.GetByEmail(ctx, email)
	if err == nil && cred != nil {
		return cred.AccountID, nil
	}

	// If not exists, create Account
	acc := &account.Account{
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			FirstName: name,
			LastName:  "",
			FullName:  name,
			Email:     email,
			Phone:     normalizePhone(phone),
			Role:      "user",
			IsActive:  true,
		},
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}

	if err := s.accountRepo.Create(ctx, acc); err != nil {
		return "", fmt.Errorf("failed to create account: %w", err)
	}

	// Create dummy credential just to reserve the email (passwordless)
	newCred := &auth.Credential{
		AccountID:    acc.ID,
		Email:        email,
		PasswordHash: "passwordless", // invalid hash, cannot be used for password login
		Role:         "user",
		CreatedAt:    time.Now(),
		UpdatedAt:    time.Now(),
	}

	if err := s.credentialRepo.Create(ctx, newCred); err != nil {
		return "", fmt.Errorf("failed to create credential: %w", err)
	}

	return acc.ID, nil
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

	path, err := s.storage.Upload(ctx, "toca-avatars", filename, "image/*", reader)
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
