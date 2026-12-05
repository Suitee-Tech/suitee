package events

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events/contracts"
)

type stubOutboxEvent struct {
	name    string
	payload any
}

func (e stubOutboxEvent) EventID() string  { return "evt-1" }
func (e stubOutboxEvent) Name() string     { return e.name }
func (e stubOutboxEvent) Payload() any     { return e.payload }

func TestTenantIDForOutbox(t *testing.T) {
	t.Run("prefers context tenant over payload", func(t *testing.T) {
		ctx := pkgctx.WithTenantID(context.Background(), "tenant-ctx")
		evt := contracts.ContractSignedEvent{
			Data: contracts.ContractSignedEventPayload{TenantID: "tenant-struct"},
		}
		raw, _ := json.Marshal(evt.Payload())
		if got := tenantIDForOutbox(ctx, evt, raw); got != "tenant-ctx" {
			t.Fatalf("got %q, want tenant-ctx", got)
		}
	})

	t.Run("extracts tenant_id from typed contract struct payload", func(t *testing.T) {
		evt := contracts.ContractSignedEvent{
			Data: contracts.ContractSignedEventPayload{TenantID: "tenant-struct"},
		}
		raw, _ := json.Marshal(evt.Payload())
		if got := tenantIDForOutbox(context.Background(), evt, raw); got != "tenant-struct" {
			t.Fatalf("got %q, want tenant-struct", got)
		}
	})

	t.Run("extracts tenant_id from map payload", func(t *testing.T) {
		evt := stubOutboxEvent{name: "lead.created", payload: map[string]any{"tenant_id": "tenant-map"}}
		raw, _ := json.Marshal(evt.Payload())
		if got := tenantIDForOutbox(context.Background(), evt, raw); got != "tenant-map" {
			t.Fatalf("got %q, want tenant-map", got)
		}
	})
}

func TestOutboxClaimQueryUsesSkipLockedAndLease(t *testing.T) {
	upper := strings.ToUpper(outboxClaimQuery)
	if !strings.Contains(upper, "FOR UPDATE SKIP LOCKED") {
		t.Fatalf("outboxClaimQuery missing FOR UPDATE SKIP LOCKED:\n%s", outboxClaimQuery)
	}
	if !strings.Contains(outboxClaimQuery, "next_attempt_at = NOW() + INTERVAL") {
		t.Fatalf("outboxClaimQuery missing claim lease update:\n%s", outboxClaimQuery)
	}
}
