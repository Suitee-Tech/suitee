package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-ops/internal/domain/key"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type keyRepository struct {
	collection *mongo.Collection
}

func NewKeyRepository(db *mongo.Database) key.Repository {
	return &keyRepository{
		collection: db.Collection("keys"),
	}
}

func (r *keyRepository) Create(ctx context.Context, k *key.Key) error {
	k.CreatedAt = time.Now()
	k.UpdatedAt = time.Now()

	if k.ID == "" {
		return errors.New("key ID is required")
	}

	_, err := r.collection.InsertOne(ctx, k)
	if err != nil {
		return fmt.Errorf("failed to create key: %w", err)
	}
	return nil
}

func (r *keyRepository) GetByID(ctx context.Context, id string) (*key.Key, error) {
	var k key.Key
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&k)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get key: %w", err)
	}
	return &k, nil
}

func (r *keyRepository) Update(ctx context.Context, k *key.Key) error {
	k.UpdatedAt = time.Now()
	filter := bson.M{"_id": k.ID, "tenant_id": k.TenantID}
	update := bson.M{"$set": k}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update key: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("key not found")
	}
	return nil
}

func (r *keyRepository) Delete(ctx context.Context, id string) error {
	result, err := r.collection.DeleteOne(ctx, bson.M{"_id": id})
	if err != nil {
		return fmt.Errorf("failed to delete key: %w", err)
	}
	if result.DeletedCount == 0 {
		return fmt.Errorf("key not found")
	}
	return nil
}

func (r *keyRepository) List(ctx context.Context, tenantID string, propertyID string, status string, limit, offset int64) ([]*key.Key, int64, error) {
	filter := bson.M{"tenant_id": tenantID}
	if propertyID != "" {
		filter["property_id"] = propertyID
	}
	if status != "" {
		filter["status"] = status
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count keys: %w", err)
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list keys: %w", err)
	}
	defer cursor.Close(ctx)

	var keys []*key.Key
	if err := cursor.All(ctx, &keys); err != nil {
		return nil, 0, fmt.Errorf("failed to decode keys: %w", err)
	}
	return keys, total, nil
}
