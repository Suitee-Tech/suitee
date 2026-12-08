package documenso

import (
	"context"
	"testing"
)

func TestDocumensoReadersUseBoundedPoolSafely(t *testing.T) {
	dr := NewDBReader("postgres://unused:5432/documenso?sslmode=disable")
	defer dr.Close()
	if dr.pool != nil {
		t.Fatal("NewDBReader não deveria abrir pool antes do uso")
	}

	ar := NewAuditReader("postgres://unused:5432/documenso?sslmode=disable")
	defer ar.Close()
	if ar.pool != nil {
		t.Fatal("NewAuditReader não deveria abrir pool antes do uso")
	}

	emptyDR := NewDBReader("")
	if _, err := emptyDR.DownloadSignedPDF(context.Background(), "env-1"); err != ErrNoSignedPDF {
		t.Fatalf("expected ErrNoSignedPDF on empty DSN, got %v", err)
	}

	pool, err := NewPool(context.Background(), "postgres://user:pass@127.0.0.1:5432/documenso?sslmode=disable")
	if err != nil {
		t.Fatalf("NewPool: %v", err)
	}
	defer pool.Close()
	if got := pool.Config().MaxConns; got != 6 {
		t.Fatalf("MaxConns = %d, want 6", got)
	}

	sharedDR := NewDBReaderWithPool(pool)
	sharedAR := NewAuditReaderWithPool(pool)
	sharedDR.Close()
	sharedAR.Close()
	if sharedDR.pool == nil || sharedAR.pool == nil {
		t.Fatal("Close() não deve fechar um pool compartilhado externo")
	}
}
