package mongodb

import (
	"context"
	"errors"
	"sort"
	"strings"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/portal"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type PropertyRepository struct {
	collection *mongo.Collection
}

func NewPropertyRepository(db *mongo.Database) *PropertyRepository {
	return &PropertyRepository{
		collection: db.Collection("properties"),
	}
}

type propertyDoc struct {
	ID      string `bson:"_id"`
	Title   string `bson:"title"`
	Status  string `bson:"status"`
	Tenant  string `bson:"tenant_id"`
	Listing string `bson:"listing_type"`
	Address struct {
		Street           string `bson:"street"`
		Number           string `bson:"number"`
		Complement       string `bson:"complement"`
		Neighborhood     string `bson:"neighborhood"`
		City             string `bson:"city"`
		State            string `bson:"state"`
		StateCode        string `bson:"state_code"`
		FormattedAddress string `bson:"formatted_address"`
	} `bson:"address"`
	Pricing struct {
		SalePrice *struct {
			CurrentAmount float64 `bson:"current_amount"`
		} `bson:"sale_price"`
		RentPrice *struct {
			CurrentAmount float64 `bson:"current_amount"`
		} `bson:"rent_price"`
	} `bson:"pricing"`
	Areas struct {
		TotalAreaM2 float64 `bson:"total_area_m2"`
	} `bson:"areas"`
	Features struct {
		Bedrooms      *int `bson:"bedrooms"`
		Bathrooms     *int `bson:"bathrooms"`
		ParkingSpaces *int `bson:"parking_spaces"`
	} `bson:"features"`
	Media struct {
		Images []struct {
			URL   string `bson:"url"`
			Order int    `bson:"order"`
		} `bson:"images,omitempty"`
	} `bson:"media,omitempty"`
}

func (r *PropertyRepository) GetSummaryByID(ctx context.Context, tenantID, id string, dealType deal.Type) (*portal.PropertySummary, error) {
	var p propertyDoc
	err := r.collection.FindOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}).Decode(&p)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("property not found")
		}
		return nil, err
	}

	return toSummary(&p, dealType), nil
}

type LeadInterest struct {
	PreferredLocation string
	MinPrice         *float64
	MaxPrice         *float64
	MinBedrooms      *int
	MinBathrooms     *int
	MinParking       *int
	MinArea          *float64
	MaxArea          *float64
}

type SearchParams struct {
	Query       string
	ListingType string
	MinPrice    *float64
	MaxPrice    *float64
	MinBedrooms *int
	Limit       int64
	Offset      int64
}

func (r *PropertyRepository) ListRecommendations(ctx context.Context, tenantID string, dealType deal.Type, excludePropertyID string, interest *LeadInterest, limit int64) ([]*portal.PropertySummary, error) {
	filter := bson.M{
		"tenant_id": tenantID,
		"status": bson.M{
			"$in": []string{"available", "published", "in_portfolio"},
		},
	}
	if excludePropertyID != "" {
		filter["_id"] = bson.M{"$ne": excludePropertyID}
	}

	listing := "rent"
	if dealType == deal.TypeSale {
		listing = "sale"
	}
	filter["listing_type"] = listing

	if interest != nil {
		if strings.TrimSpace(interest.PreferredLocation) != "" {
			loc := strings.TrimSpace(interest.PreferredLocation)
			filter["$or"] = []bson.M{
				{"address.neighborhood": bson.M{"$regex": loc, "$options": "i"}},
				{"address.city": bson.M{"$regex": loc, "$options": "i"}},
				{"address.formatted_address": bson.M{"$regex": loc, "$options": "i"}},
			}
		}

		if interest.MinBedrooms != nil {
			filter["features.bedrooms"] = bson.M{"$gte": *interest.MinBedrooms}
		}
		if interest.MinBathrooms != nil {
			filter["features.bathrooms"] = bson.M{"$gte": *interest.MinBathrooms}
		}
		if interest.MinParking != nil {
			filter["features.parking_spaces"] = bson.M{"$gte": *interest.MinParking}
		}
		if interest.MinArea != nil {
			filter["areas.total_area_m2"] = bson.M{"$gte": *interest.MinArea}
		}
		if interest.MaxArea != nil {
			curr, ok := filter["areas.total_area_m2"].(bson.M)
			if !ok {
				curr = bson.M{}
			}
			curr["$lte"] = *interest.MaxArea
			filter["areas.total_area_m2"] = curr
		}

		priceField := "pricing.rent_price.current_amount"
		if dealType == deal.TypeSale {
			priceField = "pricing.sale_price.current_amount"
		}
		if interest.MinPrice != nil || interest.MaxPrice != nil {
			m := bson.M{}
			if interest.MinPrice != nil {
				m["$gte"] = *interest.MinPrice
			}
			if interest.MaxPrice != nil {
				m["$lte"] = *interest.MaxPrice
			}
			filter[priceField] = m
		}
	}

	opts := options.Find().SetLimit(limit).SetSort(bson.M{"updated_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var props []*propertyDoc
	if err := cursor.All(ctx, &props); err != nil {
		return nil, err
	}

	summaries := make([]*portal.PropertySummary, 0, len(props))
	for _, p := range props {
		summaries = append(summaries, toSummary(p, dealType))
	}

	sort.SliceStable(summaries, func(i, j int) bool {
		return summaries[i].Price > 0 && summaries[j].Price == 0
	})

	return summaries, nil
}

func (r *PropertyRepository) Search(ctx context.Context, tenantID string, dealType deal.Type, params SearchParams) ([]*portal.PropertySummary, error) {
	filter := bson.M{
		"tenant_id": tenantID,
		"status": bson.M{
			"$in": []string{"available", "published", "in_portfolio"},
		},
	}

	listing := params.ListingType
	if listing == "" {
		if dealType == deal.TypeSale {
			listing = "sale"
		} else {
			listing = "rent"
		}
	}
	filter["listing_type"] = listing

	if strings.TrimSpace(params.Query) != "" {
		q := strings.TrimSpace(params.Query)
		filter["$or"] = []bson.M{
			{"title": bson.M{"$regex": q, "$options": "i"}},
			{"address.neighborhood": bson.M{"$regex": q, "$options": "i"}},
			{"address.city": bson.M{"$regex": q, "$options": "i"}},
			{"address.formatted_address": bson.M{"$regex": q, "$options": "i"}},
		}
	}

	if params.MinBedrooms != nil {
		filter["features.bedrooms"] = bson.M{"$gte": *params.MinBedrooms}
	}

	priceField := "pricing.rent_price.current_amount"
	if dealType == deal.TypeSale {
		priceField = "pricing.sale_price.current_amount"
	}
	if params.MinPrice != nil || params.MaxPrice != nil {
		m := bson.M{}
		if params.MinPrice != nil {
			m["$gte"] = *params.MinPrice
		}
		if params.MaxPrice != nil {
			m["$lte"] = *params.MaxPrice
		}
		filter[priceField] = m
	}

	opts := options.Find().
		SetLimit(params.Limit).
		SetSkip(params.Offset).
		SetSort(bson.M{"updated_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var props []*propertyDoc
	if err := cursor.All(ctx, &props); err != nil {
		return nil, err
	}

	summaries := make([]*portal.PropertySummary, 0, len(props))
	for _, p := range props {
		summaries = append(summaries, toSummary(p, dealType))
	}
	return summaries, nil
}

func toSummary(p *propertyDoc, dealType deal.Type) *portal.PropertySummary {
	img := ""
	if len(p.Media.Images) > 0 {
		sort.SliceStable(p.Media.Images, func(i, j int) bool {
			return p.Media.Images[i].Order < p.Media.Images[j].Order
		})
		img = p.Media.Images[0].URL
	}

	addr := strings.TrimSpace(p.Address.FormattedAddress)
	if addr == "" {
		base := strings.TrimSpace(strings.Join([]string{p.Address.Street, p.Address.Number}, ", "))
		if strings.TrimSpace(p.Address.Complement) != "" {
			base = base + ", " + strings.TrimSpace(p.Address.Complement)
		}
		addr = base
	}

	price := 0.0
	if dealType == deal.TypeSale {
		if p.Pricing.SalePrice != nil {
			price = p.Pricing.SalePrice.CurrentAmount
		}
	} else {
		if p.Pricing.RentPrice != nil {
			price = p.Pricing.RentPrice.CurrentAmount
		}
	}

	bedrooms := 0
	if p.Features.Bedrooms != nil {
		bedrooms = *p.Features.Bedrooms
	}
	bathrooms := 0
	if p.Features.Bathrooms != nil {
		bathrooms = *p.Features.Bathrooms
	}
	parking := 0
	if p.Features.ParkingSpaces != nil {
		parking = *p.Features.ParkingSpaces
	}

	state := strings.TrimSpace(p.Address.StateCode)
	if state == "" {
		state = strings.TrimSpace(p.Address.State)
	}

	listing := p.Listing
	if listing == "" {
		if dealType == deal.TypeSale {
			listing = "sale"
		} else {
			listing = "rent"
		}
	}

	return &portal.PropertySummary{
		ID:            p.ID,
		Title:         p.Title,
		Address:       addr,
		Neighborhood:  p.Address.Neighborhood,
		City:          p.Address.City,
		State:         state,
		ImageURL:      img,
		Price:         price,
		Bedrooms:      bedrooms,
		Bathrooms:     bathrooms,
		ParkingSpaces: parking,
		TotalAreaM2:   p.Areas.TotalAreaM2,
		ListingType:   listing,
	}
}
