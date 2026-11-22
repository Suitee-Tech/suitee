package services

import (
	"context"
	"encoding/base64"
	"testing"

	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	"github.com/oginoino/toca/toca-portal/internal/domain/lead"
)

type contractIntegrationRepo struct {
	integration.Repository
	row *integration.PortalIntegration
}

func (r *contractIntegrationRepo) GetByIDAnyTenant(_ context.Context, id string) (*integration.PortalIntegration, error) {
	if r.row == nil || r.row.ID != id {
		return nil, integration.ErrNotFound
	}
	return r.row, nil
}

type contractLeadRepo struct {
	lead.Repository
	byOrigin *lead.PortalLead
}

func (r *contractLeadRepo) Create(_ context.Context, _ *lead.PortalLead) error { return nil }
func (r *contractLeadRepo) Update(_ context.Context, _ *lead.PortalLead) error { return nil }
func (r *contractLeadRepo) FindDuplicate(_ context.Context, _, _, _, _, _ string) (*lead.PortalLead, error) {
	return nil, nil
}
func (r *contractLeadRepo) FindByOriginLeadID(_ context.Context, _, _, _ string) (*lead.PortalLead, error) {
	return r.byOrigin, nil
}

func TestWebhookLeadPayloadNormalizeOfficialPhone(t *testing.T) {
	payload := WebhookLeadPayload{Phone: "999999999", DDD: "11", OriginListingID: "origin-listing", ClientListingID: "client-listing"}
	payload.normalize()
	if payload.Phone != "11999999999" {
		t.Fatalf("expected DDD + phone, got %q", payload.Phone)
	}
	if payload.PropertyID != "client-listing" || payload.PortalListingID != "origin-listing" {
		t.Fatalf("expected listing identifiers to normalize, got %+v", payload)
	}
}

func TestValidateBasicAuth(t *testing.T) {
	secret := "secret-key"
	header := "Basic " + base64.StdEncoding.EncodeToString([]byte("vivareal:"+secret))
	if !ValidateBasicAuth(header, secret) {
		t.Fatal("valid Grupo OLX Basic authorization should pass")
	}
	if ValidateBasicAuth(header, "wrong") {
		t.Fatal("wrong secret should fail")
	}
	if ValidateBasicAuth("Bearer token", secret) {
		t.Fatal("non-Basic authorization should fail")
	}
}

func TestProcessWebhookWithHeadersUsesBasicAndOriginIdempotency(t *testing.T) {
	existing := &lead.PortalLead{
		ID:            "lead-existing",
		TenantID:      "tenant-1",
		IntegrationID: "integration-1",
		OriginLeadID:  "origin-1",
		Status:        lead.PortalLeadProcessed,
	}
	integ := &integration.PortalIntegration{
		ID:            "integration-1",
		TenantID:      "tenant-1",
		Portal:        integration.PortalVivaReal,
		Status:        integration.IntegrationActive,
		WebhookSecret: "secret-key",
		WebhookAuth:   integration.WebhookAuthBasic,
	}
	service := NewWebhookService(
		&contractLeadRepo{byOrigin: existing},
		&contractIntegrationRepo{row: integ},
		nil,
		"",
		"test-key",
	)

	header := "Basic " + base64.StdEncoding.EncodeToString([]byte("vivareal:"+integ.WebhookSecret))
	body := []byte(`{"originLeadId":"origin-1","clientListingId":"property-1","clientName":"Maria","clientEmail":"maria@example.com","phoneNumber":"999999999","ddd":"11","leadOrigin":"Grupo OLX"}`)
	got, err := service.ProcessWebhookWithHeaders(context.Background(), integ.ID, body, "", header)
	if err != nil {
		t.Fatalf("duplicate Basic webhook should be accepted: %v", err)
	}
	if got.ID != existing.ID || got.Status != lead.PortalLeadDuplicate {
		t.Fatalf("expected duplicate result, got %+v", got)
	}
}
