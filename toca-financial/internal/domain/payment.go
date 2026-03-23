package domain

import (
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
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
	ID            bson.ObjectID   `json:"id" bson:"_id,omitempty"`
	TenantID      string          `json:"tenant_id" bson:"tenant_id"`
	TransactionID string          `json:"transaction_id" bson:"transaction_id"` // AbacatePay ID
	Amount        int64           `json:"amount" bson:"amount"`                 // In cents
	Method        PaymentMethod   `json:"method" bson:"method"`
	Status        PaymentStatus   `json:"status" bson:"status"`
	Description   string          `json:"description" bson:"description"`
	Customer      PaymentCustomer `json:"customer" bson:"customer"`
	PaymentURL    string          `json:"payment_url,omitempty" bson:"payment_url,omitempty"`
	CreatedAt     time.Time       `json:"created_at" bson:"created_at"`
	UpdatedAt     time.Time       `json:"updated_at" bson:"updated_at"`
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
