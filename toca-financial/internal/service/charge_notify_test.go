package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

type stubCommClient struct {
	emailCalls  []clients.SendNotificationRequest
	pushCalls   []clients.PushNotificationRequest
	emailErr    error
	pushErr     error
}

func (s *stubCommClient) SendNotification(_ context.Context, req clients.SendNotificationRequest) error {
	s.emailCalls = append(s.emailCalls, req)
	return s.emailErr
}

func (s *stubCommClient) PushInAppNotification(_ context.Context, accountID string, req clients.PushNotificationRequest) error {
	s.pushCalls = append(s.pushCalls, req)
	return s.pushErr
}

type stubCrmClient struct {
	lead *clients.LeadDTO
	err  error
}

func (s *stubCrmClient) GetLead(_ context.Context, _, _ string) (*clients.LeadDTO, error) {
	if s.err != nil {
		return nil, s.err
	}
	return s.lead, nil
}

func newPendingCharge(t *testing.T) *charge.Charge {
	t.Helper()
	c, err := charge.New("contract-1", "tenant-party-1", "owner-1", "prop-1", "tenant-1", charge.TypeRent, "Aluguel março", "2026-03", 1500.0, time.Now().AddDate(0, 0, 5))
	if err != nil {
		t.Fatalf("failed to build charge: %v", err)
	}
	return c
}

func TestChargeService_Notify_emailAndInApp(t *testing.T) {
	c := newPendingCharge(t)
	repo := &mockChargeRepo{ch: c}
	svc := NewChargeService(repo, nil, nil)
	comm := &stubCommClient{}
	crm := &stubCrmClient{lead: &clients.LeadDTO{ID: "tenant-party-1", Name: "Maria Souza", Email: "maria@example.com", AccountID: "account-99"}}
	svc.SetCommClient(comm)
	svc.SetCrmClient(crm)

	res, err := svc.Notify(context.Background(), "tenant-1", c.ID)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(res.Channels) != 2 {
		t.Fatalf("expected 2 channels, got %v", res.Channels)
	}
	if len(comm.emailCalls) != 1 || comm.emailCalls[0].Recipient != "maria@example.com" {
		t.Fatalf("unexpected email calls: %+v", comm.emailCalls)
	}
	if len(comm.pushCalls) != 1 {
		t.Fatalf("expected in-app push, got %d", len(comm.pushCalls))
	}
	// Audit trail recorded
	if len(c.RemindersSent) != 1 {
		t.Fatalf("expected 1 reminder entry, got %d", len(c.RemindersSent))
	}
	entry := c.RemindersSent[0]
	if entry.Recipient != "maria@example.com" {
		t.Fatalf("expected recipient maria@example.com, got %q", entry.Recipient)
	}
	if len(entry.Channels) != 2 {
		t.Fatalf("expected 2 channels in audit, got %v", entry.Channels)
	}
}

func TestChargeService_Notify_appendsOnEachCall(t *testing.T) {
	c := newPendingCharge(t)
	repo := &mockChargeRepo{ch: c}
	svc := NewChargeService(repo, nil, nil)
	svc.SetCommClient(&stubCommClient{})
	svc.SetCrmClient(&stubCrmClient{lead: &clients.LeadDTO{Email: "x@y.com"}})

	for i := 0; i < 3; i++ {
		if _, err := svc.Notify(context.Background(), "tenant-1", c.ID); err != nil {
			t.Fatalf("call %d failed: %v", i, err)
		}
	}
	if len(c.RemindersSent) != 3 {
		t.Fatalf("expected 3 reminder entries after 3 calls, got %d", len(c.RemindersSent))
	}
}

func TestChargeService_Notify_skipsEmailWhenMissing(t *testing.T) {
	c := newPendingCharge(t)
	repo := &mockChargeRepo{ch: c}
	svc := NewChargeService(repo, nil, nil)
	comm := &stubCommClient{}
	svc.SetCommClient(comm)
	svc.SetCrmClient(&stubCrmClient{lead: &clients.LeadDTO{ID: "tenant-party-1", Name: "WhatsApp Only"}})

	res, err := svc.Notify(context.Background(), "tenant-1", c.ID)
	if err == nil {
		t.Fatal("expected error when no channels delivered")
	}
	if len(comm.emailCalls) != 0 {
		t.Fatalf("email shouldn't have been called: %+v", comm.emailCalls)
	}
	if res == nil {
		t.Fatal("expected partial result")
	}
}

func TestChargeService_Notify_partialFailure(t *testing.T) {
	c := newPendingCharge(t)
	repo := &mockChargeRepo{ch: c}
	svc := NewChargeService(repo, nil, nil)
	comm := &stubCommClient{pushErr: errors.New("upstream timeout")}
	svc.SetCommClient(comm)
	svc.SetCrmClient(&stubCrmClient{lead: &clients.LeadDTO{ID: "tenant-party-1", Email: "maria@example.com", AccountID: "account-99"}})

	res, err := svc.Notify(context.Background(), "tenant-1", c.ID)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(res.Channels) != 1 || res.Channels[0] != "email" {
		t.Fatalf("expected email only, got %v", res.Channels)
	}
	if len(res.SkippedNotes) == 0 {
		t.Fatal("expected skipped note for in_app")
	}
}

func TestChargeService_Notify_paidChargeRejected(t *testing.T) {
	c := newPendingCharge(t)
	c.Status = charge.StatusPaid
	repo := &mockChargeRepo{ch: c}
	svc := NewChargeService(repo, nil, nil)
	svc.SetCommClient(&stubCommClient{})
	svc.SetCrmClient(&stubCrmClient{lead: &clients.LeadDTO{Email: "x@y"}})

	if _, err := svc.Notify(context.Background(), "tenant-1", c.ID); err == nil {
		t.Fatal("expected error for paid charge")
	}
}

func TestChargeService_Notify_missingClients(t *testing.T) {
	c := newPendingCharge(t)
	repo := &mockChargeRepo{ch: c}
	svc := NewChargeService(repo, nil, nil)

	if _, err := svc.Notify(context.Background(), "tenant-1", c.ID); err == nil {
		t.Fatal("expected error when comm client is not configured")
	}
}
