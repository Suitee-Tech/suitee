package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/invoice"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type invoiceRepository struct {
	collection *mongo.Collection
}

func NewInvoiceRepository(db *mongo.Database) invoice.Repository {
	return &invoiceRepository{
		collection: db.Collection("invoices"),
	}
}

func (r *invoiceRepository) Create(ctx context.Context, inv *invoice.Invoice) error {
	inv.CreatedAt = time.Now()
	inv.UpdatedAt = time.Now()

	if inv.ID == "" {
		return errors.New("invoice ID is required")
	}

	_, err := r.collection.InsertOne(ctx, inv)
	if err != nil {
		return fmt.Errorf("failed to create invoice: %w", err)
	}
	return nil
}

func (r *invoiceRepository) GetByID(ctx context.Context, id string) (*invoice.Invoice, error) {
	var inv invoice.Invoice
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&inv)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get invoice: %w", err)
	}
	return &inv, nil
}

func (r *invoiceRepository) GetByReferenceID(ctx context.Context, referenceID string) ([]*invoice.Invoice, error) {
	filter := bson.M{"reference_id": referenceID}

	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("failed to list invoices by reference: %w", err)
	}
	defer cursor.Close(ctx)

	var invoices []*invoice.Invoice
	if err := cursor.All(ctx, &invoices); err != nil {
		return nil, fmt.Errorf("failed to decode invoices: %w", err)
	}
	return invoices, nil
}

func (r *invoiceRepository) Update(ctx context.Context, inv *invoice.Invoice) error {
	inv.UpdatedAt = time.Now()
	filter := bson.M{"_id": inv.ID}

	update := bson.M{
		"$set": inv,
	}

	_, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update invoice: %w", err)
	}
	return nil
}

func (r *invoiceRepository) List(ctx context.Context, tenantID string, status *invoice.Status, referenceID *string) ([]*invoice.Invoice, error) {
	filter := bson.M{"tenant_id": tenantID}
	if status != nil {
		filter["status"] = *status
	}
	if referenceID != nil {
		filter["reference_id"] = *referenceID
	}

	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("failed to list invoices: %w", err)
	}
	defer cursor.Close(ctx)

	var invoices []*invoice.Invoice
	if err := cursor.All(ctx, &invoices); err != nil {
		return nil, fmt.Errorf("failed to decode invoices: %w", err)
	}
	return invoices, nil
}
