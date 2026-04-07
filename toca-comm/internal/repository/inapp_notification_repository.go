package repository

import (
	"context"
	"time"

	"github.com/oginoino/toca/toca-comm/internal/domain/notification"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type InAppNotificationRepository interface {
	Create(ctx context.Context, n *notification.InAppNotification) error
	List(ctx context.Context, tenantID, userID string, limit, offset int) ([]*notification.InAppNotification, int, error)
	GetUnreadCount(ctx context.Context, tenantID, userID string) (int, error)
	MarkAsRead(ctx context.Context, id, tenantID, userID string) error
	MarkAllAsRead(ctx context.Context, tenantID, userID string) error
}

type MongoInAppNotificationRepository struct {
	collection *mongo.Collection
}

func NewMongoInAppNotificationRepository(db *mongo.Database) *MongoInAppNotificationRepository {
	return &MongoInAppNotificationRepository{
		collection: db.Collection("inapp_notifications"),
	}
}

func (r *MongoInAppNotificationRepository) Create(ctx context.Context, n *notification.InAppNotification) error {
	_, err := r.collection.InsertOne(ctx, n)
	return err
}

func (r *MongoInAppNotificationRepository) List(ctx context.Context, tenantID, userID string, limit, offset int) ([]*notification.InAppNotification, int, error) {
	filter := bson.M{"tenantid": tenantID, "userid": userID}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	opts := options.Find().
		SetSort(bson.M{"createdat": -1}).
		SetSkip(int64(offset)).
		SetLimit(int64(limit))

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var notifications []*notification.InAppNotification
	if err := cursor.All(ctx, &notifications); err != nil {
		return nil, 0, err
	}

	if notifications == nil {
		notifications = make([]*notification.InAppNotification, 0)
	}

	return notifications, int(total), nil
}

func (r *MongoInAppNotificationRepository) GetUnreadCount(ctx context.Context, tenantID, userID string) (int, error) {
	filter := bson.M{
		"tenantid": tenantID,
		"userid":   userID,
		"isread":   false,
	}

	count, err := r.collection.CountDocuments(ctx, filter)
	return int(count), err
}

func (r *MongoInAppNotificationRepository) MarkAsRead(ctx context.Context, id, tenantID, userID string) error {
	filter := bson.M{
		"id":       id,
		"tenantid": tenantID,
		"userid":   userID,
	}

	now := time.Now()
	update := bson.M{
		"$set": bson.M{
			"isread": true,
			"readat": now,
		},
	}

	_, err := r.collection.UpdateOne(ctx, filter, update)
	return err
}

func (r *MongoInAppNotificationRepository) MarkAllAsRead(ctx context.Context, tenantID, userID string) error {
	filter := bson.M{
		"tenantid": tenantID,
		"userid":   userID,
		"isread":   false,
	}

	now := time.Now()
	update := bson.M{
		"$set": bson.M{
			"isread": true,
			"readat": now,
		},
	}

	_, err := r.collection.UpdateMany(ctx, filter, update)
	return err
}
