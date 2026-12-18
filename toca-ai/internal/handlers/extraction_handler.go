package handlers

import (
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-ai/internal/domain"
	"github.com/oginoino/toca/toca-ai/internal/services"
)

// ExtractionHandler expõe a extração de campos de documentos (OCR + IA). É uma
// rota interna (X-Internal-Key), chamada pelo toca-deal após o upload — não pelo
// browser. A resposta sempre traz um ExtractedDocument; falhas de OCR/LLM viram
// Status "failed"/"empty" no corpo, não erro HTTP.
type ExtractionHandler struct {
	svc             *services.ExtractionService
	financialClient *clients.FinancialClient
}

func NewExtractionHandler(svc *services.ExtractionService) *ExtractionHandler {
	return &ExtractionHandler{svc: svc}
}

// WithFinancialClient injeta a validação do recurso "intelligence" (OCR Pro) quando
// o tenant_id está disponível no payload ou no cabeçalho interno.
func (h *ExtractionHandler) WithFinancialClient(c *clients.FinancialClient) *ExtractionHandler {
	h.financialClient = c
	return h
}

// Extract godoc
// @Summary      Extrair campos de documento (rota interna)
// @Description  Rota interna (X-Internal-Key) chamada pelo toca-deal após upload. Realiza OCR + extração via IA e retorna os campos identificados. Falhas de OCR/LLM resultam em status "failed"/"empty" no corpo, não erro HTTP.
// @Tags         ai-internal
// @Accept       json
// @Produce      json
// @Param        X-Internal-Key  header  string                      true  "Chave de serviço interno"
// @Param        body            body    domain.ExtractDocumentRequest  true  "Payload da extração"
// @Success      200  {object}  domain.ExtractedDocument
// @Failure      400  {object}  map[string]string
// @Failure      500  {object}  map[string]string
// @Router       /ai/internal/documents/extract [post]
func (h *ExtractionHandler) Extract(c *gin.Context) {
	var req domain.ExtractDocumentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, "corpo inválido: "+err.Error())
		return
	}
	if strings.TrimSpace(req.DocumentURL) == "" {
		response.ValidationError(c, "document_url é obrigatório")
		return
	}
	if len(req.TargetFields) == 0 {
		response.ValidationError(c, "target_fields é obrigatório")
		return
	}
	tenantID := strings.TrimSpace(req.TenantID)
	if tenantID == "" {
		tenantID = strings.TrimSpace(c.GetHeader("X-Tenant-Id"))
	}
	if tenantID != "" && h.financialClient != nil {
		if err := h.financialClient.EnsureFeature(c.Request.Context(), tenantID, "intelligence"); err != nil {
			if response.RespondIfPlanDenied(c, err) {
				return
			}
		}
	}

	result, err := h.svc.Extract(c.Request.Context(), req)
	if err != nil {
		// M17: o detalhe da extração fica no log; o cliente recebe a mensagem
		// genérica do helper.
		response.InternalError(c, err)
		return
	}
	response.Success(c, "ok", result)
}
