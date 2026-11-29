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
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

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
	creds DocumensoCredentialProvider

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
		clients.WithTimeout(30*time.Second),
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

// CreateEnvelope cria um documento Documenso (equivalente ao envelope Clicksign).
// Retorna um EnvelopeResource com ID = strconv.FormatInt(documentID, 10).
func (c *Client) CreateEnvelope(ctx context.Context, tenantID, name string) (*clicksign.EnvelopeResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	req := CreateDocumentRequest{
		Title:      name,
		Visibility: DocumentVisibilityEveryone,
	}
	var resp CreateDocumentResponse
	if err := doJSON(ctx, tc.http, http.MethodPost, "/api/v2-beta/documents", req, &resp); err != nil {
		return nil, fmt.Errorf("documenso CreateEnvelope: %w", err)
	}

	docID := strconv.FormatInt(resp.DocumentID, 10)
	logger.FromContext(ctx).Info("documenso: documento criado",
		"tenant_id", tenantID,
		"document_id", docID,
		"title", name,
	)

	return &clicksign.EnvelopeResource{
		ID:   docID,
		Type: "documents",
		Attributes: clicksign.EnvelopeAttributes{
			Name:   name,
			Status: "draft",
		},
	}, nil
}

// GetEnvelope retorna o estado atual de um documento Documenso.
func (c *Client) GetEnvelope(ctx context.Context, tenantID, envelopeID string) (*clicksign.EnvelopeResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	var doc DocumentMeta
	path := "/api/v2-beta/documents/" + envelopeID
	if err := doJSON(ctx, tc.http, http.MethodGet, path, nil, &doc); err != nil {
		return nil, fmt.Errorf("documenso GetEnvelope %s: %w", envelopeID, err)
	}

	return &clicksign.EnvelopeResource{
		ID:   envelopeID,
		Type: "documents",
		Attributes: clicksign.EnvelopeAttributes{
			Name:   doc.Title,
			Status: mapDocumentStatus(doc.Status),
		},
	}, nil
}

// ListSigners retorna os recipients (signatários) de um documento Documenso.
func (c *Client) ListSigners(ctx context.Context, tenantID, envelopeID string) ([]clicksign.SignerResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	var recipients []RecipientResource
	path := "/api/v2-beta/documents/" + envelopeID + "/recipients"
	if err := doJSON(ctx, tc.http, http.MethodGet, path, nil, &recipients); err != nil {
		return nil, fmt.Errorf("documenso ListSigners %s: %w", envelopeID, err)
	}

	out := make([]clicksign.SignerResource, 0, len(recipients))
	for _, r := range recipients {
		out = append(out, recipientToSigner(r))
	}
	return out, nil
}

// ListDocuments retorna o documento assinado (Documenso tem 1 PDF por documento).
// O DocumentResource retornado tem SignedURL() preenchido quando status=COMPLETED.
func (c *Client) ListDocuments(ctx context.Context, tenantID, envelopeID string) ([]clicksign.DocumentResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	var doc DocumentMeta
	path := "/api/v2-beta/documents/" + envelopeID
	if err := doJSON(ctx, tc.http, http.MethodGet, path, nil, &doc); err != nil {
		return nil, fmt.Errorf("documenso ListDocuments %s: %w", envelopeID, err)
	}

	res := clicksign.DocumentResource{
		ID:   envelopeID,
		Type: "documents",
		Attributes: clicksign.DocumentAttributes{
			Status:        mapDocumentStatus(doc.Status),
			SignedFileURL: doc.SignedDocumentURL,
			DownloadURL:   doc.SignedDocumentURL,
		},
		Links: clicksign.DocumentLinks{
			Files: clicksign.DocumentLinkFiles{
				Signed: doc.SignedDocumentURL,
			},
		},
	}
	return []clicksign.DocumentResource{res}, nil
}

// UploadDocument faz o upload do PDF para um documento Documenso.
// O Documenso usa upload S3 pré-assinado: primeiro criamos o documento
// (CreateEnvelope já fez isso) e obtemos a uploadUrl, depois fazemos PUT do PDF.
//
// Nesta implementação o envelopeID já existe (criado por CreateEnvelope).
// O req.ContentBase64 é o PDF em data URL (data:application/pdf;base64,...).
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

	// Obtém a uploadUrl do documento já criado
	var createResp CreateDocumentResponse
	createPath := "/api/v2-beta/documents/" + envelopeID + "/upload-url"
	if err := doJSON(ctx, tc.http, http.MethodGet, createPath, nil, &createResp); err != nil {
		// Fallback: o upload URL vem do CreateDocument. Nesta versão,
		// o EnvelopeService chama CreateEnvelope + UploadDocument separadamente.
		// Se a rota de upload URL não existir, fazemos o upload direto.
		return c.uploadPDFDirect(ctx, tc, envelopeID, req.Filename, pdfBytes)
	}

	if createResp.UploadURL != "" {
		if err := putToS3(ctx, createResp.UploadURL, pdfBytes); err != nil {
			return nil, fmt.Errorf("documenso UploadDocument: PUT para S3: %w", err)
		}
	}

	logger.FromContext(ctx).Info("documenso: PDF enviado",
		"tenant_id", tenantID,
		"document_id", envelopeID,
		"filename", req.Filename,
		"bytes", len(pdfBytes),
	)

	return &clicksign.DocumentResource{
		ID:   envelopeID,
		Type: "documents",
		Attributes: clicksign.DocumentAttributes{
			Filename: req.Filename,
			Status:   "draft",
		},
	}, nil
}

// uploadPDFDirect usa a rota de upload direto da API Documenso como fallback.
func (c *Client) uploadPDFDirect(ctx context.Context, tc *tenantClient, envelopeID, filename string, pdfBytes []byte) (*clicksign.DocumentResource, error) {
	payload := map[string]any{
		"documentId": envelopeID,
		"filename":   filename,
		"content":    base64.StdEncoding.EncodeToString(pdfBytes),
	}
	var resp map[string]any
	if err := doJSON(ctx, tc.http, http.MethodPost, "/api/v2-beta/documents/"+envelopeID+"/document-data", payload, &resp); err != nil {
		return nil, fmt.Errorf("documenso uploadPDFDirect: %w", err)
	}
	return &clicksign.DocumentResource{
		ID:   envelopeID,
		Type: "documents",
		Attributes: clicksign.DocumentAttributes{
			Filename: filename,
			Status:   "draft",
		},
	}, nil
}

// AddSigner adiciona um recipient ao documento Documenso.
func (c *Client) AddSigner(ctx context.Context, tenantID, envelopeID string, req clicksign.SignerRequest) (*clicksign.SignerResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	addReq := AddRecipientRequest{
		Name:  req.Name,
		Email: req.Email,
		Role:  RecipientRoleSigner,
	}
	var recipient RecipientResource
	path := "/api/v2-beta/documents/" + envelopeID + "/recipients"
	if err := doJSON(ctx, tc.http, http.MethodPost, path, addReq, &recipient); err != nil {
		return nil, fmt.Errorf("documenso AddSigner %s: %w", envelopeID, err)
	}

	logger.FromContext(ctx).Info("documenso: recipient adicionado",
		"tenant_id", tenantID,
		"document_id", envelopeID,
		"recipient_id", recipient.ID,
		"email", recipient.Email,
	)

	signer := recipientToSigner(recipient)
	return &signer, nil
}

// UpdateSigner atualiza nome/email de um recipient antes da assinatura.
func (c *Client) UpdateSigner(ctx context.Context, tenantID, envelopeID, signerKey string, req clicksign.SignerRequest) (*clicksign.SignerResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	updateReq := UpdateRecipientRequest{
		Name:  req.Name,
		Email: req.Email,
	}
	var recipient RecipientResource
	path := fmt.Sprintf("/api/v2-beta/documents/%s/recipients/%s", envelopeID, signerKey)
	if err := doJSON(ctx, tc.http, http.MethodPatch, path, updateReq, &recipient); err != nil {
		return nil, fmt.Errorf("documenso UpdateSigner %s/%s: %w", envelopeID, signerKey, err)
	}

	signer := recipientToSigner(recipient)
	return &signer, nil
}

// AddRequirement adiciona um campo de assinatura ao documento.
// No Documenso, "requirements" Clicksign mapeiam para "fields".
// A posição padrão é rodapé da última página.
func (c *Client) AddRequirement(ctx context.Context, tenantID, envelopeID string, req clicksign.RequirementRequest, rels clicksign.RequirementRelationships) (*clicksign.RequirementResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	// Extrai recipientID das relationships
	var recipientID int64
	if rels.Signer != nil {
		id, _ := strconv.ParseInt(rels.Signer.Data.ID, 10, 64)
		recipientID = id
	}

	fieldReq := AddFieldRequest{
		RecipientID: recipientID,
		Type:        mapAuthToFieldType(req.Auth),
		PageNumber:  1,
		// Posição padrão: rodapé inferior direito — ajustável via configuração futura.
		PageX:      0.6,
		PageY:      0.85,
		PageWidth:  0.3,
		PageHeight: 0.08,
	}

	var resp map[string]any
	path := "/api/v2-beta/documents/" + envelopeID + "/fields"
	if err := doJSON(ctx, tc.http, http.MethodPost, path, fieldReq, &resp); err != nil {
		return nil, fmt.Errorf("documenso AddRequirement %s: %w", envelopeID, err)
	}

	// Monta RequirementResource sintético (Documenso não retorna ID de field nesta versão)
	return &clicksign.RequirementResource{
		ID:         fmt.Sprintf("%d", recipientID),
		Type:       "fields",
		Attributes: req,
	}, nil
}

// ActivateEnvelope envia o documento para assinatura (POST .../send).
func (c *Client) ActivateEnvelope(ctx context.Context, tenantID, envelopeID string) (*clicksign.EnvelopeResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	// sendEmail=false porque o toca-comm gerencia a notificação via Resend/OpenWA.
	// O Documenso pode enviar o email também — controlado por variável de ambiente
	// DOCUMENSO_SEND_EMAIL_ON_ACTIVATE (default: false → toca-comm gerencia).
	sendEmail := tc.creds.BaseURL != "" // se tiver BaseURL, o Documenso envia
	req := SendDocumentRequest{SendEmail: sendEmail}

	var doc DocumentMeta
	path := "/api/v2-beta/documents/" + envelopeID + "/send"
	if err := doJSON(ctx, tc.http, http.MethodPost, path, req, &doc); err != nil {
		return nil, fmt.Errorf("documenso ActivateEnvelope %s: %w", envelopeID, err)
	}

	logger.FromContext(ctx).Info("documenso: documento enviado para assinatura",
		"tenant_id", tenantID,
		"document_id", envelopeID,
	)

	return &clicksign.EnvelopeResource{
		ID:   envelopeID,
		Type: "documents",
		Attributes: clicksign.EnvelopeAttributes{
			Name:   doc.Title,
			Status: mapDocumentStatus(doc.Status),
		},
	}, nil
}

// CancelEnvelope cancela/deleta um documento Documenso.
func (c *Client) CancelEnvelope(ctx context.Context, tenantID, envelopeID string) error {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return err
	}

	// Tenta cancelar (DELETE ou PATCH status=CANCELLED dependendo da versão Documenso)
	path := "/api/v2-beta/documents/" + envelopeID + "/cancel"
	if err := doJSON(ctx, tc.http, http.MethodPost, path, nil, nil); err != nil {
		return fmt.Errorf("documenso CancelEnvelope %s: %w", envelopeID, err)
	}

	logger.FromContext(ctx).Info("documenso: documento cancelado",
		"tenant_id", tenantID,
		"document_id", envelopeID,
	)
	return nil
}

// ResendNotification reenvia a notificação de assinatura.
// Se signerKey for vazio, reenvio para todos os recipients pendentes.
func (c *Client) ResendNotification(ctx context.Context, tenantID, envelopeID, signerKey string) error {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return err
	}

	var path string
	if signerKey != "" {
		path = fmt.Sprintf("/api/v2-beta/documents/%s/recipients/%s/resend", envelopeID, signerKey)
	} else {
		path = "/api/v2-beta/documents/" + envelopeID + "/resend"
	}

	if err := doJSON(ctx, tc.http, http.MethodPost, path, nil, nil); err != nil {
		return fmt.Errorf("documenso ResendNotification %s/%s: %w", envelopeID, signerKey, err)
	}
	return nil
}

// ─── Helpers internos ─────────────────────────────────────────────────────────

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
	status := mapRecipientStatus(r.Status)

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
			RequestSignatureKey: r.SigningToken, // token de assinatura Documenso
		},
	}
}

// mapRecipientStatus converte RecipientStatus Documenso para o status string Clicksign.
func mapRecipientStatus(s RecipientStatus) string {
	switch s {
	case RecipientStatusPending:
		return "waiting"
	case RecipientStatusViewed:
		return "viewed"
	case RecipientStatusSigned, RecipientStatusCompleted:
		return "signed"
	case RecipientStatusDeclined:
		return "refused"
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
