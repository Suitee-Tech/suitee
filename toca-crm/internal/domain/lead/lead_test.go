package lead

import (
	"testing"
)

func TestNewLeadWithOptionalTenant(t *testing.T) {
	t.Run("Should create lead with valid tenant ID (UUID)", func(t *testing.T) {
		tenantID := "123e4567-e89b-12d3-a456-426614174000"
		lead, err := NewLeadWithOptionalTenant("John Doe", "john@example.com", "1234567890", "", LeadSourceWebsite, LeadStatusNew, nil, "", tenantID)
		
		if err != nil {
			t.Errorf("Expected no error, got %v", err)
		}
		if lead == nil {
			t.Fatal("Expected lead to be created")
		}
		if lead.TenantID != tenantID {
			t.Errorf("Expected tenant ID %s, got %s", tenantID, lead.TenantID)
		}
	})

	t.Run("Should create lead with valid tenant ID (Non-UUID)", func(t *testing.T) {
		tenantID := "custom-id-123"
		lead, err := NewLeadWithOptionalTenant("Jane Doe", "jane@example.com", "0987654321", "", LeadSourceWebsite, LeadStatusNew, nil, "", tenantID)
		
		if err != nil {
			t.Errorf("Expected no error, got %v", err)
		}
		if lead == nil {
			t.Fatal("Expected lead to be created")
		}
		if lead.TenantID != tenantID {
			t.Errorf("Expected tenant ID %s, got %s", tenantID, lead.TenantID)
		}
	})

	t.Run("Should create lead with empty tenant ID", func(t *testing.T) {
		lead, err := NewLeadWithOptionalTenant("Bob Smith", "bob@example.com", "1122334455", "", LeadSourceWebsite, LeadStatusNew, nil, "", "")
		
		if err != nil {
			t.Errorf("Expected no error, got %v", err)
		}
		if lead == nil {
			t.Fatal("Expected lead to be created")
		}
		if lead.TenantID != "" {
			t.Errorf("Expected empty tenant ID, got %s", lead.TenantID)
		}
	})
	
	t.Run("Should validate required fields", func(t *testing.T) {
		_, err := NewLeadWithOptionalTenant("", "", "", "", LeadSourceWebsite, LeadStatusNew, nil, "", "")
		if err == nil {
			t.Error("Expected error for missing required fields")
		}
	})
}
