package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type templateRepository struct {
	collection *mongo.Collection
}

func NewTemplateRepository(db *mongo.Database) contract.TemplateRepository {
	return &templateRepository{
		collection: db.Collection("contract_templates"),
	}
}

func (r *templateRepository) CreateTemplate(ctx context.Context, tpl *contract.ContractTemplate) error {
	tpl.CreatedAt = time.Now()
	tpl.UpdatedAt = time.Now()

	if tpl.ID == "" {
		tpl.ID = bson.NewObjectID().Hex()
	}

	_, err := r.collection.InsertOne(ctx, tpl)
	if err != nil {
		return fmt.Errorf("failed to create template: %w", err)
	}
	return nil
}

func (r *templateRepository) GetTemplateByID(ctx context.Context, tenantID, id string) (*contract.ContractTemplate, error) {
	var tpl contract.ContractTemplate
	err := r.collection.FindOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}).Decode(&tpl)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get template: %w", err)
	}
	return &tpl, nil
}

func (r *templateRepository) ListTemplates(ctx context.Context, tenantID string) ([]*contract.ContractTemplate, error) {
	filter := bson.M{"tenant_id": tenantID}

	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("failed to list templates: %w", err)
	}
	defer cursor.Close(ctx)

	var templates []*contract.ContractTemplate
	if err := cursor.All(ctx, &templates); err != nil {
		return nil, fmt.Errorf("failed to decode templates: %w", err)
	}
	return templates, nil
}

func (r *templateRepository) UpdateTemplate(ctx context.Context, tpl *contract.ContractTemplate) error {
	tpl.UpdatedAt = time.Now()
	filter := bson.M{"_id": tpl.ID, "tenant_id": tpl.TenantID}

	update := bson.M{
		"$set": tpl,
	}

	_, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update template: %w", err)
	}
	return nil
}

func (r *templateRepository) DeleteTemplate(ctx context.Context, id, tenantID string) error {
	filter := bson.M{"_id": id, "tenant_id": tenantID}
	result, err := r.collection.DeleteOne(ctx, filter)
	if err != nil {
		return fmt.Errorf("failed to delete template: %w", err)
	}
	if result.DeletedCount == 0 {
		return fmt.Errorf("template not found")
	}
	return nil
}
