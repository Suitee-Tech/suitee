package events

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/google/uuid"
	pkgctx "github.com/oginoino/toca/pkg/context"
	amqp "github.com/rabbitmq/amqp091-go"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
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
	db            *mongo.Database
	mu            sync.Mutex
	subscriptions []subscription
	dlqStarted    map[string]struct{}
	closed        bool
	closeCh       chan struct{}
}

func (b *RabbitMQEventBus) Channel() *amqp.Channel {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.channel
}

// NewRabbitMQEventBus creates a new RabbitMQEventBus
func NewRabbitMQEventBus(uri string, db *mongo.Database) (*RabbitMQEventBus, error) {
	bus := &RabbitMQEventBus{
		uri:     uri,
		db:      db,
		closeCh: make(chan struct{}),
		dlqStarted: make(map[string]struct{}),
	}

	if err := bus.connect(); err != nil {
		log.Printf("Warning: failed to connect to RabbitMQ initially: %v. Will retry in background.", err)
		// We do not return nil here so the app can start without RabbitMQ and retry later
	}

	// Start reconnect monitor
	go bus.monitorConnection()

	// Ensure processed_events index for deduplication
	if db != nil {
		collection := db.Collection("processed_events")
		// 7 days TTL index
		indexModel := mongo.IndexModel{
			Keys: bson.D{{Key: "processed_at", Value: 1}},
			Options: options.Index().SetExpireAfterSeconds(int32(7 * 24 * 60 * 60)),
		}
		_, err := collection.Indexes().CreateOne(context.Background(), indexModel)
		if err != nil {
			log.Printf("Warning: failed to create processed_events TTL index: %v", err)
		}

		dlqCollection := db.Collection("dlq_events")
		_, _ = dlqCollection.Indexes().CreateOne(context.Background(), mongo.IndexModel{
			Keys: bson.D{{Key: "event", Value: 1}, {Key: "replayed_at", Value: 1}, {Key: "received_at", Value: 1}},
		})
		_, _ = dlqCollection.Indexes().CreateOne(context.Background(), mongo.IndexModel{
			Keys: bson.D{{Key: "dlq", Value: 1}, {Key: "message_id", Value: 1}},
			Options: options.Index().SetUnique(true),
		})
	}

	return bus, nil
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

// Subscribe subscribes to an event with a durable named queue and manual ack
func (b *RabbitMQEventBus) Subscribe(eventName string, handler EventHandler) error {
	return b.SubscribeWithQueue("", eventName, handler)
}

// SubscribeWithQueue subscribes using a specific queue name for durability
func (b *RabbitMQEventBus) SubscribeWithQueue(queueName string, eventName string, handler EventHandler) error {
	b.mu.Lock()
	defer b.mu.Unlock()

	// Always store subscription for reconnect/lazy connect
	b.subscriptions = append(b.subscriptions, subscription{
		queueName: queueName,
		eventName: eventName,
		handler:   handler,
	})

	if err := b.setupSubscription(queueName, eventName, handler); err != nil {
		if b.channel == nil {
			log.Printf("RabbitMQ not connected yet, subscription to %s saved for later", eventName)
			return nil
		}
		return err
	}

	return nil
}

func (b *RabbitMQEventBus) setupSubscription(queueName string, eventName string, handler EventHandler) error {
	if b.channel == nil {
		return fmt.Errorf("rabbitmq channel not initialized")
	}

	dlqName := queueName + ".dlq"
	if queueName == "" {
		dlqName = eventName + ".dlq"
	}

	// Declare dead-letter queue
	_, err := b.channel.QueueDeclare(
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
	err = b.channel.QueueBind(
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
	q, err := b.channel.QueueDeclare(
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

	err = b.channel.QueueBind(
		q.Name,       // queue name
		eventName,    // routing key
		ExchangeName, // exchange
		false,
		nil,
	)
	if err != nil {
		return fmt.Errorf("failed to bind a queue: %w", err)
	}

	// Set prefetch count to 1 for fair dispatch
	err = b.channel.Qos(1, 0, false)
	if err != nil {
		return fmt.Errorf("failed to set QoS: %w", err)
	}

	msgs, err := b.channel.Consume(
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

			if msgID != "" && b.db != nil {
				collection := b.db.Collection("processed_events")
				filter := bson.M{"_id": msgID}
				update := bson.M{"$setOnInsert": bson.M{"processed_at": time.Now()}}
				opts := options.UpdateOne().SetUpsert(true)
				res, err := collection.UpdateOne(context.Background(), filter, update, opts)
				if err != nil {
					log.Printf("Error checking deduplication for event %s (ID: %s): %v", eventName, msgID, err)
					d.Nack(false, true) // Requeue to try again
					continue
				}
				if res.UpsertedID == nil && res.MatchedCount > 0 {
					log.Printf("Event %s (ID: %s) already processed, skipping", eventName, msgID)
					d.Ack(false)
					continue
				}
			}

			var payload interface{}
			if err := json.Unmarshal(d.Body, &payload); err != nil {
				log.Printf("Error unmarshalling event body: %v", err)
				// Reject and send to DLQ
				d.Nack(false, false)
				continue
			}

			evt := &SimpleEvent{
				name:    d.Type,
				payload: payload,
			}

			// Build context with tenant_id from AMQP headers
			ctx := context.Background()
			if tid, ok := d.Headers["tenant_id"].(string); ok && tid != "" {
				ctx = pkgctx.WithTenantID(ctx, tid)
			}

			if err := handler(ctx, evt); err != nil {
				log.Printf("Error handling event %s: %v", eventName, err)
				// Reject and send to DLQ
				d.Nack(false, false)
				continue
			}

			// Acknowledge successful processing
			d.Ack(false)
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
}

func (e *SimpleEvent) Name() string {
	return e.name
}

func (e *SimpleEvent) Payload() interface{} {
	return e.payload
}

func (e *SimpleEvent) EventID() string {
	return ""
}
