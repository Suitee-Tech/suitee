package mongodb

import (
	"context"
	"fmt"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

// PermissionRepository fetches permissions directly from the toca_core database
type PermissionRepository struct {
	collection *mongo.Collection
}

// NewPermissionRepository creates a new repository pointing to the toca_core DB
func NewPermissionRepository(client *mongo.Client) *PermissionRepository {
	return &PermissionRepository{
		collection: client.Database("toca_core").Collection("role_permissions"),
	}
}

// GetRolesMap implements the auth.PermissionProvider interface
func (r *PermissionRepository) GetRolesMap(ctx context.Context, tenantID, requiredPermission string) (map[string]bool, error) {
	var doc struct {
		TenantID    string `bson:"tenant_id"`
		Permissions []struct {
			ID    string          `bson:"id"`
			Roles map[string]bool `bson:"roles"`
		} `bson:"permissions"`
	}

	filter := bson.M{"tenant_id": tenantID}
	err := r.collection.FindOne(ctx, filter).Decode(&doc)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, fmt.Errorf("no permissions configured for tenant %s", tenantID)
		}
		return nil, fmt.Errorf("failed to fetch permissions: %w", err)
	}

	for _, p := range doc.Permissions {
		if p.ID == requiredPermission {
			return p.Roles, nil
		}
	}

	return map[string]bool{}, nil
}
