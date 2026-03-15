package lead

type PropertyType string

const (
	PropertyTypeApartment PropertyType = "APARTMENT"
	PropertyTypeHouse     PropertyType = "HOUSE"
	PropertyTypeLand      PropertyType = "LAND"
	PropertyTypeCommercial PropertyType = "COMMERCIAL"
	PropertyTypeOther     PropertyType = "OTHER"
)

type PriceRange struct {
	Min float64 `json:"min" bson:"min" validate:"min=0"`
	Max float64 `json:"max" bson:"max" validate:"min=0,gtecsfield=Min"`
}

type PropertyFeatures struct {
	Bedrooms  *int `json:"bedrooms,omitempty" bson:"bedrooms,omitempty" validate:"omitempty,min=0"`
	Bathrooms *int `json:"bathrooms,omitempty" bson:"bathrooms,omitempty" validate:"omitempty,min=0"`
	Parking   *int `json:"parking,omitempty" bson:"parking,omitempty" validate:"omitempty,min=0"`
	AreaMin   *float64 `json:"area_min,omitempty" bson:"area_min,omitempty" validate:"omitempty,min=0"`
	AreaMax   *float64 `json:"area_max,omitempty" bson:"area_max,omitempty" validate:"omitempty,min=0,gtecsfield=AreaMin"`
}

type LeadProperty struct {
	Type              PropertyType      `json:"type,omitempty" bson:"type,omitempty" validate:"omitempty"`
	PreferredLocation string            `json:"preferred_location,omitempty" bson:"preferred_location,omitempty" validate:"omitempty"`
	PriceRange        PriceRange        `json:"price_range,omitempty" bson:"price_range,omitempty"`
	Features          PropertyFeatures  `json:"features,omitempty" bson:"features,omitempty"`
	Notes             string            `json:"notes,omitempty" bson:"notes,omitempty"`
}
