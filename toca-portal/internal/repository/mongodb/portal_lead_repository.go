package mongodb

import (
	"context"
	"time"

	"github.com/oginoino/toca/toca-portal/internal/domain/lead"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type PortalLeadRepository struct {
	db         *mongo.Database
	collection *mongo.Collection
}

func NewPortalLeadRepository(db *mongo.Database) *PortalLeadRepository {
	return &PortalLeadRepository{
		db:         db,
		collection: db.Collection("portal_leads"),
	}
}

func (r *PortalLeadRepository) Create(ctx context.Context, pl *lead.PortalLead) error {
	_, err := r.collection.InsertOne(ctx, pl)
	return err
}

func (r *PortalLeadRepository) Update(ctx context.Context, pl *lead.PortalLead) error {
	filter := bson.M{"_id": pl.ID}
	update := bson.M{"$set": pl}
	_, err := r.collection.UpdateOne(ctx, filter, update)
	return err
}

// FindDuplicate checks if a lead with the same email + tenant exists within last 24h
func (r *PortalLeadRepository) FindDuplicate(ctx context.Context, tenantID, email string) (*lead.PortalLead, error) {
	since := time.Now().Add(-24 * time.Hour)
	filter := bson.M{
		"tenant_id":   tenantID,
		"email":       email,
		"received_at": bson.M{"$gte": since},
	}

	var pl lead.PortalLead
	err := r.collection.FindOne(ctx, filter).Decode(&pl)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, nil
		}
		return nil, err
	}
	return &pl, nil
}

func (r *PortalLeadRepository) ListByTenant(ctx context.Context, tenantID string, limit, offset int64) ([]*lead.PortalLead, int64, error) {
	filter := bson.M{"tenant_id": tenantID}
	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"received_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var leads []*lead.PortalLead
	if err = cursor.All(ctx, &leads); err != nil {
		return nil, 0, err
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	return leads, total, nil
}

func (r *PortalLeadRepository) ListByIntegration(ctx context.Context, integrationID string, limit, offset int64) ([]*lead.PortalLead, int64, error) {
	filter := bson.M{"integration_id": integrationID}
	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"received_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var leads []*lead.PortalLead
	if err = cursor.All(ctx, &leads); err != nil {
		return nil, 0, err
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	return leads, total, nil
}

// GetStats returns portal lead statistics for a tenant
func (r *PortalLeadRepository) GetStats(ctx context.Context, tenantID string) (map[string]int64, error) {
	pipeline := mongo.Pipeline{
		{{Key: "$match", Value: bson.M{"tenant_id": tenantID}}},
		{{Key: "$group", Value: bson.M{
			"_id":   "$portal",
			"count": bson.M{"$sum": 1},
		}}},
	}

	cursor, err := r.collection.Aggregate(ctx, pipeline)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var results []struct {
		Portal string `bson:"_id"`
		Count  int64  `bson:"count"`
	}
	if err := cursor.All(ctx, &results); err != nil {
		return nil, err
	}

	stats := make(map[string]int64)
	for _, r := range results {
		stats[r.Portal] = r.Count
	}
	return stats, nil
}
