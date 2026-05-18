package service

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	pkgevents "github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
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
			SecurityDepositDeductions: c.Termination.SecurityDepositDeductions,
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
			"status":                       string(c.Status),
			"reason":                       req.Reason,
			"early_termination_fee":        req.EarlyTerminationFee,
			"security_deposit_return":      req.SecurityDepositReturn,
			"security_deposit_deductions":  req.SecurityDepositDeductions,
			"exit_inspection_id":           req.ExitInspectionID,
		},
		Metadata: map[string]any{"path": "TerminateContract"},
	})

	return c, nil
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

	triggeredBy := actorFromContext(ctx)
	if mode == "auto" && triggeredBy == "system" {
		triggeredBy = "scheduler"
	}

	prev := c.Value
	entry, err := c.ApplyAdjustment(newValue, req.IndexValue, req.IndexName, mode, triggeredBy, req.Note, req.EffectiveFrom)
	if err != nil {
		return nil, err
	}
	if req.NextAdjustment != "" {
		c.NextAdjustment = req.NextAdjustment
	}

	evt := pkgevents.ContractReadjustedEvent{
		Data: pkgevents.ContractReadjustedEventPayload{
			TenantID:       tenantID,
			ContractID:     c.ID,
			DealID:         c.DealID,
			PreviousValue:  prev,
			NewValue:       newValue,
			IndexName:      req.IndexName,
			IndexValue:     req.IndexValue,
			EffectiveFrom:  entry.EffectiveFrom.UTC().Format(time.RFC3339),
			NextAdjustment: c.NextAdjustment,
			TriggeredBy:    triggeredBy,
			Timestamp:      pkgevents.NowRFC3339(),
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
			"previous_value": prev,
			"new_value":      newValue,
			"index_name":     req.IndexName,
			"index_value":    req.IndexValue,
			"mode":           mode,
		},
		Metadata: map[string]any{"path": "ReadjustContract"},
	})

	return c, nil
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
