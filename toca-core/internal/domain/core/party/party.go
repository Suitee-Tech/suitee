package party

import (
	"github.com/go-playground/validator/v10"
	user "github.com/oginoino/toca-core/internal/domain/core/user"
)

var validate = validator.New()

type Party struct {
	ID    string      `json:"id" validate:"required"`
	User  user.User   `json:"user"`
	Roles []PartyRole `json:"roles" validate:"required,dive,oneof=seller buyer guarantor tenant owner other"`
}

func (p *Party) Validate() error {
	return validate.Struct(p)
}
