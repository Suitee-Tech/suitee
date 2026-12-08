package envelope_test

import (
	"testing"
	"time"

	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
)

func testEnvelopeWithSigners(status envelope.Status) *envelope.SignatureEnvelope {
	return &envelope.SignatureEnvelope{
		ID:                 "env-1",
		TenantID:           "tenant-1",
		ContractID:         "contract-1",
		ExternalEnvelopeID: "ext-1",
		Status:             status,
		Signers: []envelope.Signer{
			{
				SignerID:           "s-no-key",
				Name:               "Sem Chave",
				Email:              "nokey@example.com",
				ClicksignSignerKey: "",
				Status:             envelope.SignerStatusPending,
			},
			{
				SignerID:           "s-keyed",
				Name:               "Com Chave",
				Email:              "keyed@example.com",
				ClicksignSignerKey: "cs-key-1",
				Status:             envelope.SignerStatusPending,
			},
		},
	}
}

func TestMarkSignerSigned_RejectsEmptyClicksignKey(t *testing.T) {
	env := testEnvelopeWithSigners(envelope.StatusRunning)
	sig, allSigned := env.MarkSignerSigned("", time.Now())
	if sig != nil || allSigned {
		t.Fatalf("empty clicksignKey must never match signer, got sig=%+v allSigned=%v", sig, allSigned)
	}
	if env.Signers[0].Status != envelope.SignerStatusPending {
		t.Fatalf("empty-key signer status changed to %q", env.Signers[0].Status)
	}
}

func TestMarkSignerSignedByEmail_WorksWithoutClicksignKey(t *testing.T) {
	env := testEnvelopeWithSigners(envelope.StatusRunning)
	sig, allSigned := env.MarkSignerSignedByEmail("NOKEY@example.com", time.Now())
	if sig == nil || sig.SignerID != "s-no-key" {
		t.Fatalf("expected email fallback to match s-no-key, got %+v", sig)
	}
	if allSigned {
		t.Fatalf("expected allSigned=false while second signer is pending")
	}
	if env.Status != envelope.StatusPartiallySigned {
		t.Fatalf("expected PARTIALLY_SIGNED, got %s", env.Status)
	}
}

func TestEnvelopeTerminalStatesBlockMutations(t *testing.T) {
	for _, term := range []envelope.Status{
		envelope.StatusFinished,
		envelope.StatusRefused,
		envelope.StatusCanceled,
		envelope.StatusExpired,
		envelope.StatusError,
	} {
		t.Run(string(term), func(t *testing.T) {
			env := testEnvelopeWithSigners(term)
			if sig, all := env.MarkSignerSigned("cs-key-1", time.Now()); sig != nil || all {
				t.Fatalf("MarkSignerSigned mutated terminal envelope %s", term)
			}
			if sig, all := env.MarkSignerSignedByEmail("keyed@example.com", time.Now()); sig != nil || all {
				t.Fatalf("MarkSignerSignedByEmail mutated terminal envelope %s", term)
			}
			if sig := env.MarkRefused("cs-key-1", "late"); sig != nil || env.Status != term {
				t.Fatalf("MarkRefused mutated terminal envelope %s -> %s", term, env.Status)
			}
			env.MarkCanceled()
			if env.Status != term {
				t.Fatalf("MarkCanceled mutated terminal envelope %s -> %s", term, env.Status)
			}
			env.MarkExpired(time.Now())
			if env.Status != term {
				t.Fatalf("MarkExpired mutated terminal envelope %s -> %s", term, env.Status)
			}
		})
	}
}

func TestMarkRefused_EmptyKeyDoesNotRefuseSigners(t *testing.T) {
	env := testEnvelopeWithSigners(envelope.StatusRunning)
	sig := env.MarkRefused("", "envelope aborted")
	if sig != nil {
		t.Fatalf("empty key must not match a signer, got %+v", sig)
	}
	if env.Status != envelope.StatusRefused {
		t.Fatalf("expected StatusRefused, got %s", env.Status)
	}
	if env.Signers[0].Status != envelope.SignerStatusPending {
		t.Fatalf("empty-key signer must remain PENDING, got %s", env.Signers[0].Status)
	}
}
