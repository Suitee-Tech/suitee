package handlers

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/toca-signature/internal/documenso"
)

// DocumensoProxyHandler exposes an internal endpoint that serves the signed
// PDF bytes for a completed Documenso envelope directly from the Documenso
// Postgres database (DocumentData table). This is needed because Documenso CE
// with local (non-S3) storage does not expose a public REST endpoint for
// downloading the sealed PDF, yet toca-deal's EnsureSignedPDFURL needs an
// HTTP URL to download and persist the file into MinIO.
type DocumensoProxyHandler struct {
	db *documenso.DBReader
}

// NewDocumensoProxyHandler creates a handler backed by the given DBReader.
// When db is nil every request returns 503.
func NewDocumensoProxyHandler(db *documenso.DBReader) *DocumensoProxyHandler {
	return &DocumensoProxyHandler{db: db}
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

	c.Header("Content-Type", "application/pdf")
	c.Header("Content-Disposition", "attachment; filename=\"signed-"+envelopeID+".pdf\"")
	c.Header("Cache-Control", "private, max-age=3600")
	c.Data(http.StatusOK, "application/pdf", pdfBytes)
}
