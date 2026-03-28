package service

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	"github.com/oginoino/toca/toca-portal/internal/repository/mongodb"
)

type IntegrationService struct {
	repo        *mongodb.IntegrationRepository
	feedBaseURL string
}

func NewIntegrationService(repo *mongodb.IntegrationRepository, feedBaseURL string) *IntegrationService {
	return &IntegrationService{
		repo:        repo,
		feedBaseURL: feedBaseURL,
	}
}

func (s *IntegrationService) Create(ctx context.Context, tenantID string, portal integration.PortalType, contactName, contactEmail, contactPhone, syncFrequency, publicationType string, propertyFilter integration.FeedPropertyFilter) (*integration.PortalIntegration, error) {
	// Check if integration already exists for this tenant + portal
	existing, err := s.repo.GetByTenantAndPortal(ctx, tenantID, portal)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, fmt.Errorf("integration already exists for portal %s", portal)
	}

	integ, err := integration.NewPortalIntegration(tenantID, portal, contactName, contactEmail, contactPhone, syncFrequency, publicationType, s.feedBaseURL)
	if err != nil {
		return nil, err
	}

	integ.PropertyFilter = propertyFilter

	// Generate webhook URL
	integ.WebhookURL = s.feedBaseURL + "/api/v1/portals/webhook/" + integ.ID

	if err := s.repo.Create(ctx, integ); err != nil {
		return nil, err
	}

	return integ, nil
}

func (s *IntegrationService) GetByID(ctx context.Context, id string) (*integration.PortalIntegration, error) {
	return s.repo.GetByID(ctx, id)
}

func (s *IntegrationService) GetByFeedToken(ctx context.Context, token string) (*integration.PortalIntegration, error) {
	return s.repo.GetByFeedToken(ctx, token)
}

func (s *IntegrationService) ListByTenant(ctx context.Context, tenantID string) ([]*integration.PortalIntegration, error) {
	return s.repo.ListByTenant(ctx, tenantID)
}

func (s *IntegrationService) ListActive(ctx context.Context) ([]*integration.PortalIntegration, error) {
	return s.repo.ListActive(ctx)
}

func (s *IntegrationService) Update(ctx context.Context, integ *integration.PortalIntegration) error {
	return s.repo.Update(ctx, integ)
}

func (s *IntegrationService) Delete(ctx context.Context, id string) error {
	return s.repo.Delete(ctx, id)
}
