package services

import (
	"fmt"

	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	"github.com/oginoino/toca/toca-portal/internal/services/mapper"
)

// FeedAdapter is the provider boundary for pull-based listing feeds. A portal
// may accept the same canonical listing data but a different XML contract;
// keeping the renderer behind this interface prevents Chaves na Mão or
// ImovelWeb from accidentally receiving a Grupo OLX payload.
type FeedAdapter interface {
	Format() string
	Render(properties []mapper.PropertyData, contactName, contactEmail, contactPhone, publicationType string) (string, int, int, error)
}

type vrSyncFeedAdapter struct{}

func (vrSyncFeedAdapter) Format() string { return "vrsync" }

func (vrSyncFeedAdapter) Render(properties []mapper.PropertyData, contactName, contactEmail, contactPhone, publicationType string) (string, int, int, error) {
	return mapper.GenerateVRSyncFeed(properties, contactName, contactEmail, contactPhone, publicationType)
}

type contractRequiredFeedAdapter struct {
	portal integration.PortalType
}

func (a contractRequiredFeedAdapter) Format() string { return "provider_xml" }

func (a contractRequiredFeedAdapter) Render(_ []mapper.PropertyData, _, _, _, _ string) (string, int, int, error) {
	return "", 0, 0, fmt.Errorf("feed contract for portal %s is not configured; homologation is required before activation", integration.PortalDisplayName(a.portal))
}

func feedAdapterFor(integ *integration.PortalIntegration) FeedAdapter {
	if integ == nil {
		return contractRequiredFeedAdapter{}
	}
	if integ.Transport == integration.TransportPushAPI || integ.FeedFormat == "provider_xml" {
		return contractRequiredFeedAdapter{portal: integ.Portal}
	}
	if integ.FeedFormat == "vrsync" || integ.FeedFormat == "" && (integ.Portal == integration.PortalZAP || integ.Portal == integration.PortalOLX || integ.Portal == integration.PortalVivaReal) {
		return vrSyncFeedAdapter{}
	}
	return contractRequiredFeedAdapter{portal: integ.Portal}
}
