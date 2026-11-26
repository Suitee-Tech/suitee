package service_test

// envelope_refresh_test.go — cobertura de RefreshSignedDocumentURL.
//
// Padrão: fakes via structs implementando interfaces (sem mockgen/gomock).

import (
	"context"
	"testing"

	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
	"github.com/oginoino/toca/toca-signature/internal/service"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// RefreshSignedDocumentURL — tenantID vazio → erro de validação.
func TestRefreshSignedDocumentURL_EmptyTenant(t *testing.T) {
	repo := newFakeRepo()
	cs := &fakeClicksign{}
	svc := service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, nil)

	_, err := svc.RefreshSignedDocumentURL(context.Background(), "", "contract-1")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "required")
}

// RefreshSignedDocumentURL — contractID vazio → erro de validação.
func TestRefreshSignedDocumentURL_EmptyContractID(t *testing.T) {
	repo := newFakeRepo()
	cs := &fakeClicksign{}
	svc := service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, nil)

	_, err := svc.RefreshSignedDocumentURL(context.Background(), "tenant-1", "")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "required")
}

// RefreshSignedDocumentURL — envelope não encontrado → ErrEnvelopeNotFound.
func TestRefreshSignedDocumentURL_EnvelopeNotFound(t *testing.T) {
	repo := newFakeRepo()
	cs := &fakeClicksign{}
	svc := service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, nil)

	_, err := svc.RefreshSignedDocumentURL(context.Background(), "tenant-1", "contract-nao-existe")
	require.ErrorIs(t, err, service.ErrEnvelopeNotFound)
}

// RefreshSignedDocumentURL — envelope sem ExternalEnvelopeID → retorna string vazia sem erro.
func TestRefreshSignedDocumentURL_SemExternalID(t *testing.T) {
	repo := newFakeRepo()
	env := mustNewEnvelope(t, "tenant-ref", "contract-ref", []envelope.Signer{
		{SignerID: "s1", Name: "Signer Um Silva", Email: "s1@test.com", Role: envelope.SignerRoleSign, Auth: []envelope.AuthMethod{envelope.AuthEmailToken}},
	})
	env.ExternalEnvelopeID = "" // sem ID do CS
	repo.byContract["contract-ref"] = env

	cs := &fakeClicksign{}
	svc := service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, nil)

	url, err := svc.RefreshSignedDocumentURL(context.Background(), "tenant-ref", "contract-ref")
	require.NoError(t, err)
	assert.Empty(t, url)
}

// RefreshSignedDocumentURL — envelope com ExternalEnvelopeID mas sem docs na CS
// (ListDocuments retorna lista vazia) → retorna string vazia sem erro.
func TestRefreshSignedDocumentURL_ComExternalID_SemDocs(t *testing.T) {
	repo := newFakeRepo()
	env := mustNewEnvelope(t, "tenant-ref2", "contract-ref2", []envelope.Signer{
		{SignerID: "s1", Name: "Signer Um Silva", Email: "s1@test.com", Role: envelope.SignerRoleSign, Auth: []envelope.AuthMethod{envelope.AuthEmailToken}},
	})
	env.ExternalEnvelopeID = "ext-ref2"
	repo.byContract["contract-ref2"] = env

	// listDocsResponse nil → retorna lista vazia → signedDocURL = ""
	cs := &fakeClicksign{listDocsResponse: nil}
	svc := service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, nil)

	url, err := svc.RefreshSignedDocumentURL(context.Background(), "tenant-ref2", "contract-ref2")
	require.NoError(t, err)
	assert.Empty(t, url)
}
