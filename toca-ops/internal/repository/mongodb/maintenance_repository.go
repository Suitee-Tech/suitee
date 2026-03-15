package mongodb

import (
	"context"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-ops/internal/domain/maintenance"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type MaintenanceRepository struct {
	collection *mongo.Collection
}

func NewMaintenanceRepository(db *database.MongoDB) *MaintenanceRepository {
	return &MaintenanceRepository{
		collection: db.DB.Collection("maintenance_tickets"),
	}
}

func (r *MaintenanceRepository) Create(ctx context.Context, ticket *maintenance.MaintenanceTicket) error {
	ticket.ID = bson.NewObjectID()
	ticket.CreatedAt = time.Now()
	ticket.UpdatedAt = time.Now()
	if ticket.Status == "" {
		ticket.Status = "Em Análise"
	}

	_, err := r.collection.InsertOne(ctx, ticket)
	return err
}

func (r *MaintenanceRepository) FindAll(ctx context.Context) ([]maintenance.MaintenanceTicket, error) {
	cursor, err := r.collection.Find(ctx, bson.M{})
	if err != nil {
		return nil, err
	}
	var tickets []maintenance.MaintenanceTicket
	if err = cursor.All(ctx, &tickets); err != nil {
		return nil, err
	}
	return tickets, nil
}
