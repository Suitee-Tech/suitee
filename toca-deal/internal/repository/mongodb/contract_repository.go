package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type contractRepository struct {
	db         *mongo.Database
	collection *mongo.Collection
}

func NewContractRepository(db *mongo.Database) contract.Repository {
	return &contractRepository{
		db:         db,
		collection: db.Collection("contracts"),
	}
}

func (r *contractRepository) Create(ctx context.Context, c *contract.Contract) error {
	if c.ID == "" {
		c.ID = bson.NewObjectID().Hex()
	}

	if c.DisplayID == "" {
		seqName := "contract"
		if c.TenantID != "" {
			seqName = c.TenantID + "_contract"
		}
		seq, err := database.NextSequence(ctx, r.db, seqName)
		if err == nil {
			c.DisplayID = fmt.Sprintf("CT-%04d", seq)
		}
	}

	c.CreatedAt = time.Now()
	c.UpdatedAt = time.Now()

	_, err := r.collection.InsertOne(ctx, c)
	if err != nil {
		return fmt.Errorf("failed to create contract: %w", err)
	}
	return nil
}

func (r *contractRepository) GetByID(ctx context.Context, tenantID, id string) (*contract.Contract, error) {
	var c contract.Contract
	err := r.collection.FindOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}).Decode(&c)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get contract: %w", err)
	}
	return &c, nil
}

func (r *contractRepository) GetByDealID(ctx context.Context, tenantID, dealID string) ([]*contract.Contract, error) {
	filter := bson.M{"deal_id": dealID, "tenant_id": tenantID}

	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("failed to list contracts: %w", err)
	}
	defer cursor.Close(ctx)

	var contracts []*contract.Contract
	if err := cursor.All(ctx, &contracts); err != nil {
		return nil, fmt.Errorf("failed to decode contracts: %w", err)
	}
	return contracts, nil
}

func (r *contractRepository) Update(ctx context.Context, c *contract.Contract) error {
	c.UpdatedAt = time.Now()
	filter := bson.M{"_id": c.ID, "tenant_id": c.TenantID}

	update := bson.M{
		"$set": c,
	}

	_, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update contract: %w", err)
	}
	return nil
}

func (r *contractRepository) Delete(ctx context.Context, id, tenantID string) error {
	filter := bson.M{"_id": id, "tenant_id": tenantID}
	result, err := r.collection.DeleteOne(ctx, filter)
	if err != nil {
		return fmt.Errorf("failed to delete contract: %w", err)
	}
	if result.DeletedCount == 0 {
		return fmt.Errorf("contract not found")
	}
	return nil
}

func (r *contractRepository) List(ctx context.Context, tenantID string, status *contract.Status) ([]*contract.Contract, error) {
	filter := bson.M{"tenant_id": tenantID}
	if status != nil {
		filter["status"] = *status
	}

	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("failed to list contracts: %w", err)
	}
	defer cursor.Close(ctx)

	var contracts []*contract.Contract
	if err := cursor.All(ctx, &contracts); err != nil {
		return nil, fmt.Errorf("failed to decode contracts: %w", err)
	}
	return contracts, nil
}
