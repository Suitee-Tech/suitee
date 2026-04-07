package events

import "context"

// Event represents a domain event
type Event interface {
	EventID() string
	Name() string
	Payload() interface{}
}

// EventHandler handles an event
type EventHandler func(ctx context.Context, event Event) error

// EventBus defines the interface for publishing and subscribing to events
type EventBus interface {
	Publish(ctx context.Context, event Event) error
	Subscribe(eventName string, handler EventHandler) error
	SubscribeWithQueue(queueName string, eventName string, handler EventHandler) error
}
