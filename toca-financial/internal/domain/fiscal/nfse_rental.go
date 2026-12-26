package fiscal

import (
	"errors"
	"strings"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

// Códigos de Tributação Nacional (cTribNac) do Grupo 99.03 da NFS-e nacional
// (Notas Técnicas SE/CGNFS-e nº 005/2025 e nº 007/2026; Ato Conjunto
// RFB/CGIBS nº 4/2026 alterado pelo nº 7/2026 — vigência em 01/01/2027).
const (
	CTribNacLease             = "99.03.01"
	CTribNacOnerousAssignment = "99.03.02"
	CTribNacArrendamento      = "99.03.03"
	CTribNacEasement          = "99.03.04"
	CTribNacPermissionOfUse   = "99.03.05"
)

// ErrInvalidCTribNac indica código fora do catálogo suportado para locação (99.03.01–99.03.05).
var ErrInvalidCTribNac = errors.New("c_trib_nac inválido: esperado 99.03.01, 99.03.02, 99.03.03, 99.03.04 ou 99.03.05")

// RentalFiscalCodeInfo descreve um código da tabela nacional NFS-e do Grupo 99.03.
type RentalFiscalCodeInfo struct {
	Code            string `json:"code"`
	Label           string `json:"label"`
	Description     string `json:"description"`
	ISSQNApplicable bool   `json:"issqn_applicable"`
}

// RentalFiscalCodeCatalog lista os códigos 99.03.01–99.03.05 (todos sem ISSQN).
func RentalFiscalCodeCatalog() []RentalFiscalCodeInfo {
	return []RentalFiscalCodeInfo{
		{Code: CTribNacLease, Label: "Locação de bens imóveis", Description: "Aluguel residencial ou comercial de imóvel.", ISSQNApplicable: false},
		{Code: CTribNacOnerousAssignment, Label: "Cessão onerosa de bens imóveis", Description: "Cessão onerosa temporária de uso do imóvel.", ISSQNApplicable: false},
		{Code: CTribNacArrendamento, Label: "Arrendamento de bens imóveis", Description: "Contratos de arrendamento imobiliário.", ISSQNApplicable: false},
		{Code: CTribNacEasement, Label: "Servidão, cessão de uso ou de espaço", Description: "Quando não caracterizar operação tributável pelo ISSQN.", ISSQNApplicable: false},
		{Code: CTribNacPermissionOfUse, Label: "Permissão de uso ou direito de passagem", Description: "Permissão onerosa de uso ou direito de passagem.", ISSQNApplicable: false},
	}
}

// IsGroup99CTribNac indica código do Grupo 99 (não destaca ISSQN).
func IsGroup99CTribNac(code string) bool {
	return strings.HasPrefix(strings.TrimSpace(code), "99.")
}

// IsValidRentalCTribNac aceita vazio ou um dos cinco códigos 99.03.01–99.03.05.
func IsValidRentalCTribNac(code string) bool {
	switch strings.TrimSpace(code) {
	case "",
		CTribNacLease,
		CTribNacOnerousAssignment,
		CTribNacArrendamento,
		CTribNacEasement,
		CTribNacPermissionOfUse:
		return true
	default:
		return false
	}
}

// NfseReimbursementItem discrimina valores fora da base de locação (art. 256, II, LC 214/2025).
type NfseReimbursementItem struct {
	Kind        string  `json:"kind"` // IPTU, CONDOMINIO, UTILITY, MAINTENANCE, OTHER
	Description string  `json:"description"`
	Amount      float64 `json:"amount"`
}

// ChargeFiscalBreakdown resume a separação fiscal de uma cobrança de locação.
// Taxa de administração (admin_fee) nunca é somada na base de locação 99.03.
type ChargeFiscalBreakdown struct {
	TaxableRentCents      int64
	ReimbursementCents    int64
	AdminFeeExcludedCents int64
	Reimbursements        []NfseReimbursementItem
	HasExplicitSeparation bool
}

// ClassifyChargeForNfse separa aluguel tributável (Grupo 99.03) de reembolsos
// (IPTU, condomínio, utilidades, manutenção) e exclui taxa de administração
// (serviço próprio sujeito a ISSQN).
func ClassifyChargeForNfse(ch *charge.Charge) ChargeFiscalBreakdown {
	out := ChargeFiscalBreakdown{}
	if ch == nil {
		return out
	}

	if len(ch.LineItems) == 0 {
		switch ch.Type {
		case charge.TypeIPTU, charge.TypeCondominio, charge.TypeUtility, charge.TypeMaintenance:
			out.ReimbursementCents = ch.Amount.Cents()
			out.Reimbursements = append(out.Reimbursements, NfseReimbursementItem{
				Kind:        string(ch.Type),
				Description: ch.Description,
				Amount:      float64(ch.Amount.Cents()) / 100.0,
			})
			out.HasExplicitSeparation = true
		case charge.TypeRent:
			out.TaxableRentCents = ch.Amount.Cents()
			// Cobrança única de aluguel sem LineItems não permite auditar se
			// IPTU/condomínio vieram embutidos — sinaliza para conferência.
			out.HasExplicitSeparation = false
		default:
			out.TaxableRentCents = ch.Amount.Cents()
			out.HasExplicitSeparation = false
		}
		return out
	}

	allTyped := true
	for _, item := range ch.LineItems {
		src := strings.ToLower(strings.TrimSpace(item.SourceType))
		srcID := strings.ToLower(strings.TrimSpace(item.SourceID))
		if src == "" {
			allTyped = false
		}

		// Taxa de administração / intermediação é serviço (ISSQN), não base 99.03.
		if srcID == "admin_fee" || strings.Contains(strings.ToLower(item.Description), "taxa de administra") {
			out.AdminFeeExcludedCents += item.AmountCents
			continue
		}

		if src == "rental_base" {
			out.TaxableRentCents += item.AmountCents
			continue
		}

		kind := reimbursementKind(item)
		if kind != "" || item.SettlementMode == charge.SettlementModeReimbursement || item.SettlementMode == charge.SettlementModeDirectLiquidation {
			if kind == "" {
				kind = "OTHER"
			}
			out.ReimbursementCents += item.AmountCents
			out.Reimbursements = append(out.Reimbursements, NfseReimbursementItem{
				Kind:        kind,
				Description: item.Description,
				Amount:      float64(item.AmountCents) / 100.0,
			})
			continue
		}

		out.TaxableRentCents += item.AmountCents
	}
	out.HasExplicitSeparation = allTyped
	return out
}

func reimbursementKind(item charge.LineItem) string {
	combined := strings.ToLower(strings.TrimSpace(item.SourceID + " " + item.Description))
	switch {
	case strings.Contains(combined, "iptu"):
		return "IPTU"
	case strings.Contains(combined, "condom"):
		return "CONDOMINIO"
	case strings.Contains(combined, "agua") || strings.Contains(combined, "água") ||
		strings.Contains(combined, "energia") || strings.Contains(combined, "luz") ||
		strings.Contains(combined, "gas") || strings.Contains(combined, "gás") ||
		strings.Contains(combined, "utility") || strings.Contains(combined, "internet"):
		return "UTILITY"
	case strings.Contains(combined, "manutenc") || strings.Contains(combined, "manutenç"):
		return "MAINTENANCE"
	case strings.Contains(combined, "seguro") || strings.Contains(combined, "caução") ||
		strings.Contains(combined, "caucao") || strings.Contains(combined, "garantia"):
		return "OTHER"
	default:
		return ""
	}
}

// ── Relatório de Prontidão NFS-e 2027 ──────────────────────────────────────

const (
	PFAnnualGrossThresholdCents int64 = 240_000_00 // R$ 240.000,00 (corrigido pelo IPCA, LC 214/2025 art. 251)
	PFDistinctPropertiesLimit   int   = 3          // > 3 imóveis distintos cumulativo com o valor anual
)

type ReadinessContractItem struct {
	ContractID           string `json:"contract_id"`
	DisplayID            string `json:"display_id,omitempty"`
	PropertyID           string `json:"property_id,omitempty"`
	PropertyTitle        string `json:"property_title,omitempty"`
	Client               string `json:"client,omitempty"`
	RentalFiscalCode     string `json:"rental_fiscal_code,omitempty"`
	HasMixedISSQNService bool   `json:"has_mixed_issqn_service"`
	Status               string `json:"status"` // ok | missing_code | mixed_service
}

type ReadinessChargeItem struct {
	ChargeID       string  `json:"charge_id"`
	ContractID     string  `json:"contract_id,omitempty"`
	ReferenceMonth string  `json:"reference_month,omitempty"`
	Description    string  `json:"description,omitempty"`
	Amount         float64 `json:"amount"`
	Reason         string  `json:"reason"`
}

type ReadinessPFOwnerItem struct {
	OwnerID            string  `json:"owner_id"`
	OwnerName          string  `json:"owner_name"`
	DocumentMasked     string  `json:"document_masked"`
	AnnualGrossRent    float64 `json:"annual_gross_rent"`
	DistinctProperties int     `json:"distinct_properties"`
	Status             string  `json:"status"` // above_threshold | approaching | below_threshold
}

type ReadinessSummary struct {
	TotalRentalContracts    int `json:"total_rental_contracts"`
	ClassifiedContracts     int `json:"classified_contracts"`
	MissingFiscalCode       int `json:"missing_fiscal_code"`
	MixedServiceContracts   int `json:"mixed_service_contracts"`
	ChargesMissingBreakdown int `json:"charges_missing_breakdown"`
	PFOwnersEvaluated       int `json:"pf_owners_evaluated"`
	PFOwnersAboveThreshold  int `json:"pf_owners_above_threshold"`
	PFOwnersApproaching     int `json:"pf_owners_approaching"`
}

type ReadinessDataSources struct {
	DealsLoaded   bool `json:"deals_loaded"`
	CRMLoaded     bool `json:"crm_loaded"`
	ChargesLoaded bool `json:"charges_loaded"`
}

type NfseReadiness2027 struct {
	Year               int                     `json:"year"`
	EffectiveDate      string                  `json:"effective_date"` // 2027-01-01 (Ato Conjunto RFB/CGIBS nº 7/2026)
	Summary            ReadinessSummary        `json:"summary"`
	CodeCatalog        []RentalFiscalCodeInfo  `json:"code_catalog"`
	RentalContracts    []ReadinessContractItem `json:"rental_contracts"`
	UnseparatedCharges []ReadinessChargeItem   `json:"unseparated_charges"`
	PFOwnersWatch      []ReadinessPFOwnerItem  `json:"pf_owners_watch"`
	DataSources        ReadinessDataSources    `json:"data_sources"`
	Warnings           []string                `json:"warnings,omitempty"`
	Disclaimer         string                  `json:"disclaimer"`
}
