// Package abacate is a thin, toca-facing adapter over the official Abacate Pay
// v2 Go SDK. Domain and service code depends on this package's plain structs
// and never imports the SDK directly, so SDK churn stays contained here.
package abacate

import (
	"context"
	"fmt"
	"time"

	sdk "github.com/AbacatePay/abacatepay-go-sdk/v2"
	"github.com/AbacatePay/abacatepay-go-sdk/v2/checkouts"
	"github.com/AbacatePay/abacatepay-go-sdk/v2/customers"
	"github.com/AbacatePay/abacatepay-go-sdk/v2/payouts"
	"github.com/AbacatePay/abacatepay-go-sdk/v2/products"
	"github.com/AbacatePay/abacatepay-go-sdk/v2/subscriptions"
	gotypes "github.com/AbacatePay/go-types/v2"
)

const defaultTimeout = 15 * time.Second

// Client wraps the Abacate Pay v2 SDK, exposing only the operations
// toca-financial needs.
type Client struct {
	sdk *sdk.Client
}

// New builds a Client from the Abacate Pay API key (PAYMENT_GATEWAY_API_KEY).
func New(apiKey string) (*Client, error) {
	c, err := sdk.New(sdk.ClientConfig{
		APIKey:  apiKey,
		Timeout: defaultTimeout,
	})
	if err != nil {
		return nil, err
	}
	return &Client{sdk: c}, nil
}

// CreateProduct registers a product. Price is in cents and must be positive.
func (c *Client) CreateProduct(ctx context.Context, in ProductInput) (*Product, error) {
	if in.PriceCents <= 0 {
		return nil, fmt.Errorf("%w: product price must be positive", ErrAPI)
	}
	currency := in.Currency
	if currency == "" {
		currency = "BRL"
	}
	var desc *string
	if in.Description != "" {
		desc = &in.Description
	}

	resp, err := c.sdk.Products.Create(ctx, products.CreateProductBody{
		ExternalID:  in.ExternalID,
		Name:        in.Name,
		Description: desc,
		Price:       uint64(in.PriceCents),
		Currency:    currency,
	})
	if err != nil {
		return nil, classifyError(err)
	}
	if err := apiErr(resp.Success, resp.Error); err != nil {
		return nil, err
	}
	if resp.Data == nil {
		return nil, fmt.Errorf("%w: empty product response", ErrAPI)
	}
	p := resp.Data
	return &Product{
		ID:         p.ID,
		ExternalID: p.ExternalID,
		Name:       p.Name,
		PriceCents: int64(p.Price),
		Currency:   p.Currency,
	}, nil
}

// CreateCheckout creates a hosted payment for a product. An empty Method lets
// Abacate Pay offer every supported method (PIX + CARD).
func (c *Client) CreateCheckout(ctx context.Context, in CheckoutInput) (*Checkout, error) {
	qty := in.Quantity
	if qty <= 0 {
		qty = 1
	}

	body := checkouts.CreateCheckoutBody{
		Items: []gotypes.APIItem{{ID: in.ProductID, Quantity: uint64(qty)}},
	}
	if in.Method != "" {
		m := gotypes.PaymentMethod(in.Method)
		body.Methods = &m
	}
	if in.ExternalID != "" {
		body.ExternalID = &in.ExternalID
	}
	if in.ReturnURL != "" {
		body.ReturnURL = &in.ReturnURL
	}
	if in.CompletionURL != "" {
		body.CompletionURL = &in.CompletionURL
	}
	if in.CustomerID != "" {
		body.CustomerID = &in.CustomerID
	} else if in.Customer != nil {
		body.Customer = &gotypes.APIBaseCustomer{
			Name:      in.Customer.Name,
			Email:     in.Customer.Email,
			TaxID:     in.Customer.TaxID,
			Cellphone: in.Customer.Cellphone,
		}
	}
	if len(in.Metadata) > 0 {
		body.Metadata = in.Metadata
	}

	resp, err := c.sdk.Checkouts.Create(ctx, body)
	if err != nil {
		return nil, classifyError(err)
	}
	if err := apiErr(resp.Success, resp.Error); err != nil {
		return nil, err
	}
	if resp.Data == nil {
		return nil, fmt.Errorf("%w: empty checkout response", ErrAPI)
	}
	return toCheckout(resp.Data), nil
}

// GetCheckout fetches the current state of a checkout, used to sync status.
func (c *Client) GetCheckout(ctx context.Context, id string) (*Checkout, error) {
	resp, err := c.sdk.Checkouts.Get(ctx, id)
	if err != nil {
		return nil, classifyError(err)
	}
	if err := apiErr(resp.Success, resp.Error); err != nil {
		return nil, err
	}
	if resp.Data == nil {
		return nil, fmt.Errorf("%w: empty checkout response", ErrAPI)
	}
	return toCheckout(resp.Data), nil
}

func toCheckout(d *gotypes.APICheckout) *Checkout {
	ext := ""
	if d.ExternalID != nil {
		ext = *d.ExternalID
	}
	return &Checkout{
		ID:          d.ID,
		ExternalID:  ext,
		URL:         d.URL,
		Status:      string(d.Status),
		AmountCents: int64(d.Amount),
	}
}

// CreatePayout withdraws funds from the merchant's Abacate Pay balance. The v2
// API has no recipient field — a payout settles to the account's own
// configured destination. AmountCents must be at least 350 (Abacate minimum).
func (c *Client) CreatePayout(ctx context.Context, in PayoutInput) (*Payout, error) {
	if in.AmountCents < 350 {
		return nil, fmt.Errorf("%w: payout amount must be at least 350 cents", ErrAPI)
	}
	var desc *string
	if in.Description != "" {
		desc = &in.Description
	}

	resp, err := c.sdk.Payouts.Create(ctx, payouts.CreatePayoutBody{
		ExternalID:  in.ExternalID,
		Amount:      uint64(in.AmountCents),
		Description: desc,
	})
	if err != nil {
		return nil, classifyError(err)
	}
	if err := apiErr(resp.Success, resp.Error); err != nil {
		return nil, err
	}
	if resp.Data == nil {
		return nil, fmt.Errorf("%w: empty payout response", ErrAPI)
	}
	return toPayout(resp.Data), nil
}

// GetPayout fetches a payout's current state by the external id supplied at
// creation.
func (c *Client) GetPayout(ctx context.Context, externalID string) (*Payout, error) {
	resp, err := c.sdk.Payouts.Get(ctx, externalID)
	if err != nil {
		return nil, classifyError(err)
	}
	if err := apiErr(resp.Success, resp.Error); err != nil {
		return nil, err
	}
	if resp.Data == nil {
		return nil, fmt.Errorf("%w: empty payout response", ErrAPI)
	}
	return toPayout(resp.Data), nil
}

func toPayout(d *gotypes.APIPayout) *Payout {
	receipt := ""
	if d.ReceiptURL != nil {
		receipt = *d.ReceiptURL
	}
	return &Payout{
		ID:               d.ID,
		ExternalID:       d.ExternalID,
		Status:           string(d.Status),
		AmountCents:      int64(d.Amount),
		PlatformFeeCents: int64(d.PlatformFee),
		ReceiptURL:       receipt,
	}
}

// CreateCustomer registers a customer (the tenant/agency, for platform billing).
func (c *Client) CreateCustomer(ctx context.Context, in CustomerInfo) (*Customer, error) {
	body := customers.CreateCustomerBody{Email: in.Email}
	if in.Name != "" {
		body.Name = &in.Name
	}
	if in.TaxID != "" {
		body.TaxID = &in.TaxID
	}
	if in.Cellphone != "" {
		body.Cellphone = &in.Cellphone
	}
	resp, err := c.sdk.Customers.Create(ctx, body)
	if err != nil {
		return nil, classifyError(err)
	}
	if err := apiErr(resp.Success, resp.Error); err != nil {
		return nil, err
	}
	if resp.Data == nil {
		return nil, fmt.Errorf("%w: empty customer response", ErrAPI)
	}
	d := resp.Data
	return &Customer{ID: d.ID, Name: d.Name, Email: d.Email, TaxID: d.TaxID}, nil
}

// CreateSubscription creates a recurring card subscription — used to bill the
// agency for its Toca platform plan.
func (c *Client) CreateSubscription(ctx context.Context, in SubscriptionInput) (*Subscription, error) {
	if in.AmountCents <= 0 {
		return nil, fmt.Errorf("%w: subscription amount must be positive", ErrAPI)
	}
	currency := in.Currency
	if currency == "" {
		currency = "BRL"
	}
	day := in.DayOfProcessing
	if day < 1 || day > 28 {
		day = 1
	}
	var desc *string
	if in.Description != "" {
		desc = &in.Description
	}

	resp, err := c.sdk.Subscriptions.Create(ctx, subscriptions.CreateSubscriptionBody{
		Method: gotypes.PaymentMethodCard,
		Frequency: gotypes.APISubscriptionFrequency{
			Cycle:           gotypes.APISubscriptionFrequencyCycle(in.Cycle),
			DayOfProcessing: uint8(day),
		},
		CustomerID:  in.CustomerID,
		RetryPolicy: gotypes.APISubscriptionRetryPolicy{MaxRetry: 3, RetryEvery: 3},
		Description: desc,
		Amount:      uint64(in.AmountCents),
		Currency:    currency,
		Name:        in.Name,
		ExternalID:  in.ExternalID,
	})
	if err != nil {
		return nil, classifyError(err)
	}
	if err := apiErr(resp.Success, resp.Error); err != nil {
		return nil, err
	}
	if resp.Data == nil {
		return nil, fmt.Errorf("%w: empty subscription response", ErrAPI)
	}
	return toSubscription(resp.Data), nil
}

// ListSubscriptions returns every subscription on the merchant account, paging
// through the cursor-based results. Used to sync local subscription statuses.
func (c *Client) ListSubscriptions(ctx context.Context) ([]Subscription, error) {
	var out []Subscription
	var cursor *string
	limit := 100
	for {
		resp, err := c.sdk.Subscriptions.List(ctx, &limit, cursor)
		if err != nil {
			return nil, classifyError(err)
		}
		if err := apiErr(resp.Success, resp.Error); err != nil {
			return nil, err
		}
		if resp.Data != nil {
			for i := range *resp.Data {
				out = append(out, *toSubscription(&(*resp.Data)[i]))
			}
		}
		if !resp.Pagination.HasNext || resp.Pagination.NextCursor == nil {
			break
		}
		cursor = resp.Pagination.NextCursor
	}
	return out, nil
}

func toSubscription(d *gotypes.APISubscription) *Subscription {
	return &Subscription{
		ID:          d.ID,
		ExternalID:  d.ExternalID,
		CustomerID:  d.CustomerID,
		Status:      string(d.Status),
		Name:        d.Name,
		AmountCents: int64(d.Amount),
	}
}
