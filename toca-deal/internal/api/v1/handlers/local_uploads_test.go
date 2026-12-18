package handlers

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/storage"
)

// B8 — o mount estático `/uploads` foi removido do router; o arquivo local
// continua sendo entregue pelo endpoint autenticado, que agora usa o helper
// único `serveLocalUploadIfPresent`. O teste prova as duas metades do
// contrato: arquivo local existente é servido; URL fora do storage local
// devolve false para o chamador seguir com o redirect pré-assinado.
func TestServeLocalUploadIfPresent(t *testing.T) {
	base := t.TempDir()
	t.Setenv("STORAGE_DIR", base)

	dir := filepath.Join(base, "toca-documents")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	content := []byte("%PDF-1.4 contrato")
	if err := os.WriteFile(filepath.Join(dir, "contrato.pdf"), content, 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.GET("/download", func(c *gin.Context) {
		if serveLocalUploadIfPresent(c, "/uploads/toca-documents/contrato.pdf") {
			return
		}
		c.String(http.StatusFound, "redirect-to-presigned-url")
	})
	engine.GET("/download-remote", func(c *gin.Context) {
		if serveLocalUploadIfPresent(c, "https://bucket.s3.amazonaws.com/toca-documents/contrato.pdf") {
			return
		}
		c.String(http.StatusFound, "redirect-to-presigned-url")
	})

	local := httptest.NewRecorder()
	engine.ServeHTTP(local, httptest.NewRequest(http.MethodGet, "/download", nil))
	if local.Code != http.StatusOK {
		t.Fatalf("arquivo local: status %d, want 200 (corpo=%q)", local.Code, local.Body.String())
	}
	if local.Body.String() != string(content) {
		t.Fatalf("arquivo local: corpo %q, want %q", local.Body.String(), content)
	}

	remote := httptest.NewRecorder()
	engine.ServeHTTP(remote, httptest.NewRequest(http.MethodGet, "/download-remote", nil))
	if remote.Code != http.StatusFound || remote.Body.String() != "redirect-to-presigned-url" {
		t.Fatalf("URL remota: status %d corpo %q, want o redirect pré-assinado", remote.Code, remote.Body.String())
	}
}

// Um caminho que tenta escapar do STORAGE_DIR nunca é servido — antes havia
// quatro cópias do `filepath.Join` sem essa verificação.
func TestServeLocalUploadIfPresentRejectsTraversal(t *testing.T) {
	base := t.TempDir()
	t.Setenv("STORAGE_DIR", base)

	secret := filepath.Join(filepath.Dir(base), "segredo.txt")
	if err := os.WriteFile(secret, []byte("nao-pode-vazar"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	defer func() { _ = os.Remove(secret) }()

	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.GET("/download", func(c *gin.Context) {
		if serveLocalUploadIfPresent(c, "/uploads/../segredo.txt") {
			return
		}
		c.String(http.StatusFound, "redirect-to-presigned-url")
	})

	w := httptest.NewRecorder()
	engine.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/download", nil))
	if w.Code != http.StatusFound || w.Body.String() == "nao-pode-vazar" {
		t.Fatalf("traversal serviu conteúdo proibido: status %d corpo %q", w.Code, w.Body.String())
	}
}

func TestStreamDownloadedFile_StreamsWithResolvedMimeAndSecurityHeaders(t *testing.T) {
	gin.SetMode(gin.TestMode)
	payload := []byte{0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10}

	engine := gin.New()
	engine.GET("/download", func(c *gin.Context) {
		streamDownloadedFile(c, &storage.DownloadedFile{
			Body:        io.NopCloser(bytes.NewReader(payload)),
			ContentType: "application/octet-stream",
			Size:        int64(len(payload)),
			Filename:    "rg_frente.bin",
		})
	})

	w := httptest.NewRecorder()
	engine.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/download", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", w.Code)
	}
	if !bytes.Equal(w.Body.Bytes(), payload) {
		t.Fatalf("body mismatch: got %v, want %v", w.Body.Bytes(), payload)
	}
	if ct := w.Header().Get("Content-Type"); ct != "image/jpeg" {
		t.Fatalf("Content-Type = %q, want image/jpeg", ct)
	}
	if cc := w.Header().Get("Cache-Control"); cc != "private, no-store" {
		t.Fatalf("Cache-Control = %q, want private, no-store", cc)
	}
	if nosniff := w.Header().Get("X-Content-Type-Options"); nosniff != "nosniff" {
		t.Fatalf("X-Content-Type-Options = %q, want nosniff", nosniff)
	}
	if cd := w.Header().Get("Content-Disposition"); cd != `inline; filename=rg_frente.bin` && cd != `inline; filename="rg_frente.bin"` {
		t.Fatalf("Content-Disposition = %q", cd)
	}

	wAttach := httptest.NewRecorder()
	engine.ServeHTTP(wAttach, httptest.NewRequest(http.MethodGet, "/download?disposition=attachment", nil))
	if cd := wAttach.Header().Get("Content-Disposition"); cd != `attachment; filename=rg_frente.bin` && cd != `attachment; filename="rg_frente.bin"` {
		t.Fatalf("attachment Content-Disposition = %q", cd)
	}
}
