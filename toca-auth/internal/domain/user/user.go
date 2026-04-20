package user

import (
	"github.com/oginoino/toca/pkg/validation"
)

var validate = validation.New()

type Address struct {
	Street     string `bson:"street" json:"street"`
	Number     string `bson:"number" json:"number"`
	Complement string `bson:"complement" json:"complement"`
	District   string `bson:"district" json:"district"`
	City       string `bson:"city" json:"city"`
	State      string `bson:"state" json:"state"`
	ZipCode    string `bson:"zip_code" json:"zip_code"`
}

type Notifications struct {
	Email bool `bson:"email" json:"email"`
	SMS   bool `bson:"sms" json:"sms"`
	Push  bool `bson:"push" json:"push"`
}

type User struct {
	ID            string         `bson:"_id,omitempty"`
	FirstName     string         `bson:"firstname" validate:"required"`
	LastName      string         `bson:"lastname" validate:"required"`
	FullName      string         `bson:"fullname"`
	Email         string         `bson:"email" validate:"required,email"`
	Role          string         `bson:"role"` // Functional role (e.g. broker, staff). NOT a PartyRole (buyer/seller)
	IsActive      bool           `bson:"is_active"`
	Phone         string         `bson:"phone"`
	Bio           string         `bson:"bio"`
	AvatarURL     string         `bson:"avatar_url"`
	Address       Address        `bson:"address,omitempty" json:"address,omitempty"`
	Notifications Notifications  `bson:"notifications,omitempty" json:"notifications,omitempty"`
}

func (u *User) Validate() error {
	return validate.Struct(u)
}
