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

type dlqEventDoc struct {
	DLQ        string     `json:"dlq"`
	Queue      string     `json:"queue"`
	Event      string     `json:"event"`
	MessageID  string     `json:"message_id"`
	TenantID   string     `json:"tenant_id,omitempty"`
	Payload    string     `json:"payload"`
	Reason     string     `json:"reason,omitempty"`
	DeathCount int64      `json:"death_count"`
	ReceivedAt time.Time  `json:"received_at"`
	ReplayedAt *time.Time `json:"replayed_at,omitempty"`
}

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

			// NOVO: Integração com Postgres
			if b.pgDB != nil {
				// To be implemented na migration do pg
			}

			log.Printf("DLQ: Logged message %s from %s", d.MessageId, dlqName)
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
		"toca_events",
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
		// Not implemented in postgres pilot
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})
}
