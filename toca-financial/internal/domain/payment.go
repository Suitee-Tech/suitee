package domain

import (
	"time"
)

type PaymentStatus string

const (
	PaymentStatusPending   PaymentStatus = "PENDING"
	PaymentStatusPaid      PaymentStatus = "PAID"
	PaymentStatusCanceled  PaymentStatus = "CANCELLED"
	PaymentStatusFailed    PaymentStatus = "FAILED"
	PaymentStatusRefunded  PaymentStatus = "REFUNDED"
)

type PaymentMethod string

const (
	PaymentMethodPix    PaymentMethod = "PIX"
	PaymentMethodBoleto PaymentMethod = "BOLETO"
	PaymentMethodCredit PaymentMethod = "CREDIT_CARD"
)

type PaymentCustomer struct {
	Name     string `json:"name" bson:"name" binding:"required"`
	Email    string `json:"email" bson:"email" binding:"required,email"`
	TaxID    string `json:"tax_id" bson:"tax_id" binding:"required"`
	Phone    string `json:"phone" bson:"phone"`
}

type Payment struct {
	ID            string        `json:"id"`
	TenantID      string        `json:"tenant_id"`
	TransactionID string        `json:"transaction_id"` // AbacatePay ID
	Amount        int64         `json:"amount"`                 // In cents
	Method        PaymentMethod   `json:"method"`
	Status        PaymentStatus   `json:"status"`
	Description   string          `json:"description"`
	Customer      PaymentCustomer `json:"customer"`
	PaymentURL    string          `json:"payment_url,omitempty"`
	CreatedAt     time.Time       `json:"created_at"`
	UpdatedAt     time.Time       `json:"updated_at"`
}

type CreatePaymentRequest struct {
	Amount      int64           `json:"amount" binding:"required,gt=0"`
	Method      PaymentMethod   `json:"method" binding:"required"`
	Description string          `json:"description" binding:"required"`
	Customer    PaymentCustomer `json:"customer" binding:"required"`
}

type WebhookPayload struct {
	Event string `json:"event"`
	Data  struct {
		ID     string `json:"id"`
		Status string `json:"status"`
		Amount int64  `json:"amount"`
	} `json:"data"`
}
