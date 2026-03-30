package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type transferRepository struct {
	collection *mongo.Collection
}

func NewTransferRepository(db *mongo.Database) transfer.RepositoryInterface {
	return &transferRepository{
		collection: db.Collection("owner_transfers"),
	}
}

func (r *transferRepository) Create(ctx context.Context, t *transfer.OwnerTransfer) error {
	_, err := r.collection.InsertOne(ctx, t)
	if err != nil {
		return fmt.Errorf("failed to create transfer: %w", err)
	}
	return nil
}

func (r *transferRepository) GetByID(ctx context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
	var t transfer.OwnerTransfer
	err := r.collection.FindOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}).Decode(&t)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get transfer: %w", err)
	}
	return &t, nil
}

func (r *transferRepository) Update(ctx context.Context, t *transfer.OwnerTransfer) error {
	t.UpdatedAt = time.Now()
	filter := bson.M{"_id": t.ID, "tenant_id": t.TenantID}
	update := bson.M{"$set": t}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update transfer: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("transfer not found")
	}
	return nil
}

func (r *transferRepository) List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error) {
	filter := bson.M{"tenant_id": tenantID}
	if contractID != "" {
		filter["contract_id"] = contractID
	}
	if ownerID != "" {
		filter["owner_id"] = ownerID
	}
	if status != "" {
		filter["status"] = status
	}
	if referenceMonth != "" {
		filter["reference_month"] = referenceMonth
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count transfers: %w", err)
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list transfers: %w", err)
	}
	defer cursor.Close(ctx)

	var transfers []*transfer.OwnerTransfer
	if err := cursor.All(ctx, &transfers); err != nil {
		return nil, 0, fmt.Errorf("failed to decode transfers: %w", err)
	}
	return transfers, total, nil
}

func (r *transferRepository) UpdateStatus(ctx context.Context, tenantID, id string, status transfer.Status) error {
	update := bson.M{
		"$set": bson.M{
			"status":     status,
			"updated_at": time.Now(),
		},
	}

	if status == transfer.StatusProcessed {
		now := time.Now()
		update["$set"].(bson.M)["processed_at"] = now
	}

	result, err := r.collection.UpdateOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}, update)
	if err != nil {
		return fmt.Errorf("failed to update transfer status: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("transfer not found")
	}
	return nil
}
