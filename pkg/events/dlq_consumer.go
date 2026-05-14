package events

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	amqp "github.com/rabbitmq/amqp091-go"
)

func (b *RabbitMQEventBus) startDLQConsumer(queueName, eventName string) error {
	dlqName := queueName + ".dlq"
	msgs, err := b.channel.Consume(
		dlqName,
		"",    // consumer tag
		false, // auto-ack
		false, // exclusive
		false, // no-local
		false, // no-wait
		nil,   // args
	)
	if err != nil {
		return fmt.Errorf("failed to register dlq consumer: %w", err)
	}

	go func() {
		for d := range msgs {
			var payload interface{}
			if err := json.Unmarshal(d.Body, &payload); err != nil {
				log.Printf("DLQ: Error unmarshalling event body from %s: %v", dlqName, err)
				_ = d.Ack(false) // Ack invalid message to discard it
				continue
			}

			if b.pgDB != nil {
				tenantID, _ := d.Headers["tenant_id"].(string)
				reason, deathCount := parseXDeath(d.Headers["x-death"])
				msgID := d.MessageId
				if msgID == "" {
					msgID = fmt.Sprintf("delivery-%d", d.DeliveryTag)
				}

				var tid interface{} = nil
				if tenantID != "" {
					tid = tenantID
				}

				query := `
					INSERT INTO events.dlq_events 
					(message_id, dlq_name, queue_name, event_name, tenant_id, payload, reason, death_count)
					VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
					ON CONFLICT (message_id, dlq_name) 
					DO UPDATE SET death_count = events.dlq_events.death_count + EXCLUDED.death_count, reason = EXCLUDED.reason
				`

				err := b.pgDB.ExecService(context.Background(), query,
					msgID, dlqName, queueName, eventName, tid, d.Body, reason, deathCount)

				if err != nil {
					log.Printf("DLQ: Failed to save message %s to Postgres: %v", msgID, err)
					_ = d.Nack(false, true)
					continue
				}
			}

			log.Printf("DLQ: Logged message %s from %s", d.MessageId, dlqName)
			_ = d.Ack(false)
		}
	}()

	return nil
}

func parseXDeath(xDeath interface{}) (reason string, count int64) {
	if deaths, ok := xDeath.([]interface{}); ok && len(deaths) > 0 {
		if death, ok := deaths[0].(amqp.Table); ok {
			if r, ok := death["reason"].(string); ok {
				reason = r
			}
			if c, ok := death["count"].(int64); ok {
				count = c
			} else if c2, ok := death["count"].(int32); ok {
				count = int64(c2)
			}
		}
	}
	return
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

// RegisterDLQAdminRoutes mounts /admin/events/dlq/* operational endpoints.
// The group requires the INTERNAL_API_KEY header (auth.RequireInternalKey()).
// Public path bypass via isPublicEndpoint("/admin/*") was removed — any
// service registering admin routes must apply its own auth at the group
// level. See pkg/auth/middleware.go for context.
func RegisterDLQAdminRoutes(r *gin.Engine, bus *RabbitMQEventBus) {
	if r == nil || bus == nil {
		return
	}

	admin := r.Group("/admin")
	admin.Use(auth.RequireInternalKey())
	admin.POST("/events/dlq/replay/:message_id", func(c *gin.Context) {
		if bus.pgDB == nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": "dlq storage disabled"})
			return
		}

		messageID := c.Param("message_id")
		if messageID == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "message_id required"})
			return
		}

		var eventName string
		var tenantID *string
		var payload []byte

		err := bus.pgDB.QueryServiceRow(c.Request.Context(), `
			SELECT event_name, tenant_id::text, payload
			FROM events.dlq_events
			WHERE message_id = $1
			ORDER BY received_at DESC
			LIMIT 1
		`, messageID).Scan(&eventName, &tenantID, &payload)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "dlq event not found"})
			return
		}

		tid := ""
		if tenantID != nil {
			tid = *tenantID
		}

		if err := bus.publishRaw(c.Request.Context(), eventName, payload, tid, messageID); err != nil {
			c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
			return
		}

		_ = bus.pgDB.ExecService(c.Request.Context(), `
			UPDATE events.dlq_events
			SET replayed_at = NOW()
			WHERE message_id = $1
		`, messageID)

		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})
}
