package company

import (
	"github.com/go-playground/validator/v10"
	accountmember "github.com/oginoino/toca-core/internal/domain/core/account/account_member"
	companyinfo "github.com/oginoino/toca-core/internal/domain/core/company/company_info"
)

var validate = validator.New()

type CompanyType string

const (
	CompanyTypeFranchisor CompanyType = "franchisor"
	CompanyTypeFranchisee CompanyType = "franchisee"
)

type Franchise struct {
	ParentCompanyID string `json:"parent_company_id,omitempty"`
	RegionalUnitID  string `json:"regional_unit_id,omitempty"`
}

type BusinessUnit struct {
	ID         string `json:"id" validate:"required"`
	Name       string `json:"name" validate:"required"`
	RegionCode string `json:"region_code" validate:"required"`
}

type Division struct {
	ID   string `json:"id" validate:"required"`
	Name string `json:"name" validate:"required"`
	Code string `json:"code" validate:"required"`
}

type Company struct {
	ID             string                        `json:"id" validate:"required"`
	CompanyInfo    companyinfo.CompanyInfo       `json:"company_info"`
	Type           CompanyType                   `json:"type,omitempty" validate:"omitempty,oneof=franchisor franchisee"`
	Franchise      *Franchise                    `json:"franchise,omitempty"`
	BusinessUnits  []BusinessUnit                `json:"business_units,omitempty" validate:"dive"`
	Divisions      []Division                    `json:"divisions,omitempty" validate:"dive"`
	AccountMembers []accountmember.AccountMember `json:"account_members" validate:"dive"`
}

func (c *Company) Validate() error {
	return validate.Struct(c)
}
