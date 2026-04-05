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
	Min float64 `bson:"min" validate:"min=0"`
	Max float64 `bson:"max" validate:"min=0,gtecsfield=Min"`
}

type PropertyFeatures struct {
	Bedrooms  *int `bson:"bedrooms,omitempty" validate:"omitempty,min=0"`
	Bathrooms *int `bson:"bathrooms,omitempty" validate:"omitempty,min=0"`
	Parking   *int `bson:"parking,omitempty" validate:"omitempty,min=0"`
	AreaMin   *float64 `bson:"area_min,omitempty" validate:"omitempty,min=0"`
	AreaMax   *float64 `bson:"area_max,omitempty" validate:"omitempty,min=0,gtecsfield=AreaMin"`
}

type LeadProperty struct {
	Type              PropertyType      `bson:"type,omitempty" validate:"omitempty"`
	PreferredLocation string            `bson:"preferred_location,omitempty" validate:"omitempty"`
	PriceRange        PriceRange        `bson:"price_range,omitempty"`
	Features          PropertyFeatures  `bson:"features,omitempty"`
	Notes             string            `bson:"notes,omitempty"`
}
