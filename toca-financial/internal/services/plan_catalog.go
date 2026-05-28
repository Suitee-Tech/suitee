package services

// PlatformPlan is one Toca platform subscription tier.
type PlatformPlan struct {
	Tier        string `json:"tier"`
	Name        string `json:"name"`
	AmountCents int64  `json:"amount_cents"`
	Cycle       string `json:"cycle"` // MONTHLY | YEARLY
	Description string `json:"description"`
}

// platformPlans is the Toca platform plan catalog. The amounts here are
// placeholders — confirm the real pricing before launch.
var platformPlans = []PlatformPlan{
	{
		Tier:        "starter",
		Name:        "Toca Starter",
		AmountCents: 9900,
		Cycle:       "MONTHLY",
		Description: "Plano inicial para imobiliárias pequenas.",
	},
	{
		Tier:        "pro",
		Name:        "Toca Pro",
		AmountCents: 29900,
		Cycle:       "MONTHLY",
		Description: "Plano completo para imobiliárias em crescimento.",
	},
	{
		Tier:        "enterprise",
		Name:        "Toca Enterprise",
		AmountCents: 79900,
		Cycle:       "MONTHLY",
		Description: "Plano para redes e operações de grande porte.",
	},
}

// PlatformPlans returns a copy of the available platform plan tiers.
func PlatformPlans() []PlatformPlan {
	out := make([]PlatformPlan, len(platformPlans))
	copy(out, platformPlans)
	return out
}

// FindPlatformPlan looks up a plan by tier.
func FindPlatformPlan(tier string) (PlatformPlan, bool) {
	for _, p := range platformPlans {
		if p.Tier == tier {
			return p, true
		}
	}
	return PlatformPlan{}, false
}
