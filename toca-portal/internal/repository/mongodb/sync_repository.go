package mongodb

import (
	"context"

	psync "github.com/oginoino/toca/toca-portal/internal/domain/sync"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type SyncRepository struct {
	db         *mongo.Database
	collection *mongo.Collection
}

func NewSyncRepository(db *mongo.Database) *SyncRepository {
	return &SyncRepository{
		db:         db,
		collection: db.Collection("syncs"),
	}
}

func (r *SyncRepository) Create(ctx context.Context, s *psync.PortalSync) error {
	_, err := r.collection.InsertOne(ctx, s)
	return err
}

func (r *SyncRepository) Update(ctx context.Context, s *psync.PortalSync) error {
	filter := bson.M{"_id": s.ID}
	update := bson.M{"$set": s}
	_, err := r.collection.UpdateOne(ctx, filter, update)
	return err
}

func (r *SyncRepository) ListByIntegration(ctx context.Context, integrationID string, limit, offset int64) ([]*psync.PortalSync, int64, error) {
	filter := bson.M{"integration_id": integrationID}
	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"started_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var syncs []*psync.PortalSync
	if err = cursor.All(ctx, &syncs); err != nil {
		return nil, 0, err
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	return syncs, total, nil
}
