package mongodb

import (
	"context"

	"github.com/oginoino/toca-auth/internal/domain/group"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type GroupRepository struct {
	collection *mongo.Collection
}

func NewGroupRepository(db *mongo.Database) *GroupRepository {
	return &GroupRepository{
		collection: db.Collection("auth_groups"),
	}
}

func (r *GroupRepository) Create(ctx context.Context, g *group.Group) error {
	if g.ID == "" {
		g.ID = bson.NewObjectID().Hex()
	}
	_, err := r.collection.InsertOne(ctx, g)
	return err
}

func (r *GroupRepository) Update(ctx context.Context, g *group.Group) error {
	filter := bson.M{"_id": g.ID}
	update := bson.M{"$set": bson.M{
		"name":        g.Name,
		"description": g.Description,
		"updated_at":  g.UpdatedAt,
	}}
	_, err := r.collection.UpdateOne(ctx, filter, update)
	return err
}

func (r *GroupRepository) GetByID(ctx context.Context, id string) (*group.Group, error) {
	var g group.Group
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&g)
	if err == mongo.ErrNoDocuments {
		return nil, nil
	}
	return &g, err
}

func (r *GroupRepository) ListByCompanyID(ctx context.Context, companyID string) ([]*group.Group, error) {
	cursor, err := r.collection.Find(ctx, bson.M{"company_id": companyID})
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var groups []*group.Group
	if err := cursor.All(ctx, &groups); err != nil {
		return nil, err
	}
	if groups == nil {
		groups = []*group.Group{}
	}
	return groups, nil
}

func (r *GroupRepository) Delete(ctx context.Context, id string) error {
	_, err := r.collection.DeleteOne(ctx, bson.M{"_id": id})
	return err
}

func (r *GroupRepository) GetByMemberAndCompany(ctx context.Context, accountID, companyID string) ([]*group.Group, error) {
	filter := bson.M{"company_id": companyID, "members.account_id": accountID}
	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var groups []*group.Group
	if err := cursor.All(ctx, &groups); err != nil {
		return nil, err
	}
	if groups == nil {
		groups = []*group.Group{}
	}
	return groups, nil
}

func (r *GroupRepository) RemoveMemberFromAllGroups(ctx context.Context, companyID, accountID string) error {
	filter := bson.M{"company_id": companyID, "members.account_id": accountID}
	update := bson.M{"$pull": bson.M{"members": bson.M{"account_id": accountID}}}
	_, err := r.collection.UpdateMany(ctx, filter, update)
	return err
}
