package pdf

import (
	"strings"
	"testing"
	"time"
)

func TestRenderCertHTML_RespectsSignerStatusPendingRefusedAndIP(t *testing.T) {
	signedAt := time.Date(2026, 12, 8, 15, 30, 0, 0, time.UTC)
	html := renderCertHTML(CertInfo{
		ContractID: "contract-1",
		EnvelopeID: "env-1",
		Title:      "Contrato de Locação",
		VerifyURL:  "https://app.suitee.com.br/verify/contract-1",
		Signers: []SignerInfo{
			{Name: "Alice", Email: "alice@example.com", Role: "SIGNER", Status: "SIGNED", SignedAt: signedAt, IPAddress: "203.0.113.10"},
			{Name: "Bob", Email: "bob@example.com", Role: "SIGNER", Status: "NOT_SIGNED"},
			{Name: "Carol", Email: "carol@example.com", Role: "SIGNER", Status: "REJECTED"},
		},
	})

	if !strings.Contains(html, "EM ANDAMENTO") {
		t.Fatalf("expected EM ANDAMENTO badge when CompletedAt is zero, got html snippet:\n%s", html)
	}
	if !strings.Contains(html, "203.0.113.10") || !strings.Contains(html, "Assinado") {
		t.Fatalf("expected Alice IP and Assinado status in HTML")
	}
	if !strings.Contains(html, "Pendente") || !strings.Contains(html, "Recusado") {
		t.Fatalf("expected Bob Pendente and Carol Recusado statuses in HTML")
	}
}

func TestSignerPdfcpuStatus_NeverMarksPendingOrRefusedAsSigned(t *testing.T) {
	now := time.Now()
	if st, _ := signerPdfcpuStatus(SignerInfo{Status: "NOT_SIGNED", SignedAt: now}); st != "⏳ Pendente" {
		t.Fatalf("NOT_SIGNED got %q, want Pendente", st)
	}
	if st, _ := signerPdfcpuStatus(SignerInfo{Status: "REJECTED", SignedAt: now}); st != "✗ Recusado" {
		t.Fatalf("REJECTED got %q, want Recusado", st)
	}
	if st, _ := signerPdfcpuStatus(SignerInfo{Status: "SIGNED"}); st != "⏳ Pendente" {
		t.Fatalf("SIGNED without SignedAt got %q, want Pendente", st)
	}
	if st, _ := signerPdfcpuStatus(SignerInfo{Status: "SIGNED", SignedAt: now}); st != "✓ Assinado" {
		t.Fatalf("SIGNED with SignedAt got %q, want Assinado", st)
	}
}

func TestGenerateCertPagePdfcpu_ProducesValidPDFForMixedSigners(t *testing.T) {
	c := NewCertifier("")
	pdfBytes, err := c.GenerateCertPage(t.Context(), CertInfo{
		ContractID: "c-12345678",
		EnvelopeID: "env-1",
		Title:      "Locação",
		VerifyURL:  "https://app.suitee.com.br/verify/c-12345678",
		Signers: []SignerInfo{
			{Name: "Alice", Email: "alice@example.com", Role: "SIGNER", Status: "SIGNED", SignedAt: time.Now(), IPAddress: "203.0.113.10"},
			{Name: "Bob", Email: "bob@example.com", Role: "SIGNER", Status: "REJECTED"},
		},
	})
	if err != nil {
		t.Fatalf("GenerateCertPage failed: %v", err)
	}
	if len(pdfBytes) < 100 || string(pdfBytes[:4]) != "%PDF" {
		t.Fatalf("expected valid PDF output, got len=%d", len(pdfBytes))
	}
}
