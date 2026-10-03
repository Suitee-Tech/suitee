package dimob

import (
	"strings"
	"testing"
)

// sampleDeclarante devolve uma declarante válida e completa.
func sampleDeclarante() Declarante {
	return Declarante{
		CNPJ:            "11.222.333/0001-81",
		Nome:            "MCI Imóveis LTDA",
		AnoBase:         2025,
		Retificadora:    false,
		CPFResponsavel:  "123.456.789-09",
		Endereco:        "Rua das Palmeiras, 152 - Jardins",
		UF:              "SP",
		CodigoMunicipio: "3550308",
	}
}

// sampleRental devolve uma locação com todos os campos preenchidos.
func sampleRental() Rental {
	r := Rental{
		LocadorDoc:      "123.456.789-09",
		LocadorNome:     "Fábio Ramos",
		LocatarioDoc:    "987.654.321-00",
		LocatarioNome:   "Carla Menezes",
		Contrato:        "123456",
		DataContrato:    "20250110",
		TipoImovel:      "U",
		Endereco:        "Rua Vitória Régia, 152",
		CEP:             "14032-000",
		CodigoMunicipio: "6969",
		UF:              "SP",
	}
	for m := 0; m < 12; m++ {
		r.MonthlyRent[m] = 3500
		r.MonthlyCommission[m] = 350
	}
	return r
}

func renderLines(t *testing.T, d Declaration) []string {
	t.Helper()
	res, err := Render(d)
	if err != nil {
		t.Fatalf("Render: %v", err)
	}
	if !strings.HasSuffix(res.Content, recordEOL) {
		t.Fatalf("arquivo deve terminar em CRLF")
	}
	content := strings.TrimSuffix(res.Content, recordEOL)
	return strings.Split(content, recordEOL)
}

func TestRender_LayoutOficial(t *testing.T) {
	d := Declaration{
		Declarante: sampleDeclarante(),
		Rentals:    []Rental{sampleRental()},
	}
	lines := renderLines(t, d)

	if len(lines) != 4 {
		t.Fatalf("esperava 4 linhas (header + R01 + R02 + T9), veio %d", len(lines))
	}

	// Header: 374 posições, abre com DIMOB.
	if len(lines[0]) != 374 {
		t.Errorf("header com %d posições, esperado 374", len(lines[0]))
	}
	if !strings.HasPrefix(lines[0], "DIMOB") {
		t.Errorf("header deveria começar com DIMOB: %q", lines[0][:20])
	}
	if lines[0][12:16] != "2025" {
		t.Errorf("ano do header = %q, esperado 2025", lines[0][12:16])
	}
	if lines[0][21:35] != "11222333000181" {
		t.Errorf("CNPJ do header = %q", lines[0][24:38])
	}
	if lines[0][35:39] != "2020" {
		t.Errorf("código do leiaute = %q, esperado 2020", lines[0][38:42])
	}
	if strings.TrimSpace(lines[0][39:99]) != "MCI IMOVEIS LTDA" {
		t.Errorf("razão social do header = %q", lines[0][39:99])
	}

	// R01: 270 posições.
	if len(lines[1]) != 270 {
		t.Errorf("R01 com %d posições, esperado 270", len(lines[1]))
	}
	if lines[1][0:3] != "R01" {
		t.Errorf("linha 1 deveria ser R01: %q", lines[1][:3])
	}
	if lines[1][3:17] != "11222333000181" {
		t.Errorf("CNPJ do R01 = %q", lines[1][3:17])
	}
	if lines[1][21:22] != "0" {
		t.Errorf("retificadora = %q, esperado 0", lines[1][21:22])
	}
	if strings.TrimSpace(lines[1][43:103]) != "MCI IMOVEIS LTDA" {
		t.Errorf("nome do R01 = %q", lines[1][43:103])
	}
	if lines[1][103:114] != "12345678909" {
		t.Errorf("CPF responsável = %q", lines[1][103:114])
	}
	if lines[1][234:236] != "SP" {
		t.Errorf("UF do R01 = %q", lines[1][234:236])
	}

	// R02: 799 posições.
	if len(lines[2]) != 799 {
		t.Errorf("R02 com %d posições, esperado 799", len(lines[2]))
	}
	if lines[2][0:3] != "R02" {
		t.Errorf("linha 2 deveria ser R02: %q", lines[2][:3])
	}
	if lines[2][21:28] != "0000001" {
		t.Errorf("sequencial = %q, esperado 0000001", lines[2][21:28])
	}
	if strings.TrimSpace(lines[2][28:42]) != "12345678909" {
		t.Errorf("locador doc = %q", lines[2][28:42])
	}
	if strings.TrimSpace(lines[2][42:102]) != "FABIO RAMOS" {
		t.Errorf("locador nome = %q", lines[2][42:102])
	}
	if strings.TrimSpace(lines[2][102:116]) != "98765432100" {
		t.Errorf("locatário doc = %q", lines[2][102:116])
	}
	if strings.TrimSpace(lines[2][116:176]) != "CARLA MENEZES" {
		t.Errorf("locatário nome = %q", lines[2][116:176])
	}
	if lines[2][176:182] != "123456" {
		t.Errorf("número do contrato = %q", lines[2][176:182])
	}
	if lines[2][182:190] != "20250110" {
		t.Errorf("data do contrato = %q", lines[2][182:190])
	}
	if lines[2][190:204] != "00000000350000" {
		t.Errorf("aluguel de janeiro = %q", lines[2][190:204])
	}
	if lines[2][204:218] != "00000000035000" {
		t.Errorf("comissão de janeiro = %q", lines[2][204:218])
	}
	if lines[2][218:232] != "00000000000000" {
		t.Errorf("imposto de janeiro = %q", lines[2][218:232])
	}
	if lines[2][694:695] != "U" {
		t.Errorf("tipo do imóvel = %q", lines[2][694:695])
	}
	if strings.TrimSpace(lines[2][695:755]) != "RUA VITORIA REGIA 152" {
		t.Errorf("endereço do imóvel = %q", lines[2][695:755])
	}
	if lines[2][755:763] != "14032000" {
		t.Errorf("CEP = %q", lines[2][755:763])
	}
	if lines[2][787:789] != "SP" {
		t.Errorf("UF do imóvel = %q", lines[2][787:789])
	}

	// T9: total de linhas = 3 + 1 R02.
	if lines[3][0:2] != "T9" {
		t.Errorf("linha 3 deveria ser T9: %q", lines[3][:3])
	}
	if lines[3][16:22] != "000004" {
		t.Errorf("total do T9 = %q, esperado 000004", lines[3][17:23])
	}
}

func TestRender_SanitizaAcentosEPontuacao(t *testing.T) {
	r := sampleRental()
	r.LocadorNome = "José Álvares Filho"
	r.Endereco = "Av. Presidente Antônio Carlos, nº 123 - 5º andar"
	d := Declaration{Declarante: sampleDeclarante(), Rentals: []Rental{r}}

	lines := renderLines(t, d)
	if strings.Contains(lines[2], "José") || strings.Contains(lines[2], "Álvares") {
		t.Errorf("R02 não deveria conter acentuação: %q", lines[2][32:220])
	}
	if !strings.Contains(lines[2], "JOSE ALVARES FILHO") {
		t.Errorf("nome transliterado ausente: %q", lines[2][42:102])
	}
	for _, line := range lines {
		for i := 0; i < len(line); i++ {
			if line[i] >= 0x80 {
				t.Fatalf("caractere não-ASCII na linha %q (posição %d)", line[:30], i)
			}
		}
	}
}

func TestRender_ValoresEmCentavos(t *testing.T) {
	r := sampleRental()
	r.MonthlyRent = [12]float64{}
	r.MonthlyRent[0] = 15000.5 // R$ 15.000,50 -> 1500050
	d := Declaration{Declarante: sampleDeclarante(), Rentals: []Rental{r}}

	lines := renderLines(t, d)
	if lines[2][190:204] != "00000001500050" {
		t.Errorf("aluguel = %q, esperado 00000001500050", lines[2][190:204])
	}
}

func TestRender_Retificadora(t *testing.T) {
	d := Declaration{Declarante: sampleDeclarante(), Rentals: []Rental{sampleRental()}}
	d.Declarante.Retificadora = true
	d.Declarante.Recibo = "1234567890"

	lines := renderLines(t, d)
	if lines[1][21:22] != "1" {
		t.Errorf("retificadora = %q, esperado 1", lines[1][21:22])
	}
	if lines[1][22:32] != "1234567890" {
		t.Errorf("recibo = %q", lines[1][22:32])
	}
}

func TestValidate_Bloqueantes(t *testing.T) {
	cases := map[string]func(*Declaration){
		"CNPJ declarante inválido":       func(d *Declaration) { d.Declarante.CNPJ = "123" },
		"nome da declarante vazio":       func(d *Declaration) { d.Declarante.Nome = " " },
		"endereço do imóvel vazio":       func(d *Declaration) { d.Rentals[0].Endereco = " " },
		"CEP inválido":                   func(d *Declaration) { d.Rentals[0].CEP = "12" },
		"documento da contraparte torto": func(d *Declaration) { d.Rentals[0].LocadorDoc = "1234" },
		"retificadora sem recibo": func(d *Declaration) {
			d.Declarante.Retificadora = true
			d.Declarante.Recibo = ""
		},
	}
	for name, mutate := range cases {
		t.Run(name, func(t *testing.T) {
			d := Declaration{Declarante: sampleDeclarante(), Rentals: []Rental{sampleRental()}}
			mutate(&d)
			if _, err := d.Validate(); err == nil {
				t.Fatalf("esperava erro bloqueante, veio nil")
			}
		})
	}

	// CEP com máscara passa pela normalização.
	d := Declaration{Declarante: sampleDeclarante(), Rentals: []Rental{sampleRental()}}
	d.Rentals[0].CEP = "14032-000"
	if _, err := d.Validate(); err != nil {
		t.Fatalf("CEP mascarado deveria passar, veio %v", err)
	}
}

func TestValidate_Advertencias(t *testing.T) {
	d := Declaration{Declarante: sampleDeclarante(), Rentals: []Rental{sampleRental()}}
	d.Rentals[0].Contrato = ""
	d.Rentals[0].DataContrato = ""
	d.Rentals[0].CodigoMunicipio = ""

	warnings, err := d.Validate()
	if err != nil {
		t.Fatalf("esperava validação com advertências, veio erro: %v", err)
	}
	if len(warnings) != 2 {
		t.Fatalf("esperava 2 advertências (contrato e data), veio %d: %v", len(warnings), warnings)
	}
}

func TestRender_ContratoEmBranco(t *testing.T) {
	r := sampleRental()
	r.Contrato = ""
	r.DataContrato = ""
	d := Declaration{Declarante: sampleDeclarante(), Rentals: []Rental{r}}

	lines := renderLines(t, d)
	if lines[2][176:182] != "000000" {
		t.Errorf("contrato em branco deveria ser zeros: %q", lines[2][176:182])
	}
	if lines[2][182:190] != "00000000" {
		t.Errorf("data em branco deveria ser zeros: %q", lines[2][182:190])
	}
}
