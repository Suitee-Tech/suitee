package database

import (
	"context"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type MongoDB struct {
	Client *mongo.Client
	DB     *mongo.Database
}

func NewMongoDB(uri string, dbName string, maxPoolSize, minPoolSize uint64) (*MongoDB, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	clientOptions := options.Client().ApplyURI(uri)

	// Configure connection pool
	if maxPoolSize > 0 {
		clientOptions.SetMaxPoolSize(maxPoolSize)
	} else {
		clientOptions.SetMaxPoolSize(100)
	}

	if minPoolSize > 0 {
		clientOptions.SetMinPoolSize(minPoolSize)
	} else {
		clientOptions.SetMinPoolSize(10)
	}
	clientOptions.SetMaxConnIdleTime(5 * time.Minute)

	client, err := mongo.Connect(clientOptions)
	if err != nil {
		return nil, fmt.Errorf("failed to connect to mongodb: %w", err)
	}

	// Ping the database
	if err := client.Ping(ctx, nil); err != nil {
		return nil, fmt.Errorf("failed to ping mongodb: %w", err)
	}

	db := client.Database(dbName)

	return &MongoDB{
		Client: client,
		DB:     db,
	}, nil
}

func (m *MongoDB) Close(ctx context.Context) error {
	return m.Client.Disconnect(ctx)
}

// WithTransaction executes fn within a MongoDB transaction (requires replica set).
// If fn returns an error, the transaction is aborted; otherwise it is committed.
func (m *MongoDB) WithTransaction(ctx context.Context, fn func(context.Context) error) error {
	session, err := m.Client.StartSession()
	if err != nil {
		return fmt.Errorf("failed to start session: %w", err)
	}
	defer session.EndSession(ctx)

	_, err = session.WithTransaction(ctx, func(sc context.Context) (interface{}, error) {
		if err := fn(sc); err != nil {
			return nil, err
		}
		return nil, nil
	})
	return err
}

// NextSequence generates a unique auto-incrementing numeric index for a given sequence name (e.g., tenant_id + entity_type)
func NextSequence(ctx context.Context, db *mongo.Database, sequenceName string) (int64, error) {
	collection := db.Collection("counters")
	filter := bson.M{"_id": sequenceName}
	update := bson.M{"$inc": bson.M{"seq": 1}}
	opts := options.FindOneAndUpdate().SetUpsert(true).SetReturnDocument(options.After)

	var result struct {
		ID  string `bson:"_id"`
		Seq int64  `bson:"seq"`
	}

	err := collection.FindOneAndUpdate(ctx, filter, update, opts).Decode(&result)
	if err != nil {
		return 0, fmt.Errorf("failed to generate next sequence for %s: %w", sequenceName, err)
	}

	return result.Seq, nil
}
