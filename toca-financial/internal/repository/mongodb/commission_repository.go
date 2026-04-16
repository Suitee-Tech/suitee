package mongodb

import (
	"context"
	"errors"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type CommissionRepository struct {
	collection *mongo.Collection
}

func NewCommissionRepository(db *mongo.Database) *CommissionRepository {
	return &CommissionRepository{
		collection: db.Collection("commissions"),
	}
}

func (r *CommissionRepository) Create(ctx context.Context, c *commission.Commission) error {
	_, err := r.collection.InsertOne(ctx, c)
	return err
}

func (r *CommissionRepository) GetByID(ctx context.Context, tenantID, id string) (*commission.Commission, error) {
	var c commission.Commission
	err := r.collection.FindOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}).Decode(&c)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("commission not found")
		}
		return nil, err
	}
	return &c, nil
}

func (r *CommissionRepository) List(ctx context.Context, tenantID string, limit, offset int64) ([]*commission.Commission, int64, error) {
	filter := bson.M{"tenant_id": tenantID}
	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var commissions []*commission.Commission
	if err = cursor.All(ctx, &commissions); err != nil {
		return nil, 0, err
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	return commissions, total, nil
}

func (r *CommissionRepository) UpdateStatus(ctx context.Context, tenantID, id string, status commission.Status) error {
	update := bson.M{
		"$set": bson.M{
			"status":     status,
			"updated_at": time.Now(),
		},
	}

	if status == commission.StatusPaid {
		now := time.Now()
		update["$set"].(bson.M)["paid_at"] = now
	}

	result, err := r.collection.UpdateOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}, update)
	if err != nil {
		return err
	}

	if result.MatchedCount == 0 {
		return errors.New("commission not found")
	}

	return nil
}

func (r *CommissionRepository) UpdateStatusByDealID(ctx context.Context, tenantID, dealID string, status commission.Status) error {
	update := bson.M{
		"$set": bson.M{
			"status":     status,
			"updated_at": time.Now(),
		},
	}

	if status == commission.StatusPaid {
		now := time.Now()
		update["$set"].(bson.M)["paid_at"] = now
	}

	_, err := r.collection.UpdateMany(ctx, bson.M{"tenant_id": tenantID, "deal_id": dealID}, update)
	return err
}
