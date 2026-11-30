package documenso_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/oginoino/toca/toca-signature/internal/documenso"
)

// testdataDir retorna o caminho absoluto de testdata/documenso-webhooks
// a partir do diretório de trabalho do teste (raiz do módulo toca-signature).
func testdataDir(t *testing.T) string {
	t.Helper()
	wd, err := os.Getwd()
	if err != nil {
		t.Fatalf("Getwd: %v", err)
	}
	// wd = .../toca-signature/internal/documenso; sobe 2 níveis para a raiz do módulo
	root := filepath.Join(wd, "..", "..")
	return filepath.Join(root, "testdata", "documenso-webhooks")
}

func loadWebhookFixture(t *testing.T, name string) []byte {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(testdataDir(t), name))
	if err != nil {
		t.Fatalf("loadWebhookFixture(%q): %v", name, err)
	}
	return b
}

// ─── EffectiveRecipient: objeto único vs array ────────────────────────────────

func TestEffectiveRecipient_ObjectShape(t *testing.T) {
	body := loadWebhookFixture(t, "document_signed_object.json")
	p, err := documenso.ParsePayload(body)
	if err != nil {
		t.Fatalf("ParsePayload: %v", err)
	}
	data := p.EffectiveData()
	r := data.EffectiveRecipient()
	if r == nil {
		t.Fatal("EffectiveRecipient() = nil, want non-nil (object shape)")
	}
	if r.ID != 7 {
		t.Errorf("ID = %d, want 7", r.ID)
	}
	if r.Email != "joao@exemplo.com" {
		t.Errorf("Email = %q, want joao@exemplo.com", r.Email)
	}
}

func TestEffectiveRecipient_ArrayShape(t *testing.T) {
	body := loadWebhookFixture(t, "document_signed_array.json")
	p, err := documenso.ParsePayload(body)
	if err != nil {
		t.Fatalf("ParsePayload: %v", err)
	}
	data := p.EffectiveData()
	r := data.EffectiveRecipient()
	if r == nil {
		t.Fatal("EffectiveRecipient() = nil, want non-nil (array shape)")
	}
	if r.ID != 7 {
		t.Errorf("ID = %d, want 7", r.ID)
	}
}

func TestEffectiveRecipient_Empty(t *testing.T) {
	data := documenso.WebhookData{}
	if r := data.EffectiveRecipient(); r != nil {
		t.Errorf("EffectiveRecipient() = %+v, want nil for empty RawRecipient", r)
	}
}

func TestEffectiveRecipient_NullJSON(t *testing.T) {
	data := documenso.WebhookData{}
	if err := json.Unmarshal([]byte(`{"recipient":null}`), &data); err != nil {
		t.Fatalf("Unmarshal: %v", err)
	}
	if r := data.EffectiveRecipient(); r != nil {
		t.Errorf("EffectiveRecipient() = %+v, want nil for JSON null", r)
	}
}

func TestEffectiveRecipient_EmptyArray(t *testing.T) {
	data := documenso.WebhookData{}
	if err := json.Unmarshal([]byte(`{"recipient":[]}`), &data); err != nil {
		t.Fatalf("Unmarshal: %v", err)
	}
	if r := data.EffectiveRecipient(); r != nil {
		t.Errorf("EffectiveRecipient() = %+v, want nil for empty array", r)
	}
}

// ─── EffectiveData: campo "data" (v1) vs campo "payload" (v2) ─────────────────

func TestEffectiveData_V1FieldData(t *testing.T) {
	body := loadWebhookFixture(t, "document_signed_object.json")
	p, err := documenso.ParsePayload(body)
	if err != nil {
		t.Fatalf("ParsePayload: %v", err)
	}
	data := p.EffectiveData()
	if data.ID != 42 {
		t.Errorf("EffectiveData().ID = %d, want 42 (v1 'data' field)", data.ID)
	}
}

func TestEffectiveData_V2FieldPayload(t *testing.T) {
	body := loadWebhookFixture(t, "document_signed_v2.json")
	p, err := documenso.ParsePayload(body)
	if err != nil {
		t.Fatalf("ParsePayload: %v", err)
	}
	data := p.EffectiveData()
	if data.ID != 55 {
		t.Errorf("EffectiveData().ID = %d, want 55 (v2 'payload' field)", data.ID)
	}
	r := data.EffectiveRecipient()
	if r == nil {
		t.Fatal("EffectiveRecipient() = nil, want Carlos Pereira (v2 array)")
	}
	if r.ID != 9 {
		t.Errorf("recipient ID = %d, want 9", r.ID)
	}
}

// ─── ParsePayload: eventos e mapeamento ───────────────────────────────────────

func TestParsePayload_DocumentCompleted(t *testing.T) {
	body := loadWebhookFixture(t, "document_completed.json")
	p, err := documenso.ParsePayload(body)
	if err != nil {
		t.Fatalf("ParsePayload: %v", err)
	}
	if p.Event != documenso.WebhookEventDocumentCompleted {
		t.Errorf("Event = %q, want document.completed", p.Event)
	}
	data := p.EffectiveData()
	if data.SignedDocumentURL == "" {
		t.Error("SignedDocumentURL deve estar preenchido em document.completed")
	}
	if len(data.Recipients) != 2 {
		t.Errorf("len(Recipients) = %d, want 2", len(data.Recipients))
	}
}

func TestParsePayload_V2DocumentCompleted(t *testing.T) {
	body := loadWebhookFixture(t, "document_completed_v2.json")
	p, err := documenso.ParsePayload(body)
	if err != nil {
		t.Fatalf("ParsePayload: %v", err)
	}
	if p.Event != documenso.WebhookEventV2DocumentCompleted {
		t.Errorf("Event = %q, want DOCUMENT_COMPLETED", p.Event)
	}
	data := p.EffectiveData()
	if data.SignedDocumentURL != "https://cdn.documenso.com/signed/55.pdf" {
		t.Errorf("SignedDocumentURL = %q, want cdn URL", data.SignedDocumentURL)
	}
}

// ─── ToClicksignPayload: mapping completo ─────────────────────────────────────

func TestToClicksignPayload_ArrayRecipient_Signed(t *testing.T) {
	body := loadWebhookFixture(t, "document_signed_array.json")
	p, err := documenso.ParsePayload(body)
	if err != nil {
		t.Fatalf("ParsePayload: %v", err)
	}
	cs, err := documenso.ToClicksignPayload(p)
	if err != nil {
		t.Fatalf("ToClicksignPayload: %v", err)
	}
	if cs.Event.Name != "sign" {
		t.Errorf("Event.Name = %q, want sign", cs.Event.Name)
	}
	if cs.Signer == nil {
		t.Fatal("Signer = nil, want João Silva")
	}
	if cs.Signer.Key != "7" {
		t.Errorf("Signer.Key = %q, want 7", cs.Signer.Key)
	}
	if cs.Signer.Email != "joao@exemplo.com" {
		t.Errorf("Signer.Email = %q, want joao@exemplo.com", cs.Signer.Email)
	}
}

func TestToClicksignPayload_V2ArrayRecipient_Signed(t *testing.T) {
	body := loadWebhookFixture(t, "document_signed_v2.json")
	p, err := documenso.ParsePayload(body)
	if err != nil {
		t.Fatalf("ParsePayload: %v", err)
	}
	cs, err := documenso.ToClicksignPayload(p)
	if err != nil {
		t.Fatalf("ToClicksignPayload (v2): %v", err)
	}
	if cs.Event.Name != "sign" {
		t.Errorf("Event.Name = %q, want sign (v2 DOCUMENT_SIGNED)", cs.Event.Name)
	}
	if cs.Envelope == nil || cs.Envelope.ID == "" {
		t.Error("Envelope deve estar preenchido com externalId ou id")
	}
}

func TestToClicksignPayload_Completed_HasSignedURL(t *testing.T) {
	body := loadWebhookFixture(t, "document_completed.json")
	p, err := documenso.ParsePayload(body)
	if err != nil {
		t.Fatalf("ParsePayload: %v", err)
	}
	cs, err := documenso.ToClicksignPayload(p)
	if err != nil {
		t.Fatalf("ToClicksignPayload: %v", err)
	}
	if cs.Event.Name != "auto_close" {
		t.Errorf("Event.Name = %q, want auto_close", cs.Event.Name)
	}
	if cs.Document == nil || cs.Document.SignedFileURL == "" {
		t.Error("Document.SignedFileURL deve estar preenchido em document.completed")
	}
}
