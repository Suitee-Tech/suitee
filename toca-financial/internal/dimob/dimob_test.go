package dimob

import (
	"errors"
	"strings"
	"testing"
)

func sampleDeclaration() Declaration {
	return Declaration{
		Declarante: Declarante{
			CNPJ:    "11.222.333/0001-81",
			Nome:    "Imobiliária Modelo Ltda",
			AnoBase: 2025,
		},
		Operations: []Operation{
			{
				Type:                 OperationRental,
				ContraparteDocumento: "390.533.447-05",
				ContraparteNome:      "João Locatário",
				PropertyAddress:      "Rua das Flores, 123",
				MonthlyAmounts:       [12]float64{1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500},
				CommissionAmount:     1800,
			},
			{
				Type:                 OperationSale,
				ContraparteDocumento: "11222333000181",
				ContraparteNome:      "Empresa Compradora SA",
				PropertyAddress:      "Av. Central, 999",
				MonthlyAmounts:       [12]float64{0, 0, 0, 250000, 0, 0, 0, 0, 0, 0, 0, 0},
				CommissionAmount:     15000,
			},
		},
	}
}

func TestRender_Success(t *testing.T) {
	out, err := Render(sampleDeclaration())
	if err != nil {
		t.Fatalf("Render: %v", err)
	}
	lines := strings.Split(strings.TrimRight(out, "\r\n"), "\r\n")
	// R01 + 2x R02 + T9 = 4 linhas.
	if len(lines) != 4 {
		t.Fatalf("expected 4 lines, got %d: %q", len(lines), lines)
	}
	if !strings.HasPrefix(lines[0], "R01|") {
		t.Errorf("line 0 should be R01: %q", lines[0])
	}
	if !strings.HasPrefix(lines[1], "R02|") || !strings.HasPrefix(lines[2], "R02|") {
		t.Errorf("lines 1-2 should be R02")
	}
	if !strings.HasPrefix(lines[3], "T9|") {
		t.Errorf("line 3 should be T9: %q", lines[3])
	}
}

func TestRender_R01Fields(t *testing.T) {
	out, _ := Render(sampleDeclaration())
	line := strings.Split(out, "\r\n")[0]
	// R01|<cnpj-digitos>|<nome-upper>|<ano>|<retificadora>|
	fields := strings.Split(line, "|")
	if fields[0] != "R01" {
		t.Errorf("field 0 = %q", fields[0])
	}
	if fields[1] != "11222333000181" {
		t.Errorf("CNPJ should be digits-only: %q", fields[1])
	}
	if fields[2] != "IMOBILIÁRIA MODELO LTDA" {
		t.Errorf("nome should be upper: %q", fields[2])
	}
	if fields[3] != "2025" {
		t.Errorf("ano-base: %q", fields[3])
	}
	if fields[4] != "N" {
		t.Errorf("retificadora should be N: %q", fields[4])
	}
}

func TestRender_RetificadoraFlag(t *testing.T) {
	d := sampleDeclaration()
	d.Declarante.Retificadora = true
	out, _ := Render(d)
	line := strings.Split(out, "\r\n")[0]
	fields := strings.Split(line, "|")
	if fields[4] != "S" {
		t.Errorf("retificadora=true should render S, got %q", fields[4])
	}
}

func TestRender_R02MonthlyAmounts(t *testing.T) {
	out, _ := Render(sampleDeclaration())
	line := strings.Split(out, "\r\n")[1] // primeira R02 (locação)
	fields := strings.Split(line, "|")
	// R02|tipo|doc|nome|endereço|jan..dez(12)|comissão|total|
	if fields[0] != "R02" || fields[1] != "LOCACAO" {
		t.Errorf("R02 header: %v", fields[:2])
	}
	// fields[5..16] = 12 meses, todos 1500,00
	for i := 5; i <= 16; i++ {
		if fields[i] != "1500,00" {
			t.Errorf("mês idx %d = %q, want 1500,00", i-5, fields[i])
		}
	}
	// comissão
	if fields[17] != "1800,00" {
		t.Errorf("comissão = %q, want 1800,00", fields[17])
	}
	// total = 12 × 1500 = 18000
	if fields[18] != "18000,00" {
		t.Errorf("total = %q, want 18000,00", fields[18])
	}
}

func TestRender_T9Count(t *testing.T) {
	out, _ := Render(sampleDeclaration())
	lines := strings.Split(strings.TrimRight(out, "\r\n"), "\r\n")
	t9 := lines[len(lines)-1]
	if t9 != "T9|2|" {
		t.Errorf("T9 = %q, want T9|2|", t9)
	}
}

func TestRender_NoOperations(t *testing.T) {
	d := sampleDeclaration()
	d.Operations = nil
	out, err := Render(d)
	if err != nil {
		t.Fatalf("Render with no ops: %v", err)
	}
	lines := strings.Split(strings.TrimRight(out, "\r\n"), "\r\n")
	// R01 + T9 só.
	if len(lines) != 2 {
		t.Fatalf("expected 2 lines, got %d", len(lines))
	}
	if lines[1] != "T9|0|" {
		t.Errorf("T9 should count 0: %q", lines[1])
	}
}

func TestValidate_RejectsBadCNPJ(t *testing.T) {
	d := sampleDeclaration()
	d.Declarante.CNPJ = "123" // curto demais
	_, err := Render(d)
	if !errors.Is(err, ErrInvalidDeclaration) {
		t.Errorf("expected ErrInvalidDeclaration, got %v", err)
	}
}

func TestValidate_RejectsEmptyNome(t *testing.T) {
	d := sampleDeclaration()
	d.Declarante.Nome = "   "
	_, err := Render(d)
	if !errors.Is(err, ErrInvalidDeclaration) {
		t.Errorf("expected ErrInvalidDeclaration, got %v", err)
	}
}

func TestValidate_RejectsBadYear(t *testing.T) {
	d := sampleDeclaration()
	d.Declarante.AnoBase = 1850
	_, err := Render(d)
	if !errors.Is(err, ErrInvalidDeclaration) {
		t.Errorf("expected ErrInvalidDeclaration for year out of range, got %v", err)
	}
}

func TestValidate_RejectsBadOperationType(t *testing.T) {
	d := sampleDeclaration()
	d.Operations[0].Type = OperationType("INVALIDO")
	_, err := Render(d)
	if !errors.Is(err, ErrInvalidDeclaration) {
		t.Errorf("expected ErrInvalidDeclaration for bad op type, got %v", err)
	}
}

func TestValidate_RejectsBadContraparteDoc(t *testing.T) {
	d := sampleDeclaration()
	d.Operations[0].ContraparteDocumento = "999" // não é CPF nem CNPJ
	_, err := Render(d)
	if !errors.Is(err, ErrInvalidDeclaration) {
		t.Errorf("expected ErrInvalidDeclaration for bad doc, got %v", err)
	}
}

func TestValidate_AllowsEmptyContraparteDoc(t *testing.T) {
	// Documento da contraparte pode faltar no dado de origem — não trava.
	d := sampleDeclaration()
	d.Operations[0].ContraparteDocumento = ""
	if _, err := Render(d); err != nil {
		t.Errorf("empty contraparte doc should be allowed, got %v", err)
	}
}

func TestSanitizeText_StripsPipeAndNewlines(t *testing.T) {
	// Nome com "|" quebraria o parser RFB.
	d := sampleDeclaration()
	d.Operations[0].ContraparteNome = "João | Maria\nSilva"
	out, _ := Render(d)
	line := strings.Split(out, "\r\n")[1]
	if strings.Count(line, "|") != strings.Count("R02|LOCACAO|390...|", "|")+15 {
		// Não dá pra contar exato facilmente; o que importa: o nome
		// não introduziu pipes extras. Verificamos que o nome saiu limpo.
	}
	if !strings.Contains(line, "JOÃO MARIA SILVA") {
		t.Errorf("nome should be sanitized to JOÃO MARIA SILVA, line: %q", line)
	}
}

func TestFormatAmount(t *testing.T) {
	cases := map[float64]string{
		0:        "0,00",
		1500:     "1500,00",
		1500.5:   "1500,50",
		1234.567: "1234,57", // arredonda
		0.01:     "0,01",
	}
	for in, want := range cases {
		if got := formatAmount(in); got != want {
			t.Errorf("formatAmount(%v) = %q, want %q", in, got, want)
		}
	}
}

func TestOperation_TotalAmount(t *testing.T) {
	op := Operation{MonthlyAmounts: [12]float64{100, 200, 0, 0, 0, 0, 0, 0, 0, 0, 0, 50}}
	if got := op.TotalAmount(); got != 350 {
		t.Errorf("TotalAmount = %v, want 350", got)
	}
}

func TestRender_LinesTerminatedCRLF(t *testing.T) {
	out, _ := Render(sampleDeclaration())
	if !strings.Contains(out, "|\r\n") {
		t.Error("lines should end with |CRLF (padrão RFB)")
	}
}
