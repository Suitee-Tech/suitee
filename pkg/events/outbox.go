package events

import (
	"context"
	"fmt"
)

func (b *RabbitMQEventBus) ensureOutboxIndexes() {
	// Not implemented in postgres pilot
}

func (b *RabbitMQEventBus) EnqueueOutbox(ctx context.Context, event Event) (string, error) {
	// Not implemented in postgres pilot
	return "", fmt.Errorf("outbox not implemented in pg pilot")
}

func (b *RabbitMQEventBus) startOutboxPublisher() {
	// Not implemented in postgres pilot
}
