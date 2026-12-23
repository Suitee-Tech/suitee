package services

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
)

const pfApproachingGrossCents int64 = 192_000_00 // 80% de R$ 240.000,00
const pfApproachingAltGrossCents int64 = 120_000_00

// GetReadiness2027 produz um diagnóstico factual de preparação para a NFS-e de
// locação em 2027 (Ato Conjunto RFB/CGIBS nº 7/2026, LC 214/2025 e NTs
// SE/CGNFS-e nº 005/2025 e nº 007/2026), usando apenas dados reais do tenant.
// Nunca inventa enquadramento tributário nem substitui validação do contador.
func (s *FiscalService) GetReadiness2027(ctx context.Context, tenantID string, year int) (*fiscal.NfseReadiness2027, error) {
	if year <= 0 {
		year = time.Now().Year()
	}

	report := &fiscal.NfseReadiness2027{
		Year:               year,
		EffectiveDate:      "2027-01-01",
		CodeCatalog:        fiscal.RentalFiscalCodeCatalog(),
		RentalContracts:    []fiscal.ReadinessContractItem{},
		UnseparatedCharges: []fiscal.ReadinessChargeItem{},
		PFOwnersWatch:      []fiscal.ReadinessPFOwnerItem{},
		Disclaimer:         "Diagnóstico informativo de preparação (Ato Conjunto RFB/CGIBS nº 7/2026 e LC nº 214/2025). O limite de R$ 240 mil é atualizado pelo IPCA e o enquadramento final de cada contrato ou proprietário cabe ao contador.",
	}

	// 1. Contratos de locação ativos/assinados no ano.
	if s.dealClient != nil {
		contracts, err := s.dealClient.ListContractsInternal(ctx, tenantID, "locacao", year, "SIGNED", "ACTIVE")
		if err != nil {
			report.Warnings = append(report.Warnings, fmt.Sprintf("Contratos de locação indisponíveis para conferência: %s", err.Error()))
		} else {
			report.DataSources.DealsLoaded = true
			sort.Slice(contracts, func(i, j int) bool {
				if contracts[i].DisplayID != contracts[j].DisplayID {
					return contracts[i].DisplayID < contracts[j].DisplayID
				}
				return contracts[i].ID < contracts[j].ID
			})
			for _, ctr := range contracts {
				code := strings.TrimSpace(ctr.RentalFiscalCode)
				status := "ok"
				if code == "" {
					status = "missing_code"
					report.Summary.MissingFiscalCode++
				} else if ctr.HasMixedISSQNService {
					status = "mixed_service"
					report.Summary.MixedServiceContracts++
				} else {
					report.Summary.ClassifiedContracts++
				}
				report.RentalContracts = append(report.RentalContracts, fiscal.ReadinessContractItem{
					ContractID:           ctr.ID,
					DisplayID:            ctr.DisplayID,
					PropertyID:           ctr.PropertyID,
					PropertyTitle:        ctr.PropertyTitle,
					Client:               ctr.Client,
					RentalFiscalCode:     code,
					HasMixedISSQNService: ctr.HasMixedISSQNService,
					Status:               status,
				})
			}
			report.Summary.TotalRentalContracts = len(report.RentalContracts)
		}
	} else {
		report.Warnings = append(report.Warnings, "Integração de contratos (toca-deal) não configurada; classificação 99.03 não foi verificada.")
	}

	// 2. Cobranças de locação no ano: discriminação de reembolsos + base PF.
	type ownerAgg struct {
		grossRentCents int64
		properties     map[string]struct{}
	}
	byOwner := map[string]*ownerAgg{}
	leadCache := map[string]*clients.LeadDTO{}
	crmOK := s.crmClient != nil
	if !crmOK {
		report.Warnings = append(report.Warnings, "Integração de CRM não configurada; enquadramento de proprietários PF (CPF) não foi verificado.")
	}

	if s.charges != nil {
		report.DataSources.ChargesLoaded = true
		prefix := fmt.Sprintf("%04d-", year)
		const pageSize = 200
		var offset int64
		for {
			page, total, err := s.charges.List(ctx, tenantID, "", "", "", pageSize, offset)
			if err != nil {
				report.DataSources.ChargesLoaded = false
				report.Warnings = append(report.Warnings, fmt.Sprintf("Cobranças indisponíveis para conferência: %s", err.Error()))
				break
			}
			for _, ch := range page {
				if ch == nil || ch.Status == charge.StatusCancelled {
					continue
				}
				if !strings.HasPrefix(ch.ReferenceMonth, prefix) {
					continue
				}
				if ch.Type != charge.TypeRent {
					continue
				}

				breakdown := fiscal.ClassifyChargeForNfse(ch)
				if !breakdown.HasExplicitSeparation {
					reason := "Cobrança de aluguel sem itens discriminados (LineItems) — confirme se IPTU/condomínio estão separados."
					if len(ch.LineItems) > 0 {
						reason = "Itens da cobrança sem origem tipada (source_type) para separar aluguel de reembolso."
					}
					report.UnseparatedCharges = append(report.UnseparatedCharges, fiscal.ReadinessChargeItem{
						ChargeID:       ch.ID,
						ContractID:     ch.ContractID,
						ReferenceMonth: ch.ReferenceMonth,
						Description:    ch.Description,
						Amount:         float64(ch.Amount.Cents()) / 100.0,
						Reason:         reason,
					})
				}

				if ch.OwnerID != "" && breakdown.TaxableRentCents > 0 {
					agg := byOwner[ch.OwnerID]
					if agg == nil {
						agg = &ownerAgg{properties: map[string]struct{}{}}
						byOwner[ch.OwnerID] = agg
					}
					agg.grossRentCents += breakdown.TaxableRentCents
					if ch.PropertyID != "" {
						agg.properties[ch.PropertyID] = struct{}{}
					}
				}
			}
			offset += int64(len(page))
			if len(page) < pageSize || offset >= total {
				break
			}
		}
		report.Summary.ChargesMissingBreakdown = len(report.UnseparatedCharges)
		// Limita o retorno detalhado a 50 cobranças para não inflar payload; summary preserva o total real.
		if len(report.UnseparatedCharges) > 50 {
			report.UnseparatedCharges = report.UnseparatedCharges[:50]
		}
	} else {
		report.Warnings = append(report.Warnings, "Leitor de cobranças indisponível; discriminação de reembolsos e base PF não foram verificadas.")
	}

	// 3. Avaliação PF (CPF = 11 dígitos): > R$ 240 mil E > 3 imóveis distintos.
	if s.crmClient != nil && len(byOwner) > 0 {
		report.DataSources.CRMLoaded = true
		ownerIDs := make([]string, 0, len(byOwner))
		for id := range byOwner {
			ownerIDs = append(ownerIDs, id)
		}
		sort.Strings(ownerIDs)

		for _, ownerID := range ownerIDs {
			lead, ok := leadCache[ownerID]
			if !ok {
				fetched, err := s.crmClient.GetLead(ctx, tenantID, ownerID)
				if err != nil {
					report.DataSources.CRMLoaded = false
					continue
				}
				lead = fetched
				leadCache[ownerID] = lead
			}
			if lead == nil {
				continue
			}
			digits := onlyDigits(lead.Documentation)
			if len(digits) != 11 {
				// PJ (CNPJ 14 dígitos) ou documento ausente — não entra na régua PF.
				continue
			}

			agg := byOwner[ownerID]
			distinctProps := len(agg.properties)
			status := "below_threshold"
			if agg.grossRentCents > fiscal.PFAnnualGrossThresholdCents && distinctProps > fiscal.PFDistinctPropertiesLimit {
				status = "above_threshold"
				report.Summary.PFOwnersAboveThreshold++
			} else if agg.grossRentCents >= pfApproachingGrossCents || (distinctProps >= fiscal.PFDistinctPropertiesLimit && agg.grossRentCents >= pfApproachingAltGrossCents) {
				status = "approaching"
				report.Summary.PFOwnersApproaching++
			}

			report.Summary.PFOwnersEvaluated++
			report.PFOwnersWatch = append(report.PFOwnersWatch, fiscal.ReadinessPFOwnerItem{
				OwnerID:            ownerID,
				OwnerName:          lead.Name,
				DocumentMasked:     maskCPF(digits),
				AnnualGrossRent:    float64(agg.grossRentCents) / 100.0,
				DistinctProperties: distinctProps,
				Status:             status,
			})
		}

		// Ordena colocando acima/próximo do limite primeiro.
		rank := map[string]int{"above_threshold": 0, "approaching": 1, "below_threshold": 2}
		sort.Slice(report.PFOwnersWatch, func(i, j int) bool {
			if rank[report.PFOwnersWatch[i].Status] != rank[report.PFOwnersWatch[j].Status] {
				return rank[report.PFOwnersWatch[i].Status] < rank[report.PFOwnersWatch[j].Status]
			}
			return report.PFOwnersWatch[i].AnnualGrossRent > report.PFOwnersWatch[j].AnnualGrossRent
		})
	} else if s.crmClient != nil {
		report.DataSources.CRMLoaded = true
	}

	return report, nil
}

func onlyDigits(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func maskCPF(digits string) string {
	if len(digits) != 11 {
		return "***.***.***-**"
	}
	return fmt.Sprintf("***.%s.%s-**", digits[3:6], digits[6:9])
}
