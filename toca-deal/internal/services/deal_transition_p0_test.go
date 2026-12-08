package services

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

func TestUpdateStatus_P0TransitionStateMachine(t *testing.T) {
	t.Run("cannot jump directly to CONVERTED from pre-CONTRACT stages", func(t *testing.T) {
		for _, from := range []deal.Status{
			deal.StatusNegotiation,
			deal.StatusProposal,
			deal.StatusAnalysis,
			deal.StatusCancelled,
		} {
			d := dealReadyForContract()
			d.Status = from
			svc := testService(d)
			_, err := svc.UpdateStatusTrusted(context.Background(), d.TenantID, d.ID, "", deal.StatusConverted, "user-1", "")
			if err == nil || err.Error() != "invalid status transition" {
				t.Fatalf("from=%s -> CONVERTED: expected invalid status transition, got %v", from, err)
			}
			if d.Status != from {
				t.Fatalf("from=%s mutated to %s", from, d.Status)
			}
		}
	})

	t.Run("CONVERTED is terminal and cannot regress or cancel", func(t *testing.T) {
		for _, target := range []deal.Status{
			deal.StatusNegotiation,
			deal.StatusProposal,
			deal.StatusAnalysis,
			deal.StatusContract,
			deal.StatusCancelled,
			deal.StatusConverted,
		} {
			d := dealReadyForContract()
			d.Status = deal.StatusConverted
			svc := testService(d)
			_, err := svc.UpdateStatusTrusted(context.Background(), d.TenantID, d.ID, "", target, "user-1", "")
			if err == nil || err.Error() != "invalid status transition" {
				t.Fatalf("CONVERTED -> %s: expected invalid status transition, got %v", target, err)
			}
		}
	})

	t.Run("CONTRACT cannot regress or cancel when signer already signed", func(t *testing.T) {
		d := dealReadyForContract()
		d.Status = deal.StatusContract
		d.Signers = []deal.Signer{
			{ID: "sig-1", Name: "Buyer", Email: "b@x.com", Role: deal.SignatoryRoleComprador, Status: deal.SignerStatusSigned},
		}
		svc := testService(d)
		for _, target := range []deal.Status{deal.StatusAnalysis, deal.StatusProposal, deal.StatusNegotiation, deal.StatusCancelled} {
			_, err := svc.UpdateStatusTrusted(context.Background(), d.TenantID, d.ID, "", target, "user-1", "")
			if !errors.Is(err, ErrDealLocked) {
				t.Fatalf("CONTRACT (signed signer) -> %s: expected ErrDealLocked, got %v", target, err)
			}
		}
	})

	t.Run("CONTRACT cannot regress when contract is SIGNED or locked", func(t *testing.T) {
		for _, cStatus := range []contract.Status{contract.StatusSigned, contract.StatusActive, contract.StatusPartiallySigned, contract.StatusPending} {
			d := dealReadyForContract()
			d.Status = deal.StatusContract
			cRepo := &projContractRepo{list: []*contract.Contract{{
				ID: "c-1", TenantID: d.TenantID, DealID: d.ID, Status: cStatus,
			}}}
			svc := NewDealService(newInMemoryDealRepo(d), nil, nil, nil, nil).WithContractRepo(cRepo)
			_, err := svc.UpdateStatusTrusted(context.Background(), d.TenantID, d.ID, "", deal.StatusAnalysis, "user-1", "")
			if !errors.Is(err, ErrDealLocked) {
				t.Fatalf("CONTRACT (%s contract) -> ANALYSIS: expected ErrDealLocked, got %v", cStatus, err)
			}
		}
	})

	t.Run("CONTRACT -> ANALYSIS allowed when only DRAFT contract exists", func(t *testing.T) {
		d := dealReadyForContract()
		d.Status = deal.StatusContract
		cRepo := &projContractRepo{list: []*contract.Contract{{
			ID: "c-draft", TenantID: d.TenantID, DealID: d.ID, Status: contract.StatusDraft,
		}}}
		svc := NewDealService(newInMemoryDealRepo(d), nil, nil, nil, nil).WithContractRepo(cRepo)
		got, err := svc.UpdateStatusAuthorized(context.Background(), d.TenantID, d.ID, "", deal.StatusAnalysis, "user-1", "", true)
		if err != nil {
			t.Fatalf("expected DRAFT regression to ANALYSIS to succeed, got %v", err)
		}
		if got.Status != deal.StatusAnalysis {
			t.Fatalf("expected ANALYSIS, got %s", got.Status)
		}
	})

	t.Run("CANCELLED -> NEGOTIATION allowed without signed contract but blocked if signed contract exists", func(t *testing.T) {
		dOpen := dealReadyForContract()
		dOpen.Status = deal.StatusCancelled
		svcOpen := testService(dOpen)
		got, err := svcOpen.UpdateStatusTrusted(context.Background(), dOpen.TenantID, dOpen.ID, "", deal.StatusNegotiation, "user-1", "reopen")
		if err != nil || got.Status != deal.StatusNegotiation {
			t.Fatalf("expected CANCELLED -> NEGOTIATION to succeed, got status=%v err=%v", got, err)
		}

		dSigned := dealReadyForContract()
		dSigned.Status = deal.StatusCancelled
		lockedAt := time.Now()
		cRepo := &projContractRepo{list: []*contract.Contract{{
			ID: "c-signed", TenantID: dSigned.TenantID, DealID: dSigned.ID, Status: contract.StatusSigned, SignatureLockedAt: &lockedAt,
		}}}
		svcSigned := NewDealService(newInMemoryDealRepo(dSigned), nil, nil, nil, nil).WithContractRepo(cRepo)
		if _, err := svcSigned.UpdateStatusTrusted(context.Background(), dSigned.TenantID, dSigned.ID, "", deal.StatusNegotiation, "user-1", ""); !errors.Is(err, ErrDealLocked) {
			t.Fatalf("expected ErrDealLocked reactivating deal with signed contract, got %v", err)
		}
	})

	t.Run("CONTRACT -> CONVERTED enforces high-value approval gate", func(t *testing.T) {
		orig := approvalThresholdBRL
		defer func() { approvalThresholdBRL = orig }()
		approvalThresholdBRL = 500_000

		d := dealReadyForContract()
		d.Status = deal.StatusContract
		d.Value = 800_000
		svc := testService(d)
		if _, err := svc.UpdateStatusAuthorized(context.Background(), d.TenantID, d.ID, "", deal.StatusConverted, "user-1", "", false); !errors.Is(err, ErrApprovalRequired) {
			t.Fatalf("expected ErrApprovalRequired converting high-value deal without deals:approve, got %v", err)
		}
	})
}

func TestAddBrokerParticipation_P0EnforcesSplitAndLockRules(t *testing.T) {
	ctx := context.Background()

	t.Run("rejects CONVERTED and CANCELLED deals without mutating", func(t *testing.T) {
		for _, status := range []deal.Status{deal.StatusConverted, deal.StatusCancelled} {
			d := dealWithSplit([]deal.BrokerParticipation{
				{BrokerID: "broker-old", Role: deal.BrokerRoleFechamento, Percentage: 100},
			})
			d.Status = status
			svc := testService(d)

			_, err := svc.AddBrokerParticipation(ctx, d.TenantID, d.ID, "", "broker-old", deal.BrokerRoleFechamento, 0, 100)
			if !errors.Is(err, ErrSplitLockedAfterSigned) {
				t.Fatalf("status=%s: expected ErrSplitLockedAfterSigned, got %v", status, err)
			}
		}
	})

	t.Run("rejects sum != 100 without mutating", func(t *testing.T) {
		d := dealWithSplit([]deal.BrokerParticipation{
			{BrokerID: "b1", Role: deal.BrokerRoleCaptador, Percentage: 60},
		})
		svc := splitService(d, &fakeCrossTenant{brokers: map[string]struct{}{"b1": {}, "b2": {}}})

		_, err := svc.AddBrokerParticipation(ctx, d.TenantID, d.ID, "", "b2", deal.BrokerRoleFechamento, 0, 50)
		if !errors.Is(err, ErrInvalidSplitSum) {
			t.Fatalf("expected ErrInvalidSplitSum for 60+50=110, got %v", err)
		}
		if len(d.BrokerParticipations) != 1 {
			t.Fatalf("deal was mutated on rejected AddBrokerParticipation: %+v", d.BrokerParticipations)
		}
	})

	t.Run("rejects negative percentage or negative commission", func(t *testing.T) {
		d := dealWithSplit(nil)
		svc := testService(d)
		if _, err := svc.AddBrokerParticipation(ctx, d.TenantID, d.ID, "", "b1", deal.BrokerRoleFechamento, -100, 100); !errors.Is(err, ErrInvalidCommissionPercentage) {
			t.Fatalf("expected ErrInvalidCommissionPercentage for negative commission, got %v", err)
		}
		if _, err := svc.AddBrokerParticipation(ctx, d.TenantID, d.ID, "", "b1", deal.BrokerRoleFechamento, 0, -10); !errors.Is(err, ErrInvalidSplitSum) {
			t.Fatalf("expected ErrInvalidSplitSum for negative percentage, got %v", err)
		}
	})

	t.Run("rejects broker outside tenant", func(t *testing.T) {
		d := dealWithSplit(nil)
		svc := splitService(d, &fakeCrossTenant{brokers: map[string]struct{}{"b1": {}}})
		_, err := svc.AddBrokerParticipation(ctx, d.TenantID, d.ID, "", "foreign-broker", deal.BrokerRoleFechamento, 0, 100)
		if !errors.Is(err, ErrBrokerNotInTenant) {
			t.Fatalf("expected ErrBrokerNotInTenant, got %v", err)
		}
	})

	t.Run("accepts complementary participation summing 100%", func(t *testing.T) {
		d := dealWithSplit([]deal.BrokerParticipation{
			{BrokerID: "b1", Role: deal.BrokerRoleCaptador, Percentage: 40},
		})
		svc := splitService(d, &fakeCrossTenant{brokers: map[string]struct{}{"b1": {}, "b2": {}}})
		got, err := svc.AddBrokerParticipation(ctx, d.TenantID, d.ID, "", "b2", deal.BrokerRoleFechamento, 0, 60)
		if err != nil {
			t.Fatalf("expected valid complementary add, got %v", err)
		}
		if len(got.BrokerParticipations) != 2 {
			t.Fatalf("expected 2 participations, got %d", len(got.BrokerParticipations))
		}
	})
}
