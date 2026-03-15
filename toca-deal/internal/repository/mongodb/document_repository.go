package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-deal/internal/domain/document"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type documentRepository struct {
	collection *mongo.Collection
}

func NewDocumentRepository(db *mongo.Database) document.RepositoryInterface {
	return &documentRepository{
		collection: db.Collection("documents"),
	}
}

func (r *documentRepository) Create(ctx context.Context, d *document.Document) error {
	d.CreatedAt = time.Now()
	d.UpdatedAt = time.Now()

	if d.ID == "" {
		return errors.New("document ID is required")
	}

	_, err := r.collection.InsertOne(ctx, d)
	if err != nil {
		return fmt.Errorf("failed to create document: %w", err)
	}
	return nil
}

func (r *documentRepository) GetByID(ctx context.Context, id string) (*document.Document, error) {
	var d document.Document
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&d)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get document: %w", err)
	}
	return &d, nil
}

func (r *documentRepository) Update(ctx context.Context, d *document.Document) error {
	d.UpdatedAt = time.Now()
	filter := bson.M{"_id": d.ID, "tenant_id": d.TenantID}
	update := bson.M{"$set": d}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update document: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("document not found")
	}
	return nil
}

func (r *documentRepository) Delete(ctx context.Context, id, tenantID string) error {
	filter := bson.M{"_id": id, "tenant_id": tenantID}
	result, err := r.collection.DeleteOne(ctx, filter)
	if err != nil {
		return fmt.Errorf("failed to delete document: %w", err)
	}
	if result.DeletedCount == 0 {
		return fmt.Errorf("document not found")
	}
	return nil
}

func (r *documentRepository) ListByContract(ctx context.Context, contractID, tenantID string) ([]*document.Document, error) {
	filter := bson.M{"contract_id": contractID, "tenant_id": tenantID}
	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("failed to list documents by contract: %w", err)
	}
	defer cursor.Close(ctx)

	var docs []*document.Document
	if err := cursor.All(ctx, &docs); err != nil {
		return nil, fmt.Errorf("failed to decode documents: %w", err)
	}
	return docs, nil
}

func (r *documentRepository) List(ctx context.Context, tenantID string, limit, offset int64) ([]*document.Document, int64, error) {
	filter := bson.M{"tenant_id": tenantID}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count documents: %w", err)
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list documents: %w", err)
	}
	defer cursor.Close(ctx)

	var docs []*document.Document
	if err := cursor.All(ctx, &docs); err != nil {
		return nil, 0, fmt.Errorf("failed to decode documents: %w", err)
	}
	return docs, total, nil
}
