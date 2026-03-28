package repository

import (
	"context"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type apiKeyRepository struct {
	collection *mongo.Collection
}

func NewAPIKeyRepository(db *mongo.Database) settings.APIKeyRepository {
	return &apiKeyRepository{
		collection: db.Collection("api_keys"),
	}
}

func (r *apiKeyRepository) Create(ctx context.Context, key *settings.APIKey) error {
	key.ID = bson.NewObjectID().Hex()
	_, err := r.collection.InsertOne(ctx, key)
	return err
}

func (r *apiKeyRepository) ListByTenantID(ctx context.Context, tenantID string) ([]settings.APIKey, error) {
	var keys []settings.APIKey
	cursor, err := r.collection.Find(ctx, bson.M{"tenant_id": tenantID})
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	if err := cursor.All(ctx, &keys); err != nil {
		return nil, err
	}
	return keys, nil
}

func (r *apiKeyRepository) Revoke(ctx context.Context, id string) error {
	_, err := r.collection.UpdateOne(
		ctx,
		bson.M{"_id": id},
		bson.M{"$set": bson.M{"is_active": false}},
	)
	return err
}
