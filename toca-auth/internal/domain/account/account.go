package account

import (
	"time"

	"github.com/go-playground/validator/v10"
	"github.com/oginoino/toca-auth/internal/domain/company"
	"github.com/oginoino/toca-auth/internal/domain/user"
)

var validate = validator.New()

type AccountType string

const (
	AccountTypeIndividual AccountType = "individual"
	AccountTypeCompany    AccountType = "company"
)

type Account struct {
	ID         string           `json:"id" bson:"_id,omitempty"`
	Type       AccountType      `json:"type" bson:"type" validate:"required,oneof=individual company"`
	Individual *user.User       `json:"individual,omitempty" bson:"individual,omitempty" validate:"required_if=Type individual"`
	Company    *company.Company `json:"company,omitempty" bson:"company,omitempty" validate:"required_if=Type company"`
	CreatedAt  time.Time        `json:"created_at" bson:"created_at"`
	UpdatedAt  time.Time        `json:"updated_at" bson:"updated_at"`
}

func (a *Account) Validate() error {
	return validate.Struct(a)
}
