package events

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/validation"
	amqp "github.com/rabbitmq/amqp091-go"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type dlqEventDoc struct {
	DLQ        string     `bson:"dlq"`
	Queue      string     `bson:"queue"`
	Event      string     `bson:"event"`
	MessageID  string     `bson:"message_id"`
	TenantID   string     `bson:"tenant_id,omitempty"`
	Payload    string     `bson:"payload"`
	Reason     string     `bson:"reason,omitempty"`
	DeathCount int64      `bson:"death_count,omitempty"`
	ReceivedAt time.Time  `bson:"received_at"`
	ReplayedAt *time.Time `bson:"replayed_at,omitempty"`
}

func (b *RabbitMQEventBus) startDLQConsumer(queueName string, eventName string) error {
	b.mu.Lock()
	defer b.mu.Unlock()

	if b.channel == nil {
		return fmt.Errorf("rabbitmq channel not initialized")
	}

	dlqName := queueName + ".dlq"
	if queueName == "" {
		dlqName = eventName + ".dlq"
	}

	if _, ok := b.dlqStarted[dlqName]; ok {
		return nil
	}
	b.dlqStarted[dlqName] = struct{}{}

	msgs, err := b.channel.Consume(
		dlqName,
		"",
		false,
		false,
		false,
		false,
		nil,
	)
	if err != nil {
		delete(b.dlqStarted, dlqName)
		return err
	}

	go func() {
		for d := range msgs {
			if b.db == nil {
				log.Printf("DLQ message received but no MongoDB configured (dlq=%s event=%s)", dlqName, eventName)
				_ = d.Ack(false)
				continue
			}

			tenantID, _ := d.Headers["tenant_id"].(string)
			reason, deathCount := parseXDeath(d.Headers["x-death"])
			msgID := d.MessageId
			if msgID == "" {
				msgID = fmt.Sprintf("delivery-%d", d.DeliveryTag)
			}

			doc := dlqEventDoc{
				DLQ:        dlqName,
				Queue:      queueName,
				Event:      eventName,
				MessageID:  msgID,
				TenantID:   tenantID,
				Payload:    string(d.Body),
				Reason:     reason,
				DeathCount: deathCount,
				ReceivedAt: time.Now(),
			}

			coll := b.db.Collection("dlq_events")
			filter := bson.M{"dlq": dlqName, "message_id": msgID}
			update := bson.M{"$setOnInsert": doc}
			opts := options.UpdateOne().SetUpsert(true)
			res, err := coll.UpdateOne(context.Background(), filter, update, opts)
			if err != nil {
				log.Printf("Failed to persist DLQ message (dlq=%s event=%s id=%s): %v", dlqName, eventName, msgID, err)
				_ = d.Nack(false, true)
				continue
			}

			if res.UpsertedID != nil {
				metrics.IncDLQMessagesTotal(eventName)
				log.Printf("DLQ persisted (dlq=%s event=%s id=%s reason=%s)", dlqName, eventName, msgID, reason)
			}

			_ = d.Ack(false)
		}
	}()

	return nil
}

func parseXDeath(v interface{}) (string, int64) {
	arr, ok := v.([]interface{})
	if !ok || len(arr) == 0 {
		return "", 0
	}
	table, ok := arr[0].(amqp.Table)
	if !ok {
		return "", 0
	}
	reason, _ := table["reason"].(string)
	var count int64
	switch c := table["count"].(type) {
	case int64:
		count = c
	case int32:
		count = int64(c)
	case int:
		count = int64(c)
	}
	return reason, count
}

func (b *RabbitMQEventBus) publishRaw(ctx context.Context, routingKey string, body []byte, tenantID string, msgID string) error {
	b.mu.Lock()
	defer b.mu.Unlock()

	if b.channel == nil {
		return fmt.Errorf("rabbitmq channel not initialized")
	}

	headers := amqp.Table{}
	if tenantID != "" {
		headers["tenant_id"] = tenantID
	}

	return b.channel.PublishWithContext(ctx,
		ExchangeName,
		routingKey,
		false,
		false,
		amqp.Publishing{
			ContentType:  "application/json",
			Body:         body,
			Timestamp:    time.Now(),
			Type:         routingKey,
			DeliveryMode: amqp.Persistent,
			Headers:      headers,
			MessageId:    msgID,
		},
	)
}

func RegisterDLQAdminRoutes(r *gin.Engine, bus *RabbitMQEventBus) {
	if r == nil || bus == nil {
		return
	}

	admin := r.Group("/admin")
	admin.Use(auth.RequireInternalKey())
	admin.POST("/dlq/:event/replay", func(c *gin.Context) {
		type reqBody struct {
			Limit int `json:"limit"`
		}
		var body reqBody
		if !validation.BindJSONOptional(c, &body) {
			return
		}
		limit := body.Limit
		if limit <= 0 {
			limit = 10
		}
		if limit > 500 {
			limit = 500
		}

		if bus.db == nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": "dlq storage not configured"})
			return
		}

		eventName := c.Param("event")
		if eventName == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "event is required"})
			return
		}

		coll := bus.db.Collection("dlq_events")
		cur, err := coll.Find(
			c.Request.Context(),
			bson.M{"event": eventName, "replayed_at": bson.M{"$exists": false}},
			options.Find().SetSort(bson.D{{Key: "received_at", Value: 1}}).SetLimit(int64(limit)),
		)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
		defer cur.Close(c.Request.Context())

		replayed := 0
		for cur.Next(c.Request.Context()) {
			var doc dlqEventDoc
			if err := cur.Decode(&doc); err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}

			if err := bus.publishRaw(c.Request.Context(), doc.Event, []byte(doc.Payload), doc.TenantID, doc.MessageID); err != nil {
				c.JSON(http.StatusBadGateway, gin.H{"error": err.Error(), "replayed": replayed})
				return
			}

			now := time.Now()
			_, err := coll.UpdateOne(c.Request.Context(),
				bson.M{"dlq": doc.DLQ, "message_id": doc.MessageID},
				bson.M{"$set": bson.M{"replayed_at": now}},
			)
			if err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error(), "replayed": replayed})
				return
			}
			replayed++
		}
		if err := cur.Err(); err != nil && err != mongo.ErrNoDocuments {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error(), "replayed": replayed})
			return
		}

		c.JSON(http.StatusOK, gin.H{"replayed": replayed})
	})
}
