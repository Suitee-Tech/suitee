package repository

import (
	"context"
	"errors"
	"time"

	"github.com/oginoino/toca-core/internal/domain/core/partnership"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type PartnershipRepository interface {
	Create(ctx context.Context, p *partnership.Partnership) error
	GetByID(ctx context.Context, id string) (*partnership.Partnership, error)
	GetByRequesterID(ctx context.Context, requesterID string) ([]*partnership.Partnership, error)
	GetByTargetID(ctx context.Context, targetID string) ([]*partnership.Partnership, error)
	List(ctx context.Context, filter map[string]interface{}) ([]*partnership.Partnership, error)
	Update(ctx context.Context, p *partnership.Partnership) error
	Delete(ctx context.Context, id string) error
	AddAuditLog(ctx context.Context, id string, log partnership.AuditLog) error
}

type mongoPartnershipRepository struct {
	collection *mongo.Collection
}

func NewPartnershipRepository(db *mongo.Database) PartnershipRepository {
	return &mongoPartnershipRepository{
		collection: db.Collection("partnerships"),
	}
}

func (r *mongoPartnershipRepository) Create(ctx context.Context, p *partnership.Partnership) error {
	if p.ID == "" {
		p.ID = bson.NewObjectID().Hex()
	}
	p.CreatedAt = time.Now()
	p.UpdatedAt = time.Now()

	_, err := r.collection.InsertOne(ctx, p)
	return err
}

func (r *mongoPartnershipRepository) GetByID(ctx context.Context, id string) (*partnership.Partnership, error) {
	var p partnership.Partnership
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&p)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("partnership not found")
		}
		return nil, err
	}
	return &p, nil
}

func (r *mongoPartnershipRepository) GetByRequesterID(ctx context.Context, requesterID string) ([]*partnership.Partnership, error) {
	return r.List(ctx, map[string]interface{}{"requester_id": requesterID})
}

func (r *mongoPartnershipRepository) GetByTargetID(ctx context.Context, targetID string) ([]*partnership.Partnership, error) {
	return r.List(ctx, map[string]interface{}{"target_id": targetID})
}

func (r *mongoPartnershipRepository) List(ctx context.Context, filter map[string]interface{}) ([]*partnership.Partnership, error) {
	query := bson.M{}
	for k, v := range filter {
		query[k] = v
	}

	cursor, err := r.collection.Find(ctx, query)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var partnerships []*partnership.Partnership
	if err = cursor.All(ctx, &partnerships); err != nil {
		return nil, err
	}
	return partnerships, nil
}

func (r *mongoPartnershipRepository) Update(ctx context.Context, p *partnership.Partnership) error {
	p.UpdatedAt = time.Now()
	update := bson.M{
		"$set": bson.M{
			"status":           p.Status,
			"financial_config": p.FinancialConfig,
			"permissions":      p.Permissions,
			"updated_at":       p.UpdatedAt,
		},
	}

	_, err := r.collection.UpdateOne(ctx, bson.M{"_id": p.ID}, update)
	return err
}

func (r *mongoPartnershipRepository) Delete(ctx context.Context, id string) error {
	_, err := r.collection.DeleteOne(ctx, bson.M{"_id": id})
	return err
}

func (r *mongoPartnershipRepository) AddAuditLog(ctx context.Context, id string, log partnership.AuditLog) error {
	update := bson.M{
		"$push": bson.M{
			"audit_logs": log,
		},
	}
	_, err := r.collection.UpdateOne(ctx, bson.M{"_id": id}, update)
	return err
}
