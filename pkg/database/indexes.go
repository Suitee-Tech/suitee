package database

import (
	"context"
	"fmt"
	"log"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

// IndexDef defines a MongoDB index to be created
type IndexDef struct {
	Collection string
	Keys       bson.D
	Unique     bool
}

// EnsureIndexes creates indexes on the database for the given definitions.
// It is safe to call multiple times - MongoDB skips existing indexes.
func EnsureIndexes(db *mongo.Database, indexes []IndexDef) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	for _, idx := range indexes {
		coll := db.Collection(idx.Collection)
		opts := options.Index()
		if idx.Unique {
			opts.SetUnique(true)
		}

		model := mongo.IndexModel{
			Keys:    idx.Keys,
			Options: opts,
		}

		name, err := coll.Indexes().CreateOne(ctx, model)
		if err != nil {
			return fmt.Errorf("failed to create index on %s: %w", idx.Collection, err)
		}
		log.Printf("Index ensured: %s on collection %s", name, idx.Collection)
	}

	return nil
}
