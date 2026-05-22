package abacate

// CheckoutMethod is the payment method offered on a hosted checkout. An empty
// value lets Abacate Pay offer every method it supports (PIX + CARD).
type CheckoutMethod string

const (
	MethodPix  CheckoutMethod = "PIX"
	MethodCard CheckoutMethod = "CARD"
)

// ProductInput is the request to register a product. v2 checkouts reference
// products by id, so a product must exist before it can be charged.
type ProductInput struct {
	ExternalID  string
	Name        string
	Description string
	PriceCents  int64
	Currency    string // defaults to "BRL"
}

// Product is the persisted result of CreateProduct.
type Product struct {
	ID         string
	ExternalID string
	Name       string
	PriceCents int64
	Currency   string
}

// CustomerInfo carries the payer data embedded inline on a checkout when no
// pre-registered Abacate customer id is available.
type CustomerInfo struct {
	Name      string
	Email     string
	TaxID     string
	Cellphone string
}

// CheckoutInput is the request to create a hosted payment for a product.
type CheckoutInput struct {
	ProductID     string
	Quantity      int64
	Method        CheckoutMethod // empty => PIX + CARD
	Customer      *CustomerInfo  // optional inline customer
	CustomerID    string         // optional pre-registered customer id
	ExternalID    string
	ReturnURL     string
	CompletionURL string
	Metadata      map[string]any
}

// Checkout is the persisted result of CreateCheckout / GetCheckout.
type Checkout struct {
	ID          string
	ExternalID  string
	URL         string
	Status      string // PENDING | EXPIRED | CANCELLED | PAID | REFUNDED
	AmountCents int64
}

// PayoutInput is the request to withdraw funds from the Abacate Pay balance.
type PayoutInput struct {
	ExternalID  string
	AmountCents int64 // minimum 350
	Description string
}

// Payout is the persisted result of CreatePayout / GetPayout.
type Payout struct {
	ID               string
	ExternalID       string
	Status           string // PENDING | EXPIRED | CANCELLED | COMPLETE | REFUNDED
	AmountCents      int64
	PlatformFeeCents int64
	ReceiptURL       string
}

// Customer is the persisted result of CreateCustomer.
type Customer struct {
	ID    string
	Name  string
	Email string
	TaxID string
}

// SubscriptionInput is the request to create a recurring subscription.
type SubscriptionInput struct {
	ExternalID      string
	CustomerID      string
	Name            string
	Description     string
	AmountCents     int64
	Currency        string // defaults to "BRL"
	Cycle           string // MONTHLY | YEARLY | WEEKLY | DAILY
	DayOfProcessing int    // day of month to charge (clamped to 1-28)
}

// Subscription is the persisted result of CreateSubscription / ListSubscriptions.
type Subscription struct {
	ID          string
	ExternalID  string
	CustomerID  string
	Status      string // PENDING | ACTIVE | CANCELLED | EXPIRED | FAILED
	Name        string
	AmountCents int64
}
