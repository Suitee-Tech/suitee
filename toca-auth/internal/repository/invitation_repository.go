package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"

	"github.com/oginoino/toca-auth/internal/domain/invitation"
)

type invitationRepository struct {
	collection *mongo.Collection
}

func NewInvitationRepository(db *mongo.Database) invitation.Repository {
	return &invitationRepository{
		collection: db.Collection("invitations"),
	}
}

func (r *invitationRepository) Create(ctx context.Context, invite *invitation.Invitation) error {
	invite.CreatedAt = time.Now()
	if invite.ID == "" {
		invite.ID = bson.NewObjectID().Hex()
	}

	_, err := r.collection.InsertOne(ctx, invite)
	if err != nil {
		return fmt.Errorf("failed to create invitation: %w", err)
	}
	return nil
}

func (r *invitationRepository) GetByToken(ctx context.Context, token string) (*invitation.Invitation, error) {
	var invite invitation.Invitation
	err := r.collection.FindOne(ctx, bson.M{"token": token}).Decode(&invite)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get invitation by token: %w", err)
	}
	return &invite, nil
}

func (r *invitationRepository) GetByEmailAndCompany(ctx context.Context, email, companyID string) (*invitation.Invitation, error) {
	var invite invitation.Invitation
	filter := bson.M{
		"email":      email,
		"company_id": companyID,
		"status":     "pending",
	}
	err := r.collection.FindOne(ctx, filter).Decode(&invite)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get invitation: %w", err)
	}
	return &invite, nil
}

func (r *invitationRepository) UpdateStatus(ctx context.Context, id, status string) error {
	filter := bson.M{"_id": id}
	update := bson.M{"$set": bson.M{"status": status}}

	_, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update invitation status: %w", err)
	}
	return nil
}

func (r *invitationRepository) ListByCompany(ctx context.Context, companyID string) ([]*invitation.Invitation, error) {
	cursor, err := r.collection.Find(ctx, bson.M{"company_id": companyID})
	if err != nil {
		return nil, fmt.Errorf("failed to list invitations: %w", err)
	}
	defer cursor.Close(ctx)

	var invites []*invitation.Invitation
	if err := cursor.All(ctx, &invites); err != nil {
		return nil, fmt.Errorf("failed to decode invitations: %w", err)
	}
	return invites, nil
}
