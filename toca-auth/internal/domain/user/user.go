package user

import (
	"github.com/go-playground/validator/v10"
)

var validate = validator.New()

type User struct {
	ID        string `bson:"_id,omitempty"`
	FirstName string `bson:"firstname" validate:"required"`
	LastName  string `bson:"lastname" validate:"required"`
	FullName  string `bson:"fullname"`
	Email     string `bson:"email" validate:"required,email"`
	Role      string `bson:"role"` // Functional role (e.g. broker, staff). NOT a PartyRole (buyer/seller)
	IsActive  bool   `bson:"is_active"`
	Phone     string `bson:"phone"`
	Bio       string `bson:"bio"`
	AvatarURL string `bson:"avatar_url"`
}

func (u *User) Validate() error {
	return validate.Struct(u)
}
