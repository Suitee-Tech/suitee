package signatory

import (
	"github.com/go-playground/validator/v10"
	userInfo "github.com/oginoino/toca-core/internal/domain/core/user/user_info"
	userprofile "github.com/oginoino/toca-core/internal/domain/core/user/user_profile"
	usertype "github.com/oginoino/toca-core/internal/domain/core/user/user_type"
)

var validate = validator.New()

type RepresentationType string

const (
	RepresentationTypeAttorneyInFact        RepresentationType = "attorney_in_fact"
	RepresentationTypeGuardian              RepresentationType = "guardian"
	RepresentationTypeCompanyRepresentative RepresentationType = "company_representative"
	RepresentationTypeLegalRepresentative   RepresentationType = "legal_representative"
	RepresentationTypeOther                 RepresentationType = "other"
)

type Signatory struct {
	ID                 string                  `json:"id" validate:"required"`
	UserInfo           userInfo.UserInfo       `json:"user_info"`
	UserType           usertype.UserType       `json:"user_type" validate:"required,oneof=individual company"`
	UserProfile        userprofile.UserProfile `json:"user_profile" validate:"required,oneof=company_team broker staff seller buyer guarantor tenant owner signatory other external_partner"`
	RepresentationType RepresentationType      `json:"representation_type" validate:"required,oneof=attorney_in_fact guardian company_representative legal_representative other"`
}

func (s *Signatory) Validate() error {
	return validate.Struct(s)
}
