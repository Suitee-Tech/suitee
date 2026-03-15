package companyinfo

import (
	"github.com/go-playground/validator/v10"
	address "github.com/oginoino/toca-core/internal/domain/core/address"
	contact "github.com/oginoino/toca-core/internal/domain/core/contact"
)

var validate = validator.New()

type CompanyInfo struct {
	Name      string          `json:"name" validate:"required"`
	LegalName string          `json:"legal_name" validate:"required"`
	TaxID     string          `json:"tax_id" validate:"required"`
	Contact   contact.Contact `json:"contact"`
	Address   address.Address `json:"address"`
}

func (c *CompanyInfo) Validate() error {
	return validate.Struct(c)
}
