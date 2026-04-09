package repository

import (
	"context"
	"errors"

	"github.com/oginoino/toca-auth/internal/domain/preferences"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type preferencesRepository struct {
	collection *mongo.Collection
}

func NewPreferencesRepository(db *mongo.Database) preferences.Repository {
	return &preferencesRepository{
		collection: db.Collection("user_preferences"),
	}
}

func (r *preferencesRepository) GetByAccountID(ctx context.Context, accountID string) (*preferences.UserPreferences, error) {
	var prefs preferences.UserPreferences
	err := r.collection.FindOne(ctx, bson.M{"account_id": accountID}).Decode(&prefs)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil // Not found is not an error here, we can return defaults
		}
		return nil, err
	}
	return &prefs, nil
}

func (r *preferencesRepository) Upsert(ctx context.Context, prefs *preferences.UserPreferences) error {
	id := prefs.ID
	if id == "" {
		id = bson.NewObjectID().Hex()
	}
	prefs.ID = "" // Clear so it is omitted from $set due to omitempty

	filter := bson.M{"account_id": prefs.AccountID}
	update := bson.M{
		"$set": prefs,
		"$setOnInsert": bson.M{"_id": id},
	}
	opts := options.UpdateOne().SetUpsert(true)

	_, err := r.collection.UpdateOne(ctx, filter, update, opts)
	
	// Restore ID for caller
	prefs.ID = id
	return err
}
