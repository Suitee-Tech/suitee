package phone

import "github.com/go-playground/validator/v10"

var validate = validator.New()

type Phone struct {
	Number     string `json:"number" validate:"required"`
	IsVerified bool   `json:"is_verified"`

	// TODO: Implement phone verification

	// TODO: Implement phone validation
}

func (p *Phone) Validate() error {
	return validate.Struct(p)
}
