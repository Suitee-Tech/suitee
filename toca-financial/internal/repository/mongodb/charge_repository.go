package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type chargeRepository struct {
	collection *mongo.Collection
}

func NewChargeRepository(db *mongo.Database) charge.RepositoryInterface {
	return &chargeRepository{
		collection: db.Collection("charges"),
	}
}

func (r *chargeRepository) Create(ctx context.Context, c *charge.Charge) error {
	_, err := r.collection.InsertOne(ctx, c)
	if err != nil {
		return fmt.Errorf("failed to create charge: %w", err)
	}
	return nil
}

func (r *chargeRepository) GetByID(ctx context.Context, id string) (*charge.Charge, error) {
	var c charge.Charge
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&c)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get charge: %w", err)
	}
	return &c, nil
}

func (r *chargeRepository) Update(ctx context.Context, c *charge.Charge) error {
	c.UpdatedAt = time.Now()
	filter := bson.M{"_id": c.ID, "tenant_id": c.TenantID}
	update := bson.M{"$set": c}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update charge: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("charge not found")
	}
	return nil
}

func (r *chargeRepository) List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	filter := bson.M{"tenant_id": tenantID}
	if contractID != "" {
		filter["contract_id"] = contractID
	}
	if status != "" {
		filter["status"] = status
	}
	if referenceMonth != "" {
		filter["reference_month"] = referenceMonth
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count charges: %w", err)
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list charges: %w", err)
	}
	defer cursor.Close(ctx)

	var charges []*charge.Charge
	if err := cursor.All(ctx, &charges); err != nil {
		return nil, 0, fmt.Errorf("failed to decode charges: %w", err)
	}
	return charges, total, nil
}

func (r *chargeRepository) ListOverdue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	now := time.Now()
	filter := bson.M{
		"tenant_id": tenantID,
		"$or": []bson.M{
			{"status": string(charge.StatusOverdue)},
			{
				"status":   string(charge.StatusPending),
				"due_date": bson.M{"$lt": now},
			},
		},
	}

	opts := options.Find().SetSort(bson.M{"due_date": 1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, fmt.Errorf("failed to list overdue charges: %w", err)
	}
	defer cursor.Close(ctx)

	var charges []*charge.Charge
	if err := cursor.All(ctx, &charges); err != nil {
		return nil, fmt.Errorf("failed to decode overdue charges: %w", err)
	}
	return charges, nil
}
