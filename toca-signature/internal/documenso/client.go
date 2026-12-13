// Package documenso — Client que implementa clicksign.API sobre a Documenso API v2-beta.
//
// Estratégia de mapeamento:
//   - 1 Envelope  Clicksign ↔ 1 Document   Documenso (ID int64 → string)
//   - 1 Signer    Clicksign ↔ 1 Recipient  Documenso (ID int64 → string)
//   - Requirements Clicksign → Fields       Documenso (signature field por recipient)
//
// O client usa o pkg/clients.HTTPClient existente para manter circuit breaker,
// retry e OTel propagation iguais ao client Clicksign.
package documenso

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-signature/internal/clicksign"
)

// ─── Credentials Documenso ───────────────────────────────────────────────────

// DocumensoCredentials guarda as credenciais por tenant para o Documenso.
type DocumensoCredentials struct {
	// BaseURL é a URL pública da instância Documenso (ex: https://sign.suitee.com.br).
	BaseURL string
	// APIKey é a chave de API do Team Documenso para este tenant.
	APIKey string
	// TeamID é o ID numérico do Team Documenso (necessário em algumas rotas).
	TeamID int64
	// WebhookSecret é o segredo configurado no webhook Documenso para este tenant.
	WebhookSecret string
}

// DocumensoCredentialProvider é a interface que o Client usa para buscar
// as credenciais Documenso por tenant.
type DocumensoCredentialProvider interface {
	GetDocumenso(ctx context.Context, tenantID string) (*DocumensoCredentials, error)
}

// ─── Client ───────────────────────────────────────────────────────────────────

// Client implementa clicksign.API usando a Documenso API v2-beta.
// É seguro para uso concorrente.
type Client struct {
	creds       DocumensoCredentialProvider
	db          *DBReader // nil when DOCUMENSO_DATABASE_URL not set
	selfBaseURL string    // URL interna deste serviço (toca-signature) para proxy de PDF

	mu    sync.RWMutex
	cache map[string]*tenantClient
}

type tenantClient struct {
	http  *clients.HTTPClient
	creds *DocumensoCredentials
}

// NewClient cria um Client Documenso. O DocumensoCredentialProvider é chamado
// para cada tenant na primeira vez que ele faz uma chamada.
func NewClient(creds DocumensoCredentialProvider) *Client {
	return &Client{
		creds: creds,
		cache: make(map[string]*tenantClient),
	}
}

// NewClientWithDB cria um Client com acesso direto ao banco do Documenso para
// download do PDF assinado. selfBaseURL é a URL interna do próprio toca-signature
// (ex: http://toca-toca-signature-1:8093), usada para construir o link proxy.
func NewClientWithDB(creds DocumensoCredentialProvider, dbDSN, selfBaseURL string) *Client {
	var dr *DBReader
	if dbDSN != "" {
		dr = NewDBReader(dbDSN)
	}
	return &Client{
		creds:       creds,
		db:          dr,
		selfBaseURL: strings.TrimRight(selfBaseURL, "/"),
		cache:       make(map[string]*tenantClient),
	}
}

// NewClientWithPool cria um Client compartilhando um pgxpool.Pool pré-alocado.
func NewClientWithPool(creds DocumensoCredentialProvider, pool *pgxpool.Pool, selfBaseURL string) *Client {
	var dr *DBReader
	if pool != nil {
		dr = NewDBReaderWithPool(pool)
	}
	return &Client{
		creds:       creds,
		db:          dr,
		selfBaseURL: strings.TrimRight(selfBaseURL, "/"),
		cache:       make(map[string]*tenantClient),
	}
}

// httpFor retorna (ou cria) o cliente HTTP cacheado para um tenant.
func (c *Client) httpFor(ctx context.Context, tenantID string) (*tenantClient, error) {
	c.mu.RLock()
	tc, ok := c.cache[tenantID]
	c.mu.RUnlock()
	if ok {
		return tc, nil
	}

	creds, err := c.creds.GetDocumenso(ctx, tenantID)
	if err != nil {
		return nil, fmt.Errorf("documenso: load credentials for tenant %q: %w", tenantID, err)
	}

	baseURL := strings.TrimRight(creds.BaseURL, "/")
	httpClient := clients.NewHTTPClient(baseURL,
		clients.WithTimeout(90*time.Second),
		clients.WithHeaders(func(h http.Header) {
			h.Set("Authorization", "Bearer "+creds.APIKey)
			h.Set("Content-Type", "application/json")
			h.Set("Accept", "application/json")
		}),
	)

	tc = &tenantClient{http: httpClient, creds: creds}
	c.mu.Lock()
	c.cache[tenantID] = tc
	c.mu.Unlock()
	return tc, nil
}

// InvalidateCache remove as credenciais cacheadas para um tenant,
// forçando recarga na próxima chamada (usado após rotação de API key).
func (c *Client) InvalidateCache(tenantID string) {
	c.mu.Lock()
	delete(c.cache, tenantID)
	c.mu.Unlock()
}

// ─── Implementação clicksign.API ──────────────────────────────────────────────

// CreateEnvelope cria um envelope Documenso via API v2 (multipart/form-data).
// Retorna um EnvelopeResource com ID = envelope ID retornado pela API.
func (c *Client) CreateEnvelope(ctx context.Context, tenantID, name string, sequential bool) (*clicksign.EnvelopeResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	// API v2: POST /api/v2/envelope/create com multipart/form-data.
	// meta.language/timezone/dateFormat definem idioma, fuso e formato brasileiros
	// nos emails e na tela de assinatura, inclusive fora do container local.
	payload := map[string]any{
		"title": name,
		"type":  "DOCUMENT",
		"meta":  defaultEnvelopeMeta(sequential),
	}
	payloadJSON, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("documenso CreateEnvelope: marshal payload: %w", err)
	}

	var resp CreateDocumentResponse
	if err := doMultipart(ctx, tc.http, "/api/v2/envelope/create", payloadJSON, nil, "", tc.creds.APIKey, &resp); err != nil {
		return nil, fmt.Errorf("documenso CreateEnvelope: %w", err)
	}

	logger.FromContext(ctx).Info("documenso: envelope criado",
		"tenant_id", tenantID,
		"envelope_id", resp.EnvelopeID,
		"title", name,
	)

	return &clicksign.EnvelopeResource{
		ID:   resp.EnvelopeID,
		Type: "envelopes",
		Attributes: clicksign.EnvelopeAttributes{
			Name:   name,
			Status: "draft",
		},
	}, nil
}

// GetEnvelope retorna o estado atual de um envelope Documenso.
func (c *Client) GetEnvelope(ctx context.Context, tenantID, envelopeID string) (*clicksign.EnvelopeResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	var doc DocumentMeta
	path := "/api/v2/envelope/" + envelopeID
	if err := doJSON(ctx, tc.http, http.MethodGet, path, nil, &doc); err != nil {
		return nil, fmt.Errorf("documenso GetEnvelope %s: %w", envelopeID, err)
	}

	return &clicksign.EnvelopeResource{
		ID:   envelopeID,
		Type: "envelopes",
		Attributes: clicksign.EnvelopeAttributes{
			Name:   doc.Title,
			Status: mapDocumentStatus(doc.Status),
		},
	}, nil
}

// ListSigners retorna os recipients (signatários) de um envelope Documenso.
func (c *Client) ListSigners(ctx context.Context, tenantID, envelopeID string) ([]clicksign.SignerResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	// API v2: GET /api/v2/envelope/{envelopeId} retorna o envelope completo com recipients
	var doc DocumentMeta
	path := "/api/v2/envelope/" + envelopeID
	if err := doJSON(ctx, tc.http, http.MethodGet, path, nil, &doc); err != nil {
		return nil, fmt.Errorf("documenso ListSigners %s: %w", envelopeID, err)
	}

	out := make([]clicksign.SignerResource, 0, len(doc.Recipients))
	for _, r := range doc.Recipients {
		out = append(out, recipientToSigner(r))
	}
	return out, nil
}

// ListDocuments retorna o documento assinado (Documenso tem 1 PDF por documento).
// O DocumentResource retornado tem SignedURL() preenchido quando status=COMPLETED.
// Quando o Documenso usa armazenamento local (sem S3), signedDocumentUrl fica vazio
// no payload da API — nesse caso usamos o proxy interno do toca-signature para
// servir o PDF diretamente do banco do Documenso.
func (c *Client) ListDocuments(ctx context.Context, tenantID, envelopeID string) ([]clicksign.DocumentResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	var doc DocumentMeta
	path := "/api/v2/envelope/" + envelopeID
	if err := doJSON(ctx, tc.http, http.MethodGet, path, nil, &doc); err != nil {
		return nil, fmt.Errorf("documenso ListDocuments %s: %w", envelopeID, err)
	}

	signedURL := doc.SignedDocumentURL
	// Documenso CE com armazenamento local não popula signedDocumentUrl.
	// Quando o envelope está COMPLETED, construímos uma URL para o proxy
	// interno do toca-signature que lê o PDF diretamente do banco.
	if signedURL == "" && doc.Status == DocumentStatusCompleted && c.selfBaseURL != "" {
		// Proxy interno protegido por InternalOrUserMiddleware (/api/v1/signature/internal).
		signedURL = c.selfBaseURL + "/api/v1/signature/internal/documenso/signed-pdf/" + envelopeID
	}

	res := clicksign.DocumentResource{
		ID:   envelopeID,
		Type: "documents",
		Attributes: clicksign.DocumentAttributes{
			Status:        mapDocumentStatus(doc.Status),
			SignedFileURL: signedURL,
			DownloadURL:   signedURL,
		},
		Links: clicksign.DocumentLinks{
			Files: clicksign.DocumentLinkFiles{
				Signed: signedURL,
			},
		},
	}
	return []clicksign.DocumentResource{res}, nil
}

// DownloadSignedPDF retorna os bytes do PDF assinado para o envelope dado,
// lendo diretamente do banco do Documenso. Retorna ErrNoSignedPDF quando
// o envelope ainda não foi selado ou o banco não está configurado.
func (c *Client) DownloadSignedPDF(ctx context.Context, envelopeID string) ([]byte, error) {
	if c.db == nil {
		return nil, ErrNoSignedPDF
	}
	return c.db.DownloadSignedPDF(ctx, envelopeID)
}

// UploadDocument faz o upload do PDF para um envelope Documenso via API v2.
// A API v2 usa POST /api/v2/envelope/item/create-many com multipart/form-data.
func (c *Client) UploadDocument(ctx context.Context, tenantID, envelopeID string, req clicksign.DocumentRequest) (*clicksign.DocumentResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	// Decodifica o PDF do base64/data URL
	pdfBytes, err := decodePDFContent(req.ContentBase64)
	if err != nil {
		return nil, fmt.Errorf("documenso UploadDocument: decodificar PDF: %w", err)
	}

	// API v2: POST /api/v2/envelope/item/create-many com multipart/form-data
	// payload: {"envelopeId": "<id>"}
	// files: arquivo PDF
	payloadJSON, err := json.Marshal(map[string]any{
		"envelopeId": envelopeID,
	})
	if err != nil {
		return nil, fmt.Errorf("documenso UploadDocument: marshal payload: %w", err)
	}

	var resp map[string]any
	if err := doMultipart(ctx, tc.http, "/api/v2/envelope/item/create-many", payloadJSON, pdfBytes, req.Filename, tc.creds.APIKey, &resp); err != nil {
		return nil, fmt.Errorf("documenso UploadDocument: %w", err)
	}

	logger.FromContext(ctx).Info("documenso: PDF enviado",
		"tenant_id", tenantID,
		"envelope_id", envelopeID,
		"filename", req.Filename,
		"bytes", len(pdfBytes),
	)

	return &clicksign.DocumentResource{
		ID:   envelopeID,
		Type: "envelopes",
		Attributes: clicksign.DocumentAttributes{
			Filename: req.Filename,
			Status:   "draft",
		},
	}, nil
}

// AddSigner adiciona um recipient ao envelope Documenso.
// API v2: POST /api/v2/envelope/recipient/create-many
func (c *Client) AddSigner(ctx context.Context, tenantID, envelopeID string, req clicksign.SignerRequest) (*clicksign.SignerResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	signerData := map[string]any{
		"name":  req.Name,
		"email": req.Email,
		"role":  "SIGNER",
	}
	if req.Group > 0 {
		signerData["signingOrder"] = req.Group
	}
	addReq := map[string]any{
		"envelopeId": envelopeID,
		"data":       []map[string]any{signerData},
	}
	var resp struct {
		Data []RecipientResource `json:"data"`
	}
	path := "/api/v2/envelope/recipient/create-many"
	if err := doJSON(ctx, tc.http, http.MethodPost, path, addReq, &resp); err != nil {
		return nil, fmt.Errorf("documenso AddSigner %s: %w", envelopeID, err)
	}

	if len(resp.Data) == 0 {
		return nil, fmt.Errorf("documenso AddSigner %s: nenhum recipient retornado", envelopeID)
	}

	recipient := resp.Data[0]
	logger.FromContext(ctx).Info("documenso: recipient adicionado",
		"tenant_id", tenantID,
		"envelope_id", envelopeID,
		"recipient_id", recipient.ID,
		"email", recipient.Email,
	)

	signer := recipientToSigner(recipient)
	return &signer, nil
}

// UpdateSigner atualiza nome/email de um recipient antes da assinatura.
// API v2: POST /api/v2/envelope/recipient/update-many
func (c *Client) UpdateSigner(ctx context.Context, tenantID, envelopeID, signerKey string, req clicksign.SignerRequest) (*clicksign.SignerResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	recipientID, err := strconv.ParseInt(strings.TrimSpace(signerKey), 10, 64)
	if err != nil {
		return nil, fmt.Errorf("documenso UpdateSigner %s/%s: invalid numeric recipient id: %w", envelopeID, signerKey, err)
	}

	updateReq := map[string]any{
		"envelopeId": envelopeID,
		"data": []map[string]any{
			{
				"id":    recipientID,
				"name":  req.Name,
				"email": req.Email,
			},
		},
	}
	var resp struct {
		Data []RecipientResource `json:"data"`
	}
	path := "/api/v2/envelope/recipient/update-many"
	if err := doJSON(ctx, tc.http, http.MethodPost, path, updateReq, &resp); err != nil {
		return nil, fmt.Errorf("documenso UpdateSigner %s/%s: %w", envelopeID, signerKey, err)
	}
	if len(resp.Data) == 0 {
		return nil, fmt.Errorf("documenso UpdateSigner %s/%s: nenhum recipient retornado", envelopeID, signerKey)
	}

	signer := recipientToSigner(resp.Data[0])
	return &signer, nil
}

// AddRequirement adiciona campos de assinatura ao envelope Documenso.
// API v2: POST /api/v2/envelope/field/create-many
//
// Mapeamento Clicksign → Documenso:
//   - Action "agree" (qualification/role): cria 1 SIGNATURE + 1 DATE escalonados por signatário.
//   - Action "provide_evidence" (autenticação, ex: email OTP): no-op no Documenso,
//     pois a autenticação por email é configurada nativamente no nível do recipient/envelope.
//     Retorna um RequirementResource sintético sem chamar a API.
func (c *Client) AddRequirement(ctx context.Context, tenantID, envelopeID string, req clicksign.RequirementRequest, rels clicksign.RequirementRelationships) (*clicksign.RequirementResource, error) {
	// Autenticação (provide_evidence) é no-op: Documenso gerencia auth nativamente.
	// Criar campos redundantes aqui causaria sobreposição de fields no documento.
	if req.Action == clicksign.RequirementActionProvideEvidence {
		logger.FromContext(ctx).Info("documenso: AddRequirement provide_evidence ignorado (auth nativa)",
			"tenant_id", tenantID,
			"envelope_id", envelopeID,
			"auth", req.Auth,
		)
		var recipientID int64
		if rels.Signer != nil {
			rid, _ := strconv.ParseInt(rels.Signer.Data.ID, 10, 64)
			recipientID = rid
		}
		return &clicksign.RequirementResource{
			ID:         strconv.FormatInt(recipientID, 10),
			Type:       "fields",
			Attributes: req,
		}, nil
	}

	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	// Extrai recipientID das relationships — o ID é string do nosso sidecar,
	// mas a API v2 Documenso usa int64. Convertemos de volta.
	var recipientID int64
	if rels.Signer != nil {
		rid, err := strconv.ParseInt(rels.Signer.Data.ID, 10, 64)
		if err == nil {
			recipientID = rid
		}
	}

	// API v2: campos renomeados em relação à v2-beta
	// pageNumber → page, pageX → positionX, pageY → positionY, pageWidth → width, pageHeight → height
	// Os valores são percentuais (0-100) da dimensão da página.
	//
	// Posicionamento escalonado e sem sobreposição mesmo com 4+ signatários:
	// índices 0..2 ficam na coluna esquerda (78/85/91), 3..5 na coluna direita
	// e a partir do 6º signatário os pares sobem na página em degraus de 8%.
	posX, dateX, posY, sigW, dateW := documensoSignatureSlot(req.SignerIndex)

	fieldReq := map[string]any{
		"envelopeId": envelopeID,
		"data": []map[string]any{
			{
				"recipientId": recipientID,
				"type":        "SIGNATURE",
				"page":        1,
				"positionX":   posX,
				"positionY":   posY,
				"width":       sigW,
				"height":      7.0,
			},
			{
				"recipientId": recipientID,
				"type":        "DATE",
				"page":        1,
				"positionX":   dateX,
				"positionY":   posY,
				"width":       dateW,
				"height":      7.0,
			},
		},
	}

	var resp map[string]any
	path := "/api/v2/envelope/field/create-many"
	if err := doJSON(ctx, tc.http, http.MethodPost, path, fieldReq, &resp); err != nil {
		return nil, fmt.Errorf("documenso AddRequirement %s: %w", envelopeID, err)
	}

	logger.FromContext(ctx).Info("documenso: campos de assinatura criados",
		"tenant_id", tenantID,
		"envelope_id", envelopeID,
		"recipient_id", recipientID,
		"signer_index", req.SignerIndex,
		"pos_y", posY,
	)

	// Monta RequirementResource sintético
	return &clicksign.RequirementResource{
		ID:         strconv.FormatInt(recipientID, 10),
		Type:       "fields",
		Attributes: req,
	}, nil
}

// documensoSignatureSlot calcula coordenadas percentuais não sobrepostas na
// página para assinatura + data. Os 3 primeiros signatários mantêm a coluna
// esquerda (y=78/85/91), 3 seguintes vão para a coluna direita (y=78/85/91) e
// signatários adicionais sobem em pares na página sem colisão.
func documensoSignatureSlot(index int) (posX, dateX, posY, sigW, dateW float64) {
	if index < 0 {
		index = 0
	}
	rows := [3]float64{78.0, 85.0, 91.0}
	if index < 3 {
		return 5.0, 37.0, rows[index], 30.0, 20.0
	}
	if index < 6 {
		return 55.0, 79.0, rows[index-3], 22.0, 16.0
	}
	extra := index - 6
	pair := extra / 2
	col := extra % 2
	y := 70.0 - float64(pair)*8.0
	if y < 8.0 {
		y = 8.0 + float64((extra/2)%7)*8.0
	}
	if col == 0 {
		return 5.0, 29.0, y, 22.0, 16.0
	}
	return 55.0, 79.0, y, 22.0, 16.0
}

// ActivateEnvelope envia o envelope para assinatura via /api/v2/envelope/distribute.
func (c *Client) ActivateEnvelope(ctx context.Context, tenantID, envelopeID string) (*clicksign.EnvelopeResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	// API v2: POST /api/v2/envelope/distribute
	req := map[string]any{
		"envelopeId": envelopeID,
	}

	var doc DocumentMeta
	if err := doJSON(ctx, tc.http, http.MethodPost, "/api/v2/envelope/distribute", req, &doc); err != nil {
		return nil, fmt.Errorf("documenso ActivateEnvelope %s: %w", envelopeID, err)
	}

	logger.FromContext(ctx).Info("documenso: envelope enviado para assinatura",
		"tenant_id", tenantID,
		"envelope_id", envelopeID,
	)

	return &clicksign.EnvelopeResource{
		ID:   envelopeID,
		Type: "envelopes",
		Attributes: clicksign.EnvelopeAttributes{
			Name:   doc.Title,
			Status: mapDocumentStatus(doc.Status),
		},
	}, nil
}

// CancelEnvelope cancela um envelope Documenso via API v2.
func (c *Client) CancelEnvelope(ctx context.Context, tenantID, envelopeID string) error {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return err
	}

	// API v2: POST /api/v2/envelope/cancel
	req := map[string]any{
		"envelopeId": envelopeID,
	}
	if err := doJSON(ctx, tc.http, http.MethodPost, "/api/v2/envelope/cancel", req, nil); err != nil {
		return fmt.Errorf("documenso CancelEnvelope %s: %w", envelopeID, err)
	}

	logger.FromContext(ctx).Info("documenso: envelope cancelado",
		"tenant_id", tenantID,
		"envelope_id", envelopeID,
	)
	return nil
}

// ResendNotification reenvia a notificação de assinatura.
// Se signerKey for vazio, reenvio para todos os recipients pendentes.
// API v2: POST /api/v2/envelope/redistribute — requer recipients como []int64.
//
// NOTA: O Documenso gerencia o envio sequencial nativamente via /distribute.
// Quando signerKey é vazio (broadcast), apenas recipients que JÁ deveriam ter
// recebido o convite (grupo ativo) são redistribuídos — evitando lembretes
// prematuros para signatários de grupos futuros em envelopes sequenciais.
func (c *Client) ResendNotification(ctx context.Context, tenantID, envelopeID, signerKey string) error {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return err
	}

	// Monta a lista de recipient IDs
	var recipientIDs []int64
	if signerKey != "" {
		// Apenas o recipient específico
		rid, err := strconv.ParseInt(signerKey, 10, 64)
		if err != nil {
			return fmt.Errorf("documenso ResendNotification: signerKey %q não é int: %w", signerKey, err)
		}
		recipientIDs = []int64{rid}
	} else {
		// Busca todos os recipients do envelope e redistribui apenas para os PENDING
		// (não SIGNED/DECLINED) — o Documenso gerencia a ordem sequencial via distribute;
		// um redistribute para todos quebraria a ordem enviando lembretes a grupos futuros.
		var doc DocumentMeta
		if err := doJSON(ctx, tc.http, http.MethodGet, "/api/v2/envelope/"+envelopeID, nil, &doc); err != nil {
			return fmt.Errorf("documenso ResendNotification (get envelope) %s: %w", envelopeID, err)
		}
		// Se o envelope acabou de ser distribuído (status PENDING), o Documenso já
		// enviou os emails para o grupo ativo — não precisamos redistribuir.
		if doc.Status == DocumentStatusPending {
			logger.FromContext(ctx).Info("documenso: ResendNotification ignorado — envelope recém-distribuído (status PENDING); emails já enviados pelo distribute",
				"envelope_id", envelopeID,
			)
			return nil
		}
		for _, r := range doc.Recipients {
			// Só redistribui para recipients que ainda não assinaram
			if r.SigningStatus != "SIGNED" && r.SigningStatus != "DECLINED" {
				recipientIDs = append(recipientIDs, r.ID)
			}
		}
	}

	if len(recipientIDs) == 0 {
		// Nenhum recipient — sem notificação necessária
		return nil
	}

	req := map[string]any{
		"envelopeId": envelopeID,
		"recipients": recipientIDs,
	}
	if err := doJSON(ctx, tc.http, http.MethodPost, "/api/v2/envelope/redistribute", req, nil); err != nil {
		return fmt.Errorf("documenso ResendNotification %s/%s: %w", envelopeID, signerKey, err)
	}
	return nil
}

// ─── Helpers internos ─────────────────────────────────────────────────────────

// doMultipart executa uma requisição multipart/form-data via pkg/clients.HTTPClient.
// payloadJSON é o campo \"payload\" (JSON object).
// fileBytes é o conteúdo do arquivo PDF (pode ser nil para /envelope/create).
// filename é o nome do arquivo PDF (vazio se fileBytes nil).
// apiKey é a chave de API Bearer para autenticação.
func doMultipart(ctx context.Context, hc *clients.HTTPClient, path string, payloadJSON, fileBytes []byte, filename, apiKey string, out any) error {
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)

	// Campo "payload" como JSON
	payloadHeader := textproto.MIMEHeader{}
	payloadHeader.Set("Content-Disposition", `form-data; name="payload"`)
	payloadHeader.Set("Content-Type", "application/json")
	payloadPart, err := mw.CreatePart(payloadHeader)
	if err != nil {
		return fmt.Errorf("doMultipart criar part payload: %w", err)
	}
	if _, err := payloadPart.Write(payloadJSON); err != nil {
		return fmt.Errorf("doMultipart escrever payload: %w", err)
	}

	// Campo "files" (opcional)
	if len(fileBytes) > 0 {
		if filename == "" {
			filename = "document.pdf"
		}
		// Documenso uses the filename as the EnvelopeItem title, and when sending
		// the completion email it appends ".pdf" to that title automatically:
		//   fileNameToUse = envelopeItem.title + '.pdf'
		// If we send "contrato-<id>.pdf" the email attachment becomes
		// "contrato-<id>.pdf.pdf". Strip the extension here so Documenso
		// adds it once and the attachment is named "contrato-<id>.pdf".
		filenameForPart := strings.TrimSuffix(filename, ".pdf")
		fileHeader := textproto.MIMEHeader{}
		fileHeader.Set("Content-Disposition", fmt.Sprintf(`form-data; name="files"; filename="%s"`, filenameForPart))
		fileHeader.Set("Content-Type", "application/pdf")
		filePart, err := mw.CreatePart(fileHeader)
		if err != nil {
			return fmt.Errorf("doMultipart criar part file: %w", err)
		}
		if _, err := filePart.Write(fileBytes); err != nil {
			return fmt.Errorf("doMultipart escrever file: %w", err)
		}
	}
	mw.Close()

	// hc.BaseURL é campo público string — concatenamos diretamente.
	fullURL := hc.BaseURL + path
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, fullURL, &body)
	if err != nil {
		return fmt.Errorf("doMultipart criar request: %w", err)
	}
	httpReq.Header.Set("Content-Type", mw.FormDataContentType())
	httpReq.Header.Set("Authorization", "Bearer "+apiKey)
	httpReq.Header.Set("Accept", "application/json")

	cl := &http.Client{Timeout: 60 * time.Second}
	resp, err := cl.Do(httpReq)
	if err != nil {
		return fmt.Errorf("doMultipart %s: %w", path, err)
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("doMultipart ler resposta: %w", err)
	}

	if resp.StatusCode >= 400 {
		var errBody documensoErrorBody
		_ = json.Unmarshal(respBody, &errBody)
		return &APIError{
			Method:  http.MethodPost,
			URL:     fullURL,
			Status:  resp.StatusCode,
			Message: errBody.Message,
			Body:    truncateBody(string(respBody), 300),
		}
	}

	if out != nil && len(respBody) > 0 {
		if err := json.Unmarshal(respBody, out); err != nil {
			return fmt.Errorf("doMultipart decode %s: %w body=%s", path, err, truncateBody(string(respBody), 200))
		}
	}
	return nil
}

// doJSON executa uma requisição usando o pkg/clients.HTTPClient e decodifica
// a resposta JSON diretamente em out (a API Documenso não usa o wrapper JSON:API).
// out pode ser nil quando o endpoint retorna 204 ou o body não nos interessa.
func doJSON(ctx context.Context, hc *clients.HTTPClient, method, path string, body, out any) error {
	resp, err := hc.Do(ctx, method, path, body)
	if err != nil {
		return fmt.Errorf("documenso %s %s: %w", method, path, err)
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("read response body: %w", err)
	}

	if resp.StatusCode >= 400 {
		var errBody documensoErrorBody
		_ = json.Unmarshal(respBody, &errBody)
		fullURL := ""
		if resp.Request != nil && resp.Request.URL != nil {
			fullURL = resp.Request.URL.String()
		}
		return &APIError{
			Method:  method,
			URL:     fullURL,
			Status:  resp.StatusCode,
			Message: errBody.Message,
			Body:    truncateBody(string(respBody), 300),
		}
	}

	if out != nil && len(respBody) > 0 {
		if err := json.Unmarshal(respBody, out); err != nil {
			return fmt.Errorf("decode documenso response %s %s: %w body=%s", method, path, err, truncateBody(string(respBody), 200))
		}
	}
	return nil
}

// putToS3 faz PUT do PDF para a uploadUrl S3 pré-assinada do Documenso.
func putToS3(ctx context.Context, uploadURL string, pdfBytes []byte) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, uploadURL, bytes.NewReader(pdfBytes))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/pdf")

	cl := &http.Client{Timeout: 60 * time.Second}
	resp, err := cl.Do(req)
	if err != nil {
		return fmt.Errorf("S3 PUT: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		b, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("S3 PUT status=%d body=%s", resp.StatusCode, truncateBody(string(b), 200))
	}
	return nil
}

// decodePDFContent extrai os bytes PDF de um data URL ou base64 puro.
func decodePDFContent(content string) ([]byte, error) {
	const pdfDataURLPrefix = "data:application/pdf;base64,"
	raw := content
	if strings.HasPrefix(content, pdfDataURLPrefix) {
		raw = strings.TrimPrefix(content, pdfDataURLPrefix)
	}
	b, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		return nil, fmt.Errorf("base64 decode: %w", err)
	}
	if len(b) == 0 {
		return nil, fmt.Errorf("PDF vazio após decode")
	}
	return b, nil
}

// recipientToSigner converte um RecipientResource Documenso em clicksign.SignerResource.
// O SigningURL do Documenso é armazenado em RequestSignatureKey como campo de extensão
// até que o domain model de Signer seja ampliado para suportar URLs de embedding.
func recipientToSigner(r RecipientResource) clicksign.SignerResource {
	signerID := strconv.FormatInt(r.ID, 10)
	// A API v2 do Documenso usa signingStatus para o estado de assinatura do recipient.
	// Em envelopes PENDING/COMPLETED `status` pode vir vazio ou stale enquanto
	// `signingStatus` reflete SIGNED/REJECTED/DECLINED.
	effectiveStatus := r.Status
	if strings.EqualFold(r.SigningStatus, "SIGNED") ||
		strings.EqualFold(r.SigningStatus, "DECLINED") ||
		strings.EqualFold(r.SigningStatus, "REJECTED") ||
		(effectiveStatus == "" && r.SigningStatus != "") {
		effectiveStatus = RecipientStatus(strings.ToUpper(strings.TrimSpace(r.SigningStatus)))
	}
	status := mapRecipientStatus(effectiveStatus)

	var signedAt string
	if r.SignedAt != nil {
		signedAt = r.SignedAt.Format(time.RFC3339)
	}

	// RequestSignatureKey é reutilizado para carregar o signing URL do Documenso
	// (campo temporário até que o model de Signer tenha um campo dedicado).
	return clicksign.SignerResource{
		ID:   signerID,
		Type: "signers",
		Attributes: clicksign.SignerAttributes{
			Name:                r.Name,
			Email:               r.Email,
			Status:              status,
			SignedAt:            signedAt,
			RefusedReason:       r.RejectionReason,
			RequestSignatureKey: r.SigningToken, // token de assinatura Documenso
		},
	}
}

// mapRecipientStatus converte RecipientStatus Documenso para o status string Clicksign.
// A API v2 usa signingStatus quando status não está preenchido (ex: em DRAFT).
func mapRecipientStatus(s RecipientStatus) string {
	switch RecipientStatus(strings.ToUpper(strings.TrimSpace(string(s)))) {
	case RecipientStatusPending:
		return "waiting"
	case RecipientStatusViewed:
		return "viewed"
	case RecipientStatusSigned, RecipientStatusCompleted:
		return "signed"
	case RecipientStatusDeclined, RecipientStatus("REJECTED"):
		return "refused"
	case "":
		// Em DRAFT, status pode ser vazio — tratamos como pending
		return "waiting"
	default:
		return strings.ToLower(string(s))
	}
}

// mapAuthToFieldType converte o auth method Clicksign no tipo de campo Documenso.
func mapAuthToFieldType(auth string) FieldType {
	// No Documenso todos os recipients assinam via SIGNATURE field.
	// A autenticação (email OTP) é configurada no nível do Document.
	return FieldTypeSignature
}

func defaultEnvelopeMeta(sequential bool) map[string]any {
	lang := strings.TrimSpace(config.GetEnv("DOCUMENSO_DEFAULT_LANGUAGE", "pt-BR"))
	if lang == "" {
		lang = "pt-BR"
	}
	tz := strings.TrimSpace(config.GetEnv("DOCUMENSO_DEFAULT_TIMEZONE", ""))
	if tz == "" {
		tz = strings.TrimSpace(config.GetEnv("APP_TIMEZONE", "America/Sao_Paulo"))
	}
	if tz == "" {
		tz = "America/Sao_Paulo"
	}
	dateFormat := strings.TrimSpace(config.GetEnv("DOCUMENSO_DEFAULT_DATE_FORMAT", "dd/MM/yyyy HH:mm"))
	if dateFormat == "" {
		dateFormat = "dd/MM/yyyy HH:mm"
	}
	meta := map[string]any{
		"language":   lang,
		"timezone":   tz,
		"dateFormat": dateFormat,
	}
	if sequential {
		meta["signingOrder"] = "SEQUENTIAL"
	}
	return meta
}

func truncateBody(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "..."
}

// ─── Verificação de interface em tempo de compilação ─────────────────────────

// Garante que *Client satisfaz clicksign.API em tempo de compilação.
// Se algum método for removido ou mudar assinatura, o build falha aqui.
var _ clicksign.API = (*Client)(nil)

// ─── Credentials provider padrão (env) ───────────────────────────────────────

// EnvDocumensoCredentialProvider lê as credenciais Documenso de variáveis de ambiente.
// Usado como fallback quando não há credenciais por tenant no banco.
//
// Variáveis:
//   DOCUMENSO_BASE_URL        — URL da instância (ex: https://sign.suitee.com.br)
//   DOCUMENSO_API_KEY         — API key global (tenant padrão)
//   DOCUMENSO_WEBHOOK_SECRET  — Segredo do webhook
type EnvDocumensoCredentialProvider struct{}

func NewEnvDocumensoCredentialProvider() *EnvDocumensoCredentialProvider {
	return &EnvDocumensoCredentialProvider{}
}

func (p *EnvDocumensoCredentialProvider) GetDocumenso(ctx context.Context, tenantID string) (*DocumensoCredentials, error) {
	baseURL := config.GetEnv("DOCUMENSO_BASE_URL", "")
	apiKey := config.GetEnv("DOCUMENSO_API_KEY", "")
	secret := config.GetEnv("DOCUMENSO_WEBHOOK_SECRET", "")

	if baseURL == "" || apiKey == "" {
		return nil, fmt.Errorf("documenso: DOCUMENSO_BASE_URL e DOCUMENSO_API_KEY não configurados (tenant=%s)", tenantID)
	}
	return &DocumensoCredentials{
		BaseURL:       baseURL,
		APIKey:        apiKey,
		WebhookSecret: secret,
	}, nil
}
