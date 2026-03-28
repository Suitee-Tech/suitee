package mongodb

import (
	"context"
	"errors"
	"time"

	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type IntegrationRepository struct {
	db         *mongo.Database
	collection *mongo.Collection
}

func NewIntegrationRepository(db *mongo.Database) *IntegrationRepository {
	return &IntegrationRepository{
		db:         db,
		collection: db.Collection("integrations"),
	}
}

func (r *IntegrationRepository) Create(ctx context.Context, integ *integration.PortalIntegration) error {
	_, err := r.collection.InsertOne(ctx, integ)
	return err
}

func (r *IntegrationRepository) GetByID(ctx context.Context, id string) (*integration.PortalIntegration, error) {
	var integ integration.PortalIntegration
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&integ)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("integration not found")
		}
		return nil, err
	}
	return &integ, nil
}

func (r *IntegrationRepository) GetByFeedToken(ctx context.Context, token string) (*integration.PortalIntegration, error) {
	var integ integration.PortalIntegration
	err := r.collection.FindOne(ctx, bson.M{"feed_token": token}).Decode(&integ)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("integration not found")
		}
		return nil, err
	}
	return &integ, nil
}

func (r *IntegrationRepository) GetByTenantAndPortal(ctx context.Context, tenantID string, portal integration.PortalType) (*integration.PortalIntegration, error) {
	var integ integration.PortalIntegration
	err := r.collection.FindOne(ctx, bson.M{"tenant_id": tenantID, "portal": portal}).Decode(&integ)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, err
	}
	return &integ, nil
}

func (r *IntegrationRepository) Update(ctx context.Context, integ *integration.PortalIntegration) error {
	integ.UpdatedAt = time.Now()
	filter := bson.M{"_id": integ.ID}
	update := bson.M{"$set": integ}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return err
	}
	if result.MatchedCount == 0 {
		return errors.New("integration not found")
	}
	return nil
}

func (r *IntegrationRepository) Delete(ctx context.Context, id string) error {
	result, err := r.collection.DeleteOne(ctx, bson.M{"_id": id})
	if err != nil {
		return err
	}
	if result.DeletedCount == 0 {
		return errors.New("integration not found")
	}
	return nil
}

func (r *IntegrationRepository) ListByTenant(ctx context.Context, tenantID string) ([]*integration.PortalIntegration, error) {
	opts := options.Find().SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, bson.M{"tenant_id": tenantID}, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var integrations []*integration.PortalIntegration
	if err = cursor.All(ctx, &integrations); err != nil {
		return nil, err
	}
	return integrations, nil
}

func (r *IntegrationRepository) ListActive(ctx context.Context) ([]*integration.PortalIntegration, error) {
	cursor, err := r.collection.Find(ctx, bson.M{"status": integration.IntegrationActive})
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var integrations []*integration.PortalIntegration
	if err = cursor.All(ctx, &integrations); err != nil {
		return nil, err
	}
	return integrations, nil
}
