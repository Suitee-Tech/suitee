package handlers

// DocumensoWebhookHandler — endpoint público POST /webhooks/documenso.
//
// O Documenso autentica seus webhooks via o header X-Documenso-Secret com
// comparação em tempo constante. Após a verificação, o payload é traduzido
// para o vocabulário interno (clicksign.WebhookPayload) via
// documenso.ToClicksignPayload antes de ser entregue ao WebhookService.
//
// Eventos "noop" (informativos, sem ação no EnvelopeService) são ignorados
// com 200 — o Documenso não deve re-tentar entregas bem-sucedidas.
//
// Semântica de resposta:
//   - 200: evento processado (ou descartado intencionalmente como noop/desconhecido)
//   - 400: corpo ilegível ou JSON inválido
//   - 401: X-Documenso-Secret ausente ou inválido

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-signature/internal/documenso"
	"github.com/oginoino/toca/toca-signature/internal/service"
)

// DocumensoWebhookHandler recebe eventos do Documenso via POST.
type DocumensoWebhookHandler struct {
	svc    *service.WebhookService
	secret string // DOCUMENSO_WEBHOOK_SECRET
}

// NewDocumensoWebhookHandler constrói o handler.
// secret deve ser o valor de DOCUMENSO_WEBHOOK_SECRET (lido em main.go e
// passado explicitamente para evitar dependência de os.Getenv dentro do handler).
func NewDocumensoWebhookHandler(svc *service.WebhookService, secret string) *DocumensoWebhookHandler {
	return &DocumensoWebhookHandler{svc: svc, secret: secret}
}

// Receive godoc
// @Summary      Receber webhook Documenso
// @Description  Endpoint público para eventos Documenso. Autenticado via X-Documenso-Secret.
// @Tags         webhooks
// @Accept       json
// @Produce      plain
// @Param        X-Documenso-Secret  header  string  true  "Segredo configurado no webhook Documenso"
// @Success      200  {string}  string  "OK"
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Router       /webhooks/documenso [post]
func (h *DocumensoWebhookHandler) Receive(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4<<20)
	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			response.Error(c, http.StatusRequestEntityTooLarge, "payload too large")
			return
		}
		response.ValidationError(c, "failed to read body")
		return
	}

	log.Printf("documenso webhook received ip=%s bytes=%d secret_present=%t",
		c.ClientIP(), len(body), c.GetHeader(documenso.WebhookSecretHeader) != "")

	// 1. Verificar segredo do header (tempo constante).
	if err := documenso.VerifySecret(c.GetHeader(documenso.WebhookSecretHeader), h.secret); err != nil {
		log.Printf("documenso webhook secret rejected: %v (ip=%s)", err, c.ClientIP())
		response.Unauthorized(c, "invalid webhook secret")
		return
	}

	// 2. Parse do payload Documenso.
	payload, err := documenso.ParsePayload(body)
	if err != nil {
		log.Printf("documenso webhook body parse failed: %v", err)
		response.ValidationError(c, "invalid payload")
		return
	}

	// 3. Traduzir para o formato interno (compatível com WebhookService).
	csPayload, err := documenso.ToClicksignPayload(payload)
	if err != nil {
		// Evento com shape inesperado — ignorar com 200 para não forçar retry.
		log.Printf("documenso webhook: ToClicksignPayload error (ignored): %v", err)
		c.Status(http.StatusOK)
		return
	}

	// 4. Eventos "noop" (informativos, ex.: document.created) — ack sem processamento.
	if csPayload.Event.Name == "noop" {
		log.Printf("documenso webhook: noop event %q — ack without processing", payload.Event)
		c.Status(http.StatusOK)
		return
	}

	// 5. Entregar ao WebhookService (mesmo caminho do Clicksign).
	// WebhookID do Documenso é o ID fixo da inscrição de webhook e colidiria
	// entre entregas diferentes. Usamos header explícito de delivery quando
	// presente; caso contrário, o hash criptográfico do raw body.
	deliveryID := strings.TrimSpace(c.GetHeader("X-Delivery-Id"))
	if deliveryID == "" {
		deliveryID = strings.TrimSpace(c.GetHeader("X-Documenso-Delivery-Id"))
	}
	if deliveryID == "" {
		sum := sha256.Sum256(body)
		deliveryID = fmt.Sprintf("documenso:%s", hex.EncodeToString(sum[:16]))
	}
	sigHeader := c.GetHeader(documenso.WebhookSecretHeader)
	if err := h.svc.Process(c.Request.Context(), *csPayload, body, deliveryID, c.ClientIP(), sigHeader); err != nil {
		// Logar e ack com 200: o evento já está em signature.webhook_events
		// com process_error para replay. Não queremos que o Documenso retente.
		log.Printf("documenso webhook process error (event=%s): %v", payload.Event, err)
	}
	c.Status(http.StatusOK)
}
