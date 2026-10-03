package services

import ps "github.com/oginoino/toca/toca-financial/internal/domain/platform_subscription"

type PlatformPlan = ps.Plan

// Canonical beta pricing, matching the published in-app offer. Annual prices
// represent the complete annual charge (12 months with 20% discount).
func PlatformPlans() []PlatformPlan {
	plans := []PlatformPlan{}
	for _, p := range []PlatformPlan{
		{Tier: "starter", Name: "Starter", AmountCents: 49700, Description: "CRM imobiliário para equipes pequenas.", Limits: ps.Limits{Leads: 200, Properties: 500, Users: 5}},
		{Tier: "pro", Name: "Pro", AmountCents: 229700, Description: "Para imobiliárias em crescimento.", Limits: ps.Limits{Leads: 1000, Properties: 3000, Users: 20}},
	} {
		p.Cycle = "MONTHLY"
		plans = append(plans, p)
		p.Cycle = "ANNUALLY"
		p.AmountCents = p.AmountCents * 12 * 80 / 100
		plans = append(plans, p)
	}
	plans = append(plans, PlatformPlan{Tier: "enterprise", Name: "Enterprise", Cycle: "MONTHLY", Description: "Plano sob consulta para grandes operações e redes.", ContactOnly: true})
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
