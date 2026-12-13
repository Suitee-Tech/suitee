package handlers

import (
	"context"
	"errors"
	"log"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/toca-signature/internal/documenso"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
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
	repo        envelope.Repository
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

// WithEnvelopeRepo wires the signature envelope repository so certification can
// resolve contract UUIDs by external envelope ID when ?contract_id= is omitted.
func (h *DocumensoProxyHandler) WithEnvelopeRepo(repo envelope.Repository) *DocumensoProxyHandler {
	h.repo = repo
	return h
}

// ServeSignedPDF handles GET /api/v1/signature/internal/documenso/signed-pdf/:envelopeId.
// Returns raw PDF bytes with Content-Type application/pdf.
// Authentication is restricted to internal service credentials (RequireInternalKey)
// and envelope ownership is verified against signature.envelopes + X-Tenant-Id.
func (h *DocumensoProxyHandler) ServeSignedPDF(c *gin.Context) {
	if h.db == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error": "documenso database not configured (DOCUMENSO_DATABASE_URL missing)",
		})
		return
	}
	if h.repo == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error": "envelope repository not configured",
		})
		return
	}

	envelopeID := strings.TrimSpace(c.Param("envelopeId"))
	if envelopeID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "envelopeId is required"})
		return
	}

	requestedTenant := strings.TrimSpace(c.GetHeader("X-Tenant-Id"))
	if requestedTenant == "" {
		requestedTenant = strings.TrimSpace(c.Query("tenant_id"))
	}
	tenantID, err := auth.ResolveTenantForInternalRequest(c, requestedTenant)
	if err != nil {
		switch {
		case errors.Is(err, auth.ErrInternalCrossTenant):
			c.JSON(http.StatusForbidden, gin.H{"error": err.Error()})
		case errors.Is(err, auth.ErrInternalTenantRequired):
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		default:
			c.JSON(http.StatusUnauthorized, gin.H{"error": err.Error()})
		}
		return
	}

	env, err := h.repo.GetByExternalID(c.Request.Context(), envelopeID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to verify envelope ownership"})
		return
	}
	if env == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "envelope not found", "envelopeId": envelopeID})
		return
	}
	if env.TenantID == "" || env.TenantID != tenantID {
		c.JSON(http.StatusForbidden, gin.H{"error": "envelope does not belong to tenant"})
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
		pdfBytes = h.certifyPDF(c, envelopeID, env, pdfBytes)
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
func (h *DocumensoProxyHandler) certifyPDF(c *gin.Context, envelopeID string, env *envelope.SignatureEnvelope, pdfBytes []byte) []byte {
	// Use a background context with a generous timeout so that Gotenberg can
	// finish even if the original HTTP request context is cancelled (e.g. client
	// proxy timeout). Chromium cold-start can take ~90 s.
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()

	verifyBaseURL := documenso.SanitizeVerifyBaseURL(os.Getenv("VERIFY_BASE_URL"))

	// Resolve contractID upfront via fetched envelope or local repository so
	// descriptive titles ("Contrato - Apartamento ...") never leak into VerifyURL.
	contractID := resolveContractIDFromEnvelope(env)
	if contractID == "" {
		contractID = ResolveDocumensoContractID(ctx, "", envelopeID, "", h.repo)
	}

	info, err := h.auditReader.GetCertInfo(ctx, envelopeID, contractID, verifyBaseURL)
	if err != nil {
		log.Printf("WARNING: certify: GetCertInfo envelope=%s: %v (serving raw PDF)", envelopeID, err)
		return pdfBytes
	}

	if info.ContractID == "" {
		info.ContractID = ResolveDocumensoContractID(ctx, "", envelopeID, info.Title, h.repo)
	}
	if info.ContractID != "" {
		info.VerifyURL = verifyBaseURL + "/" + url.PathEscape(info.ContractID)
	} else {
		info.VerifyURL = verifyBaseURL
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

func resolveContractIDFromEnvelope(env *envelope.SignatureEnvelope) string {
	if env == nil {
		return ""
	}
	if id, ok := parseCanonicalUUID(env.ContractID); ok {
		return id
	}
	if id, ok := parseCanonicalUUID(env.ID); ok {
		return id
	}
	return ""
}

var embeddedUUIDPattern = regexp.MustCompile(`[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}`)

// ResolveDocumensoContractID resolves a canonical contract UUID from trusted sources:
// signature.envelopes lookup by external envelope ID, or a strict UUID match inside
// the envelope title. Query-provided ?contract_id= is ignored to prevent spoofing.
func ResolveDocumensoContractID(ctx context.Context, _ string, envelopeID, title string, repo envelope.Repository) string {
	if repo != nil && strings.TrimSpace(envelopeID) != "" {
		if env, err := repo.GetByExternalID(ctx, strings.TrimSpace(envelopeID)); err == nil && env != nil {
			if id, ok := parseCanonicalUUID(env.ContractID); ok {
				return id
			}
			if id, ok := parseCanonicalUUID(env.ID); ok {
				return id
			}
		}
	}
	for _, prefix := range []string{"Contrato ", "Distrato "} {
		if strings.HasPrefix(title, prefix) {
			if id, ok := parseCanonicalUUID(strings.TrimPrefix(title, prefix)); ok {
				return id
			}
		}
	}
	if match := embeddedUUIDPattern.FindString(title); match != "" {
		if id, ok := parseCanonicalUUID(match); ok {
			return id
		}
	}
	return ""
}
