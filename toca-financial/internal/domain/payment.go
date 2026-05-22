package domain

import (
	"time"
)

type PaymentStatus string

const (
	PaymentStatusPending  PaymentStatus = "PENDING"
	PaymentStatusPaid     PaymentStatus = "PAID"
	PaymentStatusCanceled PaymentStatus = "CANCELLED"
	PaymentStatusFailed   PaymentStatus = "FAILED"
	PaymentStatusRefunded PaymentStatus = "REFUNDED"
)

type PaymentMethod string

const (
	PaymentMethodPix    PaymentMethod = "PIX"
	PaymentMethodBoleto PaymentMethod = "BOLETO"
	PaymentMethodCredit PaymentMethod = "CREDIT_CARD"
)

type PaymentCustomer struct {
	Name  string `json:"name" bson:"name" binding:"required"`
	Email string `json:"email" bson:"email" binding:"required,email"`
	TaxID string `json:"tax_id" bson:"tax_id" binding:"required"`
	Phone string `json:"phone" bson:"phone"`
}

// Payment is a one-off charge issued through Abacate Pay.
type Payment struct {
	ID            string          `json:"id"`
	TenantID      string          `json:"tenant_id"`
	TransactionID string          `json:"transaction_id"` // Abacate Pay v2 checkout ID
	Amount        int64           `json:"amount"`         // in cents
	Method        PaymentMethod   `json:"method"`
	Status        PaymentStatus   `json:"status"`
	Description   string          `json:"description"`
	Customer      PaymentCustomer `json:"customer"`
	PaymentURL    string          `json:"payment_url,omitempty"`
	// AbacateProductID is the ephemeral Abacate Pay product backing the checkout.
	AbacateProductID string `json:"abacate_product_id,omitempty"`
	// APIVersion records which Abacate Pay API issued the payment: "2" for v2
	// checkouts. Legacy rows are tagged "1" and treated as terminal.
	APIVersion string    `json:"api_version,omitempty"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

type CreatePaymentRequest struct {
	Amount      int64           `json:"amount" binding:"required,gt=0"`
	Method      PaymentMethod   `json:"method" binding:"required"`
	Description string          `json:"description" binding:"required"`
	Customer    PaymentCustomer `json:"customer" binding:"required"`
}
