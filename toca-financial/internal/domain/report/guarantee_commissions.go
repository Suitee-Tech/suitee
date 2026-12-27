package report

import "time"

// GuaranteeCommissionRow breaks down accessory rental guarantee commissions
// (Chart of Accounts code 3.1.05), kept strictly separate from admin_fee (3.1.02).
type GuaranteeCommissionRow struct {
	GuaranteeType  string `json:"guarantee_type"`
	ProviderName   string `json:"provider_name"`
	CommissionKind string `json:"commission_kind"` // UPFRONT | RECURRING
	ContractsCount int    `json:"contracts_count"`
	TotalCents     int64  `json:"total_cents"`
}

type GuaranteeCommissionsReport struct {
	TenantID       string                   `json:"tenant_id"`
	AccountCode    string                   `json:"account_code"` // "3.1.05"
	AccountName    string                   `json:"account_name"`
	From           time.Time                `json:"from"`
	To             time.Time                `json:"to"`
	GeneratedAt    time.Time                `json:"generated_at"`
	UpfrontCents   int64                    `json:"upfront_cents"`
	RecurringCents int64                    `json:"recurring_cents"`
	TotalCents     int64                    `json:"total_cents"`
	Rows           []GuaranteeCommissionRow `json:"rows"`
}
