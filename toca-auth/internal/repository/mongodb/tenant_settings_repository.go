package mongodb

import (
	"context"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type TenantSettingsRepository interface {
	GetDefaultRole(ctx context.Context, tenantID string) (string, error)
}

type tenantSettingsRepository struct {
	client *mongo.Client
}

func NewTenantSettingsRepository(client *mongo.Client) TenantSettingsRepository {
	return &tenantSettingsRepository{client: client}
}

func (r *tenantSettingsRepository) GetDefaultRole(ctx context.Context, tenantID string) (string, error) {
	collection := r.client.Database("toca_core").Collection("role_permissions")
	
	var result struct {
		DefaultRole string `bson:"default_role"`
	}

	err := collection.FindOne(ctx, bson.M{"tenant_id": tenantID}).Decode(&result)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return "corretor", nil // Default fallback
		}
		return "corretor", err
	}

	if result.DefaultRole == "" {
		return "corretor", nil
	}

	return result.DefaultRole, nil
}
