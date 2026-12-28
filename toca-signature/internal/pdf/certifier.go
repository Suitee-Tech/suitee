// Package pdf — Certifier generates a digital signature certification page
// and stamps all pages with a footer watermark using pdfcpu, then merges
// both artifacts into a single certified PDF.
//
// The cert page is generated via pdfcpu (pure Go, no Chromium/Gotenberg
// dependency). Gotenberg is used only as a fallback for the merge step if
// pdfcpu's MergeRaw fails.
package pdf

import (
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"mime/multipart"
	"net/http"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/clients"
)

// CertInfo holds all data needed to generate the certification page and footer stamp.
type CertInfo struct {
	ContractID  string
	EnvelopeID  string
	Title       string
	Hash        string // SHA-256 of the original signed PDF
	CompletedAt time.Time
	Signers     []SignerInfo
	AuditEvents []AuditEvent
	VerifyURL   string // e.g. https://app.suitee.com.br/verify/{contractID}
}

// SignerInfo holds data about a single signer for the certification page.
type SignerInfo struct {
	Name      string
	Email     string
	Role      string
	Status    string
	SignedAt  time.Time
	IPAddress string
}

// AuditEvent holds a single audit log entry.
type AuditEvent struct {
	Type      string
	Name      string
	Email     string
	Timestamp time.Time
	Data      map[string]interface{}
}

// Certifier generates certification pages via pdfcpu and stamps PDFs using pdfcpu.
// It optionally holds a Gotenberg URL as a fallback for the merge step.
type Certifier struct {
	gotenbergURL string
	httpClient   *http.Client
}

// NewCertifier creates a new Certifier. gotenbergURL is optional (empty string
// disables Gotenberg fallback and pdfcpu MergeRaw is used exclusively).
func NewCertifier(gotenbergURL string) *Certifier {
	return &Certifier{
		gotenbergURL: strings.TrimRight(gotenbergURL, "/"),
		httpClient:   &http.Client{Timeout: 3 * time.Minute},
	}
}

// SHA256OfPDF computes the SHA-256 hex digest of pdfBytes.
func SHA256OfPDF(pdfBytes []byte) string {
	sum := sha256.Sum256(pdfBytes)
	return fmt.Sprintf("%x", sum)
}

// GenerateCertPage generates the certification page PDF using pdfcpu (pure Go).
// The Gotenberg/Chromium path has been removed because Chromium cold-start
// exceeds --chromium-start-timeout on constrained hosts.
func (c *Certifier) GenerateCertPage(ctx context.Context, info CertInfo) ([]byte, error) {
	return generateCertPagePdfcpu(ctx, info)
}

// StampPagesWithFooter stamps all pages of pdfBytes with a footer line using pdfcpu.
// Falls back gracefully (returns pdfBytes unchanged) when pdfcpu is unavailable.
func (c *Certifier) StampPagesWithFooter(ctx context.Context, pdfBytes []byte, info CertInfo) ([]byte, error) {
	return stampFooterPdfcpu(ctx, pdfBytes, info)
}

// AppendCertPage merges mainPDF and certPDF into a single PDF.
// Primary path: pdfcpu MergeRaw (pure Go, fast, no external process).
// Fallback path: Gotenberg /forms/pdfengines/merge (if pdfcpu fails and
// gotenbergURL is set).
func (c *Certifier) AppendCertPage(ctx context.Context, mainPDF, certPDF []byte) ([]byte, error) {
	// Primary: pdfcpu pure-Go merge.
	merged, err := mergePDFsPdfcpu(ctx, mainPDF, certPDF)
	if err == nil {
		return merged, nil
	}

	// Fallback: Gotenberg pdfengines merge.
	if c.gotenbergURL == "" {
		return nil, fmt.Errorf("certifier: pdfcpu merge failed (%w) and gotenberg URL not configured", err)
	}

	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	if err2 := addPDFPart(w, "0001_main.pdf", mainPDF); err2 != nil {
		return nil, fmt.Errorf("certifier: add main PDF part: %w", err2)
	}
	if err2 := addPDFPart(w, "0002_cert.pdf", certPDF); err2 != nil {
		return nil, fmt.Errorf("certifier: add cert PDF part: %w", err2)
	}
	if err2 := w.Close(); err2 != nil {
		return nil, fmt.Errorf("certifier: close multipart: %w", err2)
	}

	url := c.gotenbergURL + "/forms/pdfengines/merge"
	req, err2 := http.NewRequestWithContext(ctx, http.MethodPost, url, &buf)
	if err2 != nil {
		return nil, fmt.Errorf("certifier: build merge request: %w", err2)
	}
	req.Header.Set("Content-Type", w.FormDataContentType())

	resp, err2 := c.httpClient.Do(req)
	if err2 != nil {
		return nil, fmt.Errorf("certifier: gotenberg merge request: %w", err2)
	}
	defer resp.Body.Close()

	gMerged, err2 := clients.ReadBodyLimited(resp.Body, 100<<20)
	if err2 != nil {
		return nil, fmt.Errorf("certifier: read gotenberg merge response: %w", err2)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("certifier: gotenberg merge status=%d body=%s", resp.StatusCode, truncate(string(gMerged), 300))
	}
	return gMerged, nil
}

// Certify is the high-level helper: stamps footer on each page, generates the
// certification page, and merges them. It computes the SHA-256 of the raw
// signed PDF automatically.
//
// If any step fails it returns the original pdfBytes so the caller can apply
// graceful degradation.
func (c *Certifier) Certify(ctx context.Context, pdfBytes []byte, info CertInfo) ([]byte, error) {
	if info.Hash == "" {
		info.Hash = SHA256OfPDF(pdfBytes)
	}

	// Step 1: stamp footer on all pages.
	stamped, err := c.StampPagesWithFooter(ctx, pdfBytes, info)
	if err != nil {
		// Non-fatal: log and continue with original.
		stamped = pdfBytes
	}

	// Step 2: generate certification page (pure pdfcpu, no Chromium).
	certPDF, err := c.GenerateCertPage(ctx, info)
	if err != nil {
		return stamped, fmt.Errorf("certifier: generate cert page: %w", err)
	}

	// Step 3: merge stamped PDF + cert page (pdfcpu primary, Gotenberg fallback).
	merged, err := c.AppendCertPage(ctx, stamped, certPDF)
	if err != nil {
		return stamped, fmt.Errorf("certifier: append cert page: %w", err)
	}
	return merged, nil
}

// addPDFPart writes a PDF file part into the multipart writer (used for
// Gotenberg fallback merge).
func addPDFPart(w *multipart.Writer, filename string, data []byte) error {
	fw, err := w.CreateFormFile("files", filename)
	if err != nil {
		return err
	}
	_, err = fw.Write(data)
	return err
}
