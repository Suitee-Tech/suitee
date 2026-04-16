package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type rentalChargeConfigRepository struct {
	collection *mongo.Collection
}

func NewRentalChargeConfigRepository(db *mongo.Database) rental_charge_config.Repository {
	return &rentalChargeConfigRepository{
		collection: db.Collection("rental_charge_configs"),
	}
}

func (r *rentalChargeConfigRepository) Create(ctx context.Context, config *rental_charge_config.RentalChargeConfig) error {
	model := toRentalChargeConfigModel(config)
	_, err := r.collection.InsertOne(ctx, model)
	if err != nil {
		return fmt.Errorf("failed to create rental charge config: %w", err)
	}
	return nil
}

func (r *rentalChargeConfigRepository) GetByID(ctx context.Context, tenantID, id string) (*rental_charge_config.RentalChargeConfig, error) {
	var m RentalChargeConfigModel
	err := r.collection.FindOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}).Decode(&m)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get rental charge config: %w", err)
	}
	return fromRentalChargeConfigModel(&m), nil
}

func (r *rentalChargeConfigRepository) GetByContractID(ctx context.Context, tenantID, contractID string) (*rental_charge_config.RentalChargeConfig, error) {
	var m RentalChargeConfigModel
	err := r.collection.FindOne(ctx, bson.M{"tenant_id": tenantID, "contract_id": contractID}).Decode(&m)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get rental charge config by contract: %w", err)
	}
	return fromRentalChargeConfigModel(&m), nil
}

func (r *rentalChargeConfigRepository) Update(ctx context.Context, config *rental_charge_config.RentalChargeConfig) error {
	config.UpdatedAt = time.Now()
	model := toRentalChargeConfigModel(config)
	filter := bson.M{"_id": config.ID, "tenant_id": config.TenantID}
	update := bson.M{"$set": model}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update rental charge config: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("rental charge config not found")
	}
	return nil
}

func (r *rentalChargeConfigRepository) Delete(ctx context.Context, tenantID, id string) error {
	_, err := r.collection.DeleteOne(ctx, bson.M{"_id": id, "tenant_id": tenantID})
	if err != nil {
		return fmt.Errorf("failed to delete rental charge config: %w", err)
	}
	return nil
}

