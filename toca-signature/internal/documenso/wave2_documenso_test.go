package documenso_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-signature/internal/clicksign"
	"github.com/oginoino/toca/toca-signature/internal/documenso"
)

func TestToClicksignPayload_AlignedEventNamesAndRejectionReason(t *testing.T) {
	now := time.Now().UTC()
	cases := []struct {
		evt      documenso.WebhookEventType
		wantName string
	}{
		{documenso.WebhookEventDocumentSent, "signature_started"},
		{documenso.WebhookEventV2DocumentSent, "signature_started"},
		{documenso.WebhookEventDocumentOpened, "view"},
		{documenso.WebhookEventV2DocumentOpened, "view"},
		{documenso.WebhookEventDocumentCancelled, "cancel"},
		{documenso.WebhookEventV2DocumentCancelled, "cancel"},
		{documenso.WebhookEventV2DocumentDeclined, "refusal"},
	}
	for _, tc := range cases {
		recJSON, _ := json.Marshal(documenso.RecipientResource{
			ID:              12,
			Name:            "Ana",
			Email:           "ana@example.com",
			RejectionReason: "Dados divergentes",
		})
		cs, err := documenso.ToClicksignPayload(&documenso.WebhookPayload{
			Event:     tc.evt,
			CreatedAt: now,
			WebhookID: "wh_static_sub",
			Payload: documenso.WebhookData{
				EnvelopeID:   "env_1",
				RawRecipient: recJSON,
			},
		})
		if err != nil {
			t.Fatalf("%s error: %v", tc.evt, err)
		}
		if cs.Event.Name != tc.wantName {
			t.Fatalf("%s mapped to %q, want %q", tc.evt, cs.Event.Name, tc.wantName)
		}
		if cs.Event.DeliveryID != "" {
			t.Fatalf("%s copied static WebhookID into DeliveryID: %q", tc.evt, cs.Event.DeliveryID)
		}
		if tc.wantName == "refusal" && (cs.Signer == nil || cs.Signer.RefusedReason != "Dados divergentes") {
			t.Fatalf("expected RefusedReason preserved on refusal, got %+v", cs.Signer)
		}
	}
}

func TestUpdateSigner_UsesV2UpdateManyEnvelope(t *testing.T) {
	srv := newTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v2/envelope/recipient/update-many" || r.Method != http.MethodPost {
			t.Fatalf("unexpected request: %s %s", r.Method, r.URL.Path)
		}
		var req struct {
			EnvelopeID string `json:"envelopeId"`
			Data       []struct {
				ID    int64  `json:"id"`
				Name  string `json:"name"`
				Email string `json:"email"`
			} `json:"data"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Fatalf("decode req: %v", err)
		}
		if req.EnvelopeID != "env-42" || len(req.Data) != 1 || req.Data[0].ID != 77 {
			t.Fatalf("unexpected v2 update-many body: %+v", req)
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": []documenso.RecipientResource{
				{ID: 77, Name: req.Data[0].Name, Email: req.Data[0].Email},
			},
		})
	})

	c := newClient(t, srv.URL)
	got, err := c.UpdateSigner(context.Background(), "tenant-1", "env-42", "77", clicksign.SignerRequest{
		Name:  "Novo Nome",
		Email: "novo@example.com",
	})
	if err != nil {
		t.Fatalf("UpdateSigner: %v", err)
	}
	if got.ID != "77" || got.Attributes.Email != "novo@example.com" {
		t.Fatalf("unexpected updated signer resource: %+v", got)
	}
}

func TestAddRequirement_Places4PlusSignersWithoutOverlap(t *testing.T) {
	type coord struct {
		x, y float64
	}
	seen := map[string]bool{}
	handlers := make([]http.HandlerFunc, 8)
	for i := 0; i < 8; i++ {
		handlers[i] = func(w http.ResponseWriter, r *http.Request) {
			var body struct {
				Data []struct {
					Type      string  `json:"type"`
					PositionX float64 `json:"positionX"`
					PositionY float64 `json:"positionY"`
				} `json:"data"`
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Fatalf("decode field req: %v", err)
			}
			sig := body.Data[0]
			key := fmt.Sprintf("%.1f:%.1f", sig.PositionX, sig.PositionY)
			if seen[key] {
				t.Fatalf("overlapping signature box detected at %s", key)
			}
			seen[key] = true
			_ = coord{sig.PositionX, sig.PositionY}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"data":[{"id":1}]}`))
		}
	}

	srv := newTestServer(t, handlers...)
	c := newClient(t, srv.URL)
	for i := 0; i < 8; i++ {
		_, err := c.AddRequirement(context.Background(), "tenant-1", "env-1", clicksign.RequirementRequest{
			Action:      clicksign.RequirementActionAgree,
			SignerIndex: i,
		}, clicksign.RequirementRelationships{
			Signer: &clicksign.RequirementRel{Data: clicksign.RequirementRelData{ID: fmt.Sprintf("%d", i+1)}},
		})
		if err != nil {
			t.Fatalf("signer %d AddRequirement: %v", i, err)
		}
	}
}
