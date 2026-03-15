package accountmember

import (
	"github.com/go-playground/validator/v10"
	accountrole "github.com/oginoino/toca-core/internal/domain/core/account/account_member/account_role"
	user "github.com/oginoino/toca-core/internal/domain/core/user"
)

var validate = validator.New()

type AccountMember struct {
	User        user.User               `json:"user"`
	AccountRole accountrole.AccountRole `json:"account_role"`
}

func (a *AccountMember) Validate() error {
	return validate.Struct(a)
}
