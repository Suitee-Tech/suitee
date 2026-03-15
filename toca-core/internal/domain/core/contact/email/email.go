package email

import "github.com/go-playground/validator/v10"

var validate = validator.New()

type Email struct {
	Address    string `json:"address" validate:"required,email"`
	IsVerified bool   `json:"is_verified"`

	// TODO: Implement email verification

	// TODO: Implement email validation
}

func (e *Email) Validate() error {
	return validate.Struct(e)
}
