package mongodb

import (
	"context"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type RouletteHistoryRepository struct {
	collection *mongo.Collection
}

func NewRouletteHistoryRepository(db *mongo.Database) *RouletteHistoryRepository {
	return &RouletteHistoryRepository{
		collection: db.Collection("roulette_history"),
	}
}

func (r *RouletteHistoryRepository) Create(ctx context.Context, h *lead.RouletteHistory) error {
	if h.CreatedAt.IsZero() {
		h.CreatedAt = time.Now()
	}
	_, err := r.collection.InsertOne(ctx, h)
	return err
}

func (r *RouletteHistoryRepository) List(ctx context.Context, tenantID string, limit, offset int64) ([]*lead.RouletteHistory, int64, error) {
	if limit <= 0 {
		limit = 50
	}
	filter := bson.M{"tenant_id": tenantID}
	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list roulette history: %w", err)
	}
	defer cursor.Close(ctx)

	out := make([]*lead.RouletteHistory, 0)
	if err := cursor.All(ctx, &out); err != nil {
		return nil, 0, fmt.Errorf("failed to decode roulette history: %w", err)
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		total = int64(len(out))
	}
	return out, total, nil
}

