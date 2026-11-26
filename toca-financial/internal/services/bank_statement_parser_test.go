package services

import (
	"strings"
	"testing"
	"time"
)

// ---------------------------------------------------------------------------
// Fixtures OFX v1
// ---------------------------------------------------------------------------

const ofxFixture = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX>
<SIGNONMSGSRSV1>
<SONRS>
<STATUS>
<CODE>0
<SEVERITY>INFO
</STATUS>
<DTSERVER>20261030120000[-03:BRT]
<LANGUAGE>POR
</SONRS>
</SIGNONMSGSRSV1>
<BANKMSGSRSV1>
<STMTTRNRS>
<TRNUID>1001
<STATUS>
<CODE>0
<SEVERITY>INFO
</STATUS>
<STMTRS>
<CURDEF>BRL
<BANKACCTFROM>
<BANKID>341
<ACCTID>12345-6
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20261001000000[-03:BRT]
<DTEND>20261031000000[-03:BRT]
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261005120000[-03:BRT]
<TRNAMT>1500.00
<FITID>TXN-001
<MEMO>Pagamento Locação Oct/2026
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261010120000[-03:BRT]
<TRNAMT>-350.50
<FITID>TXN-002
<MEMO>Manutenção Encanamento
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261015120000[-03:BRT]
<TRNAMT>2200.00
<FITID>TXN-003
<MEMO>Repasse Owner Silva
</STMTTRN>
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`

// ---------------------------------------------------------------------------
// Testes ParseOFX
// ---------------------------------------------------------------------------

func TestParseOFX_ParsesEntries(t *testing.T) {
	stmt, err := ParseOFX(strings.NewReader(ofxFixture))
	if err != nil {
		t.Fatalf("ParseOFX retornou erro inesperado: %v", err)
	}
	if stmt == nil {
		t.Fatal("stmt não pode ser nil")
	}
	if stmt.Source != "ofx" {
		t.Errorf("Source: got %q, want %q", stmt.Source, "ofx")
	}
	if got := len(stmt.Entries); got != 3 {
		t.Errorf("Entries: got %d, want 3", got)
	}
}

func TestParseOFX_ParsesAccountInfo(t *testing.T) {
	stmt, err := ParseOFX(strings.NewReader(ofxFixture))
	if err != nil {
		t.Fatalf("ParseOFX: %v", err)
	}
	if stmt.AccountNumber != "12345-6" {
		t.Errorf("AccountNumber: got %q, want %q", stmt.AccountNumber, "12345-6")
	}
	if stmt.BankName != "341" {
		t.Errorf("BankName: got %q, want %q", stmt.BankName, "341")
	}
}

func TestParseOFX_ParsesPeriod(t *testing.T) {
	stmt, err := ParseOFX(strings.NewReader(ofxFixture))
	if err != nil {
		t.Fatalf("ParseOFX: %v", err)
	}
	wantStart := time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC)
	wantEnd := time.Date(2026, 10, 31, 0, 0, 0, 0, time.UTC)
	if !stmt.Period[0].Equal(wantStart) {
		t.Errorf("Period[0]: got %v, want %v", stmt.Period[0], wantStart)
	}
	if !stmt.Period[1].Equal(wantEnd) {
		t.Errorf("Period[1]: got %v, want %v", stmt.Period[1], wantEnd)
	}
}

func TestParseOFX_SortedByDate(t *testing.T) {
	stmt, err := ParseOFX(strings.NewReader(ofxFixture))
	if err != nil {
		t.Fatalf("ParseOFX: %v", err)
	}
	for i := 1; i < len(stmt.Entries); i++ {
		if stmt.Entries[i].Date.Before(stmt.Entries[i-1].Date) {
			t.Errorf("Entries não estão em ordem crescente: [%d]=%v antes de [%d]=%v",
				i-1, stmt.Entries[i-1].Date, i, stmt.Entries[i].Date)
		}
	}
}

func TestParseOFX_CreditEntry(t *testing.T) {
	stmt, err := ParseOFX(strings.NewReader(ofxFixture))
	if err != nil {
		t.Fatalf("ParseOFX: %v", err)
	}
	// Primeira entrada (ordenada): TXN-001 de 05/10
	e := stmt.Entries[0]
	if e.TransactionID != "TXN-001" {
		t.Errorf("TransactionID: got %q, want TXN-001", e.TransactionID)
	}
	if e.Amount != 1500.00 {
		t.Errorf("Amount: got %f, want 1500.00", e.Amount)
	}
	if e.TransactionType != "credit" {
		t.Errorf("TransactionType: got %q, want credit", e.TransactionType)
	}
	if e.Description != "Pagamento Locação Oct/2026" {
		t.Errorf("Description: got %q", e.Description)
	}
}

func TestParseOFX_DebitEntry(t *testing.T) {
	stmt, err := ParseOFX(strings.NewReader(ofxFixture))
	if err != nil {
		t.Fatalf("ParseOFX: %v", err)
	}
	e := stmt.Entries[1] // TXN-002
	if e.Amount != -350.50 {
		t.Errorf("Amount: got %f, want -350.50", e.Amount)
	}
	if e.TransactionType != "debit" {
		t.Errorf("TransactionType: got %q, want debit", e.TransactionType)
	}
}

func TestParseOFX_EmptyReader(t *testing.T) {
	stmt, err := ParseOFX(strings.NewReader(""))
	if err != nil {
		t.Fatalf("ParseOFX vazio retornou erro: %v", err)
	}
	if stmt == nil {
		t.Fatal("stmt não pode ser nil")
	}
	if len(stmt.Entries) != 0 {
		t.Errorf("Esperava 0 entradas, got %d", len(stmt.Entries))
	}
}

func TestParseOFX_OFXDateWithTimezone(t *testing.T) {
	// Data com timezone deve ser parseada sem erro.
	ofx := `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><BANKID>001<ACCTID>99</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20261001000000[-03:BRT]
<DTEND>20261031000000[-03:BRT]
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261001120000[-03:BRT]
<TRNAMT>100.00
<FITID>X1
<MEMO>Test
</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`

	stmt, err := ParseOFX(strings.NewReader(ofx))
	if err != nil {
		t.Fatalf("ParseOFX: %v", err)
	}
	if len(stmt.Entries) != 1 {
		t.Fatalf("Esperava 1 entrada, got %d", len(stmt.Entries))
	}
	wantDate := time.Date(2026, 10, 1, 12, 0, 0, 0, time.UTC)
	if !stmt.Entries[0].Date.Equal(wantDate) {
		t.Errorf("Date: got %v, want %v", stmt.Entries[0].Date, wantDate)
	}
}

// ---------------------------------------------------------------------------
// Testes ParseCSV
// ---------------------------------------------------------------------------

const csvFixtureBR = `Data;Valor;Descrição
05/10/2026;1500,00;Pagamento Locação
10/10/2026;-350,50;Manutenção Encanamento
15/10/2026;2200,00;Repasse Owner Silva`

const csvFixtureWithID = `Data;ID;Valor;Descrição
05/10/2026;TXN-001;1500,00;Pagamento
10/10/2026;TXN-002;-350,50;Manutenção`

func TestParseCSV_DefaultConfig_BR(t *testing.T) {
	cfg := DefaultCSVConfig()
	stmt, err := ParseCSV(strings.NewReader(csvFixtureBR), cfg)
	if err != nil {
		t.Fatalf("ParseCSV: %v", err)
	}
	if stmt.Source != "csv" {
		t.Errorf("Source: got %q, want csv", stmt.Source)
	}
	if got := len(stmt.Entries); got != 3 {
		t.Errorf("Entries: got %d, want 3", got)
	}
}

func TestParseCSV_CreditAmount(t *testing.T) {
	cfg := DefaultCSVConfig()
	stmt, err := ParseCSV(strings.NewReader(csvFixtureBR), cfg)
	if err != nil {
		t.Fatalf("ParseCSV: %v", err)
	}
	e := stmt.Entries[0]
	if e.Amount != 1500.00 {
		t.Errorf("Amount: got %f, want 1500.00", e.Amount)
	}
	if e.TransactionType != "credit" {
		t.Errorf("TransactionType: got %q, want credit", e.TransactionType)
	}
}

func TestParseCSV_DebitAmount(t *testing.T) {
	cfg := DefaultCSVConfig()
	stmt, err := ParseCSV(strings.NewReader(csvFixtureBR), cfg)
	if err != nil {
		t.Fatalf("ParseCSV: %v", err)
	}
	e := stmt.Entries[1]
	if e.Amount != -350.50 {
		t.Errorf("Amount: got %f, want -350.50", e.Amount)
	}
	if e.TransactionType != "debit" {
		t.Errorf("TransactionType: got %q, want debit", e.TransactionType)
	}
}

func TestParseCSV_ParsesDate(t *testing.T) {
	cfg := DefaultCSVConfig()
	stmt, err := ParseCSV(strings.NewReader(csvFixtureBR), cfg)
	if err != nil {
		t.Fatalf("ParseCSV: %v", err)
	}
	wantDate := time.Date(2026, 10, 5, 0, 0, 0, 0, time.UTC)
	if !stmt.Entries[0].Date.Equal(wantDate) {
		t.Errorf("Date: got %v, want %v", stmt.Entries[0].Date, wantDate)
	}
}

func TestParseCSV_SortedByDate(t *testing.T) {
	cfg := DefaultCSVConfig()
	stmt, err := ParseCSV(strings.NewReader(csvFixtureBR), cfg)
	if err != nil {
		t.Fatalf("ParseCSV: %v", err)
	}
	for i := 1; i < len(stmt.Entries); i++ {
		if stmt.Entries[i].Date.Before(stmt.Entries[i-1].Date) {
			t.Errorf("Entries não estão em ordem crescente na posição %d", i)
		}
	}
}

func TestParseCSV_WithTransactionIDColumn(t *testing.T) {
	cfg := DefaultCSVConfig()
	cfg.ColDate = 0
	cfg.ColTransactionID = 1
	cfg.ColAmount = 2
	cfg.ColDescription = 3

	stmt, err := ParseCSV(strings.NewReader(csvFixtureWithID), cfg)
	if err != nil {
		t.Fatalf("ParseCSV: %v", err)
	}
	if len(stmt.Entries) != 2 {
		t.Fatalf("Entries: got %d, want 2", len(stmt.Entries))
	}
	if stmt.Entries[0].TransactionID != "TXN-001" {
		t.Errorf("TransactionID: got %q, want TXN-001", stmt.Entries[0].TransactionID)
	}
}

func TestParseCSV_SkipHeader_False(t *testing.T) {
	// Sem header: todas as linhas são dados válidos.
	data := "05/10/2026;100,00;Teste"
	cfg := DefaultCSVConfig()
	cfg.SkipHeader = false

	stmt, err := ParseCSV(strings.NewReader(data), cfg)
	if err != nil {
		t.Fatalf("ParseCSV: %v", err)
	}
	if len(stmt.Entries) != 1 {
		t.Fatalf("Entries: got %d, want 1", len(stmt.Entries))
	}
}

func TestParseCSV_InvalidLineIsSkipped(t *testing.T) {
	// Linha com data inválida deve ser ignorada.
	data := "Data;Valor;Descrição\nINVALID;100,00;Teste\n10/10/2026;200,00;Válido"
	cfg := DefaultCSVConfig()

	stmt, err := ParseCSV(strings.NewReader(data), cfg)
	if err != nil {
		t.Fatalf("ParseCSV: %v", err)
	}
	if len(stmt.Entries) != 1 {
		t.Fatalf("Esperava 1 entrada válida, got %d", len(stmt.Entries))
	}
	if stmt.Entries[0].Description != "Válido" {
		t.Errorf("Esperava linha válida, got %q", stmt.Entries[0].Description)
	}
}

func TestParseCSV_EmptyFile(t *testing.T) {
	cfg := DefaultCSVConfig()
	stmt, err := ParseCSV(strings.NewReader(""), cfg)
	if err != nil {
		t.Fatalf("ParseCSV: %v", err)
	}
	if len(stmt.Entries) != 0 {
		t.Errorf("Esperava 0 entradas, got %d", len(stmt.Entries))
	}
}

func TestParseCSV_HeaderOnly(t *testing.T) {
	cfg := DefaultCSVConfig()
	stmt, err := ParseCSV(strings.NewReader("Data;Valor;Descrição"), cfg)
	if err != nil {
		t.Fatalf("ParseCSV: %v", err)
	}
	if len(stmt.Entries) != 0 {
		t.Errorf("Esperava 0 entradas (só cabeçalho), got %d", len(stmt.Entries))
	}
}

// ---------------------------------------------------------------------------
// Testes sanitizeAmount
// ---------------------------------------------------------------------------

func TestSanitizeAmount_BRFormat(t *testing.T) {
	cases := []struct {
		input string
		want  string
	}{
		{"1.500,75", "1500.75"},
		{"350,50", "350.50"},
		{"-1.000,00", "-1000.00"},
		{"R$ 100,00", "100.00"},
		{"100.00", "100.00"}, // sem vírgula — mantém ponto
	}
	for _, tc := range cases {
		got := sanitizeAmount(tc.input, true)
		if got != tc.want {
			t.Errorf("sanitizeAmount(%q, true) = %q, want %q", tc.input, got, tc.want)
		}
	}
}
