package events

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
)

const (
	ExchangeName = "toca.events"
	ExchangeType = "topic"
)

// RabbitMQEventBus implements EventBus interface using RabbitMQ
type RabbitMQEventBus struct {
	conn    *amqp.Connection
	channel *amqp.Channel
	uri     string
}

// NewRabbitMQEventBus creates a new RabbitMQEventBus
func NewRabbitMQEventBus(uri string) (*RabbitMQEventBus, error) {
	conn, err := amqp.Dial(uri)
	if err != nil {
		return nil, fmt.Errorf("failed to connect to RabbitMQ: %w", err)
	}

	ch, err := conn.Channel()
	if err != nil {
		return nil, fmt.Errorf("failed to open a channel: %w", err)
	}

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
		return nil, fmt.Errorf("failed to declare an exchange: %w", err)
	}

	return &RabbitMQEventBus{
		conn:    conn,
		channel: ch,
		uri:     uri,
	}, nil
}

// Close closes the connection and channel
func (b *RabbitMQEventBus) Close() {
	if b.channel != nil {
		b.channel.Close()
	}
	if b.conn != nil {
		b.conn.Close()
	}
}

// Publish publishes an event to the exchange
func (b *RabbitMQEventBus) Publish(ctx context.Context, event Event) error {
	body, err := json.Marshal(event.Payload())
	if err != nil {
		return fmt.Errorf("failed to marshal event payload: %w", err)
	}

	err = b.channel.PublishWithContext(ctx,
		ExchangeName, // exchange
		event.Name(), // routing key
		false,        // mandatory
		false,        // immediate
		amqp.Publishing{
			ContentType: "application/json",
			Body:        body,
			Timestamp:   time.Now(),
			Type:        event.Name(),
		})

	if err != nil {
		return fmt.Errorf("failed to publish a message: %w", err)
	}

	return nil
}

// Subscribe subscribes to an event
func (b *RabbitMQEventBus) Subscribe(eventName string, handler EventHandler) error {
	q, err := b.channel.QueueDeclare(
		"",    // name (empty means random generated name)
		false, // durable
		true,  // delete when unused
		true,  // exclusive
		false, // no-wait
		nil,   // arguments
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

	msgs, err := b.channel.Consume(
		q.Name, // queue
		"",     // consumer
		true,   // auto-ack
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
			// Create a basic event implementation to pass to handler
			evt := &SimpleEvent{
				name:    d.Type,
				payload: d.Body, // Note: payload here is raw JSON bytes
			}

			// We need a way to unmarshal into the specific type expected by the handler.
			// However, the Event interface returns interface{}.
			// The handler usually knows what type to expect.
			// Let's modify the SimpleEvent to hold raw bytes and let the handler unmarshal,
			// or we need a registry of event types.
			// For simplicity in this step, we'll pass the raw bytes in a wrapper
			// and let the handler deal with unmarshalling, or improve this later.
			// Wait, the interface says Payload() interface{}.
			// Let's make a generic map[string]interface{} for now if possible,
			// or just pass the raw json.RawMessage.

			var payload interface{}
			if err := json.Unmarshal(d.Body, &payload); err != nil {
				log.Printf("Error unmarshalling event body: %v", err)
				continue
			}
			
			// Re-wrap to ensure it matches what was sent if possible, 
			// but JSON unmarshal to interface{} makes maps.
			// Ideally we should unmarshal to a struct. 
			// For now, let's stick to map[string]interface{} which is standard for JSON generic decoding.
			
			evt.payload = payload

			if err := handler(context.Background(), evt); err != nil {
				log.Printf("Error handling event %s: %v", eventName, err)
			}
		}
	}()

	return nil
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
