package events

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"time"

	"github.com/google/uuid"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type outboxEventDoc struct {
	ID          string     `bson:"_id"`
	Event       string     `bson:"event"`
	TenantID    string     `bson:"tenant_id,omitempty"`
	Payload     []byte     `bson:"payload"`
	CreatedAt   time.Time  `bson:"created_at"`
	PublishedAt *time.Time `bson:"published_at,omitempty"`
	Attempts    int64      `bson:"attempts"`
	LastError   string     `bson:"last_error,omitempty"`
}

func (b *RabbitMQEventBus) EnqueueOutbox(ctx context.Context, event Event) (string, error) {
	if b == nil || b.db == nil {
		return "", fmt.Errorf("outbox not configured")
	}
	if event == nil {
		return "", fmt.Errorf("event is nil")
	}

	msgID := event.EventID()
	if msgID == "" {
		msgID = uuid.NewString()
	}

	payloadBytes, err := json.Marshal(event.Payload())
	if err != nil {
		return "", fmt.Errorf("failed to marshal event payload: %w", err)
	}

	var tenantID string
	if tid, err := pkgctx.GetTenantID(ctx); err == nil && tid != "" {
		tenantID = tid
	} else {
		if payloadMap, ok := event.Payload().(map[string]interface{}); ok {
			if tid, ok := payloadMap["tenant_id"].(string); ok {
				tenantID = tid
			}
		}
	}

	doc := outboxEventDoc{
		ID:        msgID,
		Event:     event.Name(),
		TenantID:  tenantID,
		Payload:   payloadBytes,
		CreatedAt: time.Now(),
		Attempts:  0,
	}

	_, err = b.db.Collection("outbox_events").InsertOne(ctx, doc)
	if err != nil {
		return "", err
	}

	return msgID, nil
}

func (b *RabbitMQEventBus) ensureOutboxIndexes() {
	if b == nil || b.db == nil {
		return
	}

	coll := b.db.Collection("outbox_events")
	_, _ = coll.Indexes().CreateOne(context.Background(), mongo.IndexModel{
		Keys: bson.D{{Key: "published_at", Value: 1}, {Key: "created_at", Value: 1}},
	})
	_, _ = coll.Indexes().CreateOne(context.Background(), mongo.IndexModel{
		Keys: bson.D{{Key: "event", Value: 1}, {Key: "created_at", Value: 1}},
	})
}

func (b *RabbitMQEventBus) startOutboxPublisher() {
	if b == nil {
		return
	}
	if b.db == nil {
		return
	}

	go func() {
		ticker := time.NewTicker(2 * time.Second)
		defer ticker.Stop()

		for {
			select {
			case <-b.closeCh:
				return
			case <-ticker.C:
				b.drainOutboxOnce()
			}
		}
	}()
}

func (b *RabbitMQEventBus) drainOutboxOnce() {
	b.mu.Lock()
	ch := b.channel
	b.mu.Unlock()
	if ch == nil {
		return
	}

	coll := b.db.Collection("outbox_events")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	cur, err := coll.Find(
		ctx,
		bson.M{"published_at": bson.M{"$exists": false}},
		options.Find().SetSort(bson.D{{Key: "created_at", Value: 1}}).SetLimit(50),
	)
	if err != nil {
		log.Printf("Outbox: find failed: %v", err)
		return
	}
	defer cur.Close(ctx)

	for cur.Next(ctx) {
		var doc outboxEventDoc
		if err := cur.Decode(&doc); err != nil {
			log.Printf("Outbox: decode failed: %v", err)
			return
		}

		err := b.publishRaw(ctx, doc.Event, doc.Payload, doc.TenantID, doc.ID)
		if err != nil {
			_, _ = coll.UpdateOne(ctx,
				bson.M{"_id": doc.ID},
				bson.M{"$inc": bson.M{"attempts": 1}, "$set": bson.M{"last_error": err.Error()}},
			)
			continue
		}

		now := time.Now()
		_, _ = coll.UpdateOne(ctx,
			bson.M{"_id": doc.ID},
			bson.M{"$set": bson.M{"published_at": now, "last_error": ""}},
		)
	}
}
