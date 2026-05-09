package portal

import "time"

type Charge struct {
	ID             string     `json:"id"`
	Description    string     `json:"description"`
	DueDate        time.Time  `json:"due_date"`
	Amount         float64    `json:"amount"`
	TotalAmount    float64    `json:"total_amount"`
	Status         string     `json:"status"`
	PaymentURL     string     `json:"payment_url,omitempty"`
	PaidAt         *time.Time `json:"paid_at,omitempty"`
	ReferenceMonth string     `json:"reference_month,omitempty"`
}
