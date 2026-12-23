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

func TestSession_PromotesGenericChatSourceToDomainEntityAndCASMerge(t *testing.T) {
	sess := NewEphemeralSession()

	chatTok := sess.TokenizeText("Cadastrar contato contato@exemplo.com.br tel (11) 98888-3843", "chat", "")
	if chatTok == "" {
		t.Fatal("expected tokenized chat message")
	}
	emailEntry, err := sess.PeekRevealable("«PII:EMAIL:1»")
	if err != nil || emailEntry.TargetEntity != "chat" {
		t.Fatalf("expected initial chat targetEntity, got entry=%+v err=%v", emailEntry, err)
	}

	// Tool output returns same email/phone under domain entity "lead" with record ID.
	_ = sess.TokenizeJSON(map[string]any{
		"id":    "lead-promo-1",
		"email": "contato@exemplo.com.br",
		"phone": "+5511988883843",
	}, "lead")
	for _, tok := range []string{"«PII:EMAIL:1»", "«PII:FONE:1»"} {
		e, err := sess.PeekRevealable(tok)
		if err != nil {
			t.Fatalf("PeekRevealable(%s): %v", tok, err)
		}
		if e.TargetEntity != "lead" || e.TargetID != "lead-promo-1" {
			t.Fatalf("expected %s promoted to lead/lead-promo-1, got %q/%q", tok, e.TargetEntity, e.TargetID)
		}
	}

	// Later chat mention must NOT downgrade domain entity back to "chat".
	_ = sess.TokenizeText("Confira contato@exemplo.com.br", "chat", "")
	e, _ := sess.PeekRevealable("«PII:EMAIL:1»")
	if e.TargetEntity != "lead" || e.TargetID != "lead-promo-1" {
		t.Fatalf("domain entity was downgraded to %q/%q", e.TargetEntity, e.TargetID)
	}

	// CAS merge must also promote generic entry to domain entry.
	dst := cloneVaultState(sess.state)
	entry := dst.ByToken["«PII:EMAIL:1»"]
	entry.TargetEntity = "chat"
	entry.TargetID = ""
	dst.ByToken["«PII:EMAIL:1»"] = entry

	mergeVaultStatesLocked(dst, sess.state)
	if got := dst.ByToken["«PII:EMAIL:1»"]; got.TargetEntity != "lead" || got.TargetID != "lead-promo-1" {
		t.Fatalf("expected CAS merge promotion to lead/lead-promo-1, got %q/%q", got.TargetEntity, got.TargetID)
	}
}
