package services_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	service "github.com/oginoino/toca/toca-deal/internal/services"
)

type casContractRepo struct {
	*mockContractRepo
	forceConflict bool
}

func (r *casContractRepo) UpdateIfUnchanged(ctx context.Context, c *contract.Contract, expected time.Time) error {
	if r.forceConflict {
		return contract.ErrConcurrentModification
	}
	return r.mockContractRepo.UpdateIfUnchanged(ctx, c, expected)
}

func TestUpdateContract_RejectsSignedTerminalAndArbitraryStatus(t *testing.T) {
	for _, st := range []contract.Status{contract.StatusSigned, contract.StatusActive, contract.StatusSuperseded, contract.StatusExpired, contract.StatusTerminated} {
		c := sampleSignedContract()
		c.Status = st
		c.SignatureLockedAt = nil
		svc, _ := newSvc(t, c, &recordingBus{})

		_, err := svc.UpdateContract(context.Background(), "tenant-1", c.ID, &contract.CreateContractRequest{Value: 9999})
		if !errors.Is(err, service.ErrContractLockedForSignature) {
			t.Errorf("status=%s: UpdateContract() error = %v, want ErrContractLockedForSignature", st, err)
		}
	}

	// DRAFT cannot jump directly to SIGNED or ACTIVE via UpdateContract.
	for _, target := range []contract.Status{contract.StatusSigned, contract.StatusActive, contract.StatusTerminated, contract.Status("BOGUS")} {
		c := sampleSignedContract()
		c.Status = contract.StatusDraft
		c.SignatureLockedAt = nil
		svc, _ := newSvc(t, c, &recordingBus{})

		_, err := svc.UpdateContract(context.Background(), "tenant-1", c.ID, &contract.CreateContractRequest{Status: target})
		if !errors.Is(err, service.ErrContractLockedForSignature) {
			t.Errorf("target=%s: UpdateContract() error = %v, want ErrContractLockedForSignature", target, err)
		}
	}

	// Locked DRAFT must also reject edits.
	c := sampleSignedContract()
	c.Status = contract.StatusDraft
	now := time.Now()
	c.SignatureLockedAt = &now
	svc, _ := newSvc(t, c, &recordingBus{})
	if _, err := svc.UpdateContract(context.Background(), "tenant-1", c.ID, &contract.CreateContractRequest{Value: 1234}); !errors.Is(err, service.ErrContractLockedForSignature) {
		t.Fatalf("locked draft error = %v, want ErrContractLockedForSignature", err)
	}
}

func TestUpdateContract_And_SignContract_UseCAS(t *testing.T) {
	c := sampleSignedContract()
	c.Status = contract.StatusDraft
	c.SignatureLockedAt = nil
	repo := &casContractRepo{mockContractRepo: &mockContractRepo{c: c}, forceConflict: true}
	svc := service.NewContractService(repo, &mockDealRepo{}, &mockEventBus{}, nil)

	if _, err := svc.UpdateContract(context.Background(), "tenant-1", c.ID, &contract.CreateContractRequest{Value: 5000}); !errors.Is(err, contract.ErrConcurrentModification) {
		t.Fatalf("UpdateContract CAS conflict error = %v, want ErrConcurrentModification", err)
	}

	c2 := c12Contract()
	c2.Status = contract.StatusPending
	c2.SignatureLockedAt = nil
	d2, _ := deal.New(deal.TypeRent, "prop-1", "owner-1", "cust-1", "broker-1", 2500, "tenant-1")
	d2.ID = c2.DealID
	repo2 := &casContractRepo{mockContractRepo: &mockContractRepo{c: c2}, forceConflict: true}
	svc2 := service.NewContractService(repo2, &mockDealRepo{d: d2}, &recordingBus{}, nil)
	if _, err := svc2.SignContract(context.Background(), "tenant-1", c2.ID, "signer-da-vitima", "sig", service.SignerIdentity{AccountID: "signer-da-vitima"}); !errors.Is(err, contract.ErrConcurrentModification) {
		t.Fatalf("SignContract CAS conflict error = %v, want ErrConcurrentModification", err)
	}
}

func TestSignContract_RejectsLockedAndClosedContracts(t *testing.T) {
	cLocked := c12Contract()
	now := time.Now()
	cLocked.SignatureLockedAt = &now
	svcLocked := service.NewContractService(&mockContractRepo{c: cLocked}, &mockDealRepo{}, &recordingBus{}, nil)
	if _, err := svcLocked.SignContract(context.Background(), "tenant-1", cLocked.ID, "signer-da-vitima", "sig", service.SignerIdentity{AccountID: "signer-da-vitima"}); !errors.Is(err, service.ErrContractLockedForSignature) {
		t.Fatalf("locked contract SignContract error = %v, want ErrContractLockedForSignature", err)
	}

	cTerm := c12Contract()
	cTerm.Status = contract.StatusTerminated
	svcTerm := service.NewContractService(&mockContractRepo{c: cTerm}, &mockDealRepo{}, &recordingBus{}, nil)
	if _, err := svcTerm.SignContract(context.Background(), "tenant-1", cTerm.ID, "signer-da-vitima", "sig", service.SignerIdentity{AccountID: "signer-da-vitima"}); !errors.Is(err, service.ErrContractLockedForSignature) {
		t.Fatalf("terminated contract SignContract error = %v, want ErrContractLockedForSignature", err)
	}
}

func TestDocumentService_PersistSignedContractPDF_BlocksSSRF(t *testing.T) {
	svc := service.NewDocumentService(&fakeDocumentRepo{}, &fakeStorage{}).WithVirusScanner(&fakeVirusScanner{clean: true})
	for _, target := range []string{"http://127.0.0.1:8080/signed.pdf", "http://169.254.169.254/latest/meta-data/"} {
		err := svc.PersistSignedContractPDF(context.Background(), "tenant-1", "contract-1", target)
		if !errors.Is(err, clients.ErrSSRFBlocked) {
			t.Errorf("target=%q error = %v, want ErrSSRFBlocked", target, err)
		}
	}
}
