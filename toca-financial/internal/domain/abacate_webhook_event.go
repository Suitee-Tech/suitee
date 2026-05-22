package domain

import "time"

// AbacateWebhookEvent is a persisted Abacate Pay webhook delivery. Every inbound
// webhook is stored before processing: the unique EventID makes retries
// idempotent and failed deliveries can be replayed from RawBody.
type AbacateWebhookEvent struct {
	ID           string
	EventID      string
	EventType    string
	APIVersion   int
	DevMode      bool
	TenantID     string
	RawBody      []byte
	Signature    string
	SourceIP     string
	Processed    bool
	ProcessError string
	ReceivedAt   time.Time
	ProcessedAt  *time.Time
}
