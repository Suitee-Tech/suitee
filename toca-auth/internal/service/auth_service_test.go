package service

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/company"
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca-auth/internal/domain/user"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"golang.org/x/crypto/bcrypt"
)

// Mock Account Repository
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

// Mock Credential Repository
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

func TestAuthService_Register(t *testing.T) {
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
	service := NewAuthService(mockAccRepo, mockCredRepo, mockInviteRepo, mockPwdResetRepo, nil, nil, cfg)

	req := &auth.RegisterRequest{
		Email:           "test@example.com",
		Password:        "password123",
		ConfirmPassword: "password123",
		Type:            "individual",
		FirstName:       "John",
		LastName:        "Doe",
	}

	// Expect GetByEmail to return nil (not found)
	mockCredRepo.On("GetByEmail", mock.Anything, req.Email).Return(nil, nil)

	// Expect Account Create
	mockAccRepo.On("Create", mock.Anything, mock.MatchedBy(func(acc *account.Account) bool {
		return acc.Type == "individual" && acc.Individual.Email == req.Email
	})).Return(nil)

	// Expect Credential Create
	mockCredRepo.On("Create", mock.Anything, mock.MatchedBy(func(cred *auth.Credential) bool {
		return cred.Email == req.Email
	})).Return(nil)

	tokens, err := service.Register(context.Background(), req)

	assert.NoError(t, err)
	assert.NotNil(t, tokens)
	assert.NotEmpty(t, tokens.AccessToken)
	assert.NotEmpty(t, tokens.RefreshToken)

	mockCredRepo.AssertExpectations(t)
	mockAccRepo.AssertExpectations(t)
}

func TestAuthService_Login(t *testing.T) {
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
	service := NewAuthService(mockAccRepo, mockCredRepo, mockInviteRepo, mockPwdResetRepo, nil, nil, cfg)

	password := "password123"
	hashedPassword, _ := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)

	cred := &auth.Credential{
		ID:           "cred-id",
		AccountID:    "acc-id",
		Email:        "test@example.com",
		PasswordHash: string(hashedPassword),
		Role:         "user",
	}

	acc := &account.Account{
		ID:   "acc-id",
		Type: "individual",
	}

	req := &auth.LoginRequest{
		Email:    "test@example.com",
		Password: password,
	}

	mockCredRepo.On("GetByEmail", mock.Anything, req.Email).Return(cred, nil)
	mockAccRepo.On("GetByID", mock.Anything, cred.AccountID).Return(acc, nil)

	tokens, err := service.Login(context.Background(), req)

	assert.NoError(t, err)
	assert.NotNil(t, tokens)
	assert.NotEmpty(t, tokens.AccessToken)
}

func TestAuthService_CreateCompany(t *testing.T) {
	mockAccRepo := new(MockAccountRepo)
	mockCredRepo := new(MockCredentialRepo)
	mockInviteRepo := new(MockInvitationRepo)
	mockPwdResetRepo := new(MockPasswordResetRepo)
	cfg := &app.Config{}
	service := NewAuthService(mockAccRepo, mockCredRepo, mockInviteRepo, mockPwdResetRepo, nil, nil, cfg)

	userID := "user-123"
	req := &auth.CreateCompanyRequest{
		Name:      "My Company",
		LegalName: "My Company Ltda",
		TaxID:     "123456789",
		Email:     "company@example.com",
		Phone:     "11999999999",
		Address: struct {
			Street     string `json:"street" validate:"required"`
			Number     string `json:"number" validate:"required"`
			Complement string `json:"complement"`
			District   string `json:"district" validate:"required"`
			City       string `json:"city" validate:"required"`
			State      string `json:"state" validate:"required"`
			ZipCode    string `json:"zip_code" validate:"required"`
		}{
			Street:   "Rua Teste",
			Number:   "123",
			District: "Centro",
			City:     "São Paulo",
			State:    "SP",
			ZipCode:  "01000-000",
		},
		Type: "franchisee",
	}

	userAcc := &account.Account{
		ID:   userID,
		Type: account.AccountTypeIndividual,
	}

	mockAccRepo.On("GetByID", mock.Anything, userID).Return(userAcc, nil)
	mockAccRepo.On("GetCompanyByTaxIDOrEmail", mock.Anything, req.TaxID, req.Email).Return(nil, nil)

	mockAccRepo.On("Create", mock.Anything, mock.MatchedBy(func(acc *account.Account) bool {
		return acc.Type == account.AccountTypeCompany &&
			acc.Company.Name == req.Name &&
			acc.Company.OwnerID == userID &&
			len(acc.Company.Members) == 1 &&
			acc.Company.Members[0].AccountID == userID &&
			acc.Company.Members[0].Profile == "owner"
	})).Return(nil)

	compAcc, err := service.CreateCompany(context.Background(), userID, req)

	assert.NoError(t, err)
	assert.NotNil(t, compAcc)
	assert.Equal(t, req.Name, compAcc.Company.Name)
	assert.Equal(t, req.Phone, compAcc.Company.Phone)
	assert.Equal(t, req.Address.Street, compAcc.Company.Address.Street)
}

func TestAuthService_CreateCompany_Duplicate(t *testing.T) {
	mockAccRepo := new(MockAccountRepo)
	mockCredRepo := new(MockCredentialRepo)
	mockInviteRepo := new(MockInvitationRepo)
	mockPwdResetRepo := new(MockPasswordResetRepo)
	cfg := &app.Config{}
	service := NewAuthService(mockAccRepo, mockCredRepo, mockInviteRepo, mockPwdResetRepo, nil, nil, cfg)

	userID := "user-123"
	req := &auth.CreateCompanyRequest{
		Name:      "My Company",
		LegalName: "My Company Ltda",
		TaxID:     "123456789",
		Email:     "company@example.com",
		Phone:     "11999999999",
		Address: struct {
			Street     string `json:"street" validate:"required"`
			Number     string `json:"number" validate:"required"`
			Complement string `json:"complement"`
			District   string `json:"district" validate:"required"`
			City       string `json:"city" validate:"required"`
			State      string `json:"state" validate:"required"`
			ZipCode    string `json:"zip_code" validate:"required"`
		}{
			Street:   "Rua Teste",
			Number:   "123",
			District: "Centro",
			City:     "São Paulo",
			State:    "SP",
			ZipCode:  "01000-000",
		},
		Type: "franchisee",
	}

	userAcc := &account.Account{
		ID:   userID,
		Type: account.AccountTypeIndividual,
	}

	existingComp := &account.Account{
		ID:   "comp-existing",
		Type: account.AccountTypeCompany,
	}

	mockAccRepo.On("GetByID", mock.Anything, userID).Return(userAcc, nil)
	mockAccRepo.On("GetCompanyByTaxIDOrEmail", mock.Anything, req.TaxID, req.Email).Return(existingComp, nil)

	compAcc, err := service.CreateCompany(context.Background(), userID, req)

	assert.Error(t, err)
	assert.Nil(t, compAcc)
	assert.Equal(t, "company with this tax_id or email already exists", err.Error())
}

func TestAuthService_CreateInvitation(t *testing.T) {
	mockAccRepo := new(MockAccountRepo)
	mockCredRepo := new(MockCredentialRepo)
	mockInviteRepo := new(MockInvitationRepo)
	mockPwdResetRepo := new(MockPasswordResetRepo)
	cfg := &app.Config{}
	service := NewAuthService(mockAccRepo, mockCredRepo, mockInviteRepo, mockPwdResetRepo, nil, nil, cfg)

	requestorID := "user-123"
	userID := "user-123"
	companyID := "comp-123"
	req := &invitation.CreateInvitationRequest{
		Email: "newuser@example.com",
		Role:  "staff",
	}

	compAcc := &account.Account{
		ID:   companyID,
		Type: account.AccountTypeCompany,
		Company: &company.Company{
			Members: []company.CompanyMember{{AccountID: userID, Profile: "owner"}},
		},
	}

	mockAccRepo.On("GetByID", mock.Anything, companyID).Return(compAcc, nil)
	mockCredRepo.On("GetByEmail", mock.Anything, req.Email).Return(nil, nil)
	mockInviteRepo.On("GetByEmailAndCompany", mock.Anything, req.Email, companyID).Return(nil, nil)
	mockInviteRepo.On("Create", mock.Anything, mock.Anything).Return(nil)

	invite, err := service.CreateInvitation(context.Background(), requestorID, companyID, req)

	assert.NoError(t, err)
	assert.NotNil(t, invite)
	assert.Equal(t, req.Email, invite.Email)
}

func TestAuthService_AcceptInvitation(t *testing.T) {
	mockAccRepo := new(MockAccountRepo)
	mockCredRepo := new(MockCredentialRepo)
	mockInviteRepo := new(MockInvitationRepo)
	mockPwdResetRepo := new(MockPasswordResetRepo)
	cfg := &app.Config{}
	service := NewAuthService(mockAccRepo, mockCredRepo, mockInviteRepo, mockPwdResetRepo, nil, nil, cfg)

	userID := "user-456"
	token := "valid-token"
	req := &invitation.AcceptInvitationRequest{Token: token}

	invite := &invitation.Invitation{
		ID:        "inv-1",
		Email:     "newuser@example.com",
		CompanyID: "comp-123",
		Status:    "pending",
		ExpiresAt: time.Now().Add(time.Hour),
	}

	userAcc := &account.Account{ID: userID}
	compAcc := &account.Account{
		ID:   "comp-123",
		Type: account.AccountTypeCompany,
		Company: &company.Company{
			Members: []company.CompanyMember{{AccountID: "other-user", Profile: "member"}},
		},
	}
	cred := &auth.Credential{
		AccountID: userID,
		Email:     invite.Email,
	}

	mockInviteRepo.On("GetByToken", mock.Anything, token).Return(invite, nil)
	mockAccRepo.On("GetByID", mock.Anything, userID).Return(userAcc, nil)
	mockCredRepo.On("GetByAccountID", mock.Anything, userID).Return(cred, nil)
	mockAccRepo.On("GetByID", mock.Anything, invite.CompanyID).Return(compAcc, nil)
	mockAccRepo.On("Update", mock.Anything, mock.MatchedBy(func(acc *account.Account) bool {
		return len(acc.Company.Members) == 2 && acc.Company.Members[1].AccountID != ""
	})).Return(nil)
	mockInviteRepo.On("UpdateStatus", mock.Anything, invite.ID, "accepted").Return(nil)

	err := service.AcceptInvitation(context.Background(), userID, req)

	assert.NoError(t, err)
}

func TestAuthService_SwitchContext(t *testing.T) {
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
	service := NewAuthService(mockAccRepo, mockCredRepo, mockInviteRepo, mockPwdResetRepo, nil, nil, cfg)

	userID := "user-123"
	companyID := "comp-123"

	userAcc := &account.Account{ID: userID, Type: "individual"}
	compAcc := &account.Account{
		ID:   companyID,
		Type: account.AccountTypeCompany,
		Company: &company.Company{
			Members: []company.CompanyMember{{AccountID: userID, Profile: "owner"}},
		},
	}
	cred := &auth.Credential{AccountID: userID, Email: "test@example.com", Role: "user"}

	mockAccRepo.On("GetByID", mock.Anything, userID).Return(userAcc, nil)
	mockAccRepo.On("GetByID", mock.Anything, companyID).Return(compAcc, nil)
	mockCredRepo.On("GetByAccountID", mock.Anything, userID).Return(cred, nil)

	tokens, err := service.SwitchContext(context.Background(), userID, companyID)

	assert.NoError(t, err)
	assert.NotNil(t, tokens)
}

func TestAuthService_GetUserInfo(t *testing.T) {
	mockAccRepo := new(MockAccountRepo)
	mockCredRepo := new(MockCredentialRepo)
	mockInviteRepo := new(MockInvitationRepo)
	mockPwdResetRepo := new(MockPasswordResetRepo)
	cfg := &app.Config{}
	service := NewAuthService(mockAccRepo, mockCredRepo, mockInviteRepo, mockPwdResetRepo, nil, nil, cfg)

	userID := "user-123"
	userAcc := &account.Account{
		ID:   userID,
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			FirstName: "John",
			LastName:  "Doe",
			Email:     "john@example.com",
		},
	}

	mockAccRepo.On("GetByID", mock.Anything, userID).Return(userAcc, nil)

	result, err := service.GetUserInfo(context.Background(), userID)

	assert.NoError(t, err)
	assert.NotNil(t, result)
	assert.Equal(t, userAcc.Individual.Email, result.Individual.Email)
}
