package privacy

import (
	"context"
	"errors"
	"testing"
	"time"

	pkgcrypto "github.com/oginoino/toca/pkg/crypto"
)

func TestRedisVaultStore_CASConflictAndSessionMergeRecovery(t *testing.T) {
	ctx := context.Background()
	key, err := pkgcrypto.NewRandomKey()
	if err != nil {
		t.Fatalf("NewRandomKey: %v", err)
	}
	kv := &stubRedisKV{data: map[string]string{}, counts: map[string]int64{}}
	store, err := newRedisVaultStoreWithKV(kv, key, time.Hour)
	if err != nil {
		t.Fatalf("newRedisVaultStoreWithKV: %v", err)
	}
	scope := Scope{TenantID: "t1", AccountID: "a1", ConversationID: "conv-cas"}

	sessA, err := NewSession(ctx, store, scope)
	if err != nil {
		t.Fatalf("NewSession A: %v", err)
	}
	sessB, err := NewSession(ctx, store, scope)
	if err != nil {
		t.Fatalf("NewSession B: %v", err)
	}

	_ = sessA.TokenizeJSON(map[string]any{"email": "ana@cariri.com.br"}, "lead")
	if err := sessA.Save(ctx); err != nil {
		t.Fatalf("sessA.Save: %v", err)
	}

	// Direct store.Save using stale version must fail closed with ErrVaultConflict.
	staleState, _ := store.Load(ctx, scope)
	staleCopy := cloneVaultState(staleState)
	staleCopy.casEnv = "stale-env"
	if err := store.Save(ctx, scope, staleCopy); !errors.Is(err, ErrVaultConflict) {
		t.Fatalf("expected ErrVaultConflict on stale CAS, got %v", err)
	}

	// Session.Save reloads remote state on CAS conflict, merges entries, and persists both.
	_ = sessB.TokenizeJSON(map[string]any{"phone": "(11) 98888-7777"}, "lead")
	if err := sessB.Save(ctx); err != nil {
		t.Fatalf("sessB.Save merge recovery failed: %v", err)
	}

	reloaded, err := NewSession(ctx, store, scope)
	if err != nil {
		t.Fatalf("reload: %v", err)
	}
	if _, err := reloaded.Reveal(ctx, "«PII:EMAIL:1»"); err != nil {
		t.Fatalf("sessA entry lost during concurrent Save: %v", err)
	}
	if _, err := reloaded.Reveal(ctx, "«PII:FONE:1»"); err != nil {
		t.Fatalf("sessB entry missing after CAS merge: %v", err)
	}
}

func TestVaultStore_TryClaimActionAtomic(t *testing.T) {
	ctx := context.Background()
	store := NewMemoryVaultStore()
	scope := Scope{TenantID: "t1", AccountID: "a1", ConversationID: "conv-claim"}

	ok1, err := store.TryClaimAction(ctx, scope, "call_1", time.Minute)
	if err != nil || !ok1 {
		t.Fatalf("first claim must succeed: ok=%v err=%v", ok1, err)
	}
	ok2, err := store.TryClaimAction(ctx, scope, "call_1", time.Minute)
	if err != nil || ok2 {
		t.Fatalf("duplicate concurrent claim must fail: ok=%v err=%v", ok2, err)
	}
}

func TestMaskArgsForPersistence_MasksNestedVaultTokens(t *testing.T) {
	sess := NewEphemeralSession()
	_ = sess.TokenizeJSON(map[string]any{"name": "Bruno Cariri"}, "lead")

	masked := sess.MaskArgsForPersistence(map[string]any{
		"name": "«PII:NOME:1»",
		"nested": map[string]any{
			"notes": "Contato com «PII:NOME:1»",
		},
	})
	nested := masked["nested"].(map[string]any)
	if notes, _ := nested["notes"].(string); notes != "Contato com B*** C***" {
		t.Fatalf("expected nested vault token masked to Contato com B*** C***, got %q", notes)
	}
}
