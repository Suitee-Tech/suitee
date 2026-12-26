package services

import (
	"context"
	"errors"
	"fmt"
	"html"
	"log"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/audit"
	pkgevents "github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/indices"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/guarantee"
)

// ErrExitInspectionRequired é retornado por TerminateContract quando o tenant
// configurou a regra "vistoria de saída obrigatória" e nenhuma vistoria EXIT
// concluída/com laudo foi encontrada para o contrato.
var ErrExitInspectionRequired = errors.New("exit inspection (vistoria de saída) is required before termination")

// ExitInspectionChecker é uma porta opcional para consultar a existência de
// vistoria de saída concluída no toca-ops. Implementada como interface para
// manter o ContractService livre de import direto do cliente HTTP — wire em
// routes.go quando a feature flag estiver ligada.
type ExitInspectionChecker interface {
	HasCompletedExitInspection(ctx context.Context, tenantID, contractID string) (bool, error)
}

// TerminateContractRequest é o input do encerramento (camada de serviço).
// EarlyTerminationFee, SecurityDepositReturn e SecurityDepositDeductions são
// opcionais (default 0). RequireExitInspection liga a checagem do checker
// — sem checker wireado a flag é ignorada.
type TerminateContractRequest struct {
	Reason                    string
	EarlyTerminationFee       float64
	SecurityDepositReturn     float64
	SecurityDepositDeductions float64
	ExitInspectionID          string
	RequireExitInspection     bool
}

// WithExitInspectionChecker injeta o cliente que consulta toca-ops para
// validar vistoria de saída antes do encerramento. Opcional — sem ele,
// RequireExitInspection é ignorado e o encerramento prossegue.
func (s *ContractService) WithExitInspectionChecker(checker ExitInspectionChecker) *ContractService {
	s.exitInspectionChecker = checker
	return s
}

// TerminateContract encerra um contrato ativo: marca status=TERMINATED,
// preenche c.Termination, persiste e publica contract.terminated para o
// toca-financial encerrar a recorrência e processar acerto de caução/multa.
func (s *ContractService) TerminateContract(ctx context.Context, tenantID, contractID string, req TerminateContractRequest) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}

	if req.RequireExitInspection && s.exitInspectionChecker != nil {
		ok, err := s.exitInspectionChecker.HasCompletedExitInspection(ctx, tenantID, contractID)
		if err != nil {
			return nil, fmt.Errorf("exit inspection check failed: %w", err)
		}
		if !ok {
			return nil, ErrExitInspectionRequired
		}
	}

	triggeredBy := actorFromContext(ctx)
	if err := c.Terminate(req.Reason, triggeredBy, req.EarlyTerminationFee, req.SecurityDepositReturn, req.SecurityDepositDeductions, req.ExitInspectionID); err != nil {
		return nil, err
	}
	depositHeld := c.SecurityDeposit
	if depositHeld <= 0 && c.Guarantee != nil && c.Guarantee.Type == guarantee.TypeCaucao && c.Guarantee.Subtype == guarantee.SubtypeDinheiro && c.Guarantee.TotalAmountCents > 0 {
		depositHeld = float64(c.Guarantee.TotalAmountCents) / 100.0
	}
	c.Termination.SecurityDepositHeld = depositHeld
	c.Termination.GuaranteeClosureChecklist = guaranteeClosureChecklist(c.Guarantee, depositHeld)

	// Hidrata payload do evento com referências derivadas do Deal para que o
	// consumer não precise consultar deal repo de novo. Best-effort: falha de
	// lookup só perde os campos opcionais.
	d, _ := s.dealRepo.GetByID(ctx, tenantID, c.DealID)
	evt := pkgevents.ContractTerminatedEvent{
		Data: pkgevents.ContractTerminatedEventPayload{
			TenantID:                  tenantID,
			ContractID:                c.ID,
			DealID:                    c.DealID,
			PropertyID:                c.PropertyID,
			TerminationDate:           c.Termination.TerminatedAt.UTC().Format(time.RFC3339),
			Reason:                    c.Termination.Reason,
			EarlyTerminationFee:       c.Termination.EarlyTerminationFee,
			SecurityDeposit:           c.Termination.SecurityDepositReturn,
			SecurityDepositHeld:       depositHeld,
			SecurityDepositReturn:     c.Termination.SecurityDepositReturn,
			SecurityDepositDeductions: c.Termination.SecurityDepositDeductions,
			Guarantee:                 buildContractGuaranteePayload(c),
			TriggeredBy:               triggeredBy,
			Timestamp:                 pkgevents.NowRFC3339(),
		},
	}
	if d != nil {
		evt.Data.OwnerID = d.OwnerID
		evt.Data.CustomerID = d.CustomerID
		if evt.Data.PropertyID == "" {
			evt.Data.PropertyID = d.PropertyID
		}
	}

	if err := s.saveContractWithEvents(ctx, c, false, evt); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "contract.terminate",
		EntityType: "Contract",
		EntityID:   c.ID,
		After: map[string]any{
			"status":                      string(c.Status),
			"reason":                      req.Reason,
			"early_termination_fee":       req.EarlyTerminationFee,
			"security_deposit_return":     req.SecurityDepositReturn,
			"security_deposit_deductions": req.SecurityDepositDeductions,
			"exit_inspection_id":          req.ExitInspectionID,
		},
		Metadata: map[string]any{"path": "TerminateContract"},
	})

	return c, nil
}

var (
	ErrDistratoNotTerminated = errors.New("distrato can only be sent after contract termination")
	ErrDistratoAlreadySigned = errors.New("distrato is already signed")
	ErrDistratoPending       = errors.New("distrato signature is already in progress")
)

// SendDistratoRequest carries optional overrides when dispatching a Termo de
// Distrato for digital signature (#436). When DocumentURL/ContentHTML are empty,
// a standard HTML Termo de Distrato is rendered from c.Termination.
type SendDistratoRequest struct {
	DocumentURL string
	ContentHTML string
	Locale      string
	SignerAuth  map[string][]string
}

// SendDistratoForSignature dispatches signature.requested (kind="distrato") on a
// TERMINATED contract without mutating contract status away from TERMINATED.
func (s *ContractService) SendDistratoForSignature(ctx context.Context, tenantID, contractID string, req SendDistratoRequest) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}
	if c.Status != contract.StatusTerminated || c.Termination == nil {
		return nil, ErrDistratoNotTerminated
	}
	switch c.Termination.DistratoStatus {
	case contract.DistratoStatusSigned:
		return nil, ErrDistratoAlreadySigned
	case contract.DistratoStatusPending:
		return nil, ErrDistratoPending
	}
	if len(c.Signatories) == 0 {
		return nil, errors.New("contract has no signatories for distrato")
	}
	if s.eventBus == nil {
		return nil, errors.New("barramento de eventos indisponível: não é possível enviar o distrato para assinatura agora")
	}

	docPayload := strings.TrimSpace(req.DocumentURL)
	storedRef := docPayload
	if docPayload == "" {
		if strings.TrimSpace(req.ContentHTML) != "" {
			docPayload = req.ContentHTML
		} else {
			docPayload = buildDefaultDistratoHTML(c)
		}
		storedRef = "inline:termo-distrato"
	}

	expectedUpdatedAt := c.UpdatedAt
	now := time.Now()
	copyContract := *c
	termCopy := *c.Termination
	copyContract.Termination = &termCopy
	c = &copyContract

	c.Termination.DistratoDocumentURL = storedRef
	c.Termination.DistratoStatus = contract.DistratoStatusPending
	c.Termination.DistratoExternalEnvelopeID = ""
	c.Termination.DistratoSentAt = &now
	c.Termination.DistratoSignedAt = nil
	c.Termination.DistratoSignedURL = ""
	c.Termination.DistratoFailureReason = ""
	c.UpdatedAt = now

	locale := strings.TrimSpace(req.Locale)
	if locale == "" {
		locale = "pt-BR"
	}
	evt := pkgevents.SignatureRequestedEvent{
		Data: pkgevents.SignatureRequestedEventPayload{
			TenantID:    c.TenantID,
			ContractID:  c.ID,
			DealID:      c.DealID,
			DisplayID:   c.DisplayID,
			Kind:        "distrato",
			Signers:     buildSignatoryRequests(c, req.SignerAuth),
			DocumentURL: docPayload,
			Locale:      locale,
			Timestamp:   now.UTC().Format(time.RFC3339),
		},
	}

	if err := s.saveContractRevisionWithEvents(ctx, c, false, &expectedUpdatedAt, evt); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "contract.distrato_sent",
		EntityType: "Contract",
		EntityID:   c.ID,
		After: map[string]any{
			"distrato_status":       c.Termination.DistratoStatus,
			"distrato_document_url": c.Termination.DistratoDocumentURL,
		},
		Metadata: map[string]any{"path": "SendDistratoForSignature"},
	})
	return c, nil
}

// MarkDistratoEnvelopeStarted records the external envelope ID when Clicksign/
// Documenso transitions the distrato envelope to RUNNING without mutating
// c.Status (which stays TERMINATED).
func (s *ContractService) MarkDistratoEnvelopeStarted(ctx context.Context, tenantID, contractID, externalEnvelopeID string) error {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil || c == nil {
		return err
	}
	if c.Status != contract.StatusTerminated || c.Termination == nil || c.Termination.DistratoStatus != contract.DistratoStatusPending {
		return nil
	}
	if externalEnvelopeID == "" || c.Termination.DistratoExternalEnvelopeID == externalEnvelopeID {
		return nil
	}
	expectedUpdatedAt := c.UpdatedAt
	copyContract := *c
	termCopy := *c.Termination
	copyContract.Termination = &termCopy
	c = &copyContract
	c.Termination.DistratoExternalEnvelopeID = externalEnvelopeID
	c.UpdatedAt = time.Now()
	return s.contractRepo.UpdateIfUnchanged(ctx, c, expectedUpdatedAt)
}

// MarkDistratoSignedExternally records completion of the distrato envelope on
// c.Termination without changing Contract.Status (stays TERMINATED) and without
// emitting deal.contract.signed (#436).
func (s *ContractService) MarkDistratoSignedExternally(ctx context.Context, tenantID, contractID, externalEnvelopeID string, finishedAt time.Time, signedDocURL string) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil || c == nil {
		return c, err
	}
	if c.Status != contract.StatusTerminated || c.Termination == nil {
		return c, nil
	}
	if c.Termination.DistratoExternalEnvelopeID != "" && externalEnvelopeID != "" && c.Termination.DistratoExternalEnvelopeID != externalEnvelopeID {
		return c, nil
	}
	if c.Termination.DistratoStatus == contract.DistratoStatusSigned {
		needsBackfill := (signedDocURL != "" && c.Termination.DistratoSignedURL == "") || (externalEnvelopeID != "" && c.Termination.DistratoExternalEnvelopeID == "")
		if !needsBackfill {
			return c, nil
		}
		expectedUpdatedAt := c.UpdatedAt
		copyContract := *c
		termCopy := *c.Termination
		copyContract.Termination = &termCopy
		c = &copyContract
		if c.Termination.DistratoSignedURL == "" {
			c.Termination.DistratoSignedURL = signedDocURL
		}
		if c.Termination.DistratoExternalEnvelopeID == "" {
			c.Termination.DistratoExternalEnvelopeID = externalEnvelopeID
		}
		c.UpdatedAt = time.Now()
		if err := s.contractRepo.UpdateIfUnchanged(ctx, c, expectedUpdatedAt); err != nil {
			return nil, err
		}
		return c, nil
	}

	expectedUpdatedAt := c.UpdatedAt
	copyContract := *c
	termCopy := *c.Termination
	copyContract.Termination = &termCopy
	c = &copyContract
	ts := finishedAt
	if ts.IsZero() {
		ts = time.Now()
	}
	c.Termination.DistratoStatus = contract.DistratoStatusSigned
	c.Termination.DistratoSignedAt = &ts
	c.Termination.DistratoSignedURL = signedDocURL
	if externalEnvelopeID != "" {
		c.Termination.DistratoExternalEnvelopeID = externalEnvelopeID
	}
	c.Termination.DistratoFailureReason = ""
	c.UpdatedAt = time.Now()

	if err := s.contractRepo.UpdateIfUnchanged(ctx, c, expectedUpdatedAt); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "contract.distrato_signed",
		EntityType: "Contract",
		EntityID:   c.ID,
		After: map[string]any{
			"distrato_status":    c.Termination.DistratoStatus,
			"distrato_signed_at": ts.UTC().Format(time.RFC3339),
			"distrato_signed_url": signedDocURL,
		},
		Metadata: map[string]any{"path": "MarkDistratoSignedExternally"},
	})
	return c, nil
}

// HandleDistratoSignatureOutcome updates Termination.DistratoStatus when a
// distrato envelope is refused, canceled, or expires, keeping Contract.Status
// at TERMINATED so the terminated contract is never reopened as DRAFT.
func (s *ContractService) HandleDistratoSignatureOutcome(ctx context.Context, tenantID, contractID, externalEnvelopeID, targetStatus, reason string) error {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil || c == nil {
		return err
	}
	if c.Status != contract.StatusTerminated || c.Termination == nil || c.Termination.DistratoStatus != contract.DistratoStatusPending {
		return nil
	}
	if c.Termination.DistratoExternalEnvelopeID != "" && externalEnvelopeID != "" && c.Termination.DistratoExternalEnvelopeID != externalEnvelopeID {
		return nil
	}
	if targetStatus != contract.DistratoStatusExpired && targetStatus != contract.DistratoStatusRefused {
		targetStatus = contract.DistratoStatusRefused
	}

	expectedUpdatedAt := c.UpdatedAt
	copyContract := *c
	termCopy := *c.Termination
	copyContract.Termination = &termCopy
	c = &copyContract
	c.Termination.DistratoStatus = targetStatus
	c.Termination.DistratoFailureReason = strings.TrimSpace(reason)
	c.UpdatedAt = time.Now()

	if err := s.contractRepo.UpdateIfUnchanged(ctx, c, expectedUpdatedAt); err != nil {
		return err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "contract.distrato_" + strings.ToLower(targetStatus),
		EntityType: "Contract",
		EntityID:   c.ID,
		After: map[string]any{
			"distrato_status": c.Termination.DistratoStatus,
			"reason":          c.Termination.DistratoFailureReason,
		},
		Metadata: map[string]any{"path": "HandleDistratoSignatureOutcome"},
	})
	return nil
}

func buildDefaultDistratoHTML(c *contract.Contract) string {
	ref := strings.TrimSpace(c.DisplayID)
	if ref == "" {
		ref = c.ID
	}
	var b strings.Builder
	b.WriteString(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><style>body{font-family:sans-serif;line-height:1.5;color:#1f2937;max-width:740px;margin:40px auto;padding:0 24px}h1{font-size:20px;border-bottom:1px solid #d1d5db;padding-bottom:8px}table{width:100%;border-collapse:collapse;margin:16px 0}td,th{border:1px solid #e5e7eb;padding:8px;text-align:left;font-size:13px}.sigs{margin-top:40px;display:grid;grid-template-columns:1fr 1fr;gap:24px}.sig{border-top:1px solid #374151;padding-top:6px;font-size:12px}</style></head><body>`)
	b.WriteString(fmt.Sprintf(`<h1>Termo de Distrato Contratual — %s</h1>`, html.EscapeString(ref)))
	if strings.TrimSpace(c.PropertyTitle) != "" {
		b.WriteString(fmt.Sprintf(`<p><strong>Imóvel:</strong> %s</p>`, html.EscapeString(c.PropertyTitle)))
	}
	if strings.TrimSpace(c.Client) != "" {
		b.WriteString(fmt.Sprintf(`<p><strong>Parte Principal:</strong> %s</p>`, html.EscapeString(c.Client)))
	}
	b.WriteString(fmt.Sprintf(`<p><strong>Data do encerramento:</strong> %s</p>`, c.Termination.TerminatedAt.Format("02/01/2006")))
	if strings.TrimSpace(c.Termination.Reason) != "" {
		b.WriteString(fmt.Sprintf(`<p><strong>Motivo:</strong> %s</p>`, html.EscapeString(c.Termination.Reason)))
	}
	b.WriteString(`<table><thead><tr><th>Item financeiro do acerto</th><th>Valor (R$)</th></tr></thead><tbody>`)
	b.WriteString(fmt.Sprintf(`<tr><td>Multa rescisória</td><td>%.2f</td></tr>`, c.Termination.EarlyTerminationFee))
	b.WriteString(fmt.Sprintf(`<tr><td>Caução devolvida</td><td>%.2f</td></tr>`, c.Termination.SecurityDepositReturn))
	b.WriteString(fmt.Sprintf(`<tr><td>Descontos / deduções</td><td>%.2f</td></tr>`, c.Termination.SecurityDepositDeductions))
	b.WriteString(`</tbody></table><p>As partes formalizam o encerramento definitivo do instrumento contratual acima identificado, dando plena quitação nos termos do acerto registrado.</p><div class="sigs">`)
	for _, s := range c.Signatories {
		b.WriteString(fmt.Sprintf(`<div class="sig"><strong>%s</strong><br>%s (%s)</div>`, html.EscapeString(s.Name), html.EscapeString(s.Email), html.EscapeString(string(s.Role))))
	}
	b.WriteString(`</div></body></html>`)
	return b.String()
}

// ReadjustContractRequest é o input do reajuste (camada de serviço).
// NewValue tem precedência. Se NewValue == 0 e IndexValue > 0, calcula
// newValue = currentValue * (1 + indexValue/100). Mode = "manual" ou "auto".
type ReadjustContractRequest struct {
	NewValue       float64
	IndexName      string
	IndexValue     float64 // pct, e.g. 4.5 for 4.5%
	EffectiveFrom  time.Time
	NextAdjustment string // ISO date or descriptor (e.g. "2026-05-01")
	Mode           string
	Note           string
}

// ReadjustContract aplica reajuste no contrato e publica contract.readjusted
// para o toca-financial atualizar o RentalChargeConfig.MonthlyAmount.
func (s *ContractService) ReadjustContract(ctx context.Context, tenantID, contractID string, req ReadjustContractRequest) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}

	mode := strings.ToLower(strings.TrimSpace(req.Mode))
	if mode != "auto" {
		mode = "manual"
	}

	newValue := req.NewValue
	if newValue <= 0 && req.IndexValue > 0 {
		newValue = c.Value * (1 + req.IndexValue/100)
	}
	if newValue <= 0 {
		return nil, errors.New("readjust requires new_value or index_value")
	}
	newValue = math.Round(newValue*100) / 100
	if newValue <= 0 {
		return nil, errors.New("readjust requires new_value or index_value")
	}

	triggeredBy := actorFromContext(ctx)
	if mode == "auto" && triggeredBy == "system" {
		triggeredBy = "scheduler"
	}

	prev := c.Value
	entry, err := c.ApplyAdjustment(newValue, req.IndexValue, req.IndexName, mode, triggeredBy, req.Note, req.EffectiveFrom)
	if err != nil {
		return nil, err
	}
	if idxName := strings.TrimSpace(req.IndexName); idxName != "" {
		c.AdjustIndex = idxName
	}
	if req.NextAdjustment != "" {
		c.NextAdjustment = req.NextAdjustment
	} else {
		refDay := req.EffectiveFrom
		if refDay.IsZero() {
			refDay = time.Now()
		}
		if curNext, perr := time.Parse("2006-01-02", strings.TrimSpace(c.NextAdjustment)); perr == nil {
			if !refDay.Before(curNext) {
				c.NextAdjustment = curNext.AddDate(1, 0, 0).Format("2006-01-02")
			}
		} else if strings.TrimSpace(c.NextAdjustment) == "" && c.AutoAdjust {
			c.NextAdjustment = refDay.AddDate(1, 0, 0).Format("2006-01-02")
		}
	}

	rebalanceNeeded, guaranteeType := guaranteeRebalanceNeeded(c, prev, newValue)
	evt := pkgevents.ContractReadjustedEvent{
		Data: pkgevents.ContractReadjustedEventPayload{
			TenantID:                 tenantID,
			ContractID:               c.ID,
			DealID:                   c.DealID,
			PreviousValue:            prev,
			NewValue:                 newValue,
			IndexName:                req.IndexName,
			IndexValue:               req.IndexValue,
			EffectiveFrom:            entry.EffectiveFrom.UTC().Format(time.RFC3339),
			NextAdjustment:           c.NextAdjustment,
			GuaranteeRebalanceNeeded: rebalanceNeeded,
			GuaranteeType:            guaranteeType,
			TriggeredBy:              triggeredBy,
			Timestamp:                pkgevents.NowRFC3339(),
		},
	}

	if err := s.saveContractWithEvents(ctx, c, false, evt); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "contract.readjust",
		EntityType: "Contract",
		EntityID:   c.ID,
		After: map[string]any{
			"previous_value":             prev,
			"new_value":                  newValue,
			"index_name":                 req.IndexName,
			"index_value":                req.IndexValue,
			"mode":                       mode,
			"guarantee_rebalance_needed": rebalanceNeeded,
			"guarantee_type":             guaranteeType,
		},
		Metadata: map[string]any{"path": "ReadjustContract"},
	})

	return c, nil
}

// AmendContractRequest é o input para emitir um aditivo. Os campos vazios
// herdam do contrato original — apenas o que muda precisa ser informado.
// Reason é obrigatório (vai pro audit/event).
type AmendContractRequest struct {
	Reason string

	// Campos opcionais — quando vazios herdam do contrato original.
	StartDate          *time.Time
	EndDate            *time.Time
	Value              float64
	LateFeePct         float64
	MonthlyInterestPct float64
	AdjustIndex        string
	AutoAdjust         *bool
	NextAdjustment       string
	SecurityDeposit      float64
	ClearSecurityDeposit bool
	Guarantee            *guarantee.Snapshot
	// Content é o corpo do novo contrato (DOCX base64). Quando vazio, copia
	// do original — útil para aditivos que só ajustam valor/prazo. Quando
	// preenchido, o aditivo já vira para Clicksign com o texto reescrito.
	Content string
	// Signatories opcional: substitui a lista do original. Vazio = herda.
	Signatories []contract.Signatory
}

// AmendContract emite um aditivo: cria um novo contrato em DRAFT vinculado ao
// contrato vigente via AmendsContractID, herda os campos não informados,
// registra o aditivo no histórico e publica contract.amended. NÃO altera o
// contrato anterior (ele continua ACTIVE até o aditivo ser assinado — o ciclo
// de signature.envelope_finished ou SignContract do novo contrato dispara o
// SupersedeOriginalOnAmendmentSigned, que move o anterior para SUPERSEDED e
// marca SupersededAt). Aditivos já assinados também podem ser aditados em cadeia.
//
// Retorna o NOVO contrato (DRAFT) — o caller (handler) tipicamente já redireciona
// o operador para a tela de envio de assinatura do aditivo.
func (s *ContractService) AmendContract(ctx context.Context, tenantID, contractID string, req AmendContractRequest) (*contract.Contract, error) {
	if strings.TrimSpace(req.Reason) == "" {
		return nil, errors.New("amendment reason is required")
	}
	original, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return nil, err
	}
	if original == nil {
		return nil, errors.New("contract not found")
	}
	canRenewExpiredRental := original.Type == contract.TypeLocacao && original.Status == contract.StatusExpired
	if !original.IsActive() && !canRenewExpiredRental {
		return nil, errors.New("can only amend an active (SIGNED/ACTIVE) contract")
	}
	for _, existing := range original.Amendments {
		if existing.SupersededAt != nil || strings.TrimSpace(existing.NewContractID) == "" {
			continue
		}
		child, gerr := s.contractRepo.GetByID(ctx, tenantID, existing.NewContractID)
		if gerr != nil || child == nil {
			continue
		}
		if child.Status == contract.StatusDraft || child.Status == contract.StatusPending || child.Status == contract.StatusPartiallySigned {
			return nil, errors.New("an amendment is already in progress for this contract")
		}
	}

	// Compose new contract by inheriting from the original. We can't reuse
	// contract.New() because we want to bypass auto end-date derivation and
	// signatories validation may differ (operator may add/remove fiador).
	newID := uuid.New().String()
	now := time.Now()
	startDate := original.StartDate
	if req.StartDate != nil {
		startDate = *req.StartDate
	}
	endDate := original.EndDate
	if req.EndDate != nil {
		endDate = req.EndDate
	}
	value := original.Value
	if req.Value > 0 {
		value = req.Value
	}
	lateFee := original.LateFeePct
	if req.LateFeePct > 0 {
		lateFee = req.LateFeePct
	}
	interest := original.MonthlyInterestPct
	if req.MonthlyInterestPct > 0 {
		interest = req.MonthlyInterestPct
	}
	adjustIndex := original.AdjustIndex
	if strings.TrimSpace(req.AdjustIndex) != "" {
		adjustIndex = req.AdjustIndex
	}
	autoAdjust := original.AutoAdjust
	if req.AutoAdjust != nil {
		autoAdjust = *req.AutoAdjust
	}
	nextAdjustment := original.NextAdjustment
	if strings.TrimSpace(req.NextAdjustment) != "" {
		nextAdjustment = req.NextAdjustment
	}
	securityDeposit := original.SecurityDeposit
	if req.ClearSecurityDeposit {
		securityDeposit = 0
	} else if req.SecurityDeposit < 0 {
		return nil, fmt.Errorf("%w: security_deposit não pode ser negativo", guarantee.ErrValidation)
	} else if req.SecurityDeposit > 0 {
		securityDeposit = req.SecurityDeposit
	}
	var nextGuarantee *guarantee.Snapshot
	if req.Guarantee != nil {
		copyG := *req.Guarantee
		nextGuarantee = &copyG
	} else if original.Guarantee != nil {
		if !(req.ClearSecurityDeposit && original.Guarantee.Type == guarantee.TypeCaucao && original.Guarantee.Subtype == guarantee.SubtypeDinheiro) {
			copyG := *original.Guarantee
			nextGuarantee = &copyG
		}
	}
	content := original.Content
	if strings.TrimSpace(req.Content) != "" {
		content = req.Content
	}
	signatories := req.Signatories
	if signatories == nil {
		// Deep-clone the original signatories so signature flow on the
		// amendment doesn't accidentally mutate the source rows. Reset
		// per-signer status fields — the amendment must be re-signed from
		// scratch.
		signatories = make([]contract.Signatory, 0, len(original.Signatories))
		for _, s := range original.Signatories {
			signatories = append(signatories, contract.Signatory{
				ID:            uuid.New().String(),
				Name:          s.Name,
				Email:         s.Email,
				Role:          s.Role,
				PhoneNumber:   s.PhoneNumber,
				Documentation: s.Documentation,
				Birthday:      s.Birthday,
				Group:         s.Group,
			})
		}
	}
	if err := contract.ValidateSignatories(original.Type, signatories); err != nil {
		return nil, err
	}
	if original.Type == contract.TypeLocacao {
		depositCents := int64(math.Round(securityDeposit * 100))
		baseRentCents := int64(math.Round(value * 100))
		if nextGuarantee != nil {
			if !req.ClearSecurityDeposit && req.SecurityDeposit > 0 &&
				nextGuarantee.Type == guarantee.TypeCaucao && nextGuarantee.Subtype == guarantee.SubtypeDinheiro {
				nextGuarantee.TotalAmountCents = depositCents
				nextGuarantee.MoveInCents = depositCents
			}
			check := &guarantee.Guarantee{
				Type:             nextGuarantee.Type,
				Subtype:          nextGuarantee.Subtype,
				TotalAmountCents: nextGuarantee.TotalAmountCents,
			}
			if err := guarantee.ValidateSignatoryConsistency(check, hasSignatoryRole(signatories, contract.RoleFiador), securityDeposit); err != nil {
				return nil, err
			}
			if (req.SecurityDeposit > 0 || req.Guarantee != nil) &&
				check.Type == guarantee.TypeCaucao && check.Subtype == guarantee.SubtypeDinheiro &&
				baseRentCents > 0 && check.TotalAmountCents > baseRentCents*3 {
				return nil, fmt.Errorf("%w: limite R$ %.2f (3x aluguel puro)", guarantee.ErrCapExceeded, float64(baseRentCents*3)/100)
			}
		} else if req.SecurityDeposit > 0 && baseRentCents > 0 && depositCents > baseRentCents*3 {
			return nil, fmt.Errorf("%w: limite R$ %.2f (3x aluguel puro)", guarantee.ErrCapExceeded, float64(baseRentCents*3)/100)
		}
	}

	amendment := &contract.Contract{
		ID:                 newID,
		DealID:             original.DealID,
		Status:             contract.StatusDraft,
		Content:            content,
		Signatories:        signatories,
		StartDate:          startDate,
		EndDate:            endDate,
		Type:               original.Type,
		PropertyID:         original.PropertyID,
		PropertyTitle:      original.PropertyTitle,
		CustomerID:         original.CustomerID,
		Client:             original.Client,
		Value:              value,
		CommissionPct:      original.CommissionPct,
		LateFeePct:         lateFee,
		MonthlyInterestPct: interest,
		AdjustIndex:        adjustIndex,
		AutoAdjust:         autoAdjust,
		NextAdjustment:     nextAdjustment,
		SecurityDeposit:    securityDeposit,
		Guarantee:          nextGuarantee,
		AmendsContractID:   original.ID,
		CreatedAt:          now,
		UpdatedAt:          now,
		TenantID:           tenantID,
	}
	if err := s.contractRepo.Create(ctx, amendment); err != nil {
		return nil, err
	}

	triggeredBy := actorFromContext(ctx)
	if s.documents != nil {
		docName := "Aditivo — " + contractDocumentName(original, nil)
		if err := s.documents.EnsureForContract(ctx, tenantID, amendment.ID, amendment.DealID, docName, triggeredBy); err != nil {
			log.Printf("document placeholder creation failed for amendment %s: %v", amendment.ID, err)
		}
		if bytes, err := decodeContractContent(amendment.Content); err == nil && len(bytes) > 0 {
			if err := s.documents.UploadDocxForContract(ctx, tenantID, amendment.ID, bytes, triggeredBy); err != nil {
				log.Printf("docx auto-upload failed for amendment %s: %v", amendment.ID, err)
			}
		}
	}

	// Record the amendment on the original — preserves the chain for
	// reporting (the rentals tab shows "este contrato gerou 2 aditivos").
	hadFiador := hasSignatoryRole(original.Signatories, contract.RoleFiador)
	hasFiadorNow := hasSignatoryRole(signatories, contract.RoleFiador)
	guarantorReleased := hadFiador && !hasFiadorNow
	guaranteeDiff := describeGuaranteeAmendmentDiff(original, amendment, guarantorReleased)
	original.Amendments = append(original.Amendments, contract.AmendmentEntry{
		NewContractID:     amendment.ID,
		CreatedAt:         now,
		Reason:            req.Reason,
		TriggeredBy:       triggeredBy,
		GuaranteeDiff:     guaranteeDiff,
		GuarantorReleased: guarantorReleased,
	})
	original.UpdatedAt = now

	evt := pkgevents.ContractAmendedEvent{
		Data: pkgevents.ContractAmendedEventPayload{
			TenantID:           tenantID,
			OriginalContractID: original.ID,
			NewContractID:      amendment.ID,
			DealID:             original.DealID,
			Reason:             req.Reason,
			GuaranteeChanged:   guaranteeDiff != "",
			GuarantorReleased:  guarantorReleased,
			TriggeredBy:        triggeredBy,
			Timestamp:          pkgevents.NowRFC3339(),
		},
	}
	if err := s.saveContractWithEvents(ctx, original, false, evt); err != nil {
		// Compensate so a partial save failure never leaves an orphan DRAFT
		// amendment blocking subsequent amendment attempts.
		if delErr := s.contractRepo.Delete(ctx, amendment.ID, tenantID); delErr != nil {
			log.Printf("WARN: failed to roll back orphan amendment %s after original update failure: %v", amendment.ID, delErr)
		}
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "contract.amend",
		EntityType: "Contract",
		EntityID:   original.ID,
		After: map[string]any{
			"new_contract_id": amendment.ID,
			"reason":          req.Reason,
		},
		Metadata: map[string]any{"path": "AmendContract"},
	})

	return amendment, nil
}

// IsAmendment reports whether the given contract was emitted as an amendment
// of another contract — i.e. it carries a non-empty AmendsContractID. Used
// by the signed-PDF persist subscriber to reclassify the resulting Document
// as "aditivo" instead of "contrato".
func (s *ContractService) IsAmendment(ctx context.Context, tenantID, contractID string) (bool, error) {
	if tenantID == "" || contractID == "" {
		return false, nil
	}
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return false, err
	}
	if c == nil {
		return false, nil
	}
	return strings.TrimSpace(c.AmendsContractID) != "", nil
}

// RecordInspectionCompleted is called by the inspection.completed subscriber
// after a vistoria moves to Concluída with a laudo URL. For ENTRY we pin
// the inspection id on the contract — symmetry with Termination.ExitInspectionID
// already maintained by TerminateContract. For EXIT we only audit; the
// actual termination flow still happens through TerminateContract gated by
// HasCompletedExitInspection.
//
// Idempotent: re-running with the same (tenant, contract, inspection)
// no-ops once EntryInspectionID is already set.
func (s *ContractService) RecordInspectionCompleted(ctx context.Context, tenantID, contractID, inspectionType, inspectionID string) error {
	if tenantID == "" || contractID == "" || inspectionID == "" {
		return errors.New("tenant, contract and inspection ids are required")
	}
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return err
	}
	if c == nil {
		return nil // contract may have been deleted — ack and move on
	}

	switch strings.ToUpper(strings.TrimSpace(inspectionType)) {
	case "ENTRY":
		if c.EntryInspectionID == inspectionID {
			return nil // idempotent
		}
		c.EntryInspectionID = inspectionID
		c.UpdatedAt = time.Now()
		if err := s.contractRepo.Update(ctx, c); err != nil {
			return err
		}
		audit.Record(ctx, audit.Entry{
			Action:     "contract.entry_inspection_recorded",
			EntityType: "Contract",
			EntityID:   c.ID,
			After:      map[string]any{"entry_inspection_id": inspectionID},
			Metadata:   map[string]any{"path": "RecordInspectionCompleted"},
		})
	case "EXIT":
		// Don't auto-terminate. Just audit so the operator's later
		// TerminateContract call has the timeline trail. ExitInspectionID
		// itself is captured on the Termination block by TerminateContract.
		audit.Record(ctx, audit.Entry{
			Action:     "contract.exit_inspection_recorded",
			EntityType: "Contract",
			EntityID:   c.ID,
			After:      map[string]any{"exit_inspection_id": inspectionID},
			Metadata:   map[string]any{"path": "RecordInspectionCompleted"},
		})
	default:
		// PERIODIC or unknown — log and ack.
		log.Printf("inspection.completed: contract=%s type=%s — no contract-side mutation", contractID, inspectionType)
	}
	return nil
}

// SupersedeOriginalOnAmendmentSigned é chamado quando o contrato recém-assinado
// é um aditivo (carrega AmendsContractID). Marca o contrato substituído como
// SUPERSEDED, preenche SupersededAt no AmendmentEntry correspondente e mantém o
// documento sincronizado na Central de Documentos. No-op se AmendsContractID for vazio.
func (s *ContractService) SupersedeOriginalOnAmendmentSigned(ctx context.Context, signed *contract.Contract) error {
	if signed == nil || strings.TrimSpace(signed.AmendsContractID) == "" {
		return nil
	}
	original, err := s.contractRepo.GetByID(ctx, signed.TenantID, signed.AmendsContractID)
	if err != nil {
		return err
	}
	if original == nil {
		return nil
	}
	now := time.Now()
	changed := false
	isLinkedAmendment := false
	for i := range original.Amendments {
		if original.Amendments[i].NewContractID == signed.ID {
			isLinkedAmendment = true
			if original.Amendments[i].SupersededAt == nil {
				ts := now
				original.Amendments[i].SupersededAt = &ts
				changed = true
			}
			break
		}
	}
	if original.Status != contract.StatusTerminated &&
		original.Status != contract.StatusSuperseded &&
		(original.Status != contract.StatusExpired || isLinkedAmendment) {
		original.Status = contract.StatusSuperseded
		changed = true
	}
	if !changed {
		return nil
	}
	original.UpdatedAt = now
	if err := s.contractRepo.Update(ctx, original); err != nil {
		return err
	}
	if s.guarantees != nil && signed.Type == contract.TypeLocacao {
		if err := s.guarantees.SyncOnAmendmentSigned(ctx, original.TenantID, original.ID, signed.ID, signed.Guarantee); err != nil {
			log.Printf("WARN: failed to sync guarantee from contract %s to amendment %s: %v", original.ID, signed.ID, err)
		}
	}
	s.syncDocuments(ctx, original)
	audit.Record(ctx, audit.Entry{
		Action:     "contract.superseded",
		EntityType: "Contract",
		EntityID:   original.ID,
		After: map[string]any{
			"status":         string(original.Status),
			"superseded_by":  signed.ID,
			"superseded_at":  now.UTC().Format(time.RFC3339),
		},
		Metadata: map[string]any{"path": "SupersedeOriginalOnAmendmentSigned"},
	})
	return nil
}

// RunAutoReadjustLoop schedules a daily sweep of auto-readjustments on a
// background goroutine. Returns immediately; the loop runs until ctx is
// cancelled (usually on graceful shutdown).
//
// interval defaults to 24h when <= 0. defaultIndexValue is the % applied to
// every due contract that doesn't carry its own override — operators pass a
// per-environment value (typically the latest IGP-M/IPCA quote loaded from
// a separate ETL job). When defaultIndexValue <= 0 the loop still runs but
// per-contract readjustments are skipped (logged), so wiring this on
// without a real index value is a safe no-op rather than a silent bug.
func (s *ContractService) RunAutoReadjustLoop(ctx context.Context, interval time.Duration, defaultIndexValue float64) {
	if interval <= 0 {
		interval = 24 * time.Hour
	}
	go func() {
		// Brief startup delay so we don't fire at the same instant as boot
		// reconciliation work — these two sweeps both list contracts cross-
		// tenant and we'd rather stagger them.
		first := time.NewTimer(5 * time.Minute)
		defer first.Stop()
		select {
		case <-ctx.Done():
			return
		case <-first.C:
		}

		s.runAutoReadjustTick(ctx, defaultIndexValue)

		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				s.runAutoReadjustTick(ctx, defaultIndexValue)
			}
		}
	}()
}

func (s *ContractService) runAutoReadjustTick(ctx context.Context, defaultIndexValue float64) {
	today := time.Now()
	count, err := s.RunAutoReadjustments(ctx, today, defaultIndexValue)
	if err != nil {
		log.Printf("AutoReadjust: sweep failed: %v", err)
		return
	}
	if count > 0 {
		log.Printf("AutoReadjust: applied %d readjustment(s) on %s", count, today.Format("2006-01-02"))
	}
}

// RunAutoReadjustments scans contracts whose AutoAdjust=true and NextAdjustment
// is due (<= today, ISO format YYYY-MM-DD), applies the index-based readjustment
// and rolls NextAdjustment forward by 12 months. Returns the number of contracts
// readjusted. Errors per-contract are logged but never abort the batch.
//
// Intended to be wired into a daily ticker by main.go. Idempotent within a
// single day — once applied, NextAdjustment moves out of the due window.
//
// defaultIndexValue is the % to apply when no per-contract override exists. A
// future iteration can fetch the live IGPM/IPCA quote from an external source;
// for now the operator configures the default via env or scheduler call site.
func (s *ContractService) RunAutoReadjustments(ctx context.Context, today time.Time, defaultIndexValue float64) (int, error) {
	all, err := s.contractRepo.ListAutoAdjustDue(ctx, today)
	if err != nil {
		return 0, fmt.Errorf("list auto-adjust due: %w", err)
	}
	type cachedSeriesQuote struct {
		val float64
		ok  bool
	}
	seriesCache := make(map[int]cachedSeriesQuote)
	count := 0
	for _, c := range all {
		if c == nil || !c.AutoAdjust || !c.IsActive() {
			continue
		}
		next, err := time.Parse("2006-01-02", strings.TrimSpace(c.NextAdjustment))
		if err != nil {
			log.Printf("auto-readjust: contract %s has unparseable next_adjustment=%q — skipping", c.ID, c.NextAdjustment)
			continue
		}
		indexValue := defaultIndexValue
		if s.autoReadjustQuotes != nil {
			if code, supported := indices.SeriesCodeForIndex(c.AdjustIndex); supported {
				cached, seen := seriesCache[code]
				if !seen {
					if q, qerr := s.autoReadjustQuotes.FetchAccumulated12M(ctx, code); qerr == nil && q > 0 {
						cached = cachedSeriesQuote{val: q, ok: true}
					} else if qerr != nil {
						log.Printf("auto-readjust: quote lookup failed for contract %s (%s): %v", c.ID, c.AdjustIndex, qerr)
					}
					seriesCache[code] = cached
				}
				if cached.ok {
					indexValue = cached.val
				}
			}
		}
		if indexValue <= 0 {
			log.Printf("auto-readjust: skipping contract %s — no default index value configured", c.ID)
			continue
		}
		nextAdj := next.AddDate(1, 0, 0).Format("2006-01-02")
		if _, err := s.ReadjustContract(ctx, c.TenantID, c.ID, ReadjustContractRequest{
			IndexName:      c.AdjustIndex,
			IndexValue:     indexValue,
			EffectiveFrom:  today,
			NextAdjustment: nextAdj,
			Mode:           "auto",
			Note:           "auto-readjust scheduler",
		}); err != nil {
			log.Printf("auto-readjust failed for contract %s: %v", c.ID, err)
			continue
		}
		count++
	}
	return count, nil
}

func guaranteeClosureChecklist(g *guarantee.Snapshot, depositHeld float64) []string {
	items := make([]string, 0, 2)
	if g != nil {
		switch g.Type {
		case guarantee.TypeCaucao:
			switch g.Subtype {
			case guarantee.SubtypeDinheiro:
				items = append(items, "Conferir acerto e devolução da poupança vinculada (Art. 38, § 2º)")
			case guarantee.SubtypeImovel:
				items = append(items, "Emitir termo de liberação e baixar averbação na matrícula do imóvel")
			case guarantee.SubtypeMovel:
				items = append(items, "Emitir termo de liberação e baixar registro no RTD")
			case guarantee.SubtypeTitulosCDB:
				items = append(items, "Solicitar desvinculação dos títulos/CDB junto ao custodiante")
			}
		case guarantee.TypeTituloCapitalizacao:
			items = append(items, "Solicitar resgate e desvinculação do título de capitalização")
		case guarantee.TypeCessaoFiduciaria:
			items = append(items, "Solicitar desvinculação das quotas do fundo junto ao administrador")
		case guarantee.TypeSeguroFianca:
			items = append(items, "Protocolar cancelamento da apólice junto à seguradora")
		case guarantee.TypeGarantiaDigital:
			items = append(items, "Confirmar encerramento e baixa da fiança na garantidora")
		case guarantee.TypeCartaFiancaBancaria:
			items = append(items, "Devolver e encerrar a carta fiança junto à instituição financeira")
		case guarantee.TypeFiador:
			items = append(items, "Formalizar exoneração do(s) fiador(es) no termo de distrato")
		}
	}
	if len(items) == 0 && depositHeld > 0 {
		items = append(items, "Conferir acerto e devolução da poupança vinculada (Art. 38, § 2º)")
	}
	return items
}

func guaranteeRebalanceNeeded(c *contract.Contract, prevValue, newValue float64) (bool, string) {
	if c == nil || c.Type != contract.TypeLocacao || math.Abs(newValue-prevValue) < 0.01 {
		return false, ""
	}
	if c.Guarantee != nil {
		switch c.Guarantee.Type {
		case guarantee.TypeSeguroFianca, guarantee.TypeGarantiaDigital, guarantee.TypeTituloCapitalizacao, guarantee.TypeCartaFiancaBancaria:
			return true, string(c.Guarantee.Type)
		case guarantee.TypeCaucao:
			if c.Guarantee.Subtype == guarantee.SubtypeDinheiro && (c.SecurityDeposit > 0 || c.Guarantee.TotalAmountCents > 0) {
				return true, string(c.Guarantee.Type) + ":" + string(c.Guarantee.Subtype)
			}
		}
		return false, string(c.Guarantee.Type)
	}
	if c.SecurityDeposit > 0 {
		return true, "CAUCAO:DINHEIRO"
	}
	return false, ""
}

func hasSignatoryRole(signatories []contract.Signatory, role contract.SignatoryRole) bool {
	for _, s := range signatories {
		if s.Role == role {
			return true
		}
	}
	return false
}

func describeGuaranteeAmendmentDiff(original, amendment *contract.Contract, guarantorReleased bool) string {
	parts := make([]string, 0, 3)
	origType := ""
	nextType := ""
	if original.Guarantee != nil {
		origType = string(original.Guarantee.Type)
	}
	if amendment.Guarantee != nil {
		nextType = string(amendment.Guarantee.Type)
	}
	if origType != nextType {
		if origType == "" {
			parts = append(parts, fmt.Sprintf("Garantia definida: %s", nextType))
		} else if nextType == "" {
			parts = append(parts, fmt.Sprintf("Garantia encerrada: %s", origType))
		} else {
			parts = append(parts, fmt.Sprintf("Modalidade alterada de %s para %s", origType, nextType))
		}
	}
	if math.Abs(amendment.SecurityDeposit-original.SecurityDeposit) >= 0.01 {
		if amendment.SecurityDeposit == 0 {
			parts = append(parts, fmt.Sprintf("Caução encerrada (era R$ %.2f)", original.SecurityDeposit))
		} else {
			parts = append(parts, fmt.Sprintf("Caução alterada de R$ %.2f para R$ %.2f", original.SecurityDeposit, amendment.SecurityDeposit))
		}
	}
	if guarantorReleased {
		parts = append(parts, "Fiador(a) exonerado(a)")
	}
	return strings.Join(parts, "; ")
}
