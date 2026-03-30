package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type collectionRepository struct {
	coll *mongo.Collection
}

func NewCollectionRepository(db *mongo.Database) collection.RepositoryInterface {
	return &collectionRepository{
		coll: db.Collection("collections"),
	}
}

func (r *collectionRepository) Create(ctx context.Context, c *collection.Collection) error {
	_, err := r.coll.InsertOne(ctx, c)
	if err != nil {
		return fmt.Errorf("failed to create collection: %w", err)
	}
	return nil
}

func (r *collectionRepository) GetByID(ctx context.Context, tenantID, id string) (*collection.Collection, error) {
	var c collection.Collection
	err := r.coll.FindOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}).Decode(&c)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get collection: %w", err)
	}
	return &c, nil
}

func (r *collectionRepository) Update(ctx context.Context, c *collection.Collection) error {
	c.UpdatedAt = time.Now()
	filter := bson.M{"_id": c.ID, "tenant_id": c.TenantID}
	update := bson.M{"$set": c}

	result, err := r.coll.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update collection: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("collection not found")
	}
	return nil
}

func (r *collectionRepository) List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*collection.Collection, int64, error) {
	filter := bson.M{"tenant_id": tenantID}
	if status != "" {
		filter["status"] = status
	}

	total, err := r.coll.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count collections: %w", err)
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})
	cursor, err := r.coll.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list collections: %w", err)
	}
	defer cursor.Close(ctx)

	var collections []*collection.Collection
	if err := cursor.All(ctx, &collections); err != nil {
		return nil, 0, fmt.Errorf("failed to decode collections: %w", err)
	}
	return collections, total, nil
}

func (r *collectionRepository) AddAction(ctx context.Context, tenantID, id string, action collection.Action) error {
	update := bson.M{
		"$push": bson.M{"actions": action},
		"$set":  bson.M{"updated_at": time.Now()},
	}

	result, err := r.coll.UpdateOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}, update)
	if err != nil {
		return fmt.Errorf("failed to add action: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("collection not found")
	}
	return nil
}

func (r *collectionRepository) FindByChargeID(ctx context.Context, tenantID, chargeID string) (*collection.Collection, error) {
	var c collection.Collection
	err := r.coll.FindOne(ctx, bson.M{
		"tenant_id":  tenantID,
		"charge_ids": chargeID,
		"status":     bson.M{"$ne": string(collection.StatusResolved)},
	}).Decode(&c)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to find collection by charge: %w", err)
	}
	return &c, nil
}

func (r *collectionRepository) FindByContract(ctx context.Context, contractID, tenantID string) ([]*collection.Collection, error) {
	filter := bson.M{
		"contract_id": contractID,
		"tenant_id":   tenantID,
	}
	cursor, err := r.coll.Find(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("failed to find collections by contract: %w", err)
	}
	defer cursor.Close(ctx)
	var collections []*collection.Collection
	if err := cursor.All(ctx, &collections); err != nil {
		return nil, fmt.Errorf("failed to decode collections: %w", err)
	}
	return collections, nil
}

func (r *collectionRepository) FindActiveByDebtor(ctx context.Context, debtorID, tenantID string) (*collection.Collection, error) {
	var c collection.Collection
	err := r.coll.FindOne(ctx, bson.M{
		"debtor_id": debtorID,
		"tenant_id": tenantID,
		"status":    bson.M{"$in": []string{string(collection.StatusActive), string(collection.StatusNegotiated)}},
	}).Decode(&c)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to find active collection by debtor: %w", err)
	}
	return &c, nil
}

func (r *collectionRepository) GetStats(ctx context.Context, tenantID string) (*collection.CollectionStats, error) {
	pipeline := bson.A{
		bson.M{"$match": bson.M{"tenant_id": tenantID}},
		bson.M{"$group": bson.M{
			"_id":   "$status",
			"count": bson.M{"$sum": 1},
			"total": bson.M{"$sum": "$total_debt"},
		}},
	}
	cursor, err := r.coll.Aggregate(ctx, pipeline)
	if err != nil {
		return nil, fmt.Errorf("failed to get collection stats: %w", err)
	}
	defer cursor.Close(ctx)

	type statusResult struct {
		Status string  `bson:"_id"`
		Count  int     `bson:"count"`
		Total  float64 `bson:"total"`
	}

	stats := &collection.CollectionStats{}
	var results []statusResult
	if err := cursor.All(ctx, &results); err != nil {
		return nil, fmt.Errorf("failed to decode stats: %w", err)
	}

	for _, r := range results {
		switch collection.Status(r.Status) {
		case collection.StatusActive:
			stats.Active = r.Count
			stats.TotalDebt += r.Total
		case collection.StatusNegotiated:
			stats.Negotiated = r.Count
		case collection.StatusGuaranteeActivated:
			stats.GuaranteeActivated = r.Count
		case collection.StatusJudicial:
			stats.Judicial = r.Count
		case collection.StatusResolved:
			stats.Resolved = r.Count
			stats.RecoveredAmount += r.Total
		}
	}
	return stats, nil
}
