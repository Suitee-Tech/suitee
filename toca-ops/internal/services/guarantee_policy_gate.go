package services

import (
	"context"
	"log"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/clients"
)

// GuaranteePolicyReader resolves tenant guarantee policy (typically *clients.AuthClient).
type GuaranteePolicyReader interface {
	GetGuaranteePolicy(ctx context.Context, tenantID string) (clients.GuaranteePolicy, error)
}

func requiresActiveGuaranteeForKeys(ctx context.Context, reader GuaranteePolicyReader, tenantID string) bool {
	if reader == nil {
		return true
	}
	pol, err := reader.GetGuaranteePolicy(ctx, tenantID)
	if err != nil {
		log.Printf("WARN: guarantee policy unavailable for key gate tenant=%s (fail-closed): %v", tenantID, err)
		return true
	}
	return pol.RequireActiveForKeys
}

func parseEventTimestamp(raw string) (time.Time, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}, false
	}
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339} {
		if t, err := time.Parse(layout, raw); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}

// isGuaranteeEventStale returns true when both timestamps parse and incoming
// strictly precedes current, guarding against out-of-order RabbitMQ delivery.
func isGuaranteeEventStale(current, incoming string) bool {
	curT, curOK := parseEventTimestamp(current)
	incT, incOK := parseEventTimestamp(incoming)
	if !curOK || !incOK {
		return false
	}
	return incT.Before(curT)
}
