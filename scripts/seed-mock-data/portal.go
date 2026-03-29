package main

import (
	"context"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

func seedPortal(ctx context.Context, db *mongo.Database) {
	fmt.Println("\nSeeding toca-portal...")

	now := time.Now()

	integrations := []interface{}{
		bson.M{
			"_id":       Integration01,
			"tenant_id": TenantID,
			"portal":    "zap_imoveis",
			"status":    "active",
			"feed_url":  "https://mock.toca.dev/feed/zap",
			"feed_token": "mock-zap-feed-token-001",
			"webhook_secret": "mock-zap-webhook-secret",
			"webhook_url":    "https://mock.toca.dev/webhook/zap",
			"sync_frequency": "12h",
			"property_filter": bson.M{
				"statuses":       []string{"published"},
				"listing_types":  []string{"sale", "rent"},
				"property_types": []string{"apartment", "house"},
			},
			"last_sync_at":     t(2026, 3, 29).Add(-12 * time.Hour),
			"last_sync_status": "success",
			"consecutive_fails": 0,
			"created_at": t(2025, 6, 1), "updated_at": now,
		},
		bson.M{
			"_id":       Integration02,
			"tenant_id": TenantID,
			"portal":    "olx_grupo_zap",
			"status":    "active",
			"feed_url":  "https://mock.toca.dev/feed/olx",
			"feed_token": "mock-olx-feed-token-001",
			"webhook_secret": "mock-olx-webhook-secret",
			"webhook_url":    "https://mock.toca.dev/webhook/olx",
			"sync_frequency": "24h",
			"property_filter": bson.M{
				"statuses":       []string{"published"},
				"listing_types":  []string{"sale"},
				"property_types": []string{"apartment", "house", "land"},
			},
			"last_sync_at":     t(2026, 3, 28),
			"last_sync_status": "success",
			"consecutive_fails": 0,
			"created_at": t(2025, 8, 1), "updated_at": now,
		},
	}
	insertMany(ctx, db, "integrations", integrations)
}
