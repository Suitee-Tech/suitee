package mongodb

import (
	"context"
	"time"

	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type FeedCache struct {
	ID            string                   `json:"id" bson:"_id"`
	TenantID      string                   `json:"tenant_id" bson:"tenant_id"`
	Portal        integration.PortalType   `json:"portal" bson:"portal"`
	IntegrationID string                   `json:"integration_id" bson:"integration_id"`
	XMLContent    string                   `json:"xml_content" bson:"xml_content"`
	GeneratedAt   time.Time                `json:"generated_at" bson:"generated_at"`
	SizeBytes     int64                    `json:"size_bytes" bson:"size_bytes"`
}

type FeedCacheRepository struct {
	db         *mongo.Database
	collection *mongo.Collection
}

func NewFeedCacheRepository(db *mongo.Database) *FeedCacheRepository {
	return &FeedCacheRepository{
		db:         db,
		collection: db.Collection("feed_cache"),
	}
}

func (r *FeedCacheRepository) Upsert(ctx context.Context, cache *FeedCache) error {
	filter := bson.M{"tenant_id": cache.TenantID, "portal": cache.Portal}

	updateDoc := bson.M{
		"tenant_id":      cache.TenantID,
		"portal":         cache.Portal,
		"integration_id": cache.IntegrationID,
		"xml_content":    cache.XMLContent,
		"generated_at":   cache.GeneratedAt,
		"size_bytes":     cache.SizeBytes,
	}

	setOnInsert := bson.M{
		"_id": cache.ID,
	}

	update := bson.M{
		"$set":         updateDoc,
		"$setOnInsert": setOnInsert,
	}
	opts := options.UpdateOne().SetUpsert(true)

	_, err := r.collection.UpdateOne(ctx, filter, update, opts)
	return err
}

func (r *FeedCacheRepository) GetByIntegrationID(ctx context.Context, integrationID string) (*FeedCache, error) {
	var cache FeedCache
	err := r.collection.FindOne(ctx, bson.M{"integration_id": integrationID}).Decode(&cache)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, nil
		}
		return nil, err
	}
	return &cache, nil
}

func (r *FeedCacheRepository) GetByFeedToken(ctx context.Context, tenantID string, portal integration.PortalType) (*FeedCache, error) {
	var cache FeedCache
	err := r.collection.FindOne(ctx, bson.M{"tenant_id": tenantID, "portal": portal}).Decode(&cache)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, nil
		}
		return nil, err
	}
	return &cache, nil
}
