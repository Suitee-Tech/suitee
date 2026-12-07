package a2ui

import "testing"

func TestCatalogConformanceOfficialEnvelopes(t *testing.T) {
	// 1. Official createSurface -> updateComponents -> updateDataModel sequence validates cleanly.
	demo, err := BuildSyntheticDemo("overview")
	if err != nil {
		t.Fatalf("BuildSyntheticDemo overview failed: %v", err)
	}
	if len(demo) != 3 {
		t.Fatalf("expected 3 envelopes, got %d", len(demo))
	}

	// 2. Official deleteSurface envelope validates cleanly.
	cleanup, err := BuildSyntheticDemo("cleanup")
	if err != nil {
		t.Fatalf("BuildSyntheticDemo cleanup failed: %v", err)
	}
	if len(cleanup) != 1 || cleanup[0].DeleteSurface == nil {
		t.Fatalf("expected deleteSurface envelope, got %+v", cleanup)
	}
}

func TestValidateEnvelopeRejectsUnlistedComponentsAndVersionDrift(t *testing.T) {
	badComponent := Envelope{
		Version:   ProtocolVersion,
		CatalogID: CatalogID,
		SurfaceID: "s1",
		UpdateComponents: &UpdateComponents{
			SurfaceID: "s1",
			Components: []map[string]any{
				{"id": "x", "component": "ScriptTag"},
			},
		},
	}
	if err := ValidateEnvelope(badComponent); err == nil {
		t.Fatal("expected rejection for unlisted component")
	}

	badVersion := Envelope{
		Version:       "0.8",
		CatalogID:     CatalogID,
		SurfaceID:     "s1",
		DeleteSurface: &DeleteSurface{SurfaceID: "s1"},
	}
	if err := ValidateEnvelope(badVersion); err == nil {
		t.Fatal("expected rejection for protocol version drift")
	}

	badCatalog := Envelope{
		Version:   ProtocolVersion,
		CatalogID: "custom.dialect",
		SurfaceID: "s1",
		CreateSurface: &CreateSurface{
			SurfaceID: "s1",
			CatalogID: "custom.dialect",
		},
	}
	if err := ValidateEnvelope(badCatalog); err == nil {
		t.Fatal("expected rejection for non-versioned custom catalog")
	}

	emptyComps := Envelope{
		Version:   ProtocolVersion,
		CatalogID: CatalogID,
		SurfaceID: "s1",
		UpdateComponents: &UpdateComponents{
			SurfaceID:  "s1",
			Components: []map[string]any{},
		},
	}
	if err := ValidateEnvelope(emptyComps); err == nil {
		t.Fatal("expected rejection for empty components list")
	}

	missingSensitiveValue := Envelope{
		Version:   ProtocolVersion,
		CatalogID: CatalogID,
		SurfaceID: "s1",
		UpdateComponents: &UpdateComponents{
			SurfaceID: "s1",
			Components: []map[string]any{
				{"id": "sf1", "component": "SuiteeSensitiveField", "label": "CPF"},
			},
		},
	}
	if err := ValidateEnvelope(missingSensitiveValue); err == nil {
		t.Fatal("expected rejection for SuiteeSensitiveField missing value")
	}
}
