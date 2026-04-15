package mongodb

import (
	"context"
	"errors"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type LeadRepository struct {
	collection *mongo.Collection
}

func NewLeadRepository(db *mongo.Database) *LeadRepository {
	return &LeadRepository{
		collection: db.Collection("leads"),
	}
}

type leadDoc struct {
	ID       string `bson:"_id"`
	TenantID string `bson:"tenant_id"`
	Status   string `bson:"status"`
	AccountID string `bson:"account_id"`
	Interest *struct {
		PreferredLocation string `bson:"preferred_location"`
		PriceRange        *struct {
			Min float64 `bson:"min"`
			Max float64 `bson:"max"`
		} `bson:"price_range"`
		Features *struct {
			Bedrooms  *int     `bson:"bedrooms"`
			Bathrooms *int     `bson:"bathrooms"`
			Parking   *int     `bson:"parking"`
			AreaMin   *float64 `bson:"area_min"`
			AreaMax   *float64 `bson:"area_max"`
		} `bson:"features"`
	} `bson:"property_interest"`
}

type ClientLeadResponse struct {
	ID               string `json:"id"`
	Status           string `json:"status"`
	PropertyTitle    string `json:"property_title,omitempty"`
	PreferredLocation string `json:"preferred_location,omitempty"`
}

func (r *LeadRepository) ListByAccountID(ctx context.Context, accountID string) ([]ClientLeadResponse, error) {
	filter := bson.M{"account_id": accountID}
	
	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var docs []leadDoc
	if err := cursor.All(ctx, &docs); err != nil {
		return nil, err
	}

	var results []ClientLeadResponse
	for _, d := range docs {
		loc := ""
		if d.Interest != nil {
			loc = d.Interest.PreferredLocation
		}
		results = append(results, ClientLeadResponse{
			ID:                d.ID,
			Status:            d.Status,
			PropertyTitle:     loc, // using location as title fallback
			PreferredLocation: loc,
		})
	}

	if results == nil {
		results = []ClientLeadResponse{}
	}

	return results, nil
}

func (r *LeadRepository) GetInterest(ctx context.Context, tenantID, id string) (*PropertyRepositoryLeadInterest, error) {
	var l leadDoc
	err := r.collection.FindOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}).Decode(&l)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("lead not found")
		}
		return nil, err
	}
	if l.Interest == nil {
		return nil, nil
	}

	interest := &PropertyRepositoryLeadInterest{
		PreferredLocation: l.Interest.PreferredLocation,
	}
	if l.Interest.PriceRange != nil {
		min := l.Interest.PriceRange.Min
		max := l.Interest.PriceRange.Max
		if min > 0 {
			interest.MinPrice = &min
		}
		if max > 0 {
			interest.MaxPrice = &max
		}
	}
	if l.Interest.Features != nil {
		interest.MinBedrooms = l.Interest.Features.Bedrooms
		interest.MinBathrooms = l.Interest.Features.Bathrooms
		interest.MinParking = l.Interest.Features.Parking
		interest.MinArea = l.Interest.Features.AreaMin
		interest.MaxArea = l.Interest.Features.AreaMax
	}

	return interest, nil
}

type PropertyRepositoryLeadInterest = LeadInterest

