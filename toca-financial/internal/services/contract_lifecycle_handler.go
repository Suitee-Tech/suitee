package services

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/money"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

// PendingActionsEnqueuer durably schedules remote gateway link cancellations
// when future charges are cancelled by contract lifecycle events.
type PendingActionsEnqueuer interface {
	EnqueueCancelPaymentLink(ctx context.Context, tenantID, gatewayConfigID, chargeID, externalID string) error
}

// NewContractTerminatedEventHandler wires the contract.terminated pipeline:
// rental → ENDED/RESCINDED, future charges → CANCELLED, optional early
// termination fee charge, optional security deposit return transaction.
func NewContractTerminatedEventHandler(
	chargeService *ChargeService,
	chargeRepo rentalChargeConfigChargeRepo,
	transferService *TransferService,
	txService *TransactionService,
	rentalRepo rental.Repository,
	pendingActions ...PendingActionsEnqueuer,
) events.EventHandler {
	var enqueuer PendingActionsEnqueuer
	for _, pa := range pendingActions {
		if pa != nil {
			enqueuer = pa
			break
		}
	}
	return func(ctx context.Context, event events.Event) error {
		var payload contracts.ContractTerminatedEventPayload
		switch raw := event.Payload().(type) {
		case contracts.ContractTerminatedEventPayload:
			payload = raw
		case *contracts.ContractTerminatedEventPayload:
			if raw == nil {
				return fmt.Errorf("invalid nil contract.terminated payload")
			}
			payload = *raw
		case map[string]interface{}:
			legacyDeposit := getFloat(raw, "security_deposit")
			depReturn := getFloat(raw, "security_deposit_return")
			if depReturn == 0 && legacyDeposit > 0 {
				depReturn = legacyDeposit
			}
			payload = contracts.ContractTerminatedEventPayload{
				TenantID:                  getString(raw, "tenant_id"),
				ContractID:                getString(raw, "contract_id"),
				DealID:                    getString(raw, "deal_id"),
				PropertyID:                getString(raw, "property_id"),
				OwnerID:                   getString(raw, "owner_id"),
				CustomerID:                getString(raw, "customer_id"),
				TerminationDate:           getString(raw, "termination_date"),
				Reason:                    getString(raw, "reason"),
				EarlyTerminationFee:       getFloat(raw, "early_termination_fee"),
				SecurityDeposit:           depReturn,
				SecurityDepositHeld:       getFloat(raw, "security_deposit_held"),
				SecurityDepositReturn:     depReturn,
				SecurityDepositDeductions: getFloat(raw, "security_deposit_deductions"),
				TriggeredBy:               getString(raw, "triggered_by"),
				Timestamp:                 getString(raw, "timestamp"),
			}
			if gMap, ok := raw["guarantee"].(map[string]interface{}); ok {
				payload.Guarantee = &contracts.ContractGuaranteePayload{
					ID:             getString(gMap, "id"),
					Type:           getString(gMap, "type"),
					LegalCategory:  getString(gMap, "legal_category"),
					Subtype:        getString(gMap, "subtype"),
					WorkflowStatus: getString(gMap, "workflow_status"),
					PayoutMode:     getString(gMap, "payout_mode"),
				}
			}
		default:
			return fmt.Errorf("invalid payload type: %T", event.Payload())
		}

		tenantID := payload.TenantID
		contractID := payload.ContractID
		propertyID := payload.PropertyID
		ownerID := payload.OwnerID
		customerID := payload.CustomerID
		reason := payload.Reason
		dealID := payload.DealID
		fee := payload.EarlyTerminationFee
		depositReturn := payload.SecurityDeposit
		depositDeductions := payload.SecurityDepositDeductions

		if tenantID == "" || contractID == "" {
			return fmt.Errorf("invalid contract.terminated payload: tenant_id and contract_id required")
		}
		terminationDate, err := parseReadjustmentTime(payload.TerminationDate)
		if err != nil {
			return fmt.Errorf("invalid contract.terminated termination_date: %w", err)
		}

		log.Printf("[AUDIT] contract.terminated tenant=%s contract=%s reason=%q fee=%.2f depositReturn=%.2f",
			tenantID, contractID, reason, fee, depositReturn)

		// 1. Mark the consolidated Rental aggregate as RESCINDED (early
		//    termination). MarkEnded is reserved for natural end-of-term.
		contractIDsToCancel := []string{contractID}
		if rentalRepo != nil {
			r, err := rentalRepo.GetByContractID(ctx, tenantID, contractID)
			if err == nil && r != nil {
				r.Rescind()
				if err := rentalRepo.Update(ctx, r); err != nil {
					log.Printf("[WARN] contract.terminated: rental Update failed for contract=%s: %v", contractID, err)
				}
				seen := map[string]bool{contractID: true}
				if r.ContractID != "" && !seen[r.ContractID] {
					seen[r.ContractID] = true
					contractIDsToCancel = append(contractIDsToCancel, r.ContractID)
				}
				for _, prevID := range r.PreviousContractIDs {
					if prevID != "" && !seen[prevID] {
						seen[prevID] = true
						contractIDsToCancel = append(contractIDsToCancel, prevID)
					}
				}
			}
		}

		// 2. Cancel only PENDING installments strictly after the effective
		//    termination date across the active contract and any superseded
		//    contracts in its chain. OVERDUE and PARTIALLY_PAID rows are
		//    accrued debt and must survive termination.
		var cancelErr error
		for _, targetContractID := range contractIDsToCancel {
			if err := cancelFutureChargesWithEnqueuer(ctx, chargeRepo, enqueuer, tenantID, targetContractID, terminationDate); err != nil {
				log.Printf("[ERROR] contract.terminated: cancel future charges failed for contract=%s: %v", targetContractID, err)
				cancelErr = err
			}
		}

		// 3. Optional multa por rescisão antecipada — created as a one-off
		//    OTHER charge so it shows up in the tenant's pending balance and
		//    flows through the same billing / reminder pipeline as rent.
		if fee > 0 && chargeService != nil {
			due := time.Now().AddDate(0, 0, 10)
			ref := time.Now().Format("2006-01")
			desc := "Multa por rescisão antecipada"
			if reason != "" {
				desc = desc + " — " + reason
			}
			sourceEventID := events.DeriveNotificationID(event.EventID(), "contract.terminated", contractID, "early_termination_fee")
			if _, err := chargeService.CreateWithSourceEventID(ctx, sourceEventID, contractID, dealID, customerID, customerID, ownerID, propertyID, tenantID, charge.TypeOther, desc, ref, fee, due); err != nil {
				log.Printf("[ERROR] contract.terminated: early termination fee charge failed: %v", err)
				cancelErr = errors.Join(cancelErr, fmt.Errorf("create early termination fee: %w", err))
			}
		}

		// 4. Acerto de caução. depositReturn é o valor a devolver ao locatário
		//    após abater deductions identificadas na vistoria. Registramos como
		//    transação de devolução de custódia (Categoria "Caução" -> débito em
		//    deposit_payable 2.1.08, sem impactar Despesa/DRE).
		if (depositReturn > 0 || depositDeductions > 0) && txService != nil {
			net := depositReturn
			// Já recebemos depositReturn líquido — deductions é informativo
			// para fins de auditoria; vai no Description para não duplicar.
			parts := []string{"Acerto de caução"}
			if depositDeductions > 0 {
				parts = append(parts, fmt.Sprintf("descontos %s", money.BRL(depositDeductions)))
			}
			if net > 0 {
				parts = append(parts, fmt.Sprintf("devolução %s", money.BRL(net)))
			}
			desc := strings.Join(parts, " — ")
			sourceEventID := events.DeriveNotificationID(event.EventID(), "contract.terminated", contractID, "security_deposit_settlement")
			if err := createTerminationTransaction(ctx, txService, sourceEventID, contractID, tenantID, desc, math.Abs(net)); err != nil {
				log.Printf("[ERROR] contract.terminated: deposit acerto failed: %v", err)
				cancelErr = errors.Join(cancelErr, fmt.Errorf("create security deposit settlement: %w", err))
			}
			if net == 0 && depositDeductions > 0 {
				log.Printf("[INFO] contract.terminated: deposit fully consumed by deductions (contract=%s, deductions=%.2f)", contractID, depositDeductions)
			}
		}

		return cancelErr
	}
}

// NewContractReadjustedEventHandler stores an ordered effective-date schedule,
// recalculates only future PENDING charges covered by the adjustment, and keeps
// the consolidated Rental.MonthlyValueCents synchronized when rentalRepo is wired.
func NewContractReadjustedEventHandler(rentalConfigService *RentalChargeConfigService, rentalRepos ...rental.Repository) events.EventHandler {
	var rentalRepo rental.Repository
	for _, repo := range rentalRepos {
		if repo != nil {
			rentalRepo = repo
			break
		}
	}
	return func(ctx context.Context, event events.Event) error {
		var payload contracts.ContractReadjustedEventPayload
		switch raw := event.Payload().(type) {
		case contracts.ContractReadjustedEventPayload:
			payload = raw
		case *contracts.ContractReadjustedEventPayload:
			if raw == nil {
				return fmt.Errorf("invalid nil contract.readjusted payload")
			}
			payload = *raw
		case map[string]interface{}:
			rebalance, _ := raw["guarantee_rebalance_needed"].(bool)
			payload = contracts.ContractReadjustedEventPayload{
				TenantID:                 getString(raw, "tenant_id"),
				ContractID:               getString(raw, "contract_id"),
				DealID:                   getString(raw, "deal_id"),
				PreviousValue:            getFloat(raw, "previous_value"),
				NewValue:                 getFloat(raw, "new_value"),
				IndexName:                getString(raw, "index_name"),
				IndexValue:               getFloat(raw, "index_value"),
				EffectiveFrom:            getString(raw, "effective_from"),
				NextAdjustment:           getString(raw, "next_adjustment"),
				GuaranteeRebalanceNeeded: rebalance,
				GuaranteeType:            getString(raw, "guarantee_type"),
				TriggeredBy:              getString(raw, "triggered_by"),
				Timestamp:                getString(raw, "timestamp"),
			}
		default:
			return fmt.Errorf("invalid payload type: %T", event.Payload())
		}
		if payload.TenantID == "" || payload.ContractID == "" || payload.NewValue <= 0 {
			return fmt.Errorf("invalid contract.readjusted payload")
		}
		effectiveFrom, err := parseReadjustmentTime(payload.EffectiveFrom)
		if err != nil {
			return fmt.Errorf("invalid contract.readjusted effective_from: %w", err)
		}
		occurredAt, err := parseReadjustmentTime(payload.Timestamp)
		if err != nil {
			return fmt.Errorf("invalid contract.readjusted timestamp: %w", err)
		}
		newCents := int64(math.Round(payload.NewValue * 100))
		var (
			cfg     *rental_charge_config.RentalChargeConfig
			updated int
		)
		if rentalConfigService != nil {
			cfg, updated, err = rentalConfigService.ApplyReadjustment(
				ctx, payload.TenantID, payload.ContractID, event.EventID(), newCents, effectiveFrom, occurredAt,
			)
			if err != nil {
				return err
			}
		}
		syncRentalMonthlyValueAfterReadjustment(ctx, rentalRepo, payload, cfg, newCents, effectiveFrom)
		if rentalConfigService != nil && cfg == nil {
			log.Printf("contract.readjusted: no rental_charge_config for contract=%s tenant=%s — skipping charge recalc", payload.ContractID, payload.TenantID)
			return nil
		}
		if payload.GuaranteeRebalanceNeeded {
			log.Printf("[WARN] contract.readjusted: guarantee rebalance/endorsement needed (tenant=%s contract=%s type=%s prev=%.2f new=%.2f)",
				payload.TenantID, payload.ContractID, payload.GuaranteeType, payload.PreviousValue, payload.NewValue)
		}
		log.Printf("[AUDIT] contract.readjusted tenant=%s contract=%s effective_from=%s newCents=%d updatedCharges=%d",
			payload.TenantID, payload.ContractID, effectiveFrom.Format(time.RFC3339), newCents, updated)
		return nil
	}
}

// NewContractAmendedEventHandler keeps rental metadata aware of emitted
// rental amendments without prematurely altering billing (billing changes
// apply only when the signed amendment triggers deal.contract.signed).
func NewContractAmendedEventHandler(rentalRepo rental.Repository) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		if rentalRepo == nil || event == nil {
			return nil
		}
		var payload contracts.ContractAmendedEventPayload
		switch raw := event.Payload().(type) {
		case contracts.ContractAmendedEventPayload:
			payload = raw
		case *contracts.ContractAmendedEventPayload:
			if raw == nil {
				return fmt.Errorf("invalid nil contract.amended payload")
			}
			payload = *raw
		case map[string]interface{}:
			changed, _ := raw["guarantee_changed"].(bool)
			released, _ := raw["guarantor_released"].(bool)
			payload = contracts.ContractAmendedEventPayload{
				TenantID:           getString(raw, "tenant_id"),
				OriginalContractID: getString(raw, "original_contract_id"),
				NewContractID:      getString(raw, "new_contract_id"),
				DealID:             getString(raw, "deal_id"),
				Reason:             getString(raw, "reason"),
				GuaranteeChanged:   changed,
				GuarantorReleased:  released,
				TriggeredBy:        getString(raw, "triggered_by"),
				Timestamp:          getString(raw, "timestamp"),
			}
		default:
			return fmt.Errorf("invalid payload type: %T", event.Payload())
		}
		if payload.TenantID == "" || (payload.OriginalContractID == "" && payload.DealID == "") {
			return nil
		}
		var ren *rental.Rental
		if payload.OriginalContractID != "" {
			if r, err := rentalRepo.GetByContractID(ctx, payload.TenantID, payload.OriginalContractID); err == nil && r != nil {
				ren = r
			} else if err != nil && !isRentalNotFoundErr(err) {
				return err
			}
		}
		if ren == nil && payload.DealID != "" {
			if r, err := rentalRepo.GetByDealID(ctx, payload.TenantID, payload.DealID); err == nil && r != nil {
				ren = r
			} else if err != nil && !isRentalNotFoundErr(err) {
				return err
			}
		}
		if ren == nil {
			return nil
		}
		log.Printf("[AUDIT] contract.amended tenant=%s original=%s new=%s guarantee_changed=%t guarantor_released=%t",
			payload.TenantID, payload.OriginalContractID, payload.NewContractID, payload.GuaranteeChanged, payload.GuarantorReleased)
		if payload.GuarantorReleased && ren.Guarantee != nil && ren.Guarantee.GuarantorLeadID != "" {
			ren.Guarantee.GuarantorLeadID = ""
			if err := rentalRepo.Update(ctx, ren); err != nil {
				return err
			}
		}
		return nil
	}
}

func syncRentalMonthlyValueAfterReadjustment(
	ctx context.Context,
	rentalRepo rental.Repository,
	payload contracts.ContractReadjustedEventPayload,
	cfg *rental_charge_config.RentalChargeConfig,
	newCents int64,
	effectiveFrom time.Time,
) {
	if rentalRepo == nil || newCents <= 0 {
		return
	}
	var target *rental.Rental
	if r, err := rentalRepo.GetByContractID(ctx, payload.TenantID, payload.ContractID); err == nil && r != nil {
		target = r
	} else if strings.TrimSpace(payload.DealID) != "" {
		if r, err := rentalRepo.GetByDealID(ctx, payload.TenantID, payload.DealID); err == nil && r != nil {
			target = r
		}
	}
	if target == nil {
		return
	}
	now := time.Now().UTC()
	effectiveCents := int64(0)
	if cfg != nil {
		effectiveCents = cfg.MonthlyAmountFor(now)
	} else {
		effInUTC := effectiveFrom.UTC()
		effDay := time.Date(effInUTC.Year(), effInUTC.Month(), effInUTC.Day(), 0, 0, 0, 0, time.UTC)
		today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
		if !today.Before(effDay) {
			effectiveCents = newCents
		}
	}
	if effectiveCents <= 0 || effectiveCents == target.MonthlyValueCents {
		return
	}
	target.ApplyReadjustment(effectiveCents)
	if err := rentalRepo.Update(ctx, target); err != nil {
		log.Printf("[WARN] contract.readjusted: rental Update failed for contract=%s: %v", payload.ContractID, err)
	}
}

func parseReadjustmentTime(raw string) (time.Time, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}, fmt.Errorf("value is required")
	}
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02"} {
		if parsed, err := time.Parse(layout, raw); err == nil {
			return parsed, nil
		}
	}
	return time.Time{}, fmt.Errorf("unsupported time format %q", raw)
}

// createTerminationTransaction registra um lançamento de caução como Transaction
// (categoria "Caução") para o acerto contábil. value é o módulo do valor a
// devolver — o tipo é "despesa" do ponto de vista da administradora.
func createTerminationTransaction(ctx context.Context, txService *TransactionService, sourceEventID, contractID, tenantID, description string, value float64) error {
	if value <= 0 {
		return nil
	}
	tx := transaction.New(contractID, transaction.TypeDespesa, description, value, time.Now(), tenantID)
	tx.Category = "Caução"
	return txService.CreateWithSourceEventID(ctx, sourceEventID, tx)
}

// cancelFutureCharges cancels only unaccrued PENDING installments strictly
// after the effective boundary date.
func cancelFutureCharges(ctx context.Context, chargeRepo rentalChargeConfigChargeRepo, tenantID, contractID string, terminationDate time.Time) error {
	_, err := cancelPendingChargesFromWithEnqueuer(ctx, chargeRepo, nil, tenantID, contractID, terminationDate, false)
	return err
}

func cancelFutureChargesWithEnqueuer(ctx context.Context, chargeRepo rentalChargeConfigChargeRepo, enqueuer PendingActionsEnqueuer, tenantID, contractID string, terminationDate time.Time) error {
	_, err := cancelPendingChargesFromWithEnqueuer(ctx, chargeRepo, enqueuer, tenantID, contractID, terminationDate, false)
	return err
}

// cancelPendingChargesFrom cancels PENDING installments on/after (or strictly
// after, when includeBoundary is false) the civil date boundary. OVERDUE and
// PARTIALLY_PAID rows represent accrued debt and are preserved.
func cancelPendingChargesFrom(ctx context.Context, chargeRepo rentalChargeConfigChargeRepo, tenantID, contractID string, boundary time.Time, includeBoundary bool) (int, error) {
	return cancelPendingChargesFromWithEnqueuer(ctx, chargeRepo, nil, tenantID, contractID, boundary, includeBoundary)
}

func cancelPendingChargesFromWithEnqueuer(ctx context.Context, chargeRepo rentalChargeConfigChargeRepo, enqueuer PendingActionsEnqueuer, tenantID, contractID string, boundary time.Time, includeBoundary bool) (int, error) {
	if chargeRepo == nil || strings.TrimSpace(contractID) == "" {
		return 0, nil
	}
	if boundary.IsZero() {
		return 0, fmt.Errorf("boundary date is required to cancel future charges")
	}
	var offset int64
	limit := int64(200)
	cancelled := 0
	for {
		items, total, err := chargeRepo.List(ctx, tenantID, contractID, "", "", limit, offset)
		if err != nil {
			return cancelled, err
		}
		for _, c := range items {
			if c == nil || c.Status != charge.StatusPending {
				continue
			}
			matches := dateAfter(c.DueDate, boundary)
			if includeBoundary {
				matches = !dateBefore(c.DueDate, boundary)
			}
			if !matches {
				continue
			}
			expectedVersion := c.UpdatedAt
			if err := c.Cancel(); err != nil {
				continue
			}
			updated, err := updateChargeIfCurrent(ctx, chargeRepo, c, expectedVersion)
			if err != nil {
				return cancelled, fmt.Errorf("cancel charge %s: %w", c.ID, err)
			}
			if !updated {
				stillPending := false
				if freshItems, _, listErr := chargeRepo.List(ctx, tenantID, contractID, string(charge.StatusPending), c.ReferenceMonth, 50, 0); listErr == nil {
					for _, fc := range freshItems {
						if fc != nil && fc.ID == c.ID && fc.Status == charge.StatusPending {
							stillPending = true
							break
						}
					}
				} else {
					return cancelled, fmt.Errorf("reload charge %s after concurrent update: %w", c.ID, listErr)
				}
				if stillPending {
					return cancelled, fmt.Errorf("concurrent modification while cancelling charge %s", c.ID)
				}
				continue
			}
			if enqueuer != nil && strings.TrimSpace(c.PaymentExternalID) != "" && strings.TrimSpace(c.GatewayConfigID) != "" {
				if eqErr := enqueuer.EnqueueCancelPaymentLink(ctx, tenantID, c.GatewayConfigID, c.ID, c.PaymentExternalID); eqErr != nil {
					return cancelled, fmt.Errorf("enqueue cancel payment link for charge %s: %w", c.ID, eqErr)
				}
			}
			cancelled++
		}
		offset += int64(len(items))
		if offset >= total || len(items) == 0 {
			break
		}
	}
	if cancelled > 0 {
		log.Printf("[AUDIT] cancelled %d future charges for contract=%s", cancelled, contractID)
	}
	return cancelled, nil
}

func dateBefore(candidate, boundary time.Time) bool {
	cy, cm, cd := candidate.Date()
	by, bm, bd := boundary.In(candidate.Location()).Date()
	if cy != by {
		return cy < by
	}
	if cm != bm {
		return cm < bm
	}
	return cd < bd
}

// dateAfter compares civil dates rather than instants. Charges due on the
// effective termination date have already accrued for that day and are kept,
// regardless of timezone or clock time in the event payload.
func dateAfter(candidate, boundary time.Time) bool {
	cy, cm, cd := candidate.Date()
	by, bm, bd := boundary.In(candidate.Location()).Date()
	if cy != by {
		return cy > by
	}
	if cm != bm {
		return cm > bm
	}
	return cd > bd
}

// updateChargeIfCurrent uses the optimistic repository capability available
// in PostgreSQL to prevent stale background jobs from overwriting a payment,
// reversal or cancellation committed after their read. Lightweight test fakes
// and alternate repositories retain the legacy Update fallback.
func updateChargeIfCurrent(ctx context.Context, repo rentalChargeConfigChargeRepo, c *charge.Charge, expectedVersion time.Time) (bool, error) {
	if versioned, ok := repo.(chargeVersionedRepository); ok {
		return versioned.UpdateIfVersion(ctx, c, expectedVersion)
	}
	if err := repo.Update(ctx, c); err != nil {
		return false, err
	}
	return true, nil
}
