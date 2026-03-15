package mongodb

import (
	"context"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-calendar/internal/domain/appointment"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type AppointmentRepository struct {
	collection *mongo.Collection
}

func NewAppointmentRepository(db *database.MongoDB) *AppointmentRepository {
	return &AppointmentRepository{
		collection: db.DB.Collection("appointments"),
	}
}

func (r *AppointmentRepository) Create(ctx context.Context, appt *appointment.Appointment) error {
	appt.ID = bson.NewObjectID()
	appt.CreatedAt = time.Now()
	appt.UpdatedAt = time.Now()
	if appt.Status == "" {
		appt.Status = "Agendado"
	}

	_, err := r.collection.InsertOne(ctx, appt)
	return err
}

func (r *AppointmentRepository) FindAll(ctx context.Context) ([]appointment.Appointment, error) {
	cursor, err := r.collection.Find(ctx, bson.M{})
	if err != nil {
		return nil, err
	}
	var appts []appointment.Appointment
	if err = cursor.All(ctx, &appts); err != nil {
		return nil, err
	}
	return appts, nil
}

func (r *AppointmentRepository) FindByID(ctx context.Context, id string) (*appointment.Appointment, error) {
	objID, err := bson.ObjectIDFromHex(id)
	if err != nil {
		return nil, err
	}

	var appt appointment.Appointment
	if err := r.collection.FindOne(ctx, bson.M{"_id": objID}).Decode(&appt); err != nil {
		return nil, err
	}
	return &appt, nil
}

func (r *AppointmentRepository) Update(ctx context.Context, id string, updates *appointment.Appointment) error {
	objID, err := bson.ObjectIDFromHex(id)
	if err != nil {
		return err
	}

	updates.UpdatedAt = time.Now()

	updateDoc := bson.M{
		"$set": bson.M{
			"title":       updates.Title,
			"date":        updates.Date,
			"time":        updates.Time,
			"end_time":    updates.EndTime,
			"type":        updates.Type,
			"client":      updates.Client,
			"client_id":   updates.ClientID,
			"property":    updates.Property,
			"property_id": updates.PropertyID,
			"agent_id":    updates.AgentID,
			"status":      updates.Status,
			"description": updates.Description,
			"updated_at":  updates.UpdatedAt,
		},
	}

	_, err = r.collection.UpdateOne(ctx, bson.M{"_id": objID}, updateDoc)
	return err
}

func (r *AppointmentRepository) Delete(ctx context.Context, id string) error {
	objID, err := bson.ObjectIDFromHex(id)
	if err != nil {
		return err
	}

	_, err = r.collection.DeleteOne(ctx, bson.M{"_id": objID})
	return err
}
