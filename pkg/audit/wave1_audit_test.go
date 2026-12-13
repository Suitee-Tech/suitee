package audit

import (
	"context"
	"testing"

	pkgctx "github.com/oginoino/toca/pkg/context"
)

func TestResolveAuditActor_InternalAndServiceNonUUIDSafe(t *testing.T) {
	meta := map[string]any{}
	actorType, aid := resolveAuditActor(pkgctx.WithUserType(context.Background(), "service"), "internal", meta)
	if actorType != "service" {
		t.Fatalf("actorType = %q, want service", actorType)
	}
	if aid != nil {
		t.Fatalf("aid = %v, want nil for non-UUID service actor", aid)
	}
	if meta["actor_ref"] != "internal" {
		t.Fatalf("actor_ref = %v, want internal", meta["actor_ref"])
	}

	userID := "11111111-1111-4111-8111-111111111111"
	userMeta := map[string]any{}
	actorType, aid = resolveAuditActor(context.Background(), userID, userMeta)
	if actorType != "user" || aid != userID {
		t.Fatalf("valid UUID user actor = (%q, %v), want (%q, %q)", actorType, aid, "user", userID)
	}
	if _, exists := userMeta["actor_ref"]; exists {
		t.Fatalf("valid UUID should not pollute actor_ref: %#v", userMeta)
	}
}
