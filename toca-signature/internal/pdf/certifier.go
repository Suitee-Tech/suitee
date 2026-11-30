// Package pdf — Certifier generates a digital signature certification page
// and stamps all pages with a footer watermark using pdfcpu, then merges
// both artifacts into a single certified PDF via the Gotenberg merge endpoint.
package pdf

import (
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"strings"
	"time"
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

// Certifier generates certification pages via Gotenberg and stamps PDFs using pdfcpu.
type Certifier struct {
	gotenbergURL string
	httpClient   *http.Client
}

// NewCertifier creates a new Certifier pointing at the given Gotenberg base URL.
func NewCertifier(gotenbergURL string) *Certifier {
	return &Certifier{
		gotenbergURL: strings.TrimRight(gotenbergURL, "/"),
		httpClient:   &http.Client{Timeout: 60 * time.Second},
	}
}

// SHA256OfPDF computes the SHA-256 hex digest of pdfBytes.
func SHA256OfPDF(pdfBytes []byte) string {
	sum := sha256.Sum256(pdfBytes)
	return fmt.Sprintf("%x", sum)
}

// GenerateCertPage renders the HTML certification template via Gotenberg → PDF bytes.
func (c *Certifier) GenerateCertPage(ctx context.Context, info CertInfo) ([]byte, error) {
	if c.gotenbergURL == "" {
		return nil, fmt.Errorf("certifier: gotenberg URL not configured")
	}
	html := renderCertHTML(info)
	body, contentType, err := buildHTMLForm(html)
	if err != nil {
		return nil, fmt.Errorf("certifier: build cert HTML form: %w", err)
	}

	url := c.gotenbergURL + "/forms/chromium/convert/html"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("certifier: build request: %w", err)
	}
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Gotenberg-Trace", "cert-"+info.ContractID)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("certifier: gotenberg request: %w", err)
	}
	defer resp.Body.Close()

	pdfBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("certifier: read gotenberg response: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("certifier: gotenberg status=%d body=%s", resp.StatusCode, truncate(string(pdfBytes), 300))
	}
	return pdfBytes, nil
}

// StampPagesWithFooter stamps all pages of pdfBytes with a footer line using pdfcpu.
// Falls back gracefully (returns pdfBytes unchanged) when pdfcpu is unavailable.
func (c *Certifier) StampPagesWithFooter(ctx context.Context, pdfBytes []byte, info CertInfo) ([]byte, error) {
	return stampFooterPdfcpu(pdfBytes, info)
}

// AppendCertPage merges mainPDF and certPDF into a single PDF via
// Gotenberg /forms/pdfengines/merge. The cert page appears at the end.
func (c *Certifier) AppendCertPage(ctx context.Context, mainPDF, certPDF []byte) ([]byte, error) {
	if c.gotenbergURL == "" {
		return nil, fmt.Errorf("certifier: gotenberg URL not configured")
	}

	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)

	// Gotenberg merge preserves order based on form-file order.
	// File names are alphabetically sorted by Gotenberg, so we prefix them
	// to enforce order: "0001_main.pdf" before "0002_cert.pdf".
	if err := addPDFPart(w, "0001_main.pdf", mainPDF); err != nil {
		return nil, fmt.Errorf("certifier: add main PDF part: %w", err)
	}
	if err := addPDFPart(w, "0002_cert.pdf", certPDF); err != nil {
		return nil, fmt.Errorf("certifier: add cert PDF part: %w", err)
	}
	if err := w.Close(); err != nil {
		return nil, fmt.Errorf("certifier: close multipart: %w", err)
	}

	url := c.gotenbergURL + "/forms/pdfengines/merge"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, &buf)
	if err != nil {
		return nil, fmt.Errorf("certifier: build merge request: %w", err)
	}
	req.Header.Set("Content-Type", w.FormDataContentType())

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("certifier: gotenberg merge request: %w", err)
	}
	defer resp.Body.Close()

	merged, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("certifier: read gotenberg merge response: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("certifier: gotenberg merge status=%d body=%s", resp.StatusCode, truncate(string(merged), 300))
	}
	return merged, nil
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

	// Step 2: generate certification page.
	certPDF, err := c.GenerateCertPage(ctx, info)
	if err != nil {
		return stamped, fmt.Errorf("certifier: generate cert page: %w", err)
	}

	// Step 3: merge stamped PDF + cert page.
	merged, err := c.AppendCertPage(ctx, stamped, certPDF)
	if err != nil {
		return stamped, fmt.Errorf("certifier: append cert page: %w", err)
	}
	return merged, nil
}

// addPDFPart writes a PDF file part into the multipart writer.
func addPDFPart(w *multipart.Writer, filename string, data []byte) error {
	fw, err := w.CreateFormFile("files", filename)
	if err != nil {
		return err
	}
	_, err = fw.Write(data)
	return err
}
