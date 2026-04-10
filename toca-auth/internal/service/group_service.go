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

	newGroup := &group.Group{
		ID:          bson.NewObjectID().Hex(),
		CompanyID:   companyID,
		Name:        req.Name,
		Description: req.Description,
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

	g.Name = req.Name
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

	// Verify that no member would be left without a group
	for _, m := range g.Members {
		memberGroups, err := s.groupRepo.GetByMemberAndCompany(ctx, m.AccountID, companyID)
		if err != nil {
			return err
		}
		if len(memberGroups) <= 1 {
			return errors.New("cannot delete group because member " + m.AccountID + " would be left without a group")
		}
	}

	return s.groupRepo.Delete(ctx, groupID)
}

func (s *GroupService) ListGroups(ctx context.Context, requestorID, companyID string) ([]*group.Group, error) {
	if err := s.checkCompanyMember(ctx, requestorID, companyID); err != nil {
		return nil, err
	}
	return s.groupRepo.ListByCompanyID(ctx, companyID)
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

	for _, m := range g.Members {
		userAcc, err := s.accountRepo.GetByID(ctx, m.AccountID)
		if err != nil || userAcc == nil || userAcc.Individual == nil {
			continue
		}
		// Try to get email from account or credential if possible.
		// For simplicity, using Individual.Email if available.
		email := ""
		
		detail.Members = append(detail.Members, GroupMemberDetail{
			AccountID: m.AccountID,
			AddedAt:   m.AddedAt,
			AddedBy:   m.AddedBy,
			Name:      userAcc.Individual.FullName,
			Email:     email,
			AvatarURL: userAcc.Individual.AvatarURL,
		})
	}

	return detail, nil
}

func (s *GroupService) AddMemberToGroup(ctx context.Context, requestorID, companyID, groupID, memberAccountID string) error {
	if err := s.checkCompanyAdmin(ctx, requestorID, companyID); err != nil {
		return err
	}

	// Verify memberAccountID is in company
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

	for _, m := range g.Members {
		if m.AccountID == memberAccountID {
			return nil // already member
		}
	}

	g.Members = append(g.Members, group.GroupMember{
		AccountID: memberAccountID,
		AddedAt:   time.Now(),
		AddedBy:   requestorID,
	})

	return s.groupRepo.Update(ctx, g)
}

func (s *GroupService) RemoveMemberFromGroup(ctx context.Context, requestorID, companyID, groupID, memberAccountID string) error {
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

	memberGroups, err := s.groupRepo.GetByMemberAndCompany(ctx, memberAccountID, companyID)
	if err != nil {
		return err
	}
	if len(memberGroups) <= 1 {
		return errors.New("cannot remove member from their last group")
	}

	var newMembers []group.GroupMember
	for _, m := range g.Members {
		if m.AccountID != memberAccountID {
			newMembers = append(newMembers, m)
		}
	}
	g.Members = newMembers

	return s.groupRepo.Update(ctx, g)
}

func (s *GroupService) MoveMemberBetweenGroups(ctx context.Context, requestorID, companyID, sourceGroupID, targetGroupID, memberAccountID string) error {
	if err := s.checkCompanyAdmin(ctx, requestorID, companyID); err != nil {
		return err
	}

	sourceGroup, err := s.groupRepo.GetByID(ctx, sourceGroupID)
	if err != nil || sourceGroup == nil || sourceGroup.CompanyID != companyID {
		return errors.New("source group not found")
	}

	targetGroup, err := s.groupRepo.GetByID(ctx, targetGroupID)
	if err != nil || targetGroup == nil || targetGroup.CompanyID != companyID {
		return errors.New("target group not found")
	}

	// Add to target
	foundInTarget := false
	for _, m := range targetGroup.Members {
		if m.AccountID == memberAccountID {
			foundInTarget = true
			break
		}
	}
	if !foundInTarget {
		targetGroup.Members = append(targetGroup.Members, group.GroupMember{
			AccountID: memberAccountID,
			AddedAt:   time.Now(),
			AddedBy:   requestorID,
		})
		if err := s.groupRepo.Update(ctx, targetGroup); err != nil {
			return err
		}
	}

	// Remove from source
	var newSourceMembers []group.GroupMember
	for _, m := range sourceGroup.Members {
		if m.AccountID != memberAccountID {
			newSourceMembers = append(newSourceMembers, m)
		}
	}
	sourceGroup.Members = newSourceMembers
	return s.groupRepo.Update(ctx, sourceGroup)
}

func (s *GroupService) EnsureDefaultGroupForMember(ctx context.Context, companyID, memberAccountID string) error {
	groups, err := s.groupRepo.ListByCompanyID(ctx, companyID)
	if err != nil {
		return err
	}

	var defaultGroup *group.Group
	for _, g := range groups {
		if g.Name == "Geral" {
			defaultGroup = g
			break
		}
	}

	if defaultGroup == nil {
		defaultGroup = &group.Group{
			ID:          bson.NewObjectID().Hex(),
			CompanyID:   companyID,
			Name:        "Geral",
			Description: "Grupo padrão",
			Members:     []group.GroupMember{},
			CreatedBy:   "system",
			CreatedAt:   time.Now(),
			UpdatedAt:   time.Now(),
		}
		if err := s.groupRepo.Create(ctx, defaultGroup); err != nil {
			return err
		}
	}

	for _, m := range defaultGroup.Members {
		if m.AccountID == memberAccountID {
			return nil
		}
	}

	defaultGroup.Members = append(defaultGroup.Members, group.GroupMember{
		AccountID: memberAccountID,
		AddedAt:   time.Now(),
		AddedBy:   "system",
	})

	return s.groupRepo.Update(ctx, defaultGroup)
}