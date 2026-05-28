package handlers

import (
	"fmt"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/storage"
)

// ProofUploadHandler é um endpoint genérico que aceita upload de
// comprovantes financeiros (payout, charge reconciliation, commission)
// e devolve uma URL assinada (TTL curto). O caller (UI) anexa o URL ao
// markPaid do payout / commission / charge reconcile-manual.
//
// Storage: bucket "financial-proofs" via pkg/storage.SupabaseStorage.
// LGPD: bucket é privado; URLs assinadas duram ProofURLTTL.
type ProofUploadHandler struct {
	storage storage.Service
	bucket  string
}

const (
	ProofBucket = "financial-proofs"
	ProofURLTTL = 24 * time.Hour
)

// validProofKinds restringe os valores aceitos em ?kind= — espelha as
// 3 entidades cobertas pelo upload no MVP. Adicionar uma nova categoria
// (ex.: "inspection") exige cadastrar aqui para a UI evitar usar valor
// fora do conjunto.
var validProofKinds = map[string]bool{
	"payout":     true,
	"charge":     true,
	"commission": true,
}

func NewProofUploadHandler(s storage.Service) *ProofUploadHandler {
	return &ProofUploadHandler{storage: s, bucket: ProofBucket}
}

type ProofUploadResponse struct {
	URL       string `json:"url"`
	Filename  string `json:"filename"`
	SizeBytes int64  `json:"size_bytes"`
	ExpiresAt string `json:"expires_at"`
}

// Upload godoc
// @Summary      Upload financial proof
// @Description  Multipart upload de um comprovante (PDF/imagem). Devolve URL assinada com TTL.
// @Tags         proofs
// @Accept       multipart/form-data
// @Produce      json
// @Security     BearerAuth
// @Param        file formData file true "Arquivo do comprovante"
// @Param        kind formData string true "payout | charge | commission"
// @Success      201 {object} response.Response{data=handlers.ProofUploadResponse}
// @Failure      400 {object} response.Response
// @Failure      403 {object} response.Response
// @Failure      500 {object} response.Response
// @Router       /proofs [post]
func (h *ProofUploadHandler) Upload(c *gin.Context) {
	if h.storage == nil {
		response.Error(c, http.StatusServiceUnavailable, "proof upload disabled: storage is not configured")
		return
	}

	ctx := c.Request.Context()
	tenantID, err := context.GetTenantID(ctx)
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	kind := strings.ToLower(strings.TrimSpace(c.PostForm("kind")))
	if !validProofKinds[kind] {
		response.ValidationError(c, "invalid kind; expected payout|charge|commission")
		return
	}
	file, err := c.FormFile("file")
	if err != nil {
		response.ValidationError(c, "file is required")
		return
	}
	if file.Size > 20*1024*1024 {
		response.ValidationError(c, "file exceeds 20MB limit")
		return
	}
	f, err := file.Open()
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	defer f.Close()

	contentType := file.Header.Get("Content-Type")
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	ext := strings.ToLower(filepath.Ext(file.Filename))
	if ext == "" {
		ext = ".bin"
	}
	// Object path layout: <tenant>/<kind>/<yyyy-mm>/<uuid><ext>
	// Mantém arquivos isolados por tenant + facilita TTL/cleanup por mês.
	now := time.Now().UTC()
	objName := fmt.Sprintf("%s/%s/%s/%s%s",
		tenantID, kind, now.Format("2006-01"), uuid.NewString(), ext)

	if _, err := h.storage.Upload(ctx, h.bucket, objName, contentType, f); err != nil {
		response.InternalServerError(c, fmt.Sprintf("storage upload failed: %v", err))
		return
	}

	// Devolve URL assinada (curto TTL). UI guarda só o path estável e
	// reemite quando precisar do download — a tabela de proofs por
	// entidade (payout_order.metadata.proof_url etc.) guarda o object
	// path; a UI chama /proofs/sign novamente quando o usuário clica.
	signed, err := h.storage.GetPresignedURL(ctx, h.bucket, objName, ProofURLTTL)
	if err != nil {
		response.InternalServerError(c, fmt.Sprintf("sign url failed: %v", err))
		return
	}

	audit.Record(ctx, audit.Entry{
		Action:     "proof.uploaded",
		EntityType: "FinancialProof",
		EntityID:   objName,
		Metadata: map[string]any{
			"kind":         kind,
			"size_bytes":   file.Size,
			"content_type": contentType,
			"bucket":       h.bucket,
		},
	})

	response.Created(c, "Proof uploaded successfully", ProofUploadResponse{
		URL:       signed,
		Filename:  objName,
		SizeBytes: file.Size,
		ExpiresAt: now.Add(ProofURLTTL).Format(time.RFC3339),
	})
}
