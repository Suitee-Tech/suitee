package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-ops/internal/domain/inspection"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type inspectionRepository struct {
	collection *mongo.Collection
}

func NewInspectionRepository(db *mongo.Database) inspection.Repository {
	return &inspectionRepository{
		collection: db.Collection("inspections"),
	}
}

func (r *inspectionRepository) Create(ctx context.Context, insp *inspection.Inspection) error {
	insp.CreatedAt = time.Now()
	insp.UpdatedAt = time.Now()

	if insp.ID == "" {
		return errors.New("inspection ID is required")
	}

	_, err := r.collection.InsertOne(ctx, insp)
	if err != nil {
		return fmt.Errorf("failed to create inspection: %w", err)
	}
	return nil
}

func (r *inspectionRepository) GetByID(ctx context.Context, id string) (*inspection.Inspection, error) {
	var insp inspection.Inspection
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&insp)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get inspection: %w", err)
	}
	return &insp, nil
}

func (r *inspectionRepository) Update(ctx context.Context, insp *inspection.Inspection) error {
	insp.UpdatedAt = time.Now()
	filter := bson.M{"_id": insp.ID, "tenant_id": insp.TenantID}
	update := bson.M{"$set": insp}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update inspection: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("inspection not found")
	}
	return nil
}

func (r *inspectionRepository) Delete(ctx context.Context, id string) error {
	result, err := r.collection.DeleteOne(ctx, bson.M{"_id": id})
	if err != nil {
		return fmt.Errorf("failed to delete inspection: %w", err)
	}
	if result.DeletedCount == 0 {
		return fmt.Errorf("inspection not found")
	}
	return nil
}

func (r *inspectionRepository) List(ctx context.Context, tenantID string, propertyID string, status string, limit, offset int64) ([]*inspection.Inspection, int64, error) {
	filter := bson.M{"tenant_id": tenantID}
	if propertyID != "" {
		filter["property_id"] = propertyID
	}
	if status != "" {
		filter["status"] = status
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count inspections: %w", err)
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list inspections: %w", err)
	}
	defer cursor.Close(ctx)

	var inspections []*inspection.Inspection
	if err := cursor.All(ctx, &inspections); err != nil {
		return nil, 0, fmt.Errorf("failed to decode inspections: %w", err)
	}
	return inspections, total, nil
}
