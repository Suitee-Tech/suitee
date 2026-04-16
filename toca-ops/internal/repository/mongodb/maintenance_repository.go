package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-ops/internal/domain/maintenance"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type maintenanceRepository struct {
	collection *mongo.Collection
}

func NewMaintenanceRepository(db *mongo.Database) maintenance.Repository {
	return &maintenanceRepository{
		collection: db.Collection("maintenance_tickets"),
	}
}

func (r *maintenanceRepository) Create(ctx context.Context, ticket *maintenance.MaintenanceTicket) error {
	ticket.CreatedAt = time.Now()
	ticket.UpdatedAt = time.Now()

	if ticket.ID == "" {
		return errors.New("ticket ID is required")
	}

	_, err := r.collection.InsertOne(ctx, ticket)
	if err != nil {
		return fmt.Errorf("failed to create maintenance ticket: %w", err)
	}
	return nil
}

func (r *maintenanceRepository) GetByID(ctx context.Context, id string) (*maintenance.MaintenanceTicket, error) {
	var ticket maintenance.MaintenanceTicket
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&ticket)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get maintenance ticket: %w", err)
	}
	return &ticket, nil
}

func (r *maintenanceRepository) Update(ctx context.Context, ticket *maintenance.MaintenanceTicket) error {
	ticket.UpdatedAt = time.Now()
	filter := bson.M{"_id": ticket.ID, "tenant_id": ticket.TenantID}
	update := bson.M{"$set": ticket}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update maintenance ticket: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("maintenance ticket not found")
	}
	return nil
}

func (r *maintenanceRepository) Delete(ctx context.Context, id string) error {
	result, err := r.collection.DeleteOne(ctx, bson.M{"_id": id})
	if err != nil {
		return fmt.Errorf("failed to delete maintenance ticket: %w", err)
	}
	if result.DeletedCount == 0 {
		return fmt.Errorf("maintenance ticket not found")
	}
	return nil
}

func (r *maintenanceRepository) List(ctx context.Context, tenantID string, status string, limit, offset int64) ([]*maintenance.MaintenanceTicket, int64, error) {
	filter := bson.M{}
	if tenantID != "" {
		filter["tenant_id"] = tenantID
	}
	if status != "" {
		filter["status"] = status
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count maintenance tickets: %w", err)
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list maintenance tickets: %w", err)
	}
	defer cursor.Close(ctx)

	var tickets []*maintenance.MaintenanceTicket
	if err := cursor.All(ctx, &tickets); err != nil {
		return nil, 0, fmt.Errorf("failed to decode maintenance tickets: %w", err)
	}
	return tickets, total, nil
}

func (r *maintenanceRepository) ListByProperty(ctx context.Context, tenantID, propertyID string, limit, offset int64) ([]*maintenance.MaintenanceTicket, int64, error) {
	filter := bson.M{"property_id": propertyID}
	if tenantID != "" {
		filter["tenant_id"] = tenantID
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count maintenance tickets: %w", err)
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list maintenance tickets: %w", err)
	}
	defer cursor.Close(ctx)

	var tickets []*maintenance.MaintenanceTicket
	if err := cursor.All(ctx, &tickets); err != nil {
		return nil, 0, fmt.Errorf("failed to decode maintenance tickets: %w", err)
	}
	return tickets, total, nil
}
