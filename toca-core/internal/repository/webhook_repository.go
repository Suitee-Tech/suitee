package repository

import (
	"context"
	"errors"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type webhookRepository struct {
	collection *mongo.Collection
}

func NewWebhookRepository(db *mongo.Database) settings.WebhookRepository {
	return &webhookRepository{
		collection: db.Collection("webhooks"),
	}
}

func (r *webhookRepository) Create(ctx context.Context, w *settings.WebhookEndpoint) error {
	w.ID = bson.NewObjectID().Hex()
	_, err := r.collection.InsertOne(ctx, w)
	return err
}

func (r *webhookRepository) GetByID(ctx context.Context, id string) (*settings.WebhookEndpoint, error) {
	var w settings.WebhookEndpoint
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&w)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, err
	}
	return &w, nil
}

func (r *webhookRepository) ListByTenantID(ctx context.Context, tenantID string) ([]settings.WebhookEndpoint, error) {
	var webhooks []settings.WebhookEndpoint
	cursor, err := r.collection.Find(ctx, bson.M{"tenant_id": tenantID})
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	if err := cursor.All(ctx, &webhooks); err != nil {
		return nil, err
	}
	return webhooks, nil
}

func (r *webhookRepository) Update(ctx context.Context, w *settings.WebhookEndpoint) error {
	_, err := r.collection.UpdateOne(
		ctx,
		bson.M{"_id": w.ID},
		bson.M{"$set": w},
	)
	return err
}

func (r *webhookRepository) Delete(ctx context.Context, id string) error {
	_, err := r.collection.DeleteOne(ctx, bson.M{"_id": id})
	return err
}
