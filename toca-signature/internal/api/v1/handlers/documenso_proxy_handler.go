package handlers

import (
	"context"
	"errors"
	"log"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/toca-signature/internal/documenso"
	"github.com/oginoino/toca/toca-signature/internal/pdf"
)

// DocumensoProxyHandler exposes an internal endpoint that serves the signed
// PDF bytes for a completed Documenso envelope directly from the Documenso
// Postgres database (DocumentData table). This is needed because Documenso CE
// with local (non-S3) storage does not expose a public REST endpoint for
// downloading the sealed PDF, yet toca-deal's EnsureSignedPDFURL needs an
// HTTP URL to download and persist the file into MinIO.
//
// When certifier and auditReader are provided, the PDF is enriched with a
// digital-signature certification page and footer stamp before being served.
type DocumensoProxyHandler struct {
	db          *documenso.DBReader
	certifier   *pdf.Certifier
	auditReader *documenso.AuditReader
}

// NewDocumensoProxyHandler creates a handler backed by the given DBReader.
// When db is nil every request returns 503.
func NewDocumensoProxyHandler(db *documenso.DBReader) *DocumensoProxyHandler {
	return &DocumensoProxyHandler{db: db}
}

// WithCertifier wires the Certifier and AuditReader so that the proxy enriches
// the PDF with the certification page and footer stamp before serving.
// Returns the receiver to enable chaining.
func (h *DocumensoProxyHandler) WithCertifier(c *pdf.Certifier, ar *documenso.AuditReader) *DocumensoProxyHandler {
	h.certifier = c
	h.auditReader = ar
	return h
}

// ServeSignedPDF handles GET /api/v1/signature/internal/documenso/signed-pdf/:envelopeId.
// Returns raw PDF bytes with Content-Type application/pdf.
// Authentication is handled by the router's InternalOrUserMiddleware.
func (h *DocumensoProxyHandler) ServeSignedPDF(c *gin.Context) {
	if h.db == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error": "documenso database not configured (DOCUMENSO_DATABASE_URL missing)",
		})
		return
	}

	envelopeID := c.Param("envelopeId")
	if envelopeID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "envelopeId is required"})
		return
	}

	pdfBytes, err := h.db.DownloadSignedPDF(c.Request.Context(), envelopeID)
	if err != nil {
		if errors.Is(err, documenso.ErrNoSignedPDF) {
			c.JSON(http.StatusNotFound, gin.H{
				"error":      "signed PDF not available yet",
				"envelopeId": envelopeID,
			})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":      "failed to retrieve signed PDF",
			"detail":     err.Error(),
			"envelopeId": envelopeID,
		})
		return
	}

	// Enrich the PDF with the certification page and footer stamp when the
	// certifier is wired. Graceful degradation: on any error, the original
	// signed PDF is served without certification and the error is logged.
	if h.certifier != nil && h.auditReader != nil {
		pdfBytes = h.certifyPDF(c, envelopeID, pdfBytes)
	}

	safeFilename := strings.NewReplacer("\r", "", "\n", "", "/", "_", "\\", "_").Replace(filepath.Base("signed-" + envelopeID + ".pdf"))
	c.Header("Content-Type", "application/pdf")
	c.Header("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": safeFilename}))
	c.Header("Cache-Control", "private, max-age=3600")
	c.Data(http.StatusOK, "application/pdf", pdfBytes)
}

// certifyPDF enriches pdfBytes with the certification page. It extracts the
// contractID from the envelope title or query param, then delegates to
// Certifier.Certify. On any error it returns the original pdfBytes.
func (h *DocumensoProxyHandler) certifyPDF(c *gin.Context, envelopeID string, pdfBytes []byte) []byte {
	// Use a background context with a generous timeout so that Gotenberg can
	// finish even if the original HTTP request context is cancelled (e.g. client
	// proxy timeout). Chromium cold-start can take ~90 s.
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()

	// contractID can be passed as ?contract_id= or derived from the envelope title.
	contractID := strings.TrimSpace(c.Query("contract_id"))

	verifyBaseURL := strings.TrimSpace(os.Getenv("VERIFY_BASE_URL"))
	if verifyBaseURL == "" {
		verifyBaseURL = "https://app.suitee.com.br/verify"
	}

	info, err := h.auditReader.GetCertInfo(ctx, envelopeID, contractID, verifyBaseURL)
	if err != nil {
		log.Printf("WARNING: certify: GetCertInfo envelope=%s: %v (serving raw PDF)", envelopeID, err)
		return pdfBytes
	}

	// If contractID was empty, try extracting from envelope title (format:
	// "Contrato <uuid>" as written by CreateEnvelope in documenso/client.go).
	if info.ContractID == "" {
		if t := info.Title; strings.HasPrefix(t, "Contrato ") {
			info.ContractID = strings.TrimPrefix(t, "Contrato ")
		}
	}
	if info.VerifyURL == verifyBaseURL && info.ContractID != "" {
		info.VerifyURL = verifyBaseURL + "/" + info.ContractID
	}

	certified, err := h.certifier.Certify(ctx, pdfBytes, *info)
	if err != nil {
		log.Printf("WARNING: certify: Certify envelope=%s: %v (serving raw PDF)", envelopeID, err)
		return pdfBytes
	}
	log.Printf("certify: PDF certified successfully envelope=%s contract=%s bytes_in=%d bytes_out=%d",
		envelopeID, info.ContractID, len(pdfBytes), len(certified))
	return certified
}
