package services

import ps "github.com/oginoino/toca/toca-financial/internal/domain/platform_subscription"

type PlatformPlan = ps.Plan

const (
	FeatureCRM                 = "crm"
	FeaturePortfolio           = "portfolio"
	FeatureRentals             = "rentals"
	FeatureFinance             = "finance"
	FeatureCalendar            = "calendar"
	FeatureContracts           = "contracts"
	FeatureDocuments           = "documents"
	FeatureSites               = "sites"
	FeaturePartnerships        = "partnerships"
	FeatureExports             = "exports"
	FeatureAuditTrail          = "audit_trail"
	FeatureClientPortal        = "client_portal"
	FeatureElectronicSignature = "electronic_signature"
	FeatureReports             = "reports"
	FeatureIntelligence        = "intelligence"
	FeatureMCP                 = "mcp"
	FeatureWhatsApp            = "whatsapp"
	FeaturePortals             = "portals"
	FeatureSiteSEO             = "site_seo"
	FeatureSiteWhiteLabel      = "site_white_label"
	FeatureCustomDomain        = "custom_domain"
)

var starterFeatures = []string{
	FeatureCRM, FeaturePortfolio, FeatureRentals, FeatureFinance,
	FeatureCalendar, FeatureContracts, FeatureDocuments,
	FeatureSites, FeaturePartnerships, FeatureExports, FeatureAuditTrail,
}

var proFeatures = []string{
	FeatureCRM, FeaturePortfolio, FeatureRentals, FeatureFinance,
	FeatureCalendar, FeatureContracts, FeatureDocuments,
	FeatureSites, FeaturePartnerships, FeatureExports, FeatureAuditTrail,
	FeatureClientPortal, FeatureElectronicSignature, FeatureReports, FeatureIntelligence, FeatureMCP,
	FeatureWhatsApp, FeaturePortals, FeatureSiteSEO, FeatureSiteWhiteLabel,
}

var enterpriseFeatures = []string{
	FeatureCRM, FeaturePortfolio, FeatureRentals, FeatureFinance,
	FeatureCalendar, FeatureContracts, FeatureDocuments,
	FeatureSites, FeaturePartnerships, FeatureExports, FeatureAuditTrail,
	FeatureClientPortal, FeatureElectronicSignature, FeatureReports, FeatureIntelligence, FeatureMCP,
	FeatureWhatsApp, FeaturePortals, FeatureSiteSEO, FeatureSiteWhiteLabel,
	FeatureCustomDomain,
}

// TrialDays is the default free period before the first charge. It is part of
// the offer, so it also identifies the recurring product at the provider.
const TrialDays = 15

// Previous Pro and beta prices remain recognizable for provider events already in
// flight. They are intentionally excluded from PlatformPlans, so new checkouts
// only offer the current catalog.
const (
	legacyProMonthlyAmountCents int64 = 229700
	legacyProAnnualAmountCents  int64 = 2205120
	betaStarterMonthlyCents     int64 = 49700
	betaStarterAnnualCents      int64 = 477120
	betaProMonthlyCents         int64 = 98700
	betaProAnnualCents          int64 = 947520
)

// Canonical pricing, matching the published in-app offer. Annual prices
// represent the complete annual charge (12 months with 20% discount).
func PlatformPlans() []PlatformPlan {
	plans := []PlatformPlan{}
	for _, p := range []PlatformPlan{
		{Tier: "starter", Name: "Starter", AmountCents: 4900, Description: "Para organizar a operação e não perder nenhum lead.",
			Limits:   ps.Limits{Leads: 200, Properties: 500, Users: 5},
			Features: append([]string(nil), starterFeatures...),
			Highlights: []string{
				"Leads, roleta, agenda e parcerias entre corretores",
				"Site básico de imóveis, portfólio e exportações CSV",
				"Contratos, locação, financeiro, fiscal e DIMOB",
				"Gestão de documentos e trilha de auditoria",
			}},
		{Tier: "pro", Name: "Pro", AmountCents: 9700, Description: "Para imobiliárias que crescem e precisam de escala.",
			Limits:   ps.Limits{Leads: 1000, Properties: 3000, Users: 20},
			Features: append([]string(nil), proFeatures...),
			Highlights: []string{
				"Limites ampliados: 1.000 leads, 3.000 imóveis e 20 membros",
				"Site sem marca Suitee, SEO por página e portais externos",
				"WhatsApp integrado, portal do cliente e assinatura",
				"Relatórios DRE, Suitee IA, OCR e automações MCP",
			}},
	} {
		p.TrialDays = TrialDays
		p.Cycle = "MONTHLY"
		plans = append(plans, p)
		p.Cycle = "ANNUALLY"
		p.AmountCents = p.AmountCents * 12 * 80 / 100
		plans = append(plans, p)
	}
	plans = append(plans, PlatformPlan{
		Tier:        "enterprise",
		Name:        "Enterprise",
		Cycle:       "MONTHLY",
		Description: "Para redes e operações sob medida.",
		ContactOnly: true,
		Features:    append([]string(nil), enterpriseFeatures...),
		Highlights: []string{
			"Capacidade sob medida para redes e grandes carteiras",
			"Todos os recursos do plano Pro liberados",
			"Domínio próprio no Site de imóveis sob consulta",
			"Implantação guiada e suporte comercial dedicado",
		},
	})
	return plans
}
func FindPlatformPlan(tier string) (PlatformPlan, bool) {
	return FindPlatformPlanCycle(tier, "MONTHLY")
}
func FindPlatformPlanCycle(tier, cycle string) (PlatformPlan, bool) {
	for _, p := range PlatformPlans() {
		if p.Tier == tier && p.Cycle == cycle {
			return p, true
		}
	}
	return PlatformPlan{}, false
}

// platformPlanForBillingAmount resolves current prices and the previous Pro
// offer for delayed provider events. The legacy price is never returned by the
// public catalog or used to create a new checkout.
func platformPlanForBillingAmount(amountCents int64, cycle string) (PlatformPlan, bool) {
	for _, plan := range PlatformPlans() {
		if !plan.ContactOnly && plan.AmountCents == amountCents && plan.Cycle == cycle {
			return plan, true
		}
	}

	var tier string
	switch cycle {
	case "MONTHLY":
		switch amountCents {
		case legacyProMonthlyAmountCents, betaProMonthlyCents:
			tier = "pro"
		case betaStarterMonthlyCents:
			tier = "starter"
		}
	case "ANNUALLY":
		switch amountCents {
		case legacyProAnnualAmountCents, betaProAnnualCents:
			tier = "pro"
		case betaStarterAnnualCents:
			tier = "starter"
		}
	default:
		return PlatformPlan{}, false
	}
	if tier == "" {
		return PlatformPlan{}, false
	}
	plan, ok := FindPlatformPlanCycle(tier, cycle)
	if !ok {
		return PlatformPlan{}, false
	}
	plan.AmountCents = amountCents
	return plan, true
}
