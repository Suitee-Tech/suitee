package clicksign

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sync"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-signature/internal/domain/credential"
)

const acceptHeader = "application/vnd.api+json"

// API is the surface used by EnvelopeService. Defining it as an interface lets
// tests replace the network layer with a fake without spinning up an HTTP
// server. The concrete *Client below is the only production implementation.
type API interface {
	CreateEnvelope(ctx context.Context, tenantID, name string) (*EnvelopeResource, error)
	UploadDocument(ctx context.Context, tenantID, envelopeID string, req DocumentRequest) (*DocumentResource, error)
	AddSigner(ctx context.Context, tenantID, envelopeID string, req SignerRequest) (*SignerResource, error)
	AddRequirement(ctx context.Context, tenantID, envelopeID string, req RequirementRequest, rels RequirementRelationships) (*RequirementResource, error)
	ActivateEnvelope(ctx context.Context, tenantID, envelopeID string) (*EnvelopeResource, error)
	CancelEnvelope(ctx context.Context, tenantID, envelopeID string) error
}

// Client uses pkg/clients.HTTPClient under the hood (circuit breaker + retries
// + OTel propagation already wired). One HTTPClient is cached per tenant —
// today there's only ever one (env-based provider) but the cache keeps the
// hot path allocation-free when we move to per-tenant credentials.
type Client struct {
	creds credential.CredentialProvider

	mu    sync.RWMutex
	cache map[string]*tenantClient
}

type tenantClient struct {
	http  *clients.HTTPClient
	creds *credential.Credentials
}

func NewClient(creds credential.CredentialProvider) *Client {
	return &Client{
		creds: creds,
		cache: make(map[string]*tenantClient),
	}
}

func (c *Client) httpFor(ctx context.Context, tenantID string) (*tenantClient, error) {
	c.mu.RLock()
	tc, ok := c.cache[tenantID]
	c.mu.RUnlock()
	if ok {
		return tc, nil
	}
	cred, err := c.creds.Get(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	httpC := clients.NewHTTPClient(cred.BaseURL,
		clients.WithHeaders(func(h http.Header) {
			h.Set("Authorization", cred.AccessToken)
			h.Set("Accept", acceptHeader)
			h.Set("Content-Type", acceptHeader)
		}),
	)
	tc = &tenantClient{http: httpC, creds: cred}
	c.mu.Lock()
	c.cache[tenantID] = tc
	c.mu.Unlock()
	return tc, nil
}

func (c *Client) CreateEnvelope(ctx context.Context, tenantID, name string) (*EnvelopeResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	body := wrap("envelopes", "", EnvelopeAttributes{Name: name})
	return doJSON[EnvelopeResource](ctx, tc.http, http.MethodPost, "/api/v3/envelopes", body)
}

func (c *Client) UploadDocument(ctx context.Context, tenantID, envelopeID string, req DocumentRequest) (*DocumentResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	body := wrap("documents", "", req)
	return doJSON[DocumentResource](ctx, tc.http, http.MethodPost,
		fmt.Sprintf("/api/v3/envelopes/%s/documents", envelopeID), body)
}

func (c *Client) AddSigner(ctx context.Context, tenantID, envelopeID string, req SignerRequest) (*SignerResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	body := wrap("signers", "", req)
	return doJSON[SignerResource](ctx, tc.http, http.MethodPost,
		fmt.Sprintf("/api/v3/envelopes/%s/signers", envelopeID), body)
}

func (c *Client) AddRequirement(ctx context.Context, tenantID, envelopeID string, req RequirementRequest, rels RequirementRelationships) (*RequirementResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	body := map[string]any{
		"data": map[string]any{
			"type":          "requirements",
			"attributes":    req,
			"relationships": rels,
		},
	}
	return doJSON[RequirementResource](ctx, tc.http, http.MethodPost,
		fmt.Sprintf("/api/v3/envelopes/%s/requirements", envelopeID), body)
}

func (c *Client) ActivateEnvelope(ctx context.Context, tenantID, envelopeID string) (*EnvelopeResource, error) {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	body := wrap("envelopes", envelopeID, EnvelopeAttributes{Status: "running"})
	return doJSON[EnvelopeResource](ctx, tc.http, http.MethodPatch,
		fmt.Sprintf("/api/v3/envelopes/%s", envelopeID), body)
}

func (c *Client) CancelEnvelope(ctx context.Context, tenantID, envelopeID string) error {
	tc, err := c.httpFor(ctx, tenantID)
	if err != nil {
		return err
	}
	body := wrap("envelopes", envelopeID, EnvelopeAttributes{Status: "canceled"})
	_, err = doJSON[EnvelopeResource](ctx, tc.http, http.MethodPatch,
		fmt.Sprintf("/api/v3/envelopes/%s", envelopeID), body)
	return err
}

// wrap produces a JSON:API top-level envelope: {"data": {"type", "id"?, "attributes"}}.
// id is omitted (empty string) for POSTs and required for PATCHs.
func wrap(typeName, id string, attrs any) map[string]any {
	data := map[string]any{
		"type":       typeName,
		"attributes": attrs,
	}
	if id != "" {
		data["id"] = id
	}
	return map[string]any{"data": data}
}

// doJSON executes the request and unwraps the {data: T} envelope. Non-2xx
// responses are reported with status code + raw body so failures are
// debuggable from a single log line.
func doJSON[T any](ctx context.Context, hc *clients.HTTPClient, method, path string, body any) (*T, error) {
	resp, err := hc.Do(ctx, method, path, body)
	if err != nil {
		return nil, fmt.Errorf("clicksign %s %s: %w", method, path, err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("clicksign %s %s status=%d body=%s", method, path, resp.StatusCode, string(raw))
	}
	var wrap struct {
		Data T `json:"data"`
	}
	if err := json.Unmarshal(raw, &wrap); err != nil {
		return nil, fmt.Errorf("clicksign decode %s %s: %w body=%s", method, path, err, string(raw))
	}
	return &wrap.Data, nil
}
