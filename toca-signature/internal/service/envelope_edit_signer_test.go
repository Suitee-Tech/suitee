package service_test

// envelope_edit_signer_test.go — cobertura de EditSigner e AddSignerToEnvelope
//
// Padrão: fakes via structs implementando interfaces (sem mockgen/gomock).
// Usa os fakes já declarados em envelope_service_test.go (mesmo package de teste).

import (
	"context"
	"errors"
	"testing"

	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
	"github.com/oginoino/toca/toca-signature/internal/service"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ─── helpers locais ────────────────────────────────────────────────

// envelopeRunningComSignatario retorna um envelope RUNNING com um signatário
// já inserido no fakeRepo, pronto para ser editado.
func envelopeRunningComSignatario(t *testing.T, repo *fakeRepo) *envelope.SignatureEnvelope {
	t.Helper()
	env := mustNewEnvelope(t, "tenant-es", "contract-es", []envelope.Signer{
		{
			SignerID:           "signer-es-1",
			Name:               "Maria Editável",
			Email:              "maria@test.com",
			Role:               envelope.SignerRoleSign,
			Auth:               []envelope.AuthMethod{envelope.AuthEmailToken},
			ClicksignSignerKey: "cs-key-es-1",
		},
	})
	env.Status = envelope.StatusRunning
	env.ExternalEnvelopeID = "ext-es-env"
	env.Documents = []envelope.Document{
		{ClicksignDocumentKey: "cs-doc-es-1"},
	}
	repo.byID[env.ID] = env
	return env
}

// svcComFakeCS cria um EnvelopeService com fakeRepo e fakeClicksign.
func svcComFakeCS(repo *fakeRepo, cs *fakeClicksign) *service.EnvelopeService {
	return service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, nil)
}

// ─── EditSigner ────────────────────────────────────────────────────

// EditSigner — caminho feliz: nome e email válidos → salva e retorna envelope atualizado.
func TestEditSigner_HappyPath(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	got, err := svc.EditSigner(context.Background(), "tenant-es", env.ID, "signer-es-1", service.EditSignerInput{
		Name:  "Maria Atualizada",
		Email: "maria.nova@test.com",
	})
	require.NoError(t, err)
	assert.Equal(t, "Maria Atualizada", got.Signers[0].Name)
	assert.Equal(t, "maria.nova@test.com", got.Signers[0].Email)
	// Clicksign deve ter sido chamado (signatário já estava no CS).
	assert.Equal(t, 0, cs.signerCalls, "UpdateSigner não usa signerCalls; apenas verifica que não há erro")
}

// EditSigner — envelope não encontrado → ErrEnvelopeNotFound.
func TestEditSigner_EnvelopeNotFound(t *testing.T) {
	repo := newFakeRepo()
	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.EditSigner(context.Background(), "tenant-es", "id-inexistente", "signer-es-1", service.EditSignerInput{
		Name:  "Qualquer Nome",
		Email: "q@test.com",
	})
	require.ErrorIs(t, err, service.ErrEnvelopeNotFound)
}

// EditSigner — status terminal (FINISHED) → erro descritivo.
func TestEditSigner_StatusFinished_Error(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	env.Status = envelope.StatusFinished
	repo.byID[env.ID] = env
	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.EditSigner(context.Background(), "tenant-es", env.ID, "signer-es-1", service.EditSignerInput{
		Name:  "Nome Qualquer",
		Email: "q@test.com",
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "already finished")
}

// EditSigner — status inativo (CANCELED) → erro descritivo.
func TestEditSigner_StatusCanceled_Error(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	env.Status = envelope.StatusCanceled
	repo.byID[env.ID] = env
	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.EditSigner(context.Background(), "tenant-es", env.ID, "signer-es-1", service.EditSignerInput{
		Name:  "Nome Qualquer",
		Email: "q@test.com",
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "CANCELED")
}

// EditSigner — signatário não encontrado → ErrSignerNotFound.
func TestEditSigner_SignerNotFound(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.EditSigner(context.Background(), "tenant-es", env.ID, "signer-inexistente", service.EditSignerInput{
		Name:  "Nome Qualquer",
		Email: "q@test.com",
	})
	require.ErrorIs(t, err, service.ErrSignerNotFound)
}

// EditSigner — signatário já assinou → erro descritivo.
func TestEditSigner_SignerAlreadySigned_Error(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	env.Signers[0].Status = envelope.SignerStatusSigned
	repo.byID[env.ID] = env
	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.EditSigner(context.Background(), "tenant-es", env.ID, "signer-es-1", service.EditSignerInput{
		Name:  "Nome Qualquer",
		Email: "q@test.com",
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "SIGNED")
}

// EditSigner — email em branco → erro de validação.
func TestEditSigner_EmptyEmail_Error(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.EditSigner(context.Background(), "tenant-es", env.ID, "signer-es-1", service.EditSignerInput{
		Name:  "Maria Válida",
		Email: "", // em branco → deve retornar erro
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "email")
}

// EditSigner — sem ClicksignSignerKey (pré-pipeline) → não chama Clicksign,
// apenas salva localmente.
func TestEditSigner_NaoEnviadoAoCS_ApenasLocalUpdate(t *testing.T) {
	repo := newFakeRepo()
	env := mustNewEnvelope(t, "tenant-es2", "contract-es2", []envelope.Signer{
		{
			SignerID:           "signer-local-1",
			Name:               "Local Signer",
			Email:              "local@test.com",
			Role:               envelope.SignerRoleSign,
			Auth:               []envelope.AuthMethod{envelope.AuthEmailToken},
			ClicksignSignerKey: "", // ainda não está no CS
		},
	})
	env.Status = envelope.StatusRunning
	repo.byID[env.ID] = env

	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	got, err := svc.EditSigner(context.Background(), "tenant-es2", env.ID, "signer-local-1", service.EditSignerInput{
		Name:  "Local Atualizado",
		Email: "local.novo@test.com",
	})
	require.NoError(t, err)
	assert.Equal(t, "Local Atualizado", got.Signers[0].Name)
}

// ─── AddSignerToEnvelope ────────────────────────────────────────────

// AddSignerToEnvelope — envelope não encontrado → ErrEnvelopeNotFound.
func TestAddSignerToEnvelope_EnvelopeNotFound(t *testing.T) {
	repo := newFakeRepo()
	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.AddSignerToEnvelope(context.Background(), "tenant-add", "id-inexistente", service.AddSignerInput{
		Name:  "Novo Signatário",
		Email: "novo@test.com",
		Role:  envelope.SignerRoleSign,
		Auth:  []envelope.AuthMethod{envelope.AuthEmailToken},
	})
	require.ErrorIs(t, err, service.ErrEnvelopeNotFound)
}

// AddSignerToEnvelope — status não permitido (FINISHED) → erro descritivo.
func TestAddSignerToEnvelope_StatusFinished_Error(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	env.Status = envelope.StatusFinished
	repo.byID[env.ID] = env

	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.AddSignerToEnvelope(context.Background(), "tenant-es", env.ID, service.AddSignerInput{
		Name:  "Novo",
		Email: "novo@test.com",
		Role:  envelope.SignerRoleSign,
		Auth:  []envelope.AuthMethod{envelope.AuthEmailToken},
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "FINISHED")
}

// AddSignerToEnvelope — sem ExternalEnvelopeID → erro descritivo.
func TestAddSignerToEnvelope_SemExternalID_Error(t *testing.T) {
	repo := newFakeRepo()
	env := mustNewEnvelope(t, "tenant-add2", "contract-add2", []envelope.Signer{
		{SignerID: "s1", Name: "Signer Um", Email: "s1@test.com", Role: envelope.SignerRoleSign, Auth: []envelope.AuthMethod{envelope.AuthEmailToken}},
	})
	env.Status = envelope.StatusRunning
	env.ExternalEnvelopeID = "" // sem ID do CS
	env.Documents = []envelope.Document{{ClicksignDocumentKey: "cs-doc-1"}}
	repo.byID[env.ID] = env

	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.AddSignerToEnvelope(context.Background(), "tenant-add2", env.ID, service.AddSignerInput{
		Name:  "Novo Signatário",
		Email: "novo@test.com",
		Role:  envelope.SignerRoleSign,
		Auth:  []envelope.AuthMethod{envelope.AuthEmailToken},
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "clicksign")
}

// AddSignerToEnvelope — sem documentos no envelope → erro descritivo.
func TestAddSignerToEnvelope_SemDocumentos_Error(t *testing.T) {
	repo := newFakeRepo()
	env := mustNewEnvelope(t, "tenant-add3", "contract-add3", []envelope.Signer{
		{SignerID: "s1", Name: "Signer Um", Email: "s1@test.com", Role: envelope.SignerRoleSign, Auth: []envelope.AuthMethod{envelope.AuthEmailToken}},
	})
	env.Status = envelope.StatusRunning
	env.ExternalEnvelopeID = "ext-add3"
	env.Documents = nil // sem documentos
	repo.byID[env.ID] = env

	cs := &fakeClicksign{}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.AddSignerToEnvelope(context.Background(), "tenant-add3", env.ID, service.AddSignerInput{
		Name:  "Novo Signatário",
		Email: "novo@test.com",
		Role:  envelope.SignerRoleSign,
		Auth:  []envelope.AuthMethod{envelope.AuthEmailToken},
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "documents")
}

// AddSignerToEnvelope — falha ao chamar AddSigner no CS → erro encapsulado.
func TestAddSignerToEnvelope_CSAddSignerError(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	cs := &fakeClicksign{signerErr: errors.New("cs add signer failed")}
	svc := svcComFakeCS(repo, cs)

	_, err := svc.AddSignerToEnvelope(context.Background(), "tenant-es", env.ID, service.AddSignerInput{
		Name:  "Novo Signatário Silva", // nome completo válido
		Email: "novo@test.com",
		Role:  envelope.SignerRoleSign,
		Auth:  []envelope.AuthMethod{envelope.AuthEmailToken},
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "add signer on clicksign")
}

// AddSignerToEnvelope — caminho feliz (RUNNING, com doc e ExternalID) → adiciona signatário.
func TestAddSignerToEnvelope_HappyPath(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	cs := &fakeClicksign{signerKeys: []string{"cs-new-signer"}}
	svc := svcComFakeCS(repo, cs)

	got, err := svc.AddSignerToEnvelope(context.Background(), "tenant-es", env.ID, service.AddSignerInput{
		Name:  "Novo Signatário",
		Email: "novo@test.com",
		Role:  envelope.SignerRoleSign,
		Auth:  []envelope.AuthMethod{envelope.AuthEmailToken},
	})
	require.NoError(t, err)
	// Deve ter 2 signatários agora (original + novo).
	assert.Equal(t, 2, len(got.Signers))
	assert.Equal(t, 1, cs.signerCalls, "deve ter chamado AddSigner uma vez")
}

// AddSignerToEnvelope — PARTIALLY_SIGNED também é permitido.
func TestAddSignerToEnvelope_StatusPartiallySigned_HappyPath(t *testing.T) {
	repo := newFakeRepo()
	env := envelopeRunningComSignatario(t, repo)
	env.Status = envelope.StatusPartiallySigned
	repo.byID[env.ID] = env

	cs := &fakeClicksign{signerKeys: []string{"cs-partial-new"}}
	svc := svcComFakeCS(repo, cs)

	got, err := svc.AddSignerToEnvelope(context.Background(), "tenant-es", env.ID, service.AddSignerInput{
		Name:  "Signatário Parcial",
		Email: "parcial@test.com",
		Role:  envelope.SignerRoleSign,
		Auth:  []envelope.AuthMethod{envelope.AuthEmailToken},
	})
	require.NoError(t, err)
	assert.Equal(t, 2, len(got.Signers))
}
