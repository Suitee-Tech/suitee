package pii

import (
	"strings"
	"testing"
)

func TestMaskString(t *testing.T) {
	SetProductionMode(true)
	defer SetProductionMode(false)

	tests := []struct {
		name string
		kind Kind
		in   string
		want string
	}{
		{"email_normal", KindEmail, "gino@cutia.tech", "g***o@cutia.tech"},
		{"email_short_local", KindEmail, "ab@x.io", "a***@x.io"},
		{"email_unicode_local", KindEmail, "érica@x.io", "é***a@x.io"},
		{"email_invalid", KindEmail, "notanemail", "<redacted>"},
		{"cpf_formatted", KindCPF, "123.456.789-00", "***8900"},
		{"cpf_raw", KindCPF, "12345678900", "***8900"},
		{"phone_formatted", KindPhone, "+55 (11) 99999-1234", "***1234"},
		{"phone_short", KindPhone, "123", "***"},
		{"name_single", KindName, "Maria", "M***"},
		{"name_two", KindName, "Maria Silva", "M*** S***"},
		{"name_unicode", KindName, "Érica Ávila", "É*** Á***"},
		{"address_redacts_fully", KindAddress, "Rua Foo 123", "<address-redacted>"},
		{"rg", KindRG, "12.345.678-9", "***89"},
		{"pix_key_random", KindPIX, "9f2a4b6c-1122-3344-5566-abcdef123456", "••••3456"},
		{"bank_account", KindBankAccount, "12345-6", "••••3456"},
		{"birth_date_br", KindBirthDate, "15/03/1990", "**/**/1990"},
		{"income", KindIncome, "15000.00", "R$ ••••"},
		{"score", KindScore, "780", "***"},
		{"empty_stays_empty", KindEmail, "", ""},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := MaskString(tc.kind, tc.in)
			if got != tc.want {
				t.Errorf("MaskString(%s, %q) = %q, want %q", tc.kind, tc.in, got, tc.want)
			}
		})
	}
}

type fixtureLead struct {
	ID    string `json:"id"`
	Name  string `json:"name"  pii:"name"`
	Email string `json:"email" pii:"email"`
	Phone string `json:"phone" pii:"phone"`
	Note  string `json:"note"`
}

func TestMaskForLog_StructTag(t *testing.T) {
	SetProductionMode(true)
	defer SetProductionMode(false)

	in := fixtureLead{
		ID:    "lead-1",
		Name:  "Maria Silva",
		Email: "maria@cutia.tech",
		Phone: "+55 11 99999-1234",
		Note:  "high priority",
	}
	out := MaskForLog(in).(fixtureLead)
	if out.ID != "lead-1" {
		t.Errorf("ID changed: %q", out.ID)
	}
	if !strings.Contains(out.Name, "***") {
		t.Errorf("Name not masked: %q", out.Name)
	}
	if !strings.Contains(out.Email, "cutia.tech") {
		t.Errorf("Email domain stripped: %q", out.Email)
	}
	if !strings.Contains(out.Phone, "1234") {
		t.Errorf("Phone last digits lost: %q", out.Phone)
	}
	if out.Note != "high priority" {
		t.Errorf("untagged Note changed: %q", out.Note)
	}
}

func TestMaskForLog_NonProductionIsNoOp(t *testing.T) {
	SetProductionMode(false)
	defer SetProductionMode(false)

	in := fixtureLead{Name: "Maria Silva", Email: "maria@cutia.tech"}
	out := MaskForLog(in).(fixtureLead)
	if out.Name != in.Name || out.Email != in.Email {
		t.Errorf("dev-mode masking changed values: %+v", out)
	}
}

func TestMaskText_DetectsBrazilianPIIAndSecrets(t *testing.T) {
	input := "Lead Bruno (CPF 123.456.789-00, RG 12.345.678-9) email bruno@cariri.com.br fone (11) 99876-5432 CEP 01310-100 " +
		"PIX: 9f2a4b6c-1122-3344-5566-abcdef123456 Agência 0001 Conta 12345-6 " +
		"url https://storage.example.com/doc.pdf?X-Amz-Signature=deadbeef&token=secret"

	got := MaskText(input)
	for _, leak := range []string{"123.456.789-00", "12.345.678-9", "bruno@cariri.com.br", "99876-5432", "01310-100", "abcdef123456", "12345-6", "deadbeef"} {
		if strings.Contains(got, leak) {
			t.Fatalf("masked output leaked %q: %s", leak, got)
		}
	}
	if !strings.Contains(got, "b***o@cariri.com.br") {
		t.Fatalf("expected masked email domain preserved, got: %s", got)
	}
	if !strings.Contains(got, "***5432") {
		t.Fatalf("expected masked phone tail preserved, got: %s", got)
	}
	if !strings.Contains(got, "https://storage.example.com/doc.pdf?[credenciais removidas]") {
		t.Fatalf("expected signed URL path preserved without query secrets, got: %s", got)
	}
}

func TestMaskAnyStrict_IgnoresDevModeAndPreservesTechnicalIDs(t *testing.T) {
	SetProductionMode(false)

	payload := map[string]any{
		"lead_id":       "190101fe-e3c2-4d23-accb-a2bf643c074d",
		"open_path":     "/leads/190101fe-e3c2-4d23-accb-a2bf643c074d",
		"template_name": "Locação Residencial",
		"name":          "Bruno Cariri",
		"cpf":           "123.456.789-00",
		"email":         "bruno@cariri.com.br",
		"phone":         "(11) 99876-5432",
		"bank_account":  "12345-6",
		"notes":         "Ligar para bruno@cariri.com.br ou (11) 99876-5432",
	}
	out := MaskAnyStrict(payload).(map[string]any)
	if out["lead_id"] != payload["lead_id"] || out["open_path"] != payload["open_path"] || out["template_name"] != "Locação Residencial" {
		t.Fatalf("technical fields mutated: %#v", out)
	}
	if out["name"] != "B*** C***" || out["cpf"] != "***8900" || out["email"] != "b***o@cariri.com.br" || out["phone"] != "***5432" {
		t.Fatalf("unexpected masked fields: %#v", out)
	}
	if out["notes"] == "" || strings.Contains(out["notes"].(string), "bruno@cariri.com.br") || strings.Contains(out["notes"].(string), "99876-5432") {
		t.Fatalf("notes still contain raw PII: %v", out["notes"])
	}
}

func TestMaskText_IdempotentOnAlreadyMaskedValues(t *testing.T) {
	alreadyMasked := "Lead B*** C*** | E-mail b***o@cariri.com.br | CPF ***8900 | Fone ***5432 | PIX ••••3456"
	if got := MaskText(alreadyMasked); got != alreadyMasked {
		t.Fatalf("MaskText was not idempotent:\ngot:  %q\nwant: %q", got, alreadyMasked)
	}
}

func TestMaskAnyStrict_MasksClientKey(t *testing.T) {
	payload := map[string]any{
		"contracts": []any{
			map[string]any{
				"id":     "190101fe-e3c2-4d23-accb-a2bf643c074d",
				"client": "Alice Santos",
				"status": "signed",
			},
		},
	}
	out := MaskAnyStrict(payload).(map[string]any)
	items := out["contracts"].([]any)
	c0 := items[0].(map[string]any)
	if c0["client"] == "Alice Santos" || c0["client"] != "A*** S***" {
		t.Fatalf("expected client name masked, got: %#v", c0["client"])
	}
	if c0["status"] != "signed" || c0["id"] != "190101fe-e3c2-4d23-accb-a2bf643c074d" {
		t.Fatalf("non-PII fields mutated: %#v", c0)
	}
}

func TestMaskText_DetectsLabeledBirthDateIncomeAndAddress(t *testing.T) {
	input := "Cliente data de nascimento: 15/03/1990, renda mensal: R$ 12.500,00, endereço: Rua das Acácias, 120 - Centro. Apartamento à venda por R$ 850.000,00."
	got := MaskText(input)
	for _, leak := range []string{"15/03/1990", "12.500,00", "Rua das Acácias, 120"} {
		if strings.Contains(got, leak) {
			t.Fatalf("expected %q masked in %q", leak, got)
		}
	}
	if !strings.Contains(got, "**/**/1990") {
		t.Fatalf("expected birth year preserved in mask: %q", got)
	}
	if !strings.Contains(got, "R$ ••••") {
		t.Fatalf("expected masked income in output: %q", got)
	}
	if !strings.Contains(got, "<address-redacted>") {
		t.Fatalf("expected redacted address in output: %q", got)
	}
	if !strings.Contains(got, "R$ 850.000,00") {
		t.Fatalf("property listing price must not be masked as personal income: %q", got)
	}
	if MaskText(got) != got {
		t.Fatalf("MaskText must stay idempotent on birth/income/address masks: %q", MaskText(got))
	}
}
