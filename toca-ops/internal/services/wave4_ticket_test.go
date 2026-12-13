package services

import (
	"context"
	"strings"
	"testing"

	"github.com/oginoino/toca/toca-ops/internal/models/ticket"
)

func TestWave4TicketService_SecurityAndValidations(t *testing.T) {
	repo := newFakeTicketRepo()
	svc := NewTicketService(repo, nil).WithStorage(ticketAttachmentStorage{})

	if _, err := svc.Create(context.Background(), CreateTicketRequest{
		TenantID:           "tenant-1",
		RequesterAccountID: "acc-1",
		Subject:            "Teste",
		Type:               "bogus_type",
	}); err == nil {
		t.Fatal("expected error for invalid ticket type")
	}
	if _, err := svc.Create(context.Background(), CreateTicketRequest{
		TenantID:           "tenant-1",
		RequesterAccountID: "acc-1",
		Subject:            "Teste",
		Priority:           "bogus_prio",
	}); err == nil {
		t.Fatal("expected error for invalid ticket priority")
	}

	created, err := svc.Create(context.Background(), CreateTicketRequest{
		TenantID:           "tenant-1",
		RequesterAccountID: "acc-1",
		Subject:            "OK",
	})
	if err != nil {
		t.Fatalf("Create valid ticket: %v", err)
	}
	if _, err := svc.UpdateStatus(context.Background(), "tenant-1", created.ID, ticket.TicketStatusClosed); err != nil {
		t.Fatalf("close ticket: %v", err)
	}
	if _, err := svc.UpdateStatus(context.Background(), "tenant-1", created.ID, ticket.TicketStatusOpen); err == nil {
		t.Fatal("closed ticket must not transition backwards to open")
	}

	// Unknown comment visibility must be rejected instead of falling back to public
	if _, err := svc.AddComment(context.Background(), "tenant-1", created.ID, AddCommentRequest{
		AuthorID:   "op-1",
		Content:    "Nota sigilosa",
		Visibility: "internal_typo",
	}); err == nil {
		t.Fatal("expected invalid comment visibility error")
	}

	// Presigned attachments must ignore cross-tenant object keys
	created.Comments = []ticket.Comment{
		ticket.NewComment("acc-1", "User", "client", "msg", []string{
			"tenant-2/contracts/secret.pdf",
			"tenant-1/tickets/" + created.ID + "/legit.png",
		}),
	}
	_ = repo.Update(context.Background(), created)
	view, err := svc.GetByIDForOperator(context.Background(), "tenant-1", created.ID)
	if err != nil {
		t.Fatalf("GetByIDForOperator: %v", err)
	}
	if len(view.Comments[0].Attachments) != 1 || !strings.Contains(view.Comments[0].Attachments[0], "legit.png") {
		t.Fatalf("expected foreign tenant attachment skipped, got %+v", view.Comments[0].Attachments)
	}
}
