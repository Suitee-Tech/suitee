package services

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

// Portal invitation orchestration calls the auth service and persists the
// account projection without changing the DealService public contract.

func (s *DealService) InviteSigner(ctx context.Context, tenantID, dealID, brokerID, signerID string) error {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return err
	}
	if d == nil {
		return errors.New("deal not found")
	}

	var targetSigner *deal.Signer
	for i := range d.Signers {
		if d.Signers[i].ID == signerID {
			targetSigner = &d.Signers[i]
			break
		}
	}

	if targetSigner == nil {
		return errors.New("signer not found")
	}

	if targetSigner.Email == "" {
		return errors.New("signer must have an email to be invited")
	}

	authBaseURL := os.Getenv("AUTH_SERVICE_URL")
	internalKey := os.Getenv("INTERNAL_API_KEY")
	if authBaseURL == "" {
		return errors.New("AUTH_SERVICE_URL not configured")
	}
	if internalKey == "" {
		return errors.New("INTERNAL_API_KEY not configured")
	}
	authURL := authBaseURL + "/api/v1/auth/internal/accounts/ensure-client"

	payload := map[string]string{
		"email":     targetSigner.Email,
		"name":      targetSigner.Name,
		"phone":     "",
		"tenant_id": tenantID,
	}
	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("failed to marshal payload: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, authURL, bytes.NewReader(payloadBytes))
	if err != nil {
		return fmt.Errorf("failed to create request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Key", internalKey)

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("failed to call auth service: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		if len(body) > 0 {
			return fmt.Errorf("auth service returned status: %d: %s", resp.StatusCode, string(body))
		}
		return fmt.Errorf("auth service returned status: %d", resp.StatusCode)
	}

	var authResp struct {
		Success bool   `json:"success"`
		Message string `json:"message"`
		Data    struct {
			AccountID string `json:"account_id"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&authResp); err != nil {
		return fmt.Errorf("failed to decode auth response: %w", err)
	}

	if !authResp.Success {
		if authResp.Message != "" {
			return fmt.Errorf("failed to ensure client account: %s", authResp.Message)
		}
		return fmt.Errorf("failed to ensure client account")
	}

	if authResp.Data.AccountID == "" {
		return fmt.Errorf("auth service did not return an account_id")
	}

	targetSigner.AccountID = authResp.Data.AccountID
	if partyIdx := findPartyIndexByID(d.Parties, targetSigner.ID); partyIdx != -1 {
		d.Parties[partyIdx].AccountID = authResp.Data.AccountID
	}
	if err := s.repo.Update(ctx, d); err != nil {
		return fmt.Errorf("failed to update deal with account_id: %w", err)
	}

	if s.eventBus != nil {
		evt := ClientInvitedEvent{
			Email:      targetSigner.Email,
			ClientName: targetSigner.Name,
			Phone:      "",
			AccountID:  targetSigner.AccountID,
			TenantID:   tenantID,
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue client.invited event for account=%s: %v", targetSigner.AccountID, err)
		}
	}

	return nil
}
