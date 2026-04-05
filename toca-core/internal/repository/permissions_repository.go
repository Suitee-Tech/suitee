package repository

import (
	"context"
	"errors"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type permissionsRepository struct {
	collection *mongo.Collection
}

func NewPermissionsRepository(db *mongo.Database) settings.PermissionsRepository {
	return &permissionsRepository{
		collection: db.Collection("role_permissions"),
	}
}

func (r *permissionsRepository) GetByTenantID(ctx context.Context, tenantID string) (*settings.RolePermissions, error) {
	var s settings.RolePermissions
	err := r.collection.FindOne(ctx, bson.M{"tenant_id": tenantID}).Decode(&s)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, err
	}
	return &s, nil
}

func (r *permissionsRepository) Upsert(ctx context.Context, s *settings.RolePermissions) error {
	filter := bson.M{"tenant_id": s.TenantID}
	
	// Create a document without the _id field to prevent immutable field errors
	updateDoc := bson.M{
		"tenant_id": s.TenantID,
		"permissions": s.Permissions,
		"custom_roles": s.CustomRoles,
	}
	
	update := bson.M{"$set": updateDoc}
	opts := options.UpdateOne().SetUpsert(true)

	_, err := r.collection.UpdateOne(ctx, filter, update, opts)
	return err
}
