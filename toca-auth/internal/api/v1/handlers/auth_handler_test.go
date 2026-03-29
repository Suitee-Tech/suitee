package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca-auth/internal/service"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
)

// Mock Account Repository (Duplicated for simplicity)
type MockAccountRepo struct {
	mock.Mock
}

func (m *MockAccountRepo) Create(ctx context.Context, acc *account.Account) error {
	args := m.Called(ctx, acc)
	return args.Error(0)
}

func (m *MockAccountRepo) GetByID(ctx context.Context, id string) (*account.Account, error) {
	args := m.Called(ctx, id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*account.Account), args.Error(1)
}

func (m *MockAccountRepo) Update(ctx context.Context, acc *account.Account) error {
	args := m.Called(ctx, acc)
	return args.Error(0)
}

func (m *MockAccountRepo) GetCompaniesByMemberID(ctx context.Context, memberID string) ([]*account.Account, error) {
	args := m.Called(ctx, memberID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]*account.Account), args.Error(1)
}

func (m *MockAccountRepo) GetCompanyByTaxIDOrEmail(ctx context.Context, taxID, email string) (*account.Account, error) {
	args := m.Called(ctx, taxID, email)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*account.Account), args.Error(1)
}

// Mock Credential Repository (Duplicated for simplicity)
type MockCredentialRepo struct {
	mock.Mock
}

func (m *MockCredentialRepo) Create(ctx context.Context, cred *auth.Credential) error {
	args := m.Called(ctx, cred)
	return args.Error(0)
}

func (m *MockCredentialRepo) GetByEmail(ctx context.Context, email string) (*auth.Credential, error) {
	args := m.Called(ctx, email)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*auth.Credential), args.Error(1)
}

func (m *MockCredentialRepo) GetByAccountID(ctx context.Context, accountID string) (*auth.Credential, error) {
	args := m.Called(ctx, accountID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*auth.Credential), args.Error(1)
}

func (m *MockCredentialRepo) UpdatePassword(ctx context.Context, email, passwordHash string) error {
	args := m.Called(ctx, email, passwordHash)
	return args.Error(0)
}

func (m *MockCredentialRepo) VerifyEmail(ctx context.Context, email string) error {
	args := m.Called(ctx, email)
	return args.Error(0)
}

// Mock Invitation Repository
type MockInvitationRepo struct {
	mock.Mock
}

func (m *MockInvitationRepo) Create(ctx context.Context, invite *invitation.Invitation) error {
	args := m.Called(ctx, invite)
	return args.Error(0)
}

func (m *MockInvitationRepo) GetByToken(ctx context.Context, token string) (*invitation.Invitation, error) {
	args := m.Called(ctx, token)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*invitation.Invitation), args.Error(1)
}

func (m *MockInvitationRepo) GetByEmailAndCompany(ctx context.Context, email, companyID string) (*invitation.Invitation, error) {
	args := m.Called(ctx, email, companyID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*invitation.Invitation), args.Error(1)
}

func (m *MockInvitationRepo) UpdateStatus(ctx context.Context, id, status string) error {
	args := m.Called(ctx, id, status)
	return args.Error(0)
}

func (m *MockInvitationRepo) ListByCompany(ctx context.Context, companyID string) ([]*invitation.Invitation, error) {
	args := m.Called(ctx, companyID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]*invitation.Invitation), args.Error(1)
}

// Mock Password Reset Repository
type MockPasswordResetRepo struct {
	mock.Mock
}

func (m *MockPasswordResetRepo) Create(ctx context.Context, reset *auth.PasswordResetToken) error {
	args := m.Called(ctx, reset)
	return args.Error(0)
}

func (m *MockPasswordResetRepo) GetByToken(ctx context.Context, token string) (*auth.PasswordResetToken, error) {
	args := m.Called(ctx, token)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*auth.PasswordResetToken), args.Error(1)
}

func (m *MockPasswordResetRepo) MarkAsUsed(ctx context.Context, token string) error {
	args := m.Called(ctx, token)
	return args.Error(0)
}

func setupTestRouter() (*gin.Engine, *MockAccountRepo, *MockCredentialRepo, *MockInvitationRepo) {
	gin.SetMode(gin.TestMode)
	r := gin.New()

	mockAccRepo := new(MockAccountRepo)
	mockCredRepo := new(MockCredentialRepo)
	mockInviteRepo := new(MockInvitationRepo)
	mockPwdResetRepo := new(MockPasswordResetRepo)
	cfg := &app.Config{
		JWT: app.JWTConfig{
			Secret:     "secret",
			Issuer:     "issuer",
			Audience:   "audience",
			Expiration: time.Hour,
		},
	}

	authService := service.NewAuthService(mockAccRepo, mockCredRepo, mockInviteRepo, mockPwdResetRepo, nil, nil, cfg)
	authHandler := NewAuthHandler(authService)

	r.POST("/register", authHandler.Register)
	r.POST("/login", authHandler.Login)

	return r, mockAccRepo, mockCredRepo, mockInviteRepo
}

func TestAuthHandler_Register(t *testing.T) {
	r, mockAccRepo, mockCredRepo, _ := setupTestRouter()

	reqBody := map[string]string{
		"email":            "test@example.com",
		"password":         "password123",
		"confirm_password": "password123",
		"type":             "individual",
		"firstname":        "John",
		"lastname":         "Doe",
	}
	body, _ := json.Marshal(reqBody)

	mockCredRepo.On("GetByEmail", mock.Anything, "test@example.com").Return(nil, nil)
	mockAccRepo.On("Create", mock.Anything, mock.Anything).Return(nil)
	mockCredRepo.On("Create", mock.Anything, mock.Anything).Return(nil)

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("POST", "/register", bytes.NewBuffer(body))
	r.ServeHTTP(w, req)

	assert.Equal(t, http.StatusCreated, w.Code)

	var resp map[string]interface{}
	json.Unmarshal(w.Body.Bytes(), &resp)

	assert.True(t, resp["success"].(bool))
	data := resp["data"].(map[string]interface{})
	assert.NotEmpty(t, data["access_token"])
}
