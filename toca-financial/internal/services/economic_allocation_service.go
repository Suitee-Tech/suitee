package services

import (
	"context"
	"errors"
	"fmt"
	"math"
	"math/big"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"github.com/oginoino/toca/toca-financial/internal/domain/tenant_financial_settings"
)

type paymentAllocationSettings interface {
	Get(ctx context.Context, tenantID string) (*tenant_financial_settings.Settings, error)
}

type rentalAdminFeeConfigLookup interface {
	GetByContractID(ctx context.Context, tenantID, contractID string) (*rental_charge_config.RentalChargeConfig, error)
}

// EconomicAllocationService materializes the economic destination of every
// cent received for an itemized charge. It deliberately has no repository of
// its own: allocations stay append-only inside Charge.Payments and therefore
// commit in the same JSONB update as the payment command.
type EconomicAllocationService struct {
	settings       paymentAllocationSettings
	intermediation rentalIntermediationAllocator
	rentalConfigs  rentalAdminFeeConfigLookup
}

type rentalIntermediationAllocator interface {
	FundPayment(
		ctx context.Context,
		tenantID, contractID, paymentID, chargeID, referenceMonth string,
		availableCents int64,
		fundedAt time.Time,
	) (rental_charge_config.IntermediationFundingEntry, error)
}

func NewEconomicAllocationService(settings paymentAllocationSettings) *EconomicAllocationService {
	return &EconomicAllocationService{settings: settings}
}

func (s *EconomicAllocationService) WithRentalIntermediation(intermediation rentalIntermediationAllocator) *EconomicAllocationService {
	s.intermediation = intermediation
	return s
}

// WithRentalConfigLookup lets explicit 0% (or frozen) contract-level admin fees
// take precedence over tenant defaults when allocating rental_base payments
// without an explicit admin_fee line item.
func (s *EconomicAllocationService) WithRentalConfigLookup(lookup rentalAdminFeeConfigLookup) *EconomicAllocationService {
	s.rentalConfigs = lookup
	return s
}

type itemPaymentShare struct {
	index     int
	cents     int64
	remainder int64
}

// BuildPaymentAllocations applies proportional_v1 across the unpaid charge
// items, using largest remainders to conserve cents. On RENT, the configured
// administration percentage splits only rental_base between owner_payable and
// revenue; direct-liquidation items remain owner payables for the reserved
// owner-balance bucket.
func (s *EconomicAllocationService) BuildPaymentAllocations(
	ctx context.Context,
	c *charge.Charge,
	paymentID string,
	paymentCents int64,
) (charge.AllocationMethod, []charge.Allocation, error) {
	return s.buildPaymentAllocations(ctx, c, paymentID, paymentCents, false)
}

// RebuildPaymentAllocations is the repair variant used when a charge now
// carries its economic composition but an existing payment was recorded
// before it existed (zero allocations). It tolerates historical unclassified
// cash so the repair can derive the destination split for that same payment.
func (s *EconomicAllocationService) RebuildPaymentAllocations(
	ctx context.Context,
	c *charge.Charge,
	paymentID string,
	paymentCents int64,
) (charge.AllocationMethod, []charge.Allocation, error) {
	return s.buildPaymentAllocations(ctx, c, paymentID, paymentCents, true)
}

func (s *EconomicAllocationService) buildPaymentAllocations(
	ctx context.Context,
	c *charge.Charge,
	paymentID string,
	paymentCents int64,
	tolerateUnallocatedHistory bool,
) (charge.AllocationMethod, []charge.Allocation, error) {
	if c == nil {
		return "", nil, errors.New("charge is nil")
	}
	if strings.TrimSpace(paymentID) == "" {
		return "", nil, errors.New("payment id is required")
	}
	if paymentCents <= 0 {
		return "", nil, errors.New("payment amount must be positive")
	}
	if len(c.LineItems) == 0 {
		return "", nil, nil
	}
	// This also backfills stable IDs/defaults on itemized rows created before
	// these fields became mandatory. The updated charge is persisted together
	// with the payment below.
	if err := c.SetLineItems(c.LineItems); err != nil {
		return "", nil, fmt.Errorf("normalize charge items: %w", err)
	}

	knownItems := make(map[string]struct{}, len(c.LineItems))
	for _, item := range c.LineItems {
		knownItems[item.ID] = struct{}{}
	}
	usedByItem := make(map[string]int64, len(c.LineItems))
	adminRevenueByItem := make(map[string]int64, len(c.LineItems))
	lateSurplusUsed := int64(0)
	for paymentIndex, payment := range c.Payments {
		if !tolerateUnallocatedHistory && payment.AmountCents > 0 && len(payment.Allocations) == 0 {
			// Do not mix historical unclassified cash with a new allocation
			// policy: a backfill needs an explicit operator decision.
			return "", nil, nil
		}
		if len(payment.Allocations) > 0 && !charge.IsValidAllocationMethod(payment.AllocationMethod) {
			return "", nil, fmt.Errorf("payments[%d] has invalid allocation_method %q", paymentIndex, payment.AllocationMethod)
		}
		if err := charge.ValidateAllocations(payment.Allocations, payment.AmountCents); err != nil {
			return "", nil, fmt.Errorf("payments[%d] has invalid allocations: %w", paymentIndex, err)
		}
		for _, allocation := range payment.Allocations {
			if allocation.PaymentID != payment.ID {
				return "", nil, fmt.Errorf("allocation %s does not belong to payment %s", allocation.ID, payment.ID)
			}
			if _, ok := knownItems[allocation.ChargeItemID]; !ok {
				return "", nil, fmt.Errorf("allocation %s references unknown charge item %s", allocation.ID, allocation.ChargeItemID)
			}
			if allocation.Purpose == charge.AllocationPurposeLateFeeInterest {
				lateSurplusUsed += allocation.AmountCents
				continue
			}
			usedByItem[allocation.ChargeItemID] += allocation.AmountCents
			if allocation.AllocationType == charge.AllocationTypeRevenue &&
				(allocation.Purpose == "" || allocation.Purpose == charge.AllocationPurposeAdminFee) {
				adminRevenueByItem[allocation.ChargeItemID] += allocation.AmountCents
			}
		}
	}

	// Build discount-adjusted items before measuring itemRemainingTotal so
	// overdue late fees / interest are never masked by an unapplied discount.
	effectiveItems := c.LineItems
	if c.Discount.Cents() > 0 {
		if c.DiscountScope == charge.DiscountScopeRentOnly && hasRentalBaseItem(c) {
			effectiveItems = applyRentOnlyDiscount(c, usedByItem)
		} else {
			effectiveItems = applyProportionalDiscount(c.LineItems, usedByItem, c.Discount.Cents())
		}
	}

	// If overdue late fees / interest push paymentCents past the itemized base
	// balance, allocate the base remainder proportionally and emit an explicit
	// adjustment slice for the late-fee/interest surplus (capped at unpaid fees).
	lateSurplus := int64(0)
	basePaymentCents := paymentCents
	itemRemainingTotal := int64(0)
	for _, item := range effectiveItems {
		rem := item.AmountCents - usedByItem[item.ID]
		if rem > 0 {
			itemRemainingTotal += rem
		}
	}
	if paymentCents > itemRemainingTotal && itemRemainingTotal >= 0 {
		surplus := paymentCents - itemRemainingTotal
		maxFees := c.LateFee.Cents() + c.Interest.Cents() - lateSurplusUsed
		if maxFees < 0 {
			maxFees = 0
		}
		if maxFees > 0 && surplus <= maxFees {
			lateSurplus = surplus
			basePaymentCents = itemRemainingTotal
		}
	}

	var shares []itemPaymentShare
	var err error
	if basePaymentCents > 0 {
		shares, err = proportionalItemShares(effectiveItems, usedByItem, basePaymentCents)
		if err != nil {
			return "", nil, err
		}
	} else if lateSurplus == 0 {
		return "", nil, errors.New("itemized charge has no allocatable balance")
	}

	adminFeePct := float64(0)
	explicitAdminRevenue := hasExplicitAdminRevenueItem(c)
	if c.Type == charge.TypeRent && !explicitAdminRevenue && hasRentalBaseItem(c) {
		resolvedFromContract := false
		if s.rentalConfigs != nil && strings.TrimSpace(c.ContractID) != "" {
			cfg, cfgErr := s.rentalConfigs.GetByContractID(ctx, c.TenantID, c.ContractID)
			if cfgErr != nil {
				return "", nil, fmt.Errorf("load rental charge config: %w", cfgErr)
			}
			if cfg != nil && (cfg.AdminFeeConfigured || cfg.AdminFeePercent > 0) {
				if cfg.AdminFeePercent < 0 || cfg.AdminFeePercent > 100 {
					return "", nil, errors.New("contract admin fee percentage is invalid")
				}
				adminFeePct = cfg.AdminFeePercent
				resolvedFromContract = true
			}
		}
		if !resolvedFromContract {
			if s.settings == nil {
				return "", nil, errors.New("financial settings are required to allocate rent")
			}
			settings, settingsErr := s.settings.Get(ctx, c.TenantID)
			if settingsErr != nil {
				return "", nil, fmt.Errorf("load tenant financial settings: %w", settingsErr)
			}
			if settings == nil || settings.AdminFeePct < 0 || settings.AdminFeePct > 100 {
				return "", nil, errors.New("tenant admin fee percentage is invalid")
			}
			adminFeePct = settings.AdminFeePct
		}
	}

	allocations := make([]charge.Allocation, 0, len(c.LineItems)+1)
	for _, share := range shares {
		if share.cents == 0 {
			continue
		}
		item := c.LineItems[share.index]
		ruleVersionID := allocationRuleVersionID(item.RuleVersionID, adminFeePct, explicitAdminRevenue)
		if c.Type == charge.TypeRent && isRentBaseItem(c, item) {
			cumulativeItemCents := usedByItem[item.ID] + share.cents
			targetAdminRevenueCents := percentageCents(cumulativeItemCents, adminFeePct)
			adminRevenueCents := targetAdminRevenueCents - adminRevenueByItem[item.ID]
			if adminRevenueCents < 0 || adminRevenueCents > share.cents {
				return "", nil, fmt.Errorf("administration allocation does not close for item %s", item.ID)
			}
			availableAfterAdminCents := share.cents - adminRevenueCents
			funding := rental_charge_config.IntermediationFundingEntry{}
			if s.intermediation != nil && availableAfterAdminCents > 0 {
				funding, err = s.intermediation.FundPayment(
					ctx, c.TenantID, c.ContractID, paymentID, c.ID, c.ReferenceMonth,
					availableAfterAdminCents, time.Now().UTC(),
				)
				if err != nil {
					return "", nil, fmt.Errorf("fund rental intermediation: %w", err)
				}
			}
			if funding.AppliedCents < 0 || funding.AppliedCents > availableAfterAdminCents {
				return "", nil, fmt.Errorf("intermediation allocation does not close for item %s", item.ID)
			}
			ownerCents := availableAfterAdminCents - funding.AppliedCents
			if ownerCents > 0 {
				allocation, allocationErr := charge.NewAllocationWithPurpose(
					paymentID, item.ID, item.EconomicOwnerID, charge.AllocationTypeOwnerPayable,
					ownerCents, ruleVersionID, charge.AllocationPurposeOwnerRent, "",
				)
				if allocationErr != nil {
					return "", nil, allocationErr
				}
				allocations = append(allocations, *allocation)
			}
			if adminRevenueCents > 0 {
				allocation, allocationErr := charge.NewAllocationWithPurpose(
					paymentID, item.ID, c.TenantID, charge.AllocationTypeRevenue,
					adminRevenueCents, ruleVersionID, charge.AllocationPurposeAdminFee, "",
				)
				if allocationErr != nil {
					return "", nil, allocationErr
				}
				allocations = append(allocations, *allocation)
			}
			for _, brokerFunding := range funding.BrokerFunding {
				allocation, allocationErr := charge.NewAllocationWithPurpose(
					paymentID, item.ID, c.TenantID, charge.AllocationTypeRevenue,
					brokerFunding.AmountCents, ruleVersionID,
					charge.AllocationPurposeRentalIntermediationBroker, brokerFunding.CommissionID,
				)
				if allocationErr != nil {
					return "", nil, allocationErr
				}
				allocations = append(allocations, *allocation)
			}
			if funding.AgencyRetainedCents > 0 {
				allocation, allocationErr := charge.NewAllocationWithPurpose(
					paymentID, item.ID, c.TenantID, charge.AllocationTypeRevenue,
					funding.AgencyRetainedCents, ruleVersionID,
					charge.AllocationPurposeRentalIntermediationAgency, "",
				)
				if allocationErr != nil {
					return "", nil, allocationErr
				}
				allocations = append(allocations, *allocation)
			}
			continue
		}

		allocationType := allocationTypeForItem(c, item)
		purpose := charge.AllocationPurpose("")
		if allocationType == charge.AllocationTypeRevenue {
			switch strings.ToLower(strings.TrimSpace(item.SourceID)) {
			case "admin_fee":
				purpose = charge.AllocationPurposeAdminFee
			case "guarantee_commission", "comissao_garantia":
				purpose = charge.AllocationPurposeGuaranteeCommission
			}
		}
		allocation, allocationErr := charge.NewAllocationWithPurpose(paymentID, item.ID, item.EconomicOwnerID, allocationType, share.cents, ruleVersionID, purpose, "")
		if allocationErr != nil {
			return "", nil, allocationErr
		}
		allocations = append(allocations, *allocation)
	}
	if lateSurplus > 0 && len(c.LineItems) > 0 {
		anchor := lateFeeAnchorItem(c)
		adjOwner := c.TenantID
		adjType := charge.AllocationTypeRevenue
		isTenantAdminItem := anchor.AllocationType == charge.AllocationTypeRevenue &&
			strings.TrimSpace(anchor.EconomicOwnerID) == strings.TrimSpace(c.TenantID)
		if c.Type == charge.TypeRent && strings.TrimSpace(c.OwnerID) != "" && !isTenantAdminItem {
			adjOwner = c.OwnerID
			adjType = charge.AllocationTypeOwnerPayable
		}
		adjRule := allocationRuleVersionID(anchor.RuleVersionID, adminFeePct, explicitAdminRevenue)
		adjAlloc, adjErr := charge.NewAllocationWithPurpose(paymentID, anchor.ID, adjOwner, adjType, lateSurplus, adjRule, charge.AllocationPurposeLateFeeInterest, "")
		if adjErr != nil {
			return "", nil, adjErr
		}
		allocations = append(allocations, *adjAlloc)
	}
	if err := charge.ValidateAllocations(allocations, paymentCents); err != nil {
		return "", nil, err
	}
	return charge.AllocationMethodProportionalV1, allocations, nil
}

func proportionalItemShares(items []charge.LineItem, usedByItem map[string]int64, paymentCents int64) ([]itemPaymentShare, error) {
	remainingTotal := int64(0)
	shares := make([]itemPaymentShare, len(items))
	for i, item := range items {
		used := usedByItem[item.ID]
		if used < 0 || used > item.AmountCents {
			return nil, fmt.Errorf("charge item %s has allocations above its amount", item.ID)
		}
		remainingTotal += item.AmountCents - used
		shares[i].index = i
	}
	if paymentCents > remainingTotal {
		return nil, fmt.Errorf("payment has %d cents but only %d itemized cents remain; an explicit adjustment rule is required", paymentCents, remainingTotal)
	}
	if remainingTotal <= 0 {
		return nil, errors.New("itemized charge has no allocatable balance")
	}

	allocated := int64(0)
	for i, item := range items {
		outstanding := item.AmountCents - usedByItem[item.ID]
		if paymentCents != 0 && outstanding > math.MaxInt64/paymentCents {
			return nil, errors.New("payment allocation exceeds supported integer range")
		}
		numerator := paymentCents * outstanding
		shares[i].cents = numerator / remainingTotal
		shares[i].remainder = numerator % remainingTotal
		allocated += shares[i].cents
	}

	order := make([]int, len(shares))
	for i := range order {
		order[i] = i
	}
	sort.SliceStable(order, func(i, j int) bool {
		return shares[order[i]].remainder > shares[order[j]].remainder
	})
	for residual := paymentCents - allocated; residual > 0; residual-- {
		shares[order[int(paymentCents-allocated-residual)%len(order)]].cents++
	}
	return shares, nil
}

func percentageCents(baseCents int64, percentage float64) int64 {
	return int64(math.Round(float64(baseCents) * percentage / 100))
}

func allocationTypeForItem(c *charge.Charge, item charge.LineItem) charge.AllocationType {
	if item.AllocationType != "" {
		return item.AllocationType
	}
	if strings.EqualFold(strings.TrimSpace(item.SourceType), "rental_bundled_item") {
		key := strings.ToLower(strings.TrimSpace(item.SourceID))
		switch key {
		case "guarantee_commission", "comissao_garantia":
			return charge.AllocationTypeRevenue
		case "caucao":
			if item.SettlementMode == charge.SettlementModeDirectLiquidation {
				return charge.AllocationTypeDepositPayable
			}
		case "seguro_fianca", "garantia_digital":
			if item.SettlementMode == charge.SettlementModeDirectLiquidation {
				return charge.AllocationTypeInsurerPayable
			}
		}
	}
	switch item.EconomicOwnerID {
	case c.TenantID:
		return charge.AllocationTypeRevenue
	case c.OwnerID:
		return charge.AllocationTypeOwnerPayable
	default:
		return charge.AllocationTypePartnerPayable
	}
}

func isRentBaseDescription(description string) bool {
	d := strings.ToLower(strings.TrimSpace(description))
	return d == "aluguel" || d == "aluguel base" || strings.HasPrefix(d, "aluguel ")
}

func isRentBaseItem(c *charge.Charge, item charge.LineItem) bool {
	if item.SourceType == "rental_base" {
		return true
	}
	if c != nil && c.Type == charge.TypeRent &&
		(strings.TrimSpace(item.SourceType) == "" || strings.EqualFold(strings.TrimSpace(item.SourceType), "manual")) &&
		isRentBaseDescription(item.Description) {
		return true
	}
	return false
}

func hasRentalBaseItem(c *charge.Charge) bool {
	for _, item := range c.LineItems {
		if isRentBaseItem(c, item) {
			return true
		}
	}
	return false
}

func lateFeeAnchorItem(c *charge.Charge) charge.LineItem {
	// 1. Prefer rent-base item on rental charges so late fees never pollute ManagedBills or admin_fee.
	if c.Type == charge.TypeRent {
		for _, item := range c.LineItems {
			if isRentBaseItem(c, item) {
				return item
			}
		}
	}
	// 2. Prefer a non-direct-liquidation, non-tenant-admin item.
	for _, item := range c.LineItems {
		isDirect := item.SettlementMode == charge.SettlementModeDirectLiquidation || item.SettlementMode == charge.SettlementModeOffset
		isAdmin := item.AllocationType == charge.AllocationTypeRevenue && strings.TrimSpace(item.EconomicOwnerID) == strings.TrimSpace(c.TenantID)
		if !isDirect && !isAdmin {
			return item
		}
	}
	// 3. Prefer any non-direct-liquidation item (even admin revenue).
	for _, item := range c.LineItems {
		isDirect := item.SettlementMode == charge.SettlementModeDirectLiquidation || item.SettlementMode == charge.SettlementModeOffset
		if !isDirect {
			return item
		}
	}
	return c.LineItems[0]
}

// applyProportionalDiscount reduces items proportionally by their remaining
// allocatable balance (Hamilton largest remainder), preserving cents.
func applyProportionalDiscount(items []charge.LineItem, usedByItem map[string]int64, discountCents int64) []charge.LineItem {
	out := make([]charge.LineItem, len(items))
	copy(out, items)
	if discountCents <= 0 {
		return out
	}
	totalAvail := int64(0)
	avail := make([]int64, len(out))
	for i, item := range out {
		rem := item.AmountCents - usedByItem[item.ID]
		if rem > 0 {
			avail[i] = rem
			totalAvail += rem
		}
	}
	if totalAvail <= 0 {
		return out
	}
	cutTotal := discountCents
	if cutTotal > totalAvail {
		cutTotal = totalAvail
	}
	type remEntry struct {
		idx int
		rem int64
	}
	allocated := int64(0)
	order := make([]remEntry, 0, len(out))
	for i := range out {
		if avail[i] <= 0 {
			continue
		}
		num := new(big.Int).Mul(big.NewInt(cutTotal), big.NewInt(avail[i]))
		denom := big.NewInt(totalAvail)
		quot, rem := new(big.Int).QuoRem(num, denom, new(big.Int))
		cut := quot.Int64()
		out[i].AmountCents -= cut
		allocated += cut
		order = append(order, remEntry{idx: i, rem: rem.Int64()})
	}
	sort.SliceStable(order, func(i, j int) bool {
		return order[i].rem > order[j].rem
	})
	leftover := cutTotal - allocated
	for k := int64(0); k < leftover && len(order) > 0; k++ {
		idx := order[int(k)%len(order)].idx
		if out[idx].AmountCents-usedByItem[out[idx].ID] > 0 {
			out[idx].AmountCents--
		}
	}
	return out
}

func spillDiscountProportionally(items []charge.LineItem, usedByItem map[string]int64, discountCents int64, predicate func(charge.LineItem) bool) int64 {
	if discountCents <= 0 {
		return 0
	}
	subset := make([]charge.LineItem, 0, len(items))
	indices := make([]int, 0, len(items))
	totalAvail := int64(0)
	for i, item := range items {
		if !predicate(item) {
			continue
		}
		rem := item.AmountCents - usedByItem[item.ID]
		if rem > 0 {
			subset = append(subset, item)
			indices = append(indices, i)
			totalAvail += rem
		}
	}
	if totalAvail <= 0 {
		return discountCents
	}
	applied := discountCents
	if applied > totalAvail {
		applied = totalAvail
	}
	adjusted := applyProportionalDiscount(subset, usedByItem, applied)
	for k, origIdx := range indices {
		items[origIdx] = adjusted[k]
	}
	return discountCents - applied
}

// applyRentOnlyDiscount deducts the charge discount from rent-base items first
// so direct-liquidation items (condomínio, IPTU, seguro) remain intact for
// ManagedBills. Any excess spills proportionally across non-direct items first,
// and only then proportionally across remaining items.
func applyRentOnlyDiscount(c *charge.Charge, usedByItem map[string]int64) []charge.LineItem {
	effectiveItems := make([]charge.LineItem, len(c.LineItems))
	copy(effectiveItems, c.LineItems)

	remainingDiscount := c.Discount.Cents()
	for i := range effectiveItems {
		if remainingDiscount <= 0 {
			break
		}
		if !isRentBaseItem(c, effectiveItems[i]) {
			continue
		}
		available := effectiveItems[i].AmountCents - usedByItem[effectiveItems[i].ID]
		if available < 0 {
			available = 0
		}
		cut := remainingDiscount
		if cut > available {
			cut = available
		}
		effectiveItems[i].AmountCents -= cut
		remainingDiscount -= cut
	}
	if remainingDiscount > 0 {
		remainingDiscount = spillDiscountProportionally(effectiveItems, usedByItem, remainingDiscount, func(item charge.LineItem) bool {
			return item.SettlementMode != charge.SettlementModeDirectLiquidation && item.SettlementMode != charge.SettlementModeOffset
		})
	}
	if remainingDiscount > 0 {
		_ = spillDiscountProportionally(effectiveItems, usedByItem, remainingDiscount, func(item charge.LineItem) bool {
			return true
		})
	}
	return effectiveItems
}

func hasExplicitAdminRevenueItem(c *charge.Charge) bool {
	for _, item := range c.LineItems {
		if item.SourceID == "admin_fee" && item.EconomicOwnerID == c.TenantID {
			return true
		}
	}
	return false
}

func allocationRuleVersionID(itemRuleVersionID string, adminFeePct float64, explicitAdminRevenue bool) string {
	key := strings.Join([]string{
		"toca/payment-allocation-rule/v2-rental-intermediation-carry-forward",
		strings.TrimSpace(itemRuleVersionID),
		string(charge.AllocationMethodProportionalV1),
		strconv.FormatFloat(adminFeePct, 'f', 6, 64),
		strconv.FormatBool(explicitAdminRevenue),
	}, "|")
	return uuid.NewSHA1(uuid.NameSpaceURL, []byte(key)).String()
}
