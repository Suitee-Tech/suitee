package company

import (
	"github.com/oginoino/toca/pkg/validation"
)

var validate = validation.New()

type Address struct {
	Street     string `bson:"street" json:"street" validate:"required"`
	Number     string `bson:"number" json:"number" validate:"required"`
	Complement string `bson:"complement" json:"complement"`
	District   string `bson:"district" json:"district" validate:"required"`
	City       string `bson:"city" json:"city" validate:"required"`
	State      string `bson:"state" json:"state" validate:"required"`
	ZipCode    string `bson:"zip_code" json:"zip_code" validate:"required"`
}

type Company struct {
	ID        string          `bson:"_id,omitempty"`
	Name      string          `bson:"name" validate:"required"`
	LegalName string          `bson:"legal_name" validate:"required"`
	TaxID     string          `bson:"tax_id" validate:"required,cnpj_valid"`
	Email     string          `bson:"email" validate:"required,email"`
	Phone     string          `bson:"phone" validate:"required"`
	Address   Address         `bson:"address" validate:"required"`
	Type      string          `bson:"type"` // franchisor, franchisee
	IsActive  bool            `bson:"is_active"`
	OwnerID   string          `bson:"owner_id"`
	Members   []CompanyMember `bson:"members"`
}

type CompanyMember struct {
	AccountID      string `bson:"account_id" json:"account_id"`
	Profile        string `bson:"profile" json:"profile"`                 // e.g. admin, manager, member, viewer
	FunctionalRole string `bson:"functional_role" json:"functional_role"` // novo: 9 valores funcionais
}

func (c *Company) Validate() error {
	return validate.Struct(c)
}
