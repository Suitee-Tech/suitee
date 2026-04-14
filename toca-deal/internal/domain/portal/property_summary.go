package portal

type PropertySummary struct {
	ID            string  `json:"id" bson:"id"`
	Title         string  `json:"title" bson:"title"`
	Address       string  `json:"address" bson:"address"`
	Neighborhood  string  `json:"neighborhood" bson:"neighborhood"`
	City          string  `json:"city" bson:"city"`
	State         string  `json:"state" bson:"state"`
	ImageURL      string  `json:"image_url,omitempty" bson:"image_url,omitempty"`
	Price         float64 `json:"price" bson:"price"`
	Bedrooms      int     `json:"bedrooms,omitempty" bson:"bedrooms,omitempty"`
	Bathrooms     int     `json:"bathrooms,omitempty" bson:"bathrooms,omitempty"`
	ParkingSpaces int     `json:"parking_spaces,omitempty" bson:"parking_spaces,omitempty"`
	TotalAreaM2   float64 `json:"total_area_m2,omitempty" bson:"total_area_m2,omitempty"`
	ListingType   string  `json:"listing_type,omitempty" bson:"listing_type,omitempty"`
}

