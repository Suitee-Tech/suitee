package repository

import (
	"context"
	"errors"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type notificationSettingsRepository struct {
	collection *mongo.Collection
}

func NewNotificationSettingsRepository(db *mongo.Database) settings.NotificationSettingsRepository {
	return &notificationSettingsRepository{
		collection: db.Collection("notification_settings"),
	}
}

func (r *notificationSettingsRepository) GetByTenantID(ctx context.Context, tenantID string) (*settings.NotificationSettings, error) {
	var s settings.NotificationSettings
	err := r.collection.FindOne(ctx, bson.M{"tenant_id": tenantID}).Decode(&s)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, err
	}
	return &s, nil
}

func (r *notificationSettingsRepository) Upsert(ctx context.Context, s *settings.NotificationSettings) error {
	filter := bson.M{"tenant_id": s.TenantID}
	
	// Create a document without the _id field to prevent immutable field errors
	updateDoc := bson.M{
		"tenant_id": s.TenantID,
		"channels": s.Channels,
		"delivery_freq": s.DeliveryFreq,
		"quiet_hours_start": s.QuietHoursStart,
		"quiet_hours_end": s.QuietHoursEnd,
	}
	
	update := bson.M{"$set": updateDoc}
	opts := options.UpdateOne().SetUpsert(true)

	_, err := r.collection.UpdateOne(ctx, filter, update, opts)
	return err
}
