package userinfo

import (
	"github.com/go-playground/validator/v10"
	address "github.com/oginoino/toca-core/internal/domain/core/address"
	contact "github.com/oginoino/toca-core/internal/domain/core/contact"
)

var validate = validator.New()

type UserInfo struct {
	Username  string          `json:"username" validate:"required"`
	Firstname string          `json:"firstname" validate:"required"`
	Lastname  string          `json:"lastname" validate:"required"`
	Fullname  string          `json:"fullname" validate:"required"`
	Contact   contact.Contact `json:"contact"`
	Address   address.Address `json:"address"`
}

func (u *UserInfo) Validate() error {
	return validate.Struct(u)
}
