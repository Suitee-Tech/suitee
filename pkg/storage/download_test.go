package storage

import (
	"bytes"
	"io"
	"strings"
	"testing"
)

func TestPrepareDownloadStream_ResolvesMimeFromMagicBytesWithoutLoss(t *testing.T) {
	raw := []byte("%PDF-1.4\n%fake-pdf-payload")
	stream, ct, cd, safeName := PrepareDownloadStream(
		io.NopCloser(bytes.NewReader(raw)),
		"application/octet-stream",
		"",
		"../pasta\\rg anexo.bin",
		"",
	)
	defer stream.Close()

	if ct != "application/pdf" {
		t.Fatalf("contentType = %q, want application/pdf", ct)
	}
	if safeName != "rg anexo.bin" {
		t.Fatalf("safeName = %q, want rg anexo.bin", safeName)
	}
	if !strings.HasPrefix(cd, "inline;") {
		t.Fatalf("contentDisposition = %q, want inline", cd)
	}
	got, err := io.ReadAll(stream)
	if err != nil {
		t.Fatalf("ReadAll: %v", err)
	}
	if !bytes.Equal(got, raw) {
		t.Fatalf("stream corrompido: got %q, want %q", got, raw)
	}
}

func TestPrepareDownloadStream_ForcesAttachmentForUnsafeInlineTypes(t *testing.T) {
	stream, ct, cd, _ := PrepareDownloadStream(
		io.NopCloser(strings.NewReader("<svg><script>alert(1)</script></svg>")),
		"image/svg+xml",
		"",
		"icon.svg",
		"inline",
	)
	defer stream.Close()

	if ct != "application/octet-stream" {
		t.Fatalf("contentType = %q, want application/octet-stream for SVG", ct)
	}
	if !strings.HasPrefix(cd, "attachment;") {
		t.Fatalf("contentDisposition = %q, want attachment for SVG", cd)
	}
}
