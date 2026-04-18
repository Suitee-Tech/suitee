package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"time"

	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

func main() {
	dryRun := flag.Bool("dry-run", true, "")
	limit := flag.Int64("limit", 0, "")
	flag.Parse()

	cfg := config.LoadBaseConfig()

	db, err := database.NewMongoDB(cfg.Database.URI, cfg.Database.Name, cfg.Database.MaxPoolSize, cfg.Database.MinPoolSize)
	if err != nil {
		log.Fatalf("failed to connect to database: %v", err)
	}
	defer db.Close(context.Background())

	coll := db.DB.Collection("deals")

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer cancel()

	filter := bson.M{
		"$or": []bson.M{
			{"parties": bson.M{"$exists": false}},
			{"parties": bson.M{"$size": 0}},
		},
	}

	opts := options.Find().SetBatchSize(200)
	if limit != nil && *limit > 0 {
		opts.SetLimit(*limit)
	}

	cursor, err := coll.Find(ctx, filter, opts)
	if err != nil {
		log.Fatalf("failed to query deals: %v", err)
	}
	defer cursor.Close(ctx)

	seen := int64(0)
	updated := int64(0)
	skipped := int64(0)

	for cursor.Next(ctx) {
		seen++
		var d deal.Deal
		if err := cursor.Decode(&d); err != nil {
			log.Printf("decode error: %v", err)
			continue
		}

		d.EnsurePartiesFromLegacy()
		if len(d.Parties) == 0 {
			skipped++
			continue
		}

		if dryRun != nil && *dryRun {
			updated++
			continue
		}

		_, err := coll.UpdateOne(ctx, bson.M{"_id": d.ID}, bson.M{
			"$set": bson.M{
				"parties":    d.Parties,
				"updated_at": time.Now(),
			},
		})
		if err != nil {
			log.Printf("update error deal_id=%s: %v", d.ID, err)
			continue
		}
		updated++
	}

	if err := cursor.Err(); err != nil {
		log.Fatalf("cursor error: %v", err)
	}

	mode := "apply"
	if dryRun != nil && *dryRun {
		mode = "dry-run"
	}
	fmt.Printf("mode=%s seen=%d updated=%d skipped=%d\n", mode, seen, updated, skipped)
}

