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
	"strings"
	"time"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

// Portal invitation orchestration calls the auth service and persists the
// account projection without changing the DealService public contract.

// ensureClientAccount garante no toca-auth a conta de portal do contato
// (idempotente por e-mail) e devolve o account_id. É o passo que faz o pedido
// de código funcionar: sem conta, o toca-auth responde sucesso genérico ao OTP
// e não envia nada — o contato é desconhecido para o portal.
func (s *DealService) ensureClientAccount(ctx context.Context, tenantID, email, name, phone string) (string, error) {
	authBaseURL := os.Getenv("AUTH_SERVICE_URL")
	internalKey := os.Getenv("INTERNAL_API_KEY")
	if authBaseURL == "" {
		return "", errors.New("AUTH_SERVICE_URL not configured")
	}
	if internalKey == "" {
		return "", errors.New("INTERNAL_API_KEY not configured")
	}
	authURL := authBaseURL + "/api/v1/auth/internal/accounts/ensure-client"

	payload := map[string]string{
		"email":     email,
		"name":      name,
		"phone":     phone,
		"tenant_id": tenantID,
	}
	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return "", fmt.Errorf("failed to marshal payload: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, authURL, bytes.NewReader(payloadBytes))
	if err != nil {
		return "", fmt.Errorf("failed to create request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Key", internalKey)

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("failed to call auth service: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		if len(body) > 0 {
			return "", fmt.Errorf("auth service returned status: %d: %s", resp.StatusCode, string(body))
		}
		return "", fmt.Errorf("auth service returned status: %d", resp.StatusCode)
	}

	var authResp struct {
		Success bool   `json:"success"`
		Message string `json:"message"`
		Data    struct {
			AccountID string `json:"account_id"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&authResp); err != nil {
		return "", fmt.Errorf("failed to decode auth response: %w", err)
	}
	if !authResp.Success {
		if authResp.Message != "" {
			return "", fmt.Errorf("failed to ensure client account: %s", authResp.Message)
		}
		return "", fmt.Errorf("failed to ensure client account")
	}
	if authResp.Data.AccountID == "" {
		return "", fmt.Errorf("auth service did not return an account_id")
	}
	return authResp.Data.AccountID, nil
}

// provisionCustomerPortalAccounts garante a conta de portal dos clientes do
// negócio (comprador/locatário) já na criação. A esteira digital começa a
// mandar atualizações com link para o portal assim que o negócio existe, então
// a conta precisa existir desde então: sem ela o cliente clica no link, pede o
// código e não recebe nada (o toca-auth só envia para contato que já é cliente).
//
// Nunca derruba a criação do negócio: falha do serviço de identidade vira
// advertência no log, o negócio segue criado e o convite manual continua
// disponível como reparo.
func (s *DealService) provisionCustomerPortalAccounts(ctx context.Context, d *deal.Deal) {
	if s == nil || s.repo == nil || d == nil {
		return
	}
	changed := false
	for i := range d.Parties {
		party := &d.Parties[i]
		if party.Role != deal.PartyRoleBuyer && party.Role != deal.PartyRoleTenant {
			continue
		}
		if strings.TrimSpace(party.AccountID) != "" {
			continue
		}
		email := strings.TrimSpace(party.Email)
		if email == "" {
			// Sem e-mail não há identidade de portal: o cliente entra pelo
			// convite manual depois de completar o cadastro.
			continue
		}
		accountID, err := s.ensureClientAccount(ctx, d.TenantID, email, party.Name, party.Phone)
		if err != nil {
			log.Printf("WARN: failed to provision portal account for deal=%s party=%s: %v", d.ID, party.ID, err)
			continue
		}
		party.AccountID = accountID
		changed = true
		// O signatário com o mesmo e-mail representa a mesma pessoa no portal.
		for j := range d.Signers {
			if strings.EqualFold(strings.TrimSpace(d.Signers[j].Email), email) && strings.TrimSpace(d.Signers[j].AccountID) == "" {
				d.Signers[j].AccountID = accountID
			}
		}
	}
	if !changed {
		return
	}
	if err := s.repo.Update(ctx, d); err != nil {
		log.Printf("WARN: failed to persist portal accounts for deal=%s: %v", d.ID, err)
	}
}

// InviteSigner garante a conta de portal de um signatário e publica o convite —
// é o caminho manual ("Convidar para o portal"). A criação do negócio já
// provisiona os clientes sozinha (provisionCustomerPortalAccounts); este
// caminho continua valendo para convidar outras partes depois.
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

	accountID, err := s.ensureClientAccount(ctx, tenantID, targetSigner.Email, targetSigner.Name, "")
	if err != nil {
		return err
	}

	targetSigner.AccountID = accountID
	if partyIdx := findPartyIndexByID(d.Parties, targetSigner.ID); partyIdx != -1 {
		d.Parties[partyIdx].AccountID = accountID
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
