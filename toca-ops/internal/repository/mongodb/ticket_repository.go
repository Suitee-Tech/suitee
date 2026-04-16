package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-ops/internal/domain/ticket"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type ticketRepository struct {
	collection *mongo.Collection
}

func NewTicketRepository(db *mongo.Database) ticket.Repository {
	return &ticketRepository{
		collection: db.Collection("tickets"),
	}
}

func (r *ticketRepository) Create(ctx context.Context, t *ticket.Ticket) error {
	if t.ID == "" {
		return errors.New("ticket ID is required")
	}
	now := time.Now()
	if t.CreatedAt.IsZero() {
		t.CreatedAt = now
	}
	t.UpdatedAt = now

	_, err := r.collection.InsertOne(ctx, t)
	if err != nil {
		return fmt.Errorf("failed to create ticket: %w", err)
	}
	return nil
}

func (r *ticketRepository) GetByID(ctx context.Context, tenantID, id string) (*ticket.Ticket, error) {
	filter := bson.M{"_id": id}
	if tenantID != "" {
		filter["tenant_id"] = tenantID
	}
	var t ticket.Ticket
	err := r.collection.FindOne(ctx, filter).Decode(&t)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get ticket: %w", err)
	}
	return &t, nil
}

func (r *ticketRepository) Update(ctx context.Context, t *ticket.Ticket) error {
	t.UpdatedAt = time.Now()
	filter := bson.M{"_id": t.ID, "tenant_id": t.TenantID}
	update := bson.M{"$set": t}
	res, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update ticket: %w", err)
	}
	if res.MatchedCount == 0 {
		return fmt.Errorf("ticket not found")
	}
	return nil
}

func (r *ticketRepository) List(ctx context.Context, tenantID string, filters ticket.ListFilters) ([]*ticket.Ticket, int64, error) {
	filter := bson.M{}
	if tenantID != "" {
		filter["tenant_id"] = tenantID
	}
	if filters.Status != "" {
		filter["status"] = filters.Status
	}
	if filters.Type != "" {
		filter["type"] = filters.Type
	}
	if filters.AssigneeID != "" {
		filter["assigned_to_id"] = filters.AssigneeID
	}
	if filters.RequesterAccountID != "" {
		filter["requester_account_id"] = filters.RequesterAccountID
	}
	if filters.DealID != "" {
		filter["deal_id"] = filters.DealID
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count tickets: %w", err)
	}

	limit := filters.Limit
	if limit <= 0 {
		limit = 50
	}
	offset := filters.Offset
	if offset < 0 {
		offset = 0
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list tickets: %w", err)
	}
	defer cursor.Close(ctx)

	var tickets []*ticket.Ticket
	if err := cursor.All(ctx, &tickets); err != nil {
		return nil, 0, fmt.Errorf("failed to decode tickets: %w", err)
	}
	if tickets == nil {
		tickets = []*ticket.Ticket{}
	}
	return tickets, total, nil
}

func (r *ticketRepository) ListByRequester(ctx context.Context, tenantID, accountID string) ([]*ticket.Ticket, error) {
	filter := bson.M{"requester_account_id": accountID}
	if tenantID != "" {
		filter["tenant_id"] = tenantID
	}
	opts := options.Find().SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, fmt.Errorf("failed to list tickets by requester: %w", err)
	}
	defer cursor.Close(ctx)

	var tickets []*ticket.Ticket
	if err := cursor.All(ctx, &tickets); err != nil {
		return nil, fmt.Errorf("failed to decode tickets: %w", err)
	}
	if tickets == nil {
		tickets = []*ticket.Ticket{}
	}
	return tickets, nil
}

