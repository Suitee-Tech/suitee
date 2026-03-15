package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"

	"github.com/oginoino/toca-auth/internal/domain/auth"
)

type passwordResetRepository struct {
	collection *mongo.Collection
}

func NewPasswordResetRepository(db *mongo.Database) auth.PasswordResetRepository {
	return &passwordResetRepository{
		collection: db.Collection("password_resets"),
	}
}

func (r *passwordResetRepository) Create(ctx context.Context, reset *auth.PasswordResetToken) error {
	reset.CreatedAt = time.Now()
	
	if reset.ID == "" {
		reset.ID = bson.NewObjectID().Hex()
	}

	_, err := r.collection.InsertOne(ctx, reset)
	if err != nil {
		return fmt.Errorf("failed to create password reset token: %w", err)
	}
	return nil
}

func (r *passwordResetRepository) GetByToken(ctx context.Context, token string) (*auth.PasswordResetToken, error) {
	var reset auth.PasswordResetToken
	err := r.collection.FindOne(ctx, bson.M{"token": token}).Decode(&reset)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get password reset token: %w", err)
	}
	return &reset, nil
}

func (r *passwordResetRepository) MarkAsUsed(ctx context.Context, token string) error {
	filter := bson.M{"token": token}
	update := bson.M{
		"$set": bson.M{"used": true},
	}
	_, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to mark token as used: %w", err)
	}
	return nil
}
