package service

import (
	"bytes"
	"context"
	"errors"
	"io"
	"strings"
	"testing"
	"time"

	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
)

type lote2CommStorage struct {
	storage.Service
	uploadedKeys []string
	signedKeys   []string
}

func (s *lote2CommStorage) Upload(_ context.Context, _, filename, _ string, _ io.Reader) (string, error) {
	s.uploadedKeys = append(s.uploadedKeys, filename)
	return "https://storage.local/" + filename, nil
}

func (s *lote2CommStorage) GetPresignedURL(_ context.Context, _, filename string, _ time.Duration) (string, error) {
	s.signedKeys = append(s.signedKeys, filename)
	return "https://signed.local/" + filename, nil
}

func TestCommP1Lote2_AttachmentScopingAndSlashRoleAndEmailEscaping(t *testing.T) {
	t.Run("attachment upload and download scope keys by tenant and channel and block traversal", func(t *testing.T) {
		st := &lote2CommStorage{}
		repo := &a9Repo{
			channel: &message.Channel{
				ID:           "ch-1",
				TenantID:     "tenant-a",
				Status:       message.ChannelStatusOpen,
				Participants: []string{"user-1"},
			},
		}
		svc := NewMessageService(repo, nil, st, nil)
		ctx := pkgcontext.WithTenantID(context.Background(), "tenant-a")
		ctx = pkgcontext.WithAccountID(ctx, "user-1")

		att, err := svc.UploadAttachment(ctx, "ch-1", "uuid-1.pdf", "doc.pdf", "application/pdf", 10, bytes.NewReader([]byte("pdf")))
		if err != nil {
			t.Fatalf("UploadAttachment failed: %v", err)
		}
		if len(st.uploadedKeys) != 1 || st.uploadedKeys[0] != "tenant-a/ch-1/uuid-1.pdf" {
			t.Fatalf("expected tenant/channel scoped upload key, got %+v", st.uploadedKeys)
		}
		if att.ID != "uuid-1.pdf" {
			t.Fatalf("expected attachment.ID to stay clean segment, got %q", att.ID)
		}

		dlURL, err := svc.GetAttachmentDownloadURL(ctx, "ch-1", "uuid-1.pdf")
		if err != nil {
			t.Fatalf("GetAttachmentDownloadURL failed: %v", err)
		}
		if len(st.signedKeys) != 1 || st.signedKeys[0] != "tenant-a/ch-1/uuid-1.pdf" || !strings.Contains(dlURL, "tenant-a/ch-1/uuid-1.pdf") {
			t.Fatalf("expected tenant/channel scoped presigned key, got %+v (%s)", st.signedKeys, dlURL)
		}

		for _, badID := range []string{"", "..", "../other.pdf", "a/b.pdf", `a\b.pdf`} {
			if _, err := svc.GetAttachmentDownloadURL(ctx, "ch-1", badID); !errors.Is(err, message.ErrInvalidAttachment) {
				t.Fatalf("expected ErrInvalidAttachment for %q, got %v", badID, err)
			}
		}
	})

	t.Run("cliente cannot close or archive channel via slash commands or UpdateChannelStatus", func(t *testing.T) {
		repo := &a9Repo{
			channel: &message.Channel{
				ID:           "ch-portal",
				TenantID:     "tenant-a",
				Status:       message.ChannelStatusOpen,
				Participants: []string{"client-1"},
			},
		}
		svc := NewMessageService(repo, nil, nil, nil)
		ctx := pkgcontext.WithTenantID(context.Background(), "tenant-a")
		ctx = pkgcontext.WithAccountID(ctx, "client-1")
		ctx = pkgcontext.WithFunctionalRole(ctx, "cliente")

		for _, cmd := range []string{"/encerrar", "/arquivar"} {
			if _, err := svc.SendMessage(ctx, "ch-portal", cmd); !errors.Is(err, message.ErrForbidden) {
				t.Fatalf("expected ErrForbidden for cliente %q, got %v", cmd, err)
			}
		}
		if err := svc.UpdateChannelStatus(ctx, "ch-portal", message.ChannelStatusClosed); !errors.Is(err, message.ErrForbidden) {
			t.Fatalf("expected ErrForbidden on UpdateChannelStatus for cliente, got %v", err)
		}
	})

	t.Run("email HTML templates escape dynamic values and sanitize javascript hrefs", func(t *testing.T) {
		es := &EmailService{}
		rendered := es.buildEmailHTML("<script>alert(1)</script>", "<p>Safe</p>", "Clique <b>Aqui</b>", "javascript:alert(1)", "Nota <img src=x onerror=alert(1)>")
		if strings.Contains(rendered, "<script>alert(1)</script>") {
			t.Fatalf("raw <script> leaked into email HTML")
		}
		if strings.Contains(strings.ToLower(rendered), "href=\"javascript:") {
			t.Fatalf("javascript: href was not sanitized: %s", rendered)
		}
		if strings.Contains(rendered, "<img src=x onerror=alert(1)>") {
			t.Fatalf("unescaped disclaimer tag leaked into email HTML")
		}
		rec := recommendationClientBody("<script>x</script>", "<b onclick=y>", "SP", "", 1000, 0)
		if strings.Contains(rec, "<script>") || strings.Contains(rec, "<b onclick=y>") {
			t.Fatalf("recommendation body leaked unescaped HTML: %s", rec)
		}
		appt := appointmentClientBodyChanged("Confirmado", "<img src=x onerror=y>", "10/10 <b>now</b>")
		if strings.Contains(appt, "<img src=x") || strings.Contains(appt, "<b>now</b>") {
			t.Fatalf("appointment body leaked unescaped HTML: %s", appt)
		}
	})
}
