package property

import (
	"github.com/go-playground/validator/v10"
	"github.com/oginoino/toca-core/internal/domain/core/address"
)

var validate = validator.New()

type Property struct {
	ID                string            `json:"id" validate:"required"`
	ExternalID        string            `json:"external_id,omitempty"`
	Title             string            `json:"title" validate:"required"`
	Description       string            `json:"description,omitempty"`
	Status            PropertyStatus    `json:"status" validate:"required,oneof=prospecting in_portfolio published attending negotiating proposal analysis contract rented sold administered rescission available inactive"`
	PublicationStatus PublicationStatus `json:"publication_status" validate:"required,oneof=draft published"`

	PropertyType PropertyType      `json:"property_type" validate:"required,oneof=apartment house land commercial"`
	ListingType  ListingType       `json:"listing_type" validate:"required,oneof=sale rent"`
	Condition    PropertyCondition `json:"condition" validate:"required,oneof=new used under_construction"`

	Address address.Address `json:"address"`

	Pricing Pricing `json:"pricing"`

	Areas Areas `json:"areas"`

	Features Features `json:"features"`

	Amenities []string `json:"amenities,omitempty"`

	Media Media `json:"media,omitempty"`

	Legal Legal `json:"legal,omitempty"`

	Owner   OwnerRef   `json:"owner"`
	Broker  BrokerRef  `json:"broker,omitempty"`
	Company CompanyRef `json:"company,omitempty"`

	Tags []string `json:"tags,omitempty"`

	// TenantID is the identifier for multi-tenancy context (AccountID)
	TenantID string `json:"tenant_id" bson:"tenant_id" validate:"required"`
}

type PropertyFilter struct {
	TenantID      string
	Query         string
	Status        PropertyStatus
	PropertyType  PropertyType
	ListingType   ListingType
	MinPrice      *float64
	MaxPrice      *float64
	MinBedrooms   *int
	MinBathrooms  *int
	MinArea       *float64
	MaxArea       *float64
	Limit         int64
	Offset        int64
}

func (p *Property) Validate() error {
	return validate.Struct(p)
}
