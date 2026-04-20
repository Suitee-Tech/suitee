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

	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca-auth/internal/domain/preferences"
	"github.com/oginoino/toca-auth/internal/domain/user"
	"github.com/oginoino/toca-auth/internal/infrastructure/session"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/oginoino/toca/pkg/events"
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
	supabaseAuth       supabaseauth.Client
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
	supabaseClient supabaseauth.Client,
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
		supabaseAuth:       supabaseClient,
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
	if s.supabaseAuth == nil {
		return nil, errors.New("supabase auth not configured")
	}

	session, err := s.supabaseAuth.SignInWithPassword(ctx, req.Email, req.Password)
	if err != nil {
		return nil, errors.New("invalid credentials")
	}

	acc, err := s.accountRepo.GetByID(ctx, session.UserID)
	if err != nil {
		return nil, err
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
		if err := s.accountRepo.Create(ctx, acc); err != nil {
			return nil, err
		}
	}

	appMeta := map[string]interface{}{
		"tenant_id": acc.ID,
		"type":      string(acc.Type),
	}
	if err := s.supabaseAuth.UpdateAppMetadata(ctx, session.UserID, appMeta); err != nil {
		return nil, err
	}

	refreshed, err := s.supabaseAuth.RefreshToken(ctx, session.RefreshToken)
	if err != nil {
		return nil, err
	}

	return &auth.TokenPair{
		AccessToken:  refreshed.AccessToken,
		RefreshToken: refreshed.RefreshToken,
	}, nil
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
		AccountID:      accountID,
		Email:          email,
		Name:           name,
		AvatarURL:      avatarURL,
		Role:           role,
		Permission:     permission,
		FunctionalRole: functionalRole,
		Type:           accType,
		TenantID:       tenantID,
		TokenType:      auth.TokenTypeAccess,
		SessionID:      sessionID,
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
		AccountID:      accountID,
		Email:          email,
		Role:           role,
		Permission:     permission,
		FunctionalRole: functionalRole,
		Type:           accType,
		TenantID:       tenantID,
		TokenType:      auth.TokenTypeRefresh,
		SessionID:      sessionID,
		FamilyID:       familyID,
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
	if s.supabaseAuth == nil {
		return nil, errors.New("supabase auth not configured")
	}

	session, err := s.supabaseAuth.RefreshToken(ctx, refreshTokenStr)
	if err != nil {
		return nil, err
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

	// 3. Determine role/profile in the specific company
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

	appMeta := map[string]interface{}{
		"tenant_id":          companyID,
		"permission":         permission,
		"functional_role":    functionalRole,
		"type":               string(userAcc.Type),
		"partner_tenant_ids": []string{},
		"name":               name,
		"avatar_url":         avatarURL,
	}
	if err := s.supabaseAuth.UpdateAppMetadata(ctx, userID, appMeta); err != nil {
		return nil, err
	}

	refreshed, err := s.supabaseAuth.RefreshToken(ctx, refreshToken)
	if err != nil {
		return nil, err
	}

	return &auth.TokenPair{
		AccessToken:  refreshed.AccessToken,
		RefreshToken: refreshed.RefreshToken,
	}, nil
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
	if s.supabaseAuth == nil {
		return errors.New("supabase auth not configured")
	}

	if method == "email" {
		return s.supabaseAuth.SendOTP(ctx, contact, "", "")
	}
	if method == "whatsapp" {
		phone := normalizePhone(contact)
		return s.supabaseAuth.SendOTP(ctx, "", phone, "whatsapp")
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

	if strings.Contains(contact, "@") {
		sess, err = s.supabaseAuth.VerifyOTP(ctx, "email", contact, "", code)
	} else {
		phone := normalizePhone(contact)
		sess, err = s.supabaseAuth.VerifyOTP(ctx, "whatsapp", "", phone, code)
		if err != nil {
			sess, err = s.supabaseAuth.VerifyOTP(ctx, "sms", "", phone, code)
		}
	}
	if err != nil {
		return nil, errors.New("invalid or expired code")
	}

	acc, err := s.accountRepo.GetByID(ctx, sess.UserID)
	if err != nil {
		return nil, err
	}
	if acc == nil {
		acc = &account.Account{
			ID:        sess.UserID,
			Type:      account.AccountTypeIndividual,
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
			Individual: &user.User{
				ID:       sess.UserID,
				Email:    sess.Email,
				Role:     "user",
				IsActive: true,
			},
		}
		if err := s.accountRepo.Create(ctx, acc); err != nil {
			return nil, err
		}
	}

	appMeta := map[string]interface{}{
		"tenant_id":       acc.ID,
		"permission":      "",
		"functional_role": "cliente",
		"type":            string(acc.Type),
	}
	if err := s.supabaseAuth.UpdateAppMetadata(ctx, sess.UserID, appMeta); err != nil {
		return nil, err
	}

	refreshed, err := s.supabaseAuth.RefreshToken(ctx, sess.RefreshToken)
	if err != nil {
		return nil, err
	}

	return &auth.TokenPair{
		AccessToken:  refreshed.AccessToken,
		RefreshToken: refreshed.RefreshToken,
	}, nil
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

func (s *AuthService) Logout(ctx context.Context, accessToken string) error {
	if s.supabaseAuth == nil {
		return nil
	}
	return s.supabaseAuth.Logout(ctx, accessToken)
}

func (s *AuthService) LogoutAll(ctx context.Context, accessToken string) error {
	if s.supabaseAuth == nil {
		return nil
	}
	return s.supabaseAuth.Logout(ctx, accessToken)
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
