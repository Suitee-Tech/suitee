package guarantee

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestDeriveLegalCategoryAndDefaultPayoutMode(t *testing.T) {
	cases := []struct {
		typ    Type
		legal  LegalCategory
		payout PayoutMode
	}{
		{TypeCaucao, LegalCaucao, PayoutOwnPortfolio},
		{TypeTituloCapitalizacao, LegalCaucao, PayoutOwnPortfolio},
		{TypeFiador, LegalFianca, PayoutOwnPortfolio},
		{TypeGarantiaDigital, LegalFianca, PayoutGuaranteed},
		{TypeCartaFiancaBancaria, LegalFianca, PayoutOwnPortfolio},
		{TypeSeguroFianca, LegalSeguroFianca, PayoutGuaranteed},
		{TypeCessaoFiduciaria, LegalCessaoFiduciaria, PayoutOwnPortfolio},
		{TypeSemGarantia, LegalSemGarantia, PayoutOwnPortfolio},
	}
	for _, tc := range cases {
		require.Equal(t, tc.legal, DeriveLegalCategory(tc.typ), "type=%s", tc.typ)
		require.Equal(t, tc.payout, DefaultPayoutMode(tc.typ), "type=%s", tc.typ)
	}
}

func TestValidateSelectionCashDepositCapUsesBaseRentNotPackage(t *testing.T) {
	baseRent := int64(300000) // R$ 3.000,00
	g := &Guarantee{
		Type:             TypeCaucao,
		Subtype:          SubtypeDinheiro,
		TotalAmountCents: 900000, // 3x R$ 3.000 = R$ 9.000 OK
		BaseRentCents:    baseRent,
		CondominiumCents: 100000, // pacote = R$ 4.000
	}
	require.NoError(t, ValidateSelection(g, baseRent))
	require.Equal(t, 9000.0, g.SecurityDepositAmount())

	g.TotalAmountCents = 900001 // R$ 9.000,01 exceeds 3x pure rent even though < 3x package
	require.ErrorIs(t, ValidateSelection(g, baseRent), ErrCapExceeded)
}

func TestValidateSelectionSubtypeRulesAndBillingChannel(t *testing.T) {
	require.ErrorIs(t, ValidateSelection(&Guarantee{Type: TypeCaucao}, 100000), ErrValidation)
	require.ErrorIs(t, ValidateSelection(&Guarantee{Type: TypeFiador, Subtype: SubtypeDinheiro}, 100000), ErrValidation)

	seg := &Guarantee{
		Type:               TypeSeguroFianca,
		BaseRentCents:      300000,
		CondominiumCents:   60000,
		IPTUMonthlyCents:   20000,
		FireInsuranceCents: 5000,
		Installments:       12,
		InstallmentCents:   35000,
		ChargeMonthly:      true,
	}
	require.NoError(t, ValidateSelection(seg, 300000))
	require.Equal(t, BillingBoleto, seg.BillingChannel)
	seg.ComputePricingSnapshot()
	require.Equal(t, int64(380000), seg.PackageCents)
	require.Equal(t, int64(420000), seg.TenantTotalMonthlyCents) // package + fire + boleto
	require.Equal(t, int64(35000), seg.MoveInCents)

	// External card installment MUST NOT inflate boleto total.
	dig := &Guarantee{
		Type:               TypeGarantiaDigital,
		BaseRentCents:      300000,
		CondominiumCents:   60000,
		IPTUMonthlyCents:   20000,
		FireInsuranceCents: 5000,
		Installments:       20,
		InstallmentCents:   25000,
		BillingChannel:     BillingExternalCard,
	}
	require.NoError(t, ValidateSelection(dig, 300000))
	require.False(t, dig.ChargeMonthly)
	dig.ComputePricingSnapshot()
	require.Equal(t, int64(385000), dig.TenantTotalMonthlyCents)
}

func TestValidateSignatoryConsistencyArt37(t *testing.T) {
	require.ErrorIs(t, ValidateSignatoryConsistency(&Guarantee{Type: TypeFiador}, false, 0), ErrArt37)
	require.NoError(t, ValidateSignatoryConsistency(&Guarantee{Type: TypeFiador}, true, 0))
	require.ErrorIs(t, ValidateSignatoryConsistency(&Guarantee{Type: TypeSeguroFianca}, true, 0), ErrArt37)
	require.ErrorIs(t, ValidateSignatoryConsistency(&Guarantee{Type: TypeSeguroFianca}, false, 3000), ErrArt37)
	require.NoError(t, ValidateSignatoryConsistency(&Guarantee{Type: TypeCaucao, Subtype: SubtypeDinheiro}, false, 6000))
}

func TestPortalViewStrictlyHidesInternalRejectionAndBureauData(t *testing.T) {
	g := &Guarantee{
		ID:                "g-1",
		Type:              TypeSeguroFianca,
		LegalCategory:     LegalSeguroFianca,
		WorkflowStatus:    StatusRecusada,
		BureauCode:        "serasa",
		BureauRef:         "bur-secret-123",
		RejectionInternal: "Score 210 + protesto R$ 8.400",
		ProviderState:     map[string]any{"raw": "secret"},
		Details:           map[string]any{"provider_name": "Porto Seguro"},
	}
	view := g.ToPortalView()
	require.Equal(t, GenericRejectionPortalMessage, view.PublicMessage)
	require.Equal(t, "Porto Seguro", view.ProviderName)
	require.Equal(t, "Não aprovada", view.StatusLabel)
}
