package services

import (
	"testing"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
)

// TestBuildBundledLineItemsSetsEconomicOwnership garante que a dimensão de
// titularidade econômica (seção 9.4 do compêndio) seja preenchida nos itens
// gerados: aluguel/condomínio/IPTU liquidam para o dono do imóvel, enquanto a
// taxa de administração pertence à imobiliária (TenantID).
func TestBuildBundledLineItemsSetsEconomicOwnership(t *testing.T) {
	cfg := &rental_charge_config.RentalChargeConfig{
		ID:            "cfg-1",
		TenantID:      "imobiliaria-1",
		OwnerID:       "owner-1",
		MonthlyAmount: 500000,
		BundledItems: []rental_charge_config.BundledItem{
			{Key: "condominio", Description: "Condomínio", AmountCents: 70000, Enabled: true},
			{Key: "iptu", Description: "IPTU", AmountCents: 30000, Enabled: true},
			{Key: "admin_fee", Description: "Taxa de administração", AmountCents: 40000, Enabled: true},
			{Key: "seguro_fianca", Description: "Seguro fiança", AmountCents: 10000, Enabled: false},
		},
	}

	monthlyTotal := cfg.TotalMonthlyCents()
	items := buildBundledLineItems(cfg, monthlyTotal, monthlyTotal)
	if len(items) != 4 {
		t.Fatalf("items = %d, want 4 (base + 3 enabled)", len(items))
	}

	byDesc := make(map[string]charge.LineItem, len(items))
	for _, it := range items {
		byDesc[it.Description] = it
	}

	base := byDesc["Aluguel"]
	if base.EconomicOwnerID != "owner-1" || base.SettlementMode != charge.SettlementModeCollection {
		t.Errorf("base = owner %q mode %q, want owner-1/arrecadacao", base.EconomicOwnerID, base.SettlementMode)
	}

	cond := byDesc["Condomínio"]
	if cond.EconomicOwnerID != "owner-1" || cond.SettlementMode != charge.SettlementModeDirectLiquidation {
		t.Errorf("condominio = owner %q mode %q, want owner-1/liquidacao_direta", cond.EconomicOwnerID, cond.SettlementMode)
	}

	iptu := byDesc["IPTU"]
	if iptu.EconomicOwnerID != "owner-1" || iptu.SettlementMode != charge.SettlementModeDirectLiquidation {
		t.Errorf("iptu = owner %q mode %q, want owner-1/liquidacao_direta", iptu.EconomicOwnerID, iptu.SettlementMode)
	}

	admin := byDesc["Taxa de administração"]
	if admin.EconomicOwnerID != "imobiliaria-1" || admin.SettlementMode != charge.SettlementModeCollection {
		t.Errorf("admin_fee = owner %q mode %q, want imobiliaria-1/arrecadacao", admin.EconomicOwnerID, admin.SettlementMode)
	}

	if _, ok := byDesc["Seguro fiança"]; ok {
		t.Errorf("disabled bundled item should not be emitted")
	}
}

// TestValidateLineItemsRejectsUnknownSettlementMode assegura que a validação
// de LineItem rejeita um settlement_mode desconhecido.
func TestValidateLineItemsRejectsUnknownSettlementMode(t *testing.T) {
	err := charge.ValidateLineItems([]charge.LineItem{
		{Description: "Aluguel", AmountCents: 100, SettlementMode: charge.SettlementMode("foo")},
	}, 100)
	if err == nil {
		t.Fatal("expected error for unknown settlement_mode")
	}
}
