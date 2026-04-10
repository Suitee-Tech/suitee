package service

import (
	"context"
	"errors"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"

	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/group"
	"github.com/oginoino/toca/pkg/logger"
)

type GroupService struct {
	groupRepo   group.Repository
	accountRepo account.Repository
}

func NewGroupService(groupRepo group.Repository, accountRepo account.Repository) *GroupService {
	return &GroupService{
		groupRepo:   groupRepo,
		accountRepo: accountRepo,
	}
}

var defaultRoles = []struct {
	RoleID string
	Name   string
	Desc   string
}{
	{"admin", "Administrador", "Acesso total ao sistema"},
	{"gestor", "Gestor Comercial", "Gestão de equipe e relatórios"},
	{"corretor", "Corretor", "Acesso padrão para corretores"},
	{"operacoes", "Operações & Compliance", "Gestão de contratos e repasses"},
	{"financeiro", "Financeiro", "Gestão financeira e notas fiscais"},
	{"marketing", "Marketing", "Gestão de campanhas e leads"},
	{"auditor", "Auditor / Leitor", "Acesso somente leitura"},
	{"parceiro", "Parceiro / Stakeholder", "Acesso restrito para parceiros"},
	{"cliente", "Cliente Final", "Acesso para clientes da imobiliária"},
}

func (s *GroupService) EnsureDefaultGroups(ctx context.Context, companyID string) error {
	groups, err := s.groupRepo.ListByCompanyID(ctx, companyID)
	if err != nil {
		return err
	}

	existingRoles := make(map[string]bool)
	for _, g := range groups {
		if g.RoleID != "" {
			existingRoles[g.RoleID] = true
		}
	}

	for _, dr := range defaultRoles {
		if !existingRoles[dr.RoleID] {
			g := &group.Group{
				ID:          bson.NewObjectID().Hex(),
				CompanyID:   companyID,
				Name:        dr.Name,
				Description: dr.Desc,
				RoleID:      dr.RoleID,
				Members:     []group.GroupMember{},
				CreatedBy:   "system",
				CreatedAt:   time.Now(),
				UpdatedAt:   time.Now(),
			}
			if err := s.groupRepo.Create(ctx, g); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *GroupService) syncCompanyMemberRole(ctx context.Context, companyID, accountID, newRoleID string) error {
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil || compAcc == nil {
		return errors.New("company not found")
	}

	found := false
	for i, m := range compAcc.Company.Members {
		if m.AccountID == accountID {
			compAcc.Company.Members[i].FunctionalRole = newRoleID
			found = true
			break
		}
	}

	if !found {
		return errors.New("member not found in company")
	}

	return s.accountRepo.Update(ctx, compAcc)
}

func (s *GroupService) checkCompanyAdmin(ctx context.Context, requestorID, companyID string) error {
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
	return nil
}

func (s *GroupService) checkCompanyMember(ctx context.Context, requestorID, companyID string) error {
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
	return nil
}

func (s *GroupService) CreateGroup(ctx context.Context, requestorID, companyID string, req *group.CreateGroupRequest) (*group.Group, error) {
	if err := s.checkCompanyAdmin(ctx, requestorID, companyID); err != nil {
		return nil, err
	}
	if err := req.Validate(); err != nil {
		return nil, err
	}

	newID := bson.NewObjectID().Hex()
	newGroup := &group.Group{
		ID:          newID,
		CompanyID:   companyID,
		Name:        req.Name,
		Description: req.Description,
		RoleID:      "custom_" + newID,
		Members:     []group.GroupMember{},
		CreatedBy:   requestorID,
		CreatedAt:   time.Now(),
		UpdatedAt:   time.Now(),
	}

	if err := s.groupRepo.Create(ctx, newGroup); err != nil {
		logger.Error("Failed to create group", "error", err)
		return nil, err
	}

	return newGroup, nil
}

func (s *GroupService) UpdateGroup(ctx context.Context, requestorID, companyID, groupID string, req *group.UpdateGroupRequest) (*group.Group, error) {
	if err := s.checkCompanyAdmin(ctx, requestorID, companyID); err != nil {
		return nil, err
	}
	if err := req.Validate(); err != nil {
		return nil, err
	}

	g, err := s.groupRepo.GetByID(ctx, groupID)
	if err != nil {
		return nil, err
	}
	if g == nil || g.CompanyID != companyID {
		return nil, errors.New("group not found")
	}

	isDefault := false
	for _, dr := range defaultRoles {
		if g.RoleID == dr.RoleID {
			isDefault = true
			break
		}
	}

	if !isDefault {
		g.Name = req.Name
	}
	g.Description = req.Description
	g.UpdatedAt = time.Now()

	if err := s.groupRepo.Update(ctx, g); err != nil {
		return nil, err
	}

	return g, nil
}

func (s *GroupService) DeleteGroup(ctx context.Context, requestorID, companyID, groupID string) error {
	if err := s.checkCompanyAdmin(ctx, requestorID, companyID); err != nil {
		return err
	}

	g, err := s.groupRepo.GetByID(ctx, groupID)
	if err != nil {
		return err
	}
	if g == nil || g.CompanyID != companyID {
		return errors.New("group not found")
	}

	// Prevent deleting default roles
	for _, dr := range defaultRoles {
		if g.RoleID == dr.RoleID {
			return errors.New("cannot delete a default profile group")
		}
	}

	// Reassign members to "corretor" role
	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err == nil && compAcc != nil {
		changed := false
		for i, m := range compAcc.Company.Members {
			if m.FunctionalRole == g.RoleID {
				compAcc.Company.Members[i].FunctionalRole = "corretor"
				changed = true
			}
		}
		if changed {
			_ = s.accountRepo.Update(ctx, compAcc)
		}
	}

	return s.groupRepo.Delete(ctx, groupID)
}

func (s *GroupService) ListGroups(ctx context.Context, requestorID, companyID string) ([]*group.Group, error) {
	if err := s.checkCompanyMember(ctx, requestorID, companyID); err != nil {
		return nil, err
	}

	_ = s.EnsureDefaultGroups(ctx, companyID)

	groups, err := s.groupRepo.ListByCompanyID(ctx, companyID)
	if err != nil {
		return nil, err
	}

	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err == nil && compAcc != nil {
		roleMembers := make(map[string][]string)
		for _, m := range compAcc.Company.Members {
			role := m.FunctionalRole
			if role == "" {
				role = "corretor"
			}
			roleMembers[role] = append(roleMembers[role], m.AccountID)
		}

		// Fetch user details efficiently
		userDetails := make(map[string]struct {
			Name      string
			AvatarURL string
		})
		
		for _, m := range compAcc.Company.Members {
			if acc, err := s.accountRepo.GetByID(ctx, m.AccountID); err == nil && acc != nil && acc.Individual != nil {
				userDetails[m.AccountID] = struct {
					Name      string
					AvatarURL string
				}{
					Name:      acc.Individual.FullName,
					AvatarURL: acc.Individual.AvatarURL,
				}
			}
		}

		for _, g := range groups {
			g.Members = []group.GroupMember{}
			for _, accID := range roleMembers[g.RoleID] {
				g.Members = append(g.Members, group.GroupMember{
					AccountID: accID,
					AddedAt:   time.Now(),
					Name:      userDetails[accID].Name,
					AvatarURL: userDetails[accID].AvatarURL,
				})
			}
		}
	}

	return groups, nil
}

type GroupMemberDetail struct {
	AccountID string    `json:"account_id"`
	AddedAt   time.Time `json:"added_at"`
	AddedBy   string    `json:"added_by"`
	Name      string    `json:"name"`
	Email     string    `json:"email"`
	AvatarURL string    `json:"avatar_url"`
}

type GroupDetail struct {
	ID          string              `json:"id"`
	CompanyID   string              `json:"company_id"`
	Name        string              `json:"name"`
	Description string              `json:"description"`
	Members     []GroupMemberDetail `json:"members"`
	CreatedBy   string              `json:"created_by"`
	CreatedAt   time.Time           `json:"created_at"`
	UpdatedAt   time.Time           `json:"updated_at"`
}

func (s *GroupService) GetGroup(ctx context.Context, requestorID, companyID, groupID string) (*GroupDetail, error) {
	if err := s.checkCompanyMember(ctx, requestorID, companyID); err != nil {
		return nil, err
	}

	g, err := s.groupRepo.GetByID(ctx, groupID)
	if err != nil {
		return nil, err
	}
	if g == nil || g.CompanyID != companyID {
		return nil, errors.New("group not found")
	}

	detail := &GroupDetail{
		ID:          g.ID,
		CompanyID:   g.CompanyID,
		Name:        g.Name,
		Description: g.Description,
		CreatedBy:   g.CreatedBy,
		CreatedAt:   g.CreatedAt,
		UpdatedAt:   g.UpdatedAt,
		Members:     []GroupMemberDetail{},
	}

	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err == nil && compAcc != nil {
		for _, m := range compAcc.Company.Members {
			role := m.FunctionalRole
			if role == "" {
				role = "corretor"
			}
			if role == g.RoleID {
				userAcc, err := s.accountRepo.GetByID(ctx, m.AccountID)
				if err != nil || userAcc == nil || userAcc.Individual == nil {
					continue
				}
				detail.Members = append(detail.Members, GroupMemberDetail{
					AccountID: m.AccountID,
					AddedAt:   time.Now(),
					AddedBy:   "system",
					Name:      userAcc.Individual.FullName,
					Email:     userAcc.Individual.Email,
					AvatarURL: userAcc.Individual.AvatarURL,
				})
			}
		}
	}

	return detail, nil
}

func (s *GroupService) AddMemberToGroup(ctx context.Context, requestorID, companyID, groupID, memberAccountID string) error {
	if err := s.checkCompanyAdmin(ctx, requestorID, companyID); err != nil {
		return err
	}

	if err := s.checkCompanyMember(ctx, memberAccountID, companyID); err != nil {
		return errors.New("user is not a member of the company")
	}

	g, err := s.groupRepo.GetByID(ctx, groupID)
	if err != nil {
		return err
	}
	if g == nil || g.CompanyID != companyID {
		return errors.New("group not found")
	}

	return s.syncCompanyMemberRole(ctx, companyID, memberAccountID, g.RoleID)
}

func (s *GroupService) RemoveMemberFromGroup(ctx context.Context, requestorID, companyID, groupID, memberAccountID string) error {
	// Removing a member from a group just resets their role to the default "corretor"
	if err := s.checkCompanyAdmin(ctx, requestorID, companyID); err != nil {
		return err
	}

	return s.syncCompanyMemberRole(ctx, companyID, memberAccountID, "corretor")
}

func (s *GroupService) MoveMemberBetweenGroups(ctx context.Context, requestorID, companyID, sourceGroupID, targetGroupID, memberAccountID string) error {
	// This is identical to AddMemberToGroup since members can only have one RoleID
	return s.AddMemberToGroup(ctx, requestorID, companyID, targetGroupID, memberAccountID)
}

func (s *GroupService) EnsureDefaultGroupForMember(ctx context.Context, companyID, memberAccountID string) error {
	_ = s.EnsureDefaultGroups(ctx, companyID)

	compAcc, err := s.accountRepo.GetByID(ctx, companyID)
	if err != nil || compAcc == nil {
		return errors.New("company not found")
	}

	found := false
	changed := false
	for i, m := range compAcc.Company.Members {
		if m.AccountID == memberAccountID {
			found = true
			if m.FunctionalRole == "" {
				compAcc.Company.Members[i].FunctionalRole = "corretor"
				changed = true
			}
			break
		}
	}

	if !found {
		return errors.New("member not found in company")
	}

	if changed {
		return s.accountRepo.Update(ctx, compAcc)
	}

	return nil
}