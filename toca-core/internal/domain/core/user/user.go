package user

import (
	"github.com/go-playground/validator/v10"
	signatory "github.com/oginoino/toca-core/internal/domain/core/user/signatory"
	userInfo "github.com/oginoino/toca-core/internal/domain/core/user/user_info"
	userprofile "github.com/oginoino/toca-core/internal/domain/core/user/user_profile"
	usertype "github.com/oginoino/toca-core/internal/domain/core/user/user_type"
)

var validate = validator.New()

type User struct {
	ID          string                  `json:"id" validate:"required"`
	UserInfo    userInfo.UserInfo       `json:"user_info"`
	UserType    usertype.UserType       `json:"user_type" validate:"required,oneof=individual company"`
	UserProfile userprofile.UserProfile `json:"user_profile" validate:"required,oneof=company_team broker staff seller buyer guarantor tenant owner signatory other external_partner"`
	Signatories []signatory.Signatory   `json:"signatories" validate:"dive"`
}

func (u *User) Validate() error {
	return validate.Struct(u)
}
