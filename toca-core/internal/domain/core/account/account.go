package account

import (
	"github.com/go-playground/validator/v10"
	company "github.com/oginoino/toca-core/internal/domain/core/company"
	user "github.com/oginoino/toca-core/internal/domain/core/user"
)

var validate = validator.New()

type AccountType string

const (
	AccountTypeIndividual AccountType = "individual"
	AccountTypeCompany    AccountType = "company"
)

type Account struct {
	ID         string           `json:"id" validate:"required"`
	Type       AccountType      `json:"type" validate:"required,oneof=individual company"`
	Individual *user.User       `json:"individual" validate:"required_if=Type individual"`
	Company    *company.Company `json:"company" validate:"required_if=Type company"`
}

func (a *Account) Validate() error {
	return validate.Struct(a)
}
