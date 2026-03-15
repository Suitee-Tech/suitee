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

type credentialRepository struct {
	collection *mongo.Collection
}

func NewCredentialRepository(db *mongo.Database) auth.Repository {
	return &credentialRepository{
		collection: db.Collection("credentials"),
	}
}

func (r *credentialRepository) Create(ctx context.Context, cred *auth.Credential) error {
	cred.CreatedAt = time.Now()
	cred.UpdatedAt = time.Now()

	// Check if email exists
	existing, _ := r.GetByEmail(ctx, cred.Email)
	if existing != nil {
		return errors.New("email already exists")
	}

	if cred.ID == "" {
		cred.ID = bson.NewObjectID().Hex()
	}

	_, err := r.collection.InsertOne(ctx, cred)
	if err != nil {
		return fmt.Errorf("failed to create credential: %w", err)
	}
	return nil
}

func (r *credentialRepository) GetByEmail(ctx context.Context, email string) (*auth.Credential, error) {
	var cred auth.Credential
	err := r.collection.FindOne(ctx, bson.M{"email": email}).Decode(&cred)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get credential by email: %w", err)
	}
	return &cred, nil
}

func (r *credentialRepository) GetByAccountID(ctx context.Context, accountID string) (*auth.Credential, error) {
	var cred auth.Credential
	err := r.collection.FindOne(ctx, bson.M{"account_id": accountID}).Decode(&cred)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get credential by account id: %w", err)
	}
	return &cred, nil
}

func (r *credentialRepository) UpdatePassword(ctx context.Context, email, passwordHash string) error {
	filter := bson.M{"email": email}
	update := bson.M{
		"$set": bson.M{
			"password_hash": passwordHash,
			"updated_at":    time.Now(),
		},
	}
	_, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update password: %w", err)
	}
	return nil
}

func (r *credentialRepository) VerifyEmail(ctx context.Context, email string) error {
	filter := bson.M{"email": email}
	update := bson.M{
		"$set": bson.M{
			"is_verified": true,
			"updated_at":  time.Now(),
		},
	}
	_, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to verify email: %w", err)
	}
	return nil
}
