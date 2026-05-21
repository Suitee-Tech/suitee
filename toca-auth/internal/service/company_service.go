package service

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/company"
	"github.com/oginoino/toca-auth/internal/domain/group"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
)

type CompanyService struct {
	accountRepo    account.Repository
	credentialRepo auth.Repository
	groupRepo      group.Repository
	groupService   *GroupService
}

func NewCompanyService(
	accRepo account.Repository,
	credRepo auth.Repository,
	groupRepo group.Repository,
	groupService *GroupService,
) *CompanyService {
	return &CompanyService{
		accountRepo:    accRepo,
		credentialRepo: credRepo,
		groupRepo:      groupRepo,
		groupService:   groupService,
	}
}

func normalizeTaxID(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	out := make([]byte, 0, len(value))
	for i := 0; i < len(value); i++ {
		ch := value[i]
		if ch >= '0' && ch <= '9' {
			out = append(out, ch)
		}
	}
	return string(out)
}

func (s *CompanyService) GetCompany(ctx context.Context, id string) (*account.Account, error) {
	acc, err := s.accountRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if acc == nil || acc.Type != account.AccountTypeCompany {
		return nil, errors.New("company not found")
	}
	return acc, nil
}

// LookupCompanyByTaxID finds a company account by its CNPJ (tax_id). The input
// is normalized to digits-only so a masked CNPJ ("11.222.333/0001-81") and a
// raw one ("11222333000181") both resolve — the repository query also strips
// non-digits from the stored value, so matching is mask-insensitive on both
// sides. Returns ("company not found") when no company matches. Note: this
// does NOT relax CNPJ validation — callers (the handler) should still reject
// syntactically invalid CNPJs upstream if desired; here we only normalize for
// lookup.
func (s *CompanyService) LookupCompanyByTaxID(ctx context.Context, taxID string) (*account.Account, error) {
	normalized := normalizeTaxID(taxID)
	if normalized == "" {
		return nil, errors.New("tax_id is required")
	}
	acc, err := s.accountRepo.GetCompanyByTaxIDOrEmail(ctx, normalized, "")
	if err != nil {
		return nil, err
	}
	if acc == nil || acc.Type != account.AccountTypeCompany || acc.Company == nil {
		return nil, errors.New("company not found")
	}
	return acc, nil
}

func (s *CompanyService) CreateCompany(ctx context.Context, userID string, req *auth.CreateCompanyRequest) (*account.Account, error) {
	taxID := normalizeTaxID(req.TaxID)
	logger.Info("Attempting to create company", "user_id", userID, "company_name", req.Name, "tax_id", taxID)

	userAcc, err := s.accountRepo.GetByID(ctx, userID)
	if err != nil {
		logger.Error("Failed to get user", "error", err)
		return nil, err
	}
	if userAcc == nil || userAcc.Type != account.AccountTypeIndividual {
		logger.Warn("Invalid user type for company creation", "user_id", userID)
		return nil, errors.New("only individual accounts can create companies")
	}

	existingComp, err := s.accountRepo.GetCompanyByTaxIDOrEmail(ctx, taxID, "")
	if err != nil {
		logger.Error("Failed to check for duplicate company", "error", err)
		return nil, err
	}
	if existingComp != nil {
		existingTaxID := ""
		if existingComp.Company != nil {
			existingTaxID = existingComp.Company.TaxID
		}

		if normalizeTaxID(existingTaxID) == taxID && taxID != "" {
			logger.Warn("Duplicate company tax_id found", "tax_id", taxID)
			return nil, errors.New("company with this tax_id already exists")
		}
	}

	compAcc := &account.Account{
		ID:        uuid.New().String(),
		Type:      account.AccountTypeCompany,
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
		Company: &company.Company{
			ID:        uuid.NewString(),
			Name:      req.Name,
			LegalName: req.LegalName,
			TaxID:     taxID,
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
			Members:  []company.CompanyMember{{AccountID: userID, Profile: "owner", FunctionalRole: "admin"}},
		},
	}

	if err := s.accountRepo.Create(ctx, compAcc); err != nil {
		logger.Error("Failed to persist company", "error", err)
		return nil, err
	}

	logger.Info("Company created successfully", "company_id", compAcc.ID, "user_id", userID)
	return compAcc, nil
}

func (s *CompanyService) UpdateCompanyAccount(ctx context.Context, companyID string, req *company.Company) error {
	acc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return err
	}
	if acc == nil || acc.Company == nil {
		return errors.New("company account not found")
	}

	acc.Company.Name = req.Name
	acc.Company.LegalName = req.LegalName
	acc.Company.TaxID = normalizeTaxID(req.TaxID)
	acc.Company.Email = req.Email
	acc.Company.Phone = req.Phone
	acc.Company.Address = req.Address
	acc.UpdatedAt = time.Now()

	return s.accountRepo.Update(ctx, acc)
}

type CompanyMemberDetail struct {
	AccountID string `json:"account_id"`
	Email     string `json:"email"`
	Name      string `json:"name"`
	AvatarURL string `json:"avatar_url"`
	Profile   string `json:"profile"`
	Role      string `json:"functional_role"`
}

func (s *CompanyService) ListCompanyMembers(ctx context.Context, requestorID, companyID string) ([]CompanyMemberDetail, error) {
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return nil, err
	}
	if compAcc == nil || compAcc.Type != account.AccountTypeCompany {
		return nil, errors.New("company not found")
	}

	isMember := false
	tenantID, _ := pkgcontext.GetTenantID(ctx)
	if tenantID == companyID {
		isMember = true
	} else {
		for _, m := range compAcc.Company.Members {
			if m.AccountID == requestorID {
				isMember = true
				break
			}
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

		role := m.FunctionalRole
		if role == "" {
			role = "corretor"
		}

		details = append(details, CompanyMemberDetail{
			AccountID: m.AccountID,
			Email:     email,
			Name:      userAcc.Individual.FullName,
			AvatarURL: userAcc.Individual.AvatarURL,
			Profile:   m.Profile,
			Role:      role,
		})
	}
	return details, nil
}

func (s *CompanyService) ListCompanyMembersInternal(ctx context.Context, companyID string) ([]CompanyMemberDetail, error) {
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return nil, err
	}
	if compAcc == nil || compAcc.Type != account.AccountTypeCompany {
		return nil, errors.New("company not found")
	}

	var details []CompanyMemberDetail
	for _, m := range compAcc.Company.Members {
		userAcc, err := s.accountRepo.GetByID(ctx, m.AccountID)
		if err != nil || userAcc == nil || userAcc.Individual == nil {
			continue
		}

		cred, err := s.credentialRepo.GetByAccountID(ctx, m.AccountID)
		email := ""
		if err == nil && cred != nil {
			email = cred.Email
		}

		role := m.FunctionalRole
		if role == "" {
			role = "corretor"
		}

		details = append(details, CompanyMemberDetail{
			AccountID: m.AccountID,
			Email:     email,
			Name:      userAcc.Individual.FullName,
			AvatarURL: userAcc.Individual.AvatarURL,
			Profile:   m.Profile,
			Role:      role,
		})
	}
	return details, nil
}

func (s *CompanyService) RemoveMemberFromCompany(ctx context.Context, requestorID, companyID, memberID string) error {
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return err
	}
	if compAcc == nil || compAcc.Type != account.AccountTypeCompany {
		return errors.New("company not found")
	}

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
	if err := s.accountRepo.Update(ctx, compAcc); err != nil {
		return err
	}

	// Remove member from all groups in the company
	if s.groupRepo != nil {
		if err := s.groupRepo.RemoveMemberFromAllGroups(ctx, companyID, memberID); err != nil {
			logger.Warn("Failed to remove member from groups", "companyID", companyID, "memberID", memberID, "error", err)
		}
	}

	return nil
}

func (s *CompanyService) GetUserCompanies(ctx context.Context, userID string) ([]*account.Account, error) {
	return s.accountRepo.GetCompaniesByMemberID(ctx, userID)
}

func (s *CompanyService) AddUserToCompany(ctx context.Context, companyID string, userID string, req *auth.AddUserRequest) (*account.Account, error) {
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil {
		return nil, err
	}
	if compAcc == nil || compAcc.Type != account.AccountTypeCompany || compAcc.Company == nil {
		return nil, errors.New("company not found")
	}

	isAdmin := false
	if compAcc.Company.OwnerID == userID {
		isAdmin = true
	} else {
		for _, m := range compAcc.Company.Members {
			if m.AccountID == userID && (m.Profile == "admin" || m.Profile == "owner") {
				isAdmin = true
				break
			}
		}
	}
	if !isAdmin {
		return nil, errors.New("unauthorized")
	}

	// Ensure user exists
	userAcc, err := s.accountRepo.GetByID(ctx, req.AccountID)
	if err != nil || userAcc == nil {
		return nil, errors.New("user not found")
	}

	for _, m := range compAcc.Company.Members {
		if m.AccountID == req.AccountID {
			return nil, errors.New("user is already a member")
		}
	}

	profile := strings.TrimSpace(req.Profile)
	if profile == "" {
		profile = "member"
	}
	functionalRole := strings.TrimSpace(req.Role)
	if functionalRole == "" {
		functionalRole = "corretor"
	}

	compAcc.Company.Members = append(compAcc.Company.Members, company.CompanyMember{
		AccountID:      req.AccountID,
		Profile:        profile,
		FunctionalRole: functionalRole,
	})

	if err := s.accountRepo.Update(ctx, compAcc); err != nil {
		return nil, err
	}

	// Add to default group
	if s.groupService != nil {
		if err := s.groupService.EnsureDefaultGroupForMember(ctx, companyID, req.AccountID); err != nil {
			logger.Warn("Failed to ensure default group for member", "companyID", companyID, "memberID", req.AccountID, "error", err)
		}
	}

	return userAcc, nil
}
