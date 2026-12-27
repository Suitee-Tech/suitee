package services_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	pkgevents "github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/guarantee"
	service "github.com/oginoino/toca/toca-deal/internal/services"
)

func TestTerminateContract_PopulatesGuaranteeClosureAndExplicitDepositFields(t *testing.T) {
	c := buildActiveContract(t)
	c.Type = contract.TypeLocacao
	c.SecurityDeposit = 0
	c.Guarantee = &guarantee.Snapshot{
		ID:               "g-1",
		Type:             guarantee.TypeCaucao,
		LegalCategory:    guarantee.LegalCaucao,
		Subtype:          guarantee.SubtypeDinheiro,
		WorkflowStatus:   guarantee.StatusGarantiaAtiva,
		PayoutMode:       guarantee.PayoutOwnPortfolio,
		TotalAmountCents: 600000, // R$ 6.000,00
	}
	repo := newTrackingContractRepo(c)
	bus := &capturingEventBus{}
	d, _ := deal.New(deal.TypeRent, "prop-1", "owner-1", "cust-1", "broker-1", 2000, "tenant-1")
	svc := service.NewContractService(repo, &mockDealRepo{d: d}, bus, nil)

	updated, err := svc.TerminateContract(context.Background(), "tenant-1", c.ID, service.TerminateContractRequest{
		Reason:                    "entrega de chaves",
		SecurityDepositReturn:     5500,
		SecurityDepositDeductions: 500,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if updated.Termination.SecurityDepositHeld != 6000 {
		t.Fatalf("SecurityDepositHeld = %v; want 6000", updated.Termination.SecurityDepositHeld)
	}
	if len(updated.Termination.GuaranteeClosureChecklist) == 0 {
		t.Fatalf("expected non-empty GuaranteeClosureChecklist")
	}

	evts := bus.eventsByName("contract.terminated")
	if len(evts) != 1 {
		t.Fatalf("expected 1 contract.terminated event, got %d", len(evts))
	}
	payload := evts[0].Payload().(pkgevents.ContractTerminatedEventPayload)
	if payload.SecurityDepositHeld != 6000 || payload.SecurityDepositReturn != 5500 || payload.SecurityDeposit != 5500 {
		t.Fatalf("unexpected deposit payload: %+v", payload)
	}
	if payload.Guarantee == nil || payload.Guarantee.Type != string(guarantee.TypeCaucao) {
		t.Fatalf("expected Guarantee payload on contract.terminated, got %+v", payload.Guarantee)
	}
}

func TestReadjustContract_SignalsGuaranteeRebalanceNeeded(t *testing.T) {
	c := buildActiveContract(t)
	c.Type = contract.TypeLocacao
	c.Value = 3000
	c.Guarantee = &guarantee.Snapshot{
		ID:             "g-seg",
		Type:           guarantee.TypeSeguroFianca,
		LegalCategory:  guarantee.LegalSeguroFianca,
		WorkflowStatus: guarantee.StatusGarantiaAtiva,
		PayoutMode:     guarantee.PayoutGuaranteed,
	}
	repo := newTrackingContractRepo(c)
	bus := &capturingEventBus{}
	svc := service.NewContractService(repo, &mockDealRepo{}, bus, nil)

	if _, err := svc.ReadjustContract(context.Background(), "tenant-1", c.ID, service.ReadjustContractRequest{
		NewValue:      3150,
		IndexName:     "IPCA",
		IndexValue:    5,
		EffectiveFrom: time.Now(),
	}); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	evts := bus.eventsByName("contract.readjusted")
	if len(evts) != 1 {
		t.Fatalf("expected 1 contract.readjusted event, got %d", len(evts))
	}
	payload := evts[0].Payload().(pkgevents.ContractReadjustedEventPayload)
	if !payload.GuaranteeRebalanceNeeded || payload.GuaranteeType != string(guarantee.TypeSeguroFianca) {
		t.Fatalf("expected GuaranteeRebalanceNeeded=true and SEGURO_FIANCA, got %+v", payload)
	}
}

func TestAmendContract_ClearSecurityDepositAndReleaseGuarantor(t *testing.T) {
	c := buildActiveContract(t)
	c.Type = contract.TypeLocacao
	c.SecurityDeposit = 4500
	c.Guarantee = &guarantee.Snapshot{
		ID:            "g-cauc",
		Type:          guarantee.TypeCaucao,
		LegalCategory: guarantee.LegalCaucao,
		Subtype:       guarantee.SubtypeDinheiro,
	}
	c.Signatories = []contract.Signatory{
		{ID: "s-1", Name: "Inquilino", Email: "inq@ex.com", Role: contract.RoleInquilino},
		{ID: "s-2", Name: "Fiador", Email: "fiador@ex.com", Role: contract.RoleFiador},
	}
	repo := newTrackingContractRepo(c)
	bus := &capturingEventBus{}
	svc := service.NewContractService(repo, &mockDealRepo{}, bus, nil)

	amendment, err := svc.AmendContract(context.Background(), "tenant-1", c.ID, service.AmendContractRequest{
		Reason:               "migração para seguro-fiança",
		ClearSecurityDeposit: true,
		Signatories: []contract.Signatory{
			{ID: "s-1", Name: "Inquilino", Email: "inq@ex.com", Role: contract.RoleInquilino},
		},
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if amendment.SecurityDeposit != 0 {
		t.Fatalf("expected amendment SecurityDeposit == 0, got %v", amendment.SecurityDeposit)
	}
	if amendment.Guarantee != nil {
		t.Fatalf("expected cleared CAUCAO/DINHEIRO snapshot on amendment, got %+v", amendment.Guarantee)
	}

	orig := repo.items[c.ID]
	if len(orig.Amendments) != 1 {
		t.Fatalf("expected 1 AmendmentEntry, got %d", len(orig.Amendments))
	}
	entry := orig.Amendments[0]
	if !entry.GuarantorReleased {
		t.Fatalf("expected GuarantorReleased=true")
	}
	if !strings.Contains(entry.GuaranteeDiff, "Caução encerrada") || !strings.Contains(entry.GuaranteeDiff, "Fiador(a) exonerado(a)") {
		t.Fatalf("unexpected GuaranteeDiff: %q", entry.GuaranteeDiff)
	}

	evts := bus.eventsByName("contract.amended")
	if len(evts) != 1 {
		t.Fatalf("expected 1 contract.amended event, got %d", len(evts))
	}
	payload := evts[0].Payload().(pkgevents.ContractAmendedEventPayload)
	if !payload.GuaranteeChanged || !payload.GuarantorReleased {
		t.Fatalf("expected GuaranteeChanged & GuarantorReleased on event, got %+v", payload)
	}
}

func TestAmendContract_EnforcesArt37AndDepositCapAndSyncsSnapshot(t *testing.T) {
	// 1. Reject security_deposit on SEGURO_FIANCA (Art. 37)
	cSeg := buildActiveContract(t)
	cSeg.Type = contract.TypeLocacao
	cSeg.Value = 3000
	cSeg.Guarantee = &guarantee.Snapshot{
		ID:             "g-seg",
		Type:           guarantee.TypeSeguroFianca,
		LegalCategory:  guarantee.LegalSeguroFianca,
		WorkflowStatus: guarantee.StatusGarantiaAtiva,
	}
	svcSeg := service.NewContractService(newTrackingContractRepo(cSeg), &mockDealRepo{}, &capturingEventBus{}, nil)
	if _, err := svcSeg.AmendContract(context.Background(), "tenant-1", cSeg.ID, service.AmendContractRequest{
		Reason:          "tentativa dupla garantia",
		SecurityDeposit: 3000,
	}); !errors.Is(err, guarantee.ErrArt37) {
		t.Fatalf("expected ErrArt37 for security_deposit on SEGURO_FIANCA, got %v", err)
	}

	// 2. Reject removing fiador while Guarantee.Type == FIADOR (Art. 37)
	cFia := buildActiveContract(t)
	cFia.Type = contract.TypeLocacao
	cFia.Value = 3000
	cFia.Guarantee = &guarantee.Snapshot{
		ID:             "g-fia",
		Type:           guarantee.TypeFiador,
		LegalCategory:  guarantee.LegalFianca,
		WorkflowStatus: guarantee.StatusGarantiaAtiva,
	}
	cFia.Signatories = []contract.Signatory{
		{ID: "s-1", Name: "Inquilino", Email: "inq@ex.com", Role: contract.RoleInquilino},
		{ID: "s-2", Name: "Fiador", Email: "fiador@ex.com", Role: contract.RoleFiador},
	}
	svcFia := service.NewContractService(newTrackingContractRepo(cFia), &mockDealRepo{}, &capturingEventBus{}, nil)
	if _, err := svcFia.AmendContract(context.Background(), "tenant-1", cFia.ID, service.AmendContractRequest{
		Reason: "remover fiador sem trocar garantia",
		Signatories: []contract.Signatory{
			{ID: "s-1", Name: "Inquilino", Email: "inq@ex.com", Role: contract.RoleInquilino},
		},
	}); !errors.Is(err, guarantee.ErrArt37) {
		t.Fatalf("expected ErrArt37 when removing fiador on FIADOR guarantee, got %v", err)
	}

	// 3. Reject CAUCAO:DINHEIRO exceeding 3x pure rent (Art. 38 § 2º) and sync snapshot when valid
	cCau := buildActiveContract(t)
	cCau.Type = contract.TypeLocacao
	cCau.Value = 3000
	cCau.SecurityDeposit = 6000
	cCau.Guarantee = &guarantee.Snapshot{
		ID:               "g-cau",
		Type:             guarantee.TypeCaucao,
		LegalCategory:    guarantee.LegalCaucao,
		Subtype:          guarantee.SubtypeDinheiro,
		TotalAmountCents: 600000,
		MoveInCents:      600000,
	}
	svcCau := service.NewContractService(newTrackingContractRepo(cCau), &mockDealRepo{}, &capturingEventBus{}, nil)
	if _, err := svcCau.AmendContract(context.Background(), "tenant-1", cCau.ID, service.AmendContractRequest{
		Reason:          "caução acima do teto",
		SecurityDeposit: 10000,
	}); !errors.Is(err, guarantee.ErrCapExceeded) {
		t.Fatalf("expected ErrCapExceeded, got %v", err)
	}
	amended, err := svcCau.AmendContract(context.Background(), "tenant-1", cCau.ID, service.AmendContractRequest{
		Reason:          "ajustar caução para 3x",
		SecurityDeposit: 9000,
	})
	if err != nil {
		t.Fatalf("unexpected error for valid 3x deposit amendment: %v", err)
	}
	if amended.Guarantee == nil || amended.Guarantee.TotalAmountCents != 900000 || amended.Guarantee.MoveInCents != 900000 {
		t.Fatalf("expected synced guarantee deposit cents=900000, got %+v", amended.Guarantee)
	}
}
