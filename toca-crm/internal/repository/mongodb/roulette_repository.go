package mongodb

import (
	"context"
	"errors"
	"time"

	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type RouletteRepository struct {
	collection *mongo.Collection
}

func NewRouletteRepository(db *mongo.Database) *RouletteRepository {
	return &RouletteRepository{
		collection: db.Collection("roulette_configs"),
	}
}

func (r *RouletteRepository) GetConfig(ctx context.Context, tenantID string) (*lead.RouletteConfig, error) {
	var config lead.RouletteConfig
	err := r.collection.FindOne(ctx, bson.M{"tenant_id": tenantID}).Decode(&config)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			// Return default config if not found
			return &lead.RouletteConfig{
				TenantID:      tenantID,
				Enabled:       false,
				ActiveBrokers: []string{},
				LastIndex:     -1,
				UpdatedAt:     time.Now(),
			}, nil
		}
		return nil, err
	}
	return &config, nil
}

func (r *RouletteRepository) UpdateConfig(ctx context.Context, config *lead.RouletteConfig) error {
	config.UpdatedAt = time.Now()
	filter := bson.M{"tenant_id": config.TenantID}
	update := bson.M{"$set": config}
	opts := options.UpdateOne().SetUpsert(true)

	_, err := r.collection.UpdateOne(ctx, filter, update, opts)
	return err
}

func (r *RouletteRepository) NextBroker(ctx context.Context, tenantID string) (string, error) {
	// Atomic operation to get and update index
	var config lead.RouletteConfig
	err := r.collection.FindOne(ctx, bson.M{"tenant_id": tenantID}).Decode(&config)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return "", nil
		}
		return "", err
	}

	if !config.Enabled || len(config.ActiveBrokers) == 0 {
		return "", nil
	}

	nextIndex := (config.LastIndex + 1) % len(config.ActiveBrokers)
	brokerID := config.ActiveBrokers[nextIndex]

	// Update index in DB
	_, err = r.collection.UpdateOne(ctx,
		bson.M{"tenant_id": tenantID},
		bson.M{"$set": bson.M{"last_index": nextIndex, "updated_at": time.Now()}},
	)
	if err != nil {
		return "", err
	}

	return brokerID, nil
}
