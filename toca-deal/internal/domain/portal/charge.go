package portal

import "time"

// Charge é a cobrança como o cliente do portal a vê.
//
// O cliente recebia só o total e não entendia por que o valor subiu depois do
// vencimento (G32 do plano de inadimplência). Por isso a resposta discrimina os
// encargos: `amount` é o valor original do período e `total_amount` já inclui
// `late_fee` (multa) + `interest` (juros) − `discount` (desconto) — os três vêm
// prontos do domínio `charge.Charge` do toca-financial pela rota interna.
// `days_overdue` é derivado no mapper do portal porque a origem não o
// serializa (lá ele existe apenas como método `DaysOverdue()`).
type Charge struct {
	ID                     string     `json:"id"`
	Description            string     `json:"description"`
	DueDate                time.Time  `json:"due_date"`
	Amount                 float64    `json:"amount"`
	LateFee                float64    `json:"late_fee"`
	Interest               float64    `json:"interest"`
	Discount               float64    `json:"discount"`
	TotalAmount            float64    `json:"total_amount"`
	PaidAmount             *float64   `json:"paid_amount,omitempty"`
	RemainingAmountCents   int64      `json:"remaining_amount_cents,omitempty"`
	PaymentSource          string     `json:"payment_source,omitempty"`
	PaymentProvider        string     `json:"payment_provider,omitempty"`
	PSPReceiptURL          string     `json:"psp_receipt_url,omitempty"`
	DaysOverdue            int        `json:"days_overdue"`
	Status                 string     `json:"status"`
	PaymentURL             string     `json:"payment_url,omitempty"`
	PaymentExpiresAt       *time.Time `json:"payment_expires_at,omitempty"`
	StalePaymentLink       bool       `json:"stale_payment_link,omitempty"`
	PaymentLinkState       string     `json:"payment_link_state,omitempty"`
	EnabledMethods         []string   `json:"enabled_methods,omitempty"`
	AgencyName             string     `json:"agency_name,omitempty"`
	LinkReissueRequestedAt *time.Time `json:"link_reissue_requested_at,omitempty"`
	PaidAt                 *time.Time `json:"paid_at,omitempty"`
	ReferenceMonth         string     `json:"reference_month,omitempty"`
}
