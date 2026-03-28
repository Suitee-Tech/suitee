package user

import (
	"github.com/go-playground/validator/v10"
)

var validate = validator.New()

type User struct {
	ID        string `json:"id" bson:"_id,omitempty"`
	FirstName string `json:"firstname" bson:"firstname" validate:"required"`
	LastName  string `json:"lastname" bson:"lastname" validate:"required"`
	FullName  string `json:"fullname" bson:"fullname"`
	Email     string `json:"email" bson:"email" validate:"required,email"`
	Role      string `json:"role" bson:"role"` // e.g. broker, staff, seller, buyer
	IsActive  bool   `json:"is_active" bson:"is_active"`
	Phone     string `json:"phone" bson:"phone"`
	Bio       string `json:"bio" bson:"bio"`
	AvatarURL string `json:"avatar_url" bson:"avatar_url"`
}

func (u *User) Validate() error {
	return validate.Struct(u)
}
