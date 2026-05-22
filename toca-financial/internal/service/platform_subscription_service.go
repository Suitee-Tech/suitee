package service

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/domain/platform_subscription"
)

// SubscriptionGateway is the slice of the Abacate Pay client the platform
// subscription service depends on. *abacate.Client satisfies it.
type SubscriptionGateway interface {
	CreateCustomer(ctx context.Context, in abacate.CustomerInfo) (*abacate.Customer, error)
	CreateSubscription(ctx context.Context, in abacate.SubscriptionInput) (*abacate.Subscription, error)
	ListSubscriptions(ctx context.Context) ([]abacate.Subscription, error)
}

// PlatformSubscriptionService manages the agency's subscription to a Toca
// platform plan. Status is tracked for a soft-warning banner only.
type PlatformSubscriptionService struct {
	repo    platform_subscription.Repository
	gateway SubscriptionGateway
}

func NewPlatformSubscriptionService(repo platform_subscription.Repository, gateway SubscriptionGateway) *PlatformSubscriptionService {
	return &PlatformSubscriptionService{repo: repo, gateway: gateway}
}

// ListPlans returns the Toca platform plan catalog.
func (s *PlatformSubscriptionService) ListPlans() []PlatformPlan {
	return PlatformPlans()
}

// GetStatus returns the tenant's platform subscription, or nil when the tenant
// has never subscribed.
func (s *PlatformSubscriptionService) GetStatus(ctx context.Context, tenantID string) (*platform_subscription.PlatformSubscription, error) {
	return s.repo.GetByTenantID(ctx, tenantID)
}

// Subscribe creates an Abacate Pay customer + subscription for the tenant's
// chosen plan and records the local PlatformSubscription.
func (s *PlatformSubscriptionService) Subscribe(ctx context.Context, tenantID, planTier string, customer abacate.CustomerInfo) (*platform_subscription.PlatformSubscription, error) {
	if s.gateway == nil {
		return nil, errGatewayUnavailable
	}
	plan, ok := FindPlatformPlan(planTier)
	if !ok {
		return nil, fmt.Errorf("unknown plan tier: %s", planTier)
	}

	sub, err := platform_subscription.New(tenantID, plan.Tier, plan.Name, plan.AmountCents, plan.Cycle)
	if err != nil {
		return nil, err
	}

	abacateCustomer, err := s.gateway.CreateCustomer(ctx, customer)
	if err != nil {
		slog.Error("failed to create Abacate customer for platform subscription", "tenant_id", tenantID, "error", err)
		return nil, fmt.Errorf("failed to create billing customer: %w", err)
	}
	sub.AbacateCustomerID = abacateCustomer.ID

	abacateSub, err := s.gateway.CreateSubscription(ctx, abacate.SubscriptionInput{
		ExternalID:      sub.ExternalID,
		CustomerID:      abacateCustomer.ID,
		Name:            plan.Name,
		Description:     "Assinatura da plataforma Toca — " + plan.Name,
		AmountCents:     plan.AmountCents,
		Currency:        "BRL",
		Cycle:           plan.Cycle,
		DayOfProcessing: time.Now().Day(),
	})
	if err != nil {
		slog.Error("failed to create Abacate subscription", "tenant_id", tenantID, "error", err)
		return nil, fmt.Errorf("failed to create subscription: %w", err)
	}
	sub.AbacateSubscriptionID = abacateSub.ID
	sub.ApplyAbacateStatus(abacateSub.Status)

	if err := s.repo.Create(ctx, sub); err != nil {
		return nil, fmt.Errorf("failed to save platform subscription: %w", err)
	}
	return sub, nil
}

// SyncAll refreshes local subscription statuses from Abacate Pay: it lists every
// Abacate subscription and reconciles each local row by Abacate id. Drives the
// soft-warning banner. Used by the manual sync endpoint and triggered by
// subscription.* webhooks. Returns the number of rows whose status changed.
func (s *PlatformSubscriptionService) SyncAll(ctx context.Context) (int, error) {
	if s.gateway == nil {
		return 0, errGatewayUnavailable
	}
	abacateSubs, err := s.gateway.ListSubscriptions(ctx)
	if err != nil {
		return 0, err
	}
	statusByID := make(map[string]string, len(abacateSubs))
	for _, as := range abacateSubs {
		statusByID[as.ID] = as.Status
	}

	locals, err := s.repo.ListAll(ctx)
	if err != nil {
		return 0, err
	}
	updated := 0
	for _, local := range locals {
		abacateStatus, ok := statusByID[local.AbacateSubscriptionID]
		if !ok {
			continue
		}
		if platform_subscription.FromAbacateStatus(abacateStatus) == local.Status {
			continue
		}
		local.ApplyAbacateStatus(abacateStatus)
		if err := s.repo.Update(ctx, local); err != nil {
			slog.Error("failed to update synced platform subscription", "id", local.ID, "error", err)
			continue
		}
		updated++
	}
	return updated, nil
}
