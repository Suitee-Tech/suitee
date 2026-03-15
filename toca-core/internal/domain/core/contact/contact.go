package contact

import (
	"github.com/go-playground/validator/v10"
	email "github.com/oginoino/toca-core/internal/domain/core/contact/email"
	phone "github.com/oginoino/toca-core/internal/domain/core/contact/phone"
)

var validate = validator.New()

type Contact struct {
	Email email.Email `json:"email"`
	Phone phone.Phone `json:"phone"`
}

func (c *Contact) Validate() error {
	return validate.Struct(c)
}
