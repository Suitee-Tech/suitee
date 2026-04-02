package company

import (
	"github.com/go-playground/validator/v10"
)

var validate = validator.New()

type Address struct {
	Street     string `json:"street" bson:"street" validate:"required"`
	Number     string `json:"number" bson:"number" validate:"required"`
	Complement string `json:"complement" bson:"complement"`
	District   string `json:"district" bson:"district" validate:"required"`
	City       string `json:"city" bson:"city" validate:"required"`
	State      string `json:"state" bson:"state" validate:"required"`
	ZipCode    string `json:"zip_code" bson:"zip_code" validate:"required"`
}

type Company struct {
	ID        string   `json:"id" bson:"_id,omitempty"`
	Name      string   `json:"name" bson:"name" validate:"required"`
	LegalName string   `json:"legal_name" bson:"legal_name" validate:"required"`
	TaxID     string   `json:"tax_id" bson:"tax_id" validate:"required"`
	Email     string   `json:"email" bson:"email" validate:"required,email"`
	Phone     string   `json:"phone" bson:"phone" validate:"required"`
	Address   Address  `json:"address" bson:"address" validate:"required"`
	Type      string   `json:"type" bson:"type"` // franchisor, franchisee
	IsActive  bool     `json:"is_active" bson:"is_active"`
	OwnerID   string          `json:"owner_id" bson:"owner_id"`
	Members   []CompanyMember `json:"members" bson:"members"`
}

type CompanyMember struct {
	AccountID string `json:"account_id" bson:"account_id"`
	Profile   string `json:"profile" bson:"profile"` // e.g. admin, manager, member, viewer
}

func (c *Company) Validate() error {
	return validate.Struct(c)
}
