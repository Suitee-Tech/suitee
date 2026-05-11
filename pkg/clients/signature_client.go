package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
)

// SignatureEnvelopeSignerDTO mirrors the public shape of an envelope signer.
// Kept thin on purpose — toca-deal only needs status, not full Clicksign keys.
type SignatureEnvelopeSignerDTO struct {
	SignerID string `json:"signer_id"`
	Email    string `json:"email"`
	Status   string `json:"status"`
	SignedAt string `json:"signed_at,omitempty"`
}

type SignatureEnvelopeDTO struct {
	ID                 string                       `json:"id"`
	ContractID         string                       `json:"contract_id"`
	DealID             string                       `json:"deal_id,omitempty"`
	ExternalEnvelopeID string                       `json:"external_envelope_id,omitempty"`
	Environment        string                       `json:"environment"`
	Status             string                       `json:"status"`
	Signers            []SignatureEnvelopeSignerDTO `json:"signers,omitempty"`
	FinishedAt         string                       `json:"finished_at,omitempty"`
}

type SignatureClient struct {
	BaseClient *BaseClient
}

func NewSignatureClient() *SignatureClient {
	return &SignatureClient{
		BaseClient: NewBaseClient(os.Getenv("SIGNATURE_SERVICE_URL")),
	}
}

// GetByContract returns the signature envelope for a given contract or nil if
// none exists. The signature service exposes this on an internal route guarded
// by X-Internal-Key.
func (c *SignatureClient) GetByContract(ctx context.Context, tenantID, contractID string) (*SignatureEnvelopeDTO, error) {
	path := fmt.Sprintf("/api/v1/signature/internal/envelopes/by-contract/%s?tenant_id=%s", contractID, tenantID)
	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return nil, nil
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("signature service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data SignatureEnvelopeDTO `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}
	return &response.Data, nil
}
