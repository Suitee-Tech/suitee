package service_test

// envelope_resend_test.go — casos adicionais de ResendNotification e
// AddSignerToEnvelope para elevar cobertura de internal/service para ≥ 55%.
//
// Padrão: fakes via structs implementando interfaces (sem mockgen/gomock).

import (
	"context"
	"errors"
	"testing"

	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
	"github.com/oginoino/toca/toca-signature/internal/service"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ─── ResendNotification — caminhos não cobertos ────────────────────

// ResendNotification — envelope sem ExternalEnvelopeID → erro descritivo.
func TestResendNotification_SemExternalID(t *testing.T) {
	repo := newFakeRepo()
	env := mustNewEnvelope(t, "tenant-rn", "contract-rn", []envelope.Signer{
		{SignerID: "s1", Name: "Signer Um Silva", Email: "s1@test.com", Role: envelope.SignerRoleSign, Auth: []envelope.AuthMethod{envelope.AuthEmailToken}},
	})
	env.Status = envelope.StatusRunning
	env.ExternalEnvelopeID = "" // sem ID do CS
	repo.byID[env.ID] = env

	cs := &fakeClicksign{}
	svc := service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, nil)

	_, err := svc.ResendNotification(context.Background(), "tenant-rn", env.ID, "")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "clicksign")
}

// ResendNotification — signatário já assinou → erro descritivo.
func TestResendNotification_SignerAlreadySigned(t *testing.T) {
	repo := newFakeRepo()
	env := mustNewEnvelope(t, "tenant-rn2", "contract-rn2", []envelope.Signer{
		{SignerID: "s1", Name: "Signer Um Silva", Email: "s1@test.com", Role: envelope.SignerRoleSign,
			Auth: []envelope.AuthMethod{envelope.AuthEmailToken}, ClicksignSignerKey: "cs-key-s1",
			Status: envelope.SignerStatusSigned},
	})
	env.Status = envelope.StatusRunning
	env.ExternalEnvelopeID = "ext-rn2"
	repo.byID[env.ID] = env

	cs := &fakeClicksign{}
	svc := service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, nil)

	_, err := svc.ResendNotification(context.Background(), "tenant-rn2", env.ID, "s1")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "already signed")
}

// ResendNotification — signatário sem ClicksignSignerKey → erro descritivo.
func TestResendNotification_SignerSemCSKey(t *testing.T) {
	repo := newFakeRepo()
	env := mustNewEnvelope(t, "tenant-rn3", "contract-rn3", []envelope.Signer{
		{SignerID: "s1", Name: "Signer Um Silva", Email: "s1@test.com", Role: envelope.SignerRoleSign,
			Auth:               []envelope.AuthMethod{envelope.AuthEmailToken},
			ClicksignSignerKey: ""}, // sem CS key
	})
	env.Status = envelope.StatusRunning
	env.ExternalEnvelopeID = "ext-rn3"
	repo.byID[env.ID] = env

	cs := &fakeClicksign{}
	svc := service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, nil)

	_, err := svc.ResendNotification(context.Background(), "tenant-rn3", env.ID, "s1")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "no clicksign key")
}

// ResendNotification — envelope em status PENDING → erro descritivo.
func TestResendNotification_StatusPending_Error(t *testing.T) {
	repo := newFakeRepo()
	env := mustNewEnvelope(t, "tenant-rn4", "contract-rn4", []envelope.Signer{
		{SignerID: "s1", Name: "Signer Um Silva", Email: "s1@test.com", Role: envelope.SignerRoleSign,
			Auth: []envelope.AuthMethod{envelope.AuthEmailToken}},
	})
	// Status PENDING é o default de mustNewEnvelope — não permite resend
	env.ExternalEnvelopeID = "ext-rn4"
	repo.byID[env.ID] = env

	cs := &fakeClicksign{}
	svc := service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, nil)

	_, err := svc.ResendNotification(context.Background(), "tenant-rn4", env.ID, "")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "PENDING")
}

// ─── AddSignerToEnvelope — caminhos adicionais ───────────────────

// AddSignerToEnvelope — falha ao notificar novo signatário (ResendNotification) → erro.
func TestAddSignerToEnvelope_ResendError(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	// Status RUNNING → resend é chamado; fazemos resend falhar
	cs := &fakeClicksign{
		signerKeys: []string{"cs-new-signer"},
		resendErr:  errors.New("resend notification failed"),
	}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.AddSignerToEnvelope(context.Background(), "tenant-es", env.ID, service.AddSignerInput{
		Name:  "Novo Signatário Silva",
		Email: "novo@test.com",
		Role:  envelope.SignerRoleSign,
		Auth:  []envelope.AuthMethod{envelope.AuthEmailToken},
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "notify new signer")
}

// AddSignerToEnvelope — falha ao salvar no repo → erro encapsulado.
func TestAddSignerToEnvelope_RepoUpdateError(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	env.Status = envelope.StatusDraft // DRAFT → sem resend; vai direto para Update
	repo.byID[env.ID] = env
	repo.updateErr = errors.New("postgres unavailable")

	cs := &fakeClicksign{signerKeys: []string{"cs-new-signer"}}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.AddSignerToEnvelope(context.Background(), "tenant-es", env.ID, service.AddSignerInput{
		Name:  "Novo Signatário Silva",
		Email: "novo@test.com",
		Role:  envelope.SignerRoleSign,
		Auth:  []envelope.AuthMethod{envelope.AuthEmailToken},
	})
	require.Error(t, err)
}

// ─── EditSigner — atualização de repo com erro ────────────────────

// EditSigner — repo.Update falha → erro retornado.
func TestEditSigner_RepoUpdateError(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	repo.updateErr = errors.New("postgres unavailable")
	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.EditSigner(context.Background(), "tenant-es", env.ID, "signer-es-1", service.EditSignerInput{
		Name:  "Maria Atualizada",
		Email: "maria.nova@test.com",
	})
	require.Error(t, err)
}

// ─── Reconcile — casos adicionais ────────────────────────────────

// Reconcile — envelope não encontrado → ErrEnvelopeNotFound.
func TestReconcile_EnvelopeNotFound(t *testing.T) {
	repo := newFakeRepo()
	cs := &fakeClicksign{}
	svc := service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, nil)

	_, err := svc.Reconcile(context.Background(), "tenant-rec", "id-inexistente")
	require.ErrorIs(t, err, service.ErrEnvelopeNotFound)
}

// ReconcileServiceScope — envelope não encontrado → ErrEnvelopeNotFound.
func TestReconcileServiceScope_EnvelopeNotFound(t *testing.T) {
	repo := newFakeRepo()
	cs := &fakeClicksign{}
	svc := service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, nil)

	_, err := svc.ReconcileServiceScope(context.Background(), "tenant-rec", "id-inexistente")
	require.ErrorIs(t, err, service.ErrEnvelopeNotFound)
}
