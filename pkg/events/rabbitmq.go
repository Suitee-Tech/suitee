package events

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/google/uuid"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/metrics"
	amqp "github.com/rabbitmq/amqp091-go"
)

const (
	ExchangeName = "toca.events"
	ExchangeType = "topic"

	DLXExchangeName = "toca.events.dlx"

	reconnectDelay = 3 * time.Second
	maxRetries     = 10
)

// subscription holds info needed to re-subscribe after reconnect
type subscription struct {
	queueName string
	eventName string
	handler   EventHandler
}

// RabbitMQEventBus implements EventBus interface using RabbitMQ
type RabbitMQEventBus struct {
	conn          *amqp.Connection
	channel       *amqp.Channel
	uri           string
	pgDB          *database.PostgresDB // NOVO: Suporte a Postgres
	mu            sync.Mutex
	subscriptions []subscription
	dlqStarted    map[string]struct{}
	closed        bool
	closeCh       chan struct{}
}

// NewRabbitMQEventBusPG creates a new RabbitMQEventBus using Postgres
func NewRabbitMQEventBusPG(uri string, pgDB *database.PostgresDB) (*RabbitMQEventBus, error) {
	bus := &RabbitMQEventBus{
		uri:        uri,
		pgDB:       pgDB,
		closeCh:    make(chan struct{}),
		dlqStarted: make(map[string]struct{}),
	}

	if err := bus.connect(); err != nil {
		log.Printf("Warning: failed to connect to RabbitMQ initially: %v. Will retry in background.", err)
	}

	go bus.monitorConnection()

	if pgDB != nil {
		bus.startOutboxPublisher()
	}

	return bus, nil
}

func (b *RabbitMQEventBus) Channel() *amqp.Channel {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.channel
}

func (b *RabbitMQEventBus) connect() error {
	conn, err := amqp.Dial(b.uri)
	if err != nil {
		return fmt.Errorf("failed to connect to RabbitMQ: %w", err)
	}

	ch, err := conn.Channel()
	if err != nil {
		conn.Close()
		return fmt.Errorf("failed to open a channel: %w", err)
	}

	// Declare main exchange
	err = ch.ExchangeDeclare(
		ExchangeName, // name
		ExchangeType, // type
		true,         // durable
		false,        // auto-deleted
		false,        // internal
		false,        // no-wait
		nil,          // arguments
	)
	if err != nil {
		ch.Close()
		conn.Close()
		return fmt.Errorf("failed to declare exchange: %w", err)
	}

	// Declare dead-letter exchange
	err = ch.ExchangeDeclare(
		DLXExchangeName, // name
		"topic",         // type
		true,            // durable
		false,           // auto-deleted
		false,           // internal
		false,           // no-wait
		nil,             // arguments
	)
	if err != nil {
		ch.Close()
		conn.Close()
		return fmt.Errorf("failed to declare DLX exchange: %w", err)
	}

	b.conn = conn
	b.channel = ch
	return nil
}

func (b *RabbitMQEventBus) monitorConnection() {
	for {
		select {
		case <-b.closeCh:
			return
		default:
		}

		if b.conn == nil || b.conn.IsClosed() {
			b.reconnect()
			continue
		}

		// Wait for connection close notification
		connClose := b.conn.NotifyClose(make(chan *amqp.Error, 1))
		select {
		case <-b.closeCh:
			return
		case err := <-connClose:
			if err != nil {
				log.Printf("RabbitMQ connection lost: %v. Reconnecting...", err)
				b.reconnect()
			}
		}
	}
}

func (b *RabbitMQEventBus) reconnect() {
	for i := 0; i < maxRetries; i++ {
		select {
		case <-b.closeCh:
			return
		default:
		}

		log.Printf("RabbitMQ reconnect attempt %d/%d", i+1, maxRetries)

		b.mu.Lock()
		err := b.connect()
		if err != nil {
			b.mu.Unlock()
			log.Printf("RabbitMQ reconnect failed: %v", err)
			time.Sleep(reconnectDelay * time.Duration(i+1))
			continue
		}

		// Re-subscribe all existing subscriptions
		for _, sub := range b.subscriptions {
			if err := b.setupSubscription(sub.queueName, sub.eventName, sub.handler); err != nil {
				log.Printf("Failed to re-subscribe to %s: %v", sub.eventName, err)
			}
		}
		b.mu.Unlock()

		log.Println("RabbitMQ reconnected successfully")
		return
	}

	log.Printf("RabbitMQ reconnect failed after %d attempts", maxRetries)
}

// Close closes the connection and channel
func (b *RabbitMQEventBus) Close() {
	b.mu.Lock()
	defer b.mu.Unlock()

	b.closed = true
	close(b.closeCh)

	if b.channel != nil {
		b.channel.Close()
	}
	if b.conn != nil {
		b.conn.Close()
	}
}

// Publish publishes an event to the exchange
func (b *RabbitMQEventBus) Publish(ctx context.Context, event Event) error {
	b.mu.Lock()
	defer b.mu.Unlock()

	if b.channel == nil {
		return fmt.Errorf("rabbitmq channel not initialized")
	}

	body, err := json.Marshal(event.Payload())
	if err != nil {
		return fmt.Errorf("failed to marshal event payload: %w", err)
	}

	// Extract tenant_id from payload for AMQP header propagation
	headers := amqp.Table{}
	if tenantID, err := pkgctx.GetTenantID(ctx); err == nil && tenantID != "" {
		headers["tenant_id"] = tenantID
	} else {
		// Fallback: try to extract from payload
		if payloadMap, ok := event.Payload().(map[string]interface{}); ok {
			if tid, ok := payloadMap["tenant_id"].(string); ok {
				headers["tenant_id"] = tid
			}
		}
	}

	msgID := ""
	if event.EventID() != "" {
		msgID = event.EventID()
	} else {
		msgID = uuid.NewString()
	}

	err = b.channel.PublishWithContext(ctx,
		ExchangeName, // exchange
		event.Name(), // routing key
		false,        // mandatory
		false,        // immediate
		amqp.Publishing{
			ContentType:  "application/json",
			Body:         body,
			Timestamp:    time.Now(),
			Type:         event.Name(),
			DeliveryMode: amqp.Persistent,
			Headers:      headers,
			MessageId:    msgID,
		})

	if err != nil {
		return fmt.Errorf("failed to publish a message: %w", err)
	}

	return nil
}

func (b *RabbitMQEventBus) Subscribe(eventName string, handler EventHandler) error {
	// Create a temporary, auto-deleted queue for basic subscribe
	q, err := b.channel.QueueDeclare(
		"",    // random name
		false, // not durable
		true,  // delete when unused
		true,  // exclusive
		false, // no-wait
		nil,   // arguments
	)
	if err != nil {
		return fmt.Errorf("failed to declare queue: %w", err)
	}

	if err := b.channel.QueueBind(
		q.Name,
		eventName,
		ExchangeName,
		false,
		nil,
	); err != nil {
		return fmt.Errorf("failed to bind queue: %w", err)
	}

	msgs, err := b.channel.Consume(
		q.Name,
		"",    // consumer tag
		false, // auto-ack
		true,  // exclusive
		false, // no-local
		false, // no-wait
		nil,   // args
	)
	if err != nil {
		return fmt.Errorf("failed to register consumer: %w", err)
	}

	go func() {
		for msg := range msgs {

			var payload interface{}
			if err := json.Unmarshal(msg.Body, &payload); err != nil {
				log.Printf("Error unmarshalling temporary event body: %v", err)
				_ = msg.Nack(false, true)
				continue
			}

			evt := &SimpleEvent{
				name:    eventName,
				payload: payload,
				id:      msg.MessageId,
			}

			if err := handler(context.Background(), evt); err != nil {
				log.Printf("Failed to handle temporary event: %v", err)
				_ = msg.Nack(false, true) // Requeue
			} else {
				_ = msg.Ack(false)
			}
		}
	}()

	return nil
}

// SubscribeWithQueue subscribes using a specific queue name for durability
func (b *RabbitMQEventBus) SubscribeWithQueue(queueName string, eventName string, handler EventHandler) error {
	b.mu.Lock()
	b.subscriptions = append(b.subscriptions, subscription{
		queueName: queueName,
		eventName: eventName,
		handler:   handler,
	})
	connected := b.channel != nil
	b.mu.Unlock()

	if !connected {
		log.Printf("RabbitMQ not connected yet, subscription to %s saved for later", eventName)
		return nil
	}

	return b.setupSubscription(queueName, eventName, handler)
}

func (b *RabbitMQEventBus) setupSubscription(queueName string, eventName string, handler EventHandler) error {
	b.mu.Lock()
	ch := b.channel
	b.mu.Unlock()
	if ch == nil {
		return fmt.Errorf("rabbitmq channel not initialized")
	}

	dlqName := queueName + ".dlq"
	if queueName == "" {
		dlqName = eventName + ".dlq"
	}

	// Declare dead-letter queue
	_, err := ch.QueueDeclare(
		dlqName, // name
		true,    // durable
		false,   // delete when unused
		false,   // exclusive
		false,   // no-wait
		nil,     // arguments
	)
	if err != nil {
		return fmt.Errorf("failed to declare DLQ: %w", err)
	}

	// Bind DLQ to DLX exchange
	err = ch.QueueBind(
		dlqName,         // queue name
		eventName,       // routing key
		DLXExchangeName, // exchange
		false,
		nil,
	)
	if err != nil {
		return fmt.Errorf("failed to bind DLQ: %w", err)
	}

	// Declare main queue with DLX configuration
	q, err := ch.QueueDeclare(
		queueName, // name (empty means auto-generated, but named is better for durability)
		true,      // durable
		false,     // delete when unused
		false,     // exclusive (false to allow reconnect)
		false,     // no-wait
		amqp.Table{
			"x-dead-letter-exchange": DLXExchangeName,
		},
	)
	if err != nil {
		return fmt.Errorf("failed to declare a queue: %w", err)
	}
	err = ch.QueueBind(
		q.Name,       // queue name
		eventName,    // routing key
		ExchangeName, // exchange
		false,
		nil,
	)
	if err != nil {
		return fmt.Errorf("failed to bind a queue: %w", err)
	}

	err = ch.Qos(1, 0, false)
	if err != nil {
		return fmt.Errorf("failed to set QoS: %w", err)
	}
	msgs, err := ch.Consume(
		q.Name, // queue
		"",     // consumer
		false,  // auto-ack (manual ack for reliability)
		false,  // exclusive
		false,  // no-local
		false,  // no-wait
		nil,    // args
	)
	if err != nil {
		return fmt.Errorf("failed to register a consumer: %w", err)
	}

	go func() {
		for d := range msgs {
			msgID := d.MessageId

			if msgID != "" && b.pgDB != nil {
				var exists int
				err := b.pgDB.QueryRowContext(
					context.Background(),
					"SELECT 1 FROM events.processed_events WHERE consumer = $1 AND message_id = $2",
					queueName,
					msgID,
				).Scan(&exists)
				if err == nil {
					log.Printf("Event %s (consumer=%s, ID: %s) already processed, skipping", eventName, queueName, msgID)
					_ = d.Ack(false)
					continue
				}
				if err != nil && !errors.Is(err, sql.ErrNoRows) {
					log.Printf("Error checking processed event %s (consumer=%s, ID: %s): %v", eventName, queueName, msgID, err)
					_ = d.Nack(false, true)
					continue
				}
			}

			var payload interface{}
			if err := json.Unmarshal(d.Body, &payload); err != nil {
				log.Printf("Error unmarshalling event body: %v", err)
				// Reject and send to DLQ
				_ = d.Nack(false, false)
				continue
			}

			evt := &SimpleEvent{
				name:    d.Type,
				payload: payload,
				id:      msgID,
			}

			// Build context with tenant_id from AMQP headers
			ctx := context.Background()
			if tid, ok := d.Headers["tenant_id"].(string); ok && tid != "" {
				ctx = pkgctx.WithTenantID(ctx, tid)
			}

			// Process message — wrap with metrics.ObserveEventHandlerDuration
			// so /metrics exposes p50/p99 latency per event name.
			start := time.Now()
			err := handler(ctx, evt)
			metrics.ObserveEventHandlerDuration(eventName, time.Since(start))
			if err != nil {
				log.Printf("Error handling event %s: %v", eventName, err)
				// Reject and send to DLQ
				_ = d.Nack(false, false)
				continue
			}

			if msgID != "" && b.pgDB != nil {
				res, err := b.pgDB.ExecContext(
					context.Background(),
					"INSERT INTO events.processed_events (consumer, message_id) VALUES ($1, $2) ON CONFLICT (consumer, message_id) DO NOTHING",
					queueName,
					msgID,
				)
				if err != nil {
					log.Printf("Error recording processed event %s (consumer=%s, ID: %s): %v", eventName, queueName, msgID, err)
					_ = d.Nack(false, true)
					continue
				}
				rowsAffected, _ := res.RowsAffected()
				if rowsAffected == 0 {
					_ = d.Ack(false)
					continue
				}
			}

			_ = d.Ack(false)
		}
	}()

	if err := b.startDLQConsumer(queueName, eventName); err != nil {
		log.Printf("Failed to start DLQ consumer for %s: %v", eventName, err)
	}

	return nil
}

func (b *RabbitMQEventBus) StartDLQConsumers() {
	b.mu.Lock()
	subs := make([]subscription, len(b.subscriptions))
	copy(subs, b.subscriptions)
	b.mu.Unlock()

	for _, sub := range subs {
		b.mu.Lock()
		connected := b.channel != nil
		b.mu.Unlock()
		if !connected {
			return
		}
		_ = b.startDLQConsumer(sub.queueName, sub.eventName)
	}
}

// SimpleEvent is a basic implementation of Event interface
type SimpleEvent struct {
	name    string
	payload interface{}
	id      string
}

func (e *SimpleEvent) Name() string {
	return e.name
}

func (e *SimpleEvent) Payload() interface{} {
	return e.payload
}

func (e *SimpleEvent) EventID() string {
	return e.id
}
