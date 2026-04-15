package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-calendar/internal/domain/appointment"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type appointmentRepository struct {
	db         *mongo.Database
	collection *mongo.Collection
}

func NewAppointmentRepository(db *mongo.Database) appointment.Repository {
	return &appointmentRepository{
		db:         db,
		collection: db.Collection("appointments"),
	}
}

func (r *appointmentRepository) Create(ctx context.Context, appt *appointment.Appointment) error {
	appt.CreatedAt = time.Now()
	appt.UpdatedAt = time.Now()

	if appt.ID == "" {
		return errors.New("appointment ID is required")
	}

	if appt.DisplayID == "" {
		seqName := "appointment"
		if appt.TenantID != "" {
			seqName = appt.TenantID + "_appointment"
		}
		seq, err := database.NextSequence(ctx, r.db, seqName)
		if err == nil {
			appt.DisplayID = fmt.Sprintf("APT-%04d", seq)
		}
	}

	_, err := r.collection.InsertOne(ctx, appt)
	if err != nil {
		return fmt.Errorf("failed to create appointment: %w", err)
	}
	return nil
}

func (r *appointmentRepository) GetByID(ctx context.Context, id string) (*appointment.Appointment, error) {
	var appt appointment.Appointment
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&appt)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get appointment: %w", err)
	}
	return &appt, nil
}

func (r *appointmentRepository) Update(ctx context.Context, appt *appointment.Appointment) error {
	appt.UpdatedAt = time.Now()
	filter := bson.M{"_id": appt.ID, "tenant_id": appt.TenantID}
	update := bson.M{"$set": appt}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update appointment: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("appointment not found")
	}
	return nil
}

func (r *appointmentRepository) Delete(ctx context.Context, id string) error {
	result, err := r.collection.DeleteOne(ctx, bson.M{"_id": id})
	if err != nil {
		return fmt.Errorf("failed to delete appointment: %w", err)
	}
	if result.DeletedCount == 0 {
		return fmt.Errorf("appointment not found")
	}
	return nil
}

func (r *appointmentRepository) List(ctx context.Context, tenantID string, filters appointment.ListFilters) ([]*appointment.Appointment, int64, error) {
	filter := bson.M{}
	
	if tenantID != "" {
		filter["tenant_id"] = tenantID
	}

	if filters.AgentID != "" {
		filter["agent_id"] = filters.AgentID
	}
	if filters.PropertyID != "" {
		filter["property_id"] = filters.PropertyID
	}
	if filters.LeadID != "" {
		filter["lead_id"] = filters.LeadID
	}
	if filters.DealID != "" {
		filter["deal_id"] = filters.DealID
	}
	if filters.Date != "" {
		filter["date"] = filters.Date
	}
	if filters.Status != "" {
		filter["status"] = filters.Status
	}
	if filters.Type != "" {
		filter["type"] = filters.Type
	}

	// Date range filter
	if filters.StartDate != "" || filters.EndDate != "" {
		dateFilter := bson.M{}
		if filters.StartDate != "" {
			dateFilter["$gte"] = filters.StartDate
		}
		if filters.EndDate != "" {
			dateFilter["$lte"] = filters.EndDate
		}
		if _, ok := filter["date"]; !ok {
			filter["date"] = dateFilter
		}
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count appointments: %w", err)
	}

	limit := filters.Limit
	if limit <= 0 {
		limit = 50
	}
	offset := filters.Offset
	if offset < 0 {
		offset = 0
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.D{{Key: "date", Value: 1}, {Key: "time", Value: 1}})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list appointments: %w", err)
	}
	defer cursor.Close(ctx)

	appointments := make([]*appointment.Appointment, 0)
	if err := cursor.All(ctx, &appointments); err != nil {
		return nil, 0, fmt.Errorf("failed to decode appointments: %w", err)
	}
	return appointments, total, nil
}

func (r *appointmentRepository) FindConflicts(ctx context.Context, tenantID, agentID, date, startTime, endTime, excludeID string) ([]*appointment.Appointment, error) {
	filter := bson.M{
		"tenant_id": tenantID,
		"agent_id":  agentID,
		"date":      date,
		"status":    bson.M{"$ne": string(appointment.StatusCancelado)},
		"time":      bson.M{"$lt": endTime},
		"end_time":  bson.M{"$gt": startTime},
	}

	if excludeID != "" {
		filter["_id"] = bson.M{"$ne": excludeID}
	}

	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("failed to find conflicts: %w", err)
	}
	defer cursor.Close(ctx)

	var conflicts []*appointment.Appointment
	if err := cursor.All(ctx, &conflicts); err != nil {
		return nil, fmt.Errorf("failed to decode conflicts: %w", err)
	}
	return conflicts, nil
}
