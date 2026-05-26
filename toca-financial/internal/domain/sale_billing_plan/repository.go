package sale_billing_plan

import "context"

type Repository interface {
	Create(ctx context.Context, plan *SaleBillingPlan) error
	GetByID(ctx context.Context, tenantID, id string) (*SaleBillingPlan, error)
	GetByContractID(ctx context.Context, tenantID, contractID string) (*SaleBillingPlan, error)
	Update(ctx context.Context, plan *SaleBillingPlan) error
	Delete(ctx context.Context, tenantID, id string) error
}
