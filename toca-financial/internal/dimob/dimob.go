// Package dimob gera o arquivo TXT de importação da DIMOB (Declaração de
// Informações sobre Atividades Imobiliárias) no leiaute oficial do programa
// da Receita Federal (PGDIMOB).
//
// # Leiaute
//
// Arquivo texto em linhas de LARGURA FIXA terminadas por CRLF, apenas
// caracteres ASCII (o programa não aceita acentuação nem delimitadores).
// Valores monetários em CENTAVOS, alinhados à direita em 14 posições.
// Datas de contrato em AAAAMMDD. O programa importa via
// "Declaração > Importar" e valida: endereço/CEP ausentes BLOQUEIAM a
// importação; número de contrato em branco gera advertência não bloqueante
// (IN RFB 1115/2010, Perguntas e Respostas, e leiaute F661OIM).
//
// Registros (um por linha):
//
//	Header — "DIMOB" + ano + CNPJ + razão social + UF
//	R01    — Ficha 01, dados iniciais (declarante/retificadora/situação especial)
//	R02    — Ficha 02, locação/sublocação e intermediação de locação
//	         (12 meses × aluguel/comissão/imposto + endereço/CEP/UF)
//	R03    — Ficha 03, construção/incorporação/loteamento (estrutura suportada;
//	         o serviço ainda não emite — depende de listagem de contratos)
//	R04    — Ficha 04, intermediação de venda (estrutura suportada)
//	T9     — encerramento (total de linhas)
//
// Referências: leiaute F661OIM (documentação do PGDIMOB) e implementação de
// referência github.com/lucasnpinheiro/dimob; IN RFB nº 1115/2010.
package dimob

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
)

// ── Constantes do leiaute ────────────────────────────────────────────────

const (
	// LineFeed record delimiter: CRLF, 2 bytes — o "delimitador de registro".
	recordEOL = "\r\n"
)

// ── Modelos ───────────────────────────────────────────────────────────────

// Declarante — a pessoa jurídica que entrega a DIMOB (a imobiliária).
type Declarante struct {
	// CNPJ: 14 dígitos, sem máscara.
	CNPJ string
	// Nome empresarial (razão social).
	Nome string
	// AnoBase é o ano-calendário das operações declaradas (ex.: 2025 para a
	// DIMOB entregue em 2026).
	AnoBase int
	// Retificadora indica que esta declaração substitui uma anterior.
	Retificadora bool
	// Recibo da declaração substituída (obrigatório se retificadora).
	Recibo string
	// SituacaoEspecialCodigo — código de 2 dígitos do evento especial
	// (extinção, fusão, incorporação, cisão) quando houver.
	SituacaoEspecialCodigo string
	// SituacaoEspecialData — data do evento, DDMMAAAA (quando houver).
	SituacaoEspecialData string
	// CPFResponsavel — CPF do responsável da PJ perante a RFB.
	CPFResponsavel string
	// Endereco — endereço completo do contribuinte.
	Endereco string
	// UF do contribuinte.
	UF string
	// CodigoLayout identifica a versão do leiaute no header do arquivo. As
	// implementações de mercado gravam o ano de referência do leiaute.
	// Vazio cai em "2020".
	CodigoLayout string
	// CodigoMunicipio — código IBGE do município do contribuinte (4 dígitos).
	CodigoMunicipio string
}

// Rental — operação de locação/sublocação (registro R02). Intermediação de
// locação entra na mesma ficha: valores de comissão na coluna Comissão.
type Rental struct {
	// LocadorDoc/LocatarioDoc — CPF (11) ou CNPJ (14), sem máscara.
	LocadorDoc        string
	LocadorNome       string
	LocatarioDoc      string
	LocatarioNome     string
	Contrato          string // número do contrato (até 6 dígitos; vazio = zeros)
	DataContrato      string // AAAAMMDD ou vazio (vazio gera advertência no programa)
	MonthlyRent       [12]float64
	MonthlyCommission [12]float64
	// MonthlyTax — imposto retido na fonte (IRRF), quando houver.
	MonthlyTax [12]float64
	// TipoImovel: "U" (urbano) ou "R" (rural). Vazio cai em "U".
	TipoImovel string
	// Endereco — logradouro + número (até 60). Obrigatório: sem endereço o
	// programa bloqueia a importação.
	Endereco string
	// CEP — 8 dígitos, sem máscara. Obrigatório (bloqueia se ausente).
	CEP string
	// CodigoMunicipio — código IBGE do município do imóvel (4 dígitos).
	CodigoMunicipio string
	UF              string
}

// SaleConstruction — operação de construção/incorporação/loteamento (R03).
type SaleConstruction struct {
	CompradorDoc    string
	CompradorNome   string
	Contrato        string
	DataContrato    string // AAAAMMDD
	ValorOperacao   float64
	ValorPagoAno    float64
	TipoImovel      string
	Endereco        string
	CEP             string
	CodigoMunicipio string
	UF              string
}

// SaleIntermediation — intermediação de venda (R04).
type SaleIntermediation struct {
	CompradorDoc    string
	CompradorNome   string
	VendedorDoc     string
	VendedorNome    string
	Contrato        string
	DataContrato    string // AAAAMMDD
	ValorVenda      float64
	ValorComissao   float64
	TipoImovel      string
	Endereco        string
	CEP             string
	CodigoMunicipio string
	UF              string
}

// Declaration — entrada completa do gerador.
type Declaration struct {
	Declarante          Declarante
	Rentals             []Rental
	SalesConstruction   []SaleConstruction
	SalesIntermediation []SaleIntermediation
}

// Result — saída da renderização: conteúdo + advertências não bloqueantes.
type Result struct {
	Content  string
	Warnings []string
}

// ErrInvalidDeclaration — entrada inconsistente. Caller trata como 400.
var ErrInvalidDeclaration = errors.New("dimob: declaração inválida")

// ── Validação ─────────────────────────────────────────────────────────────

var cnpjDigits = regexp.MustCompile(`^\d{14}$`)
var docDigits = regexp.MustCompile(`^\d{11}$|^\d{14}$`)
var cepDigits = regexp.MustCompile(`^\d{8}$`)
var municipioDigits = regexp.MustCompile(`^\d{4}$`)

// Validate confere os requisitos bloqueantes do programa da RFB e devolve as
// advertências não bloqueantes. Erros bloqueantes: declarante sem CNPJ/nome,
// documento de contraparte com formato inválido, endereço ou CEP ausente no
// imóvel. Advertências: número/data do contrato ausentes, código de
// município ausente — o programa aceita com aviso.
func (d Declaration) Validate() ([]string, error) {
	var warnings []string

	digits := onlyDigits(d.Declarante.CNPJ)
	if !cnpjDigits.MatchString(digits) {
		return nil, fmt.Errorf("%w: CNPJ da declarante deve ter 14 dígitos", ErrInvalidDeclaration)
	}
	if strings.TrimSpace(d.Declarante.Nome) == "" {
		return nil, fmt.Errorf("%w: nome empresarial da declarante obrigatório", ErrInvalidDeclaration)
	}
	if d.Declarante.AnoBase < 2000 || d.Declarante.AnoBase > 2100 {
		return nil, fmt.Errorf("%w: ano-base %d fora de faixa plausível", ErrInvalidDeclaration, d.Declarante.AnoBase)
	}
	if d.Declarante.Retificadora && onlyDigits(d.Declarante.Recibo) == "" {
		return nil, fmt.Errorf("%w: declaração retificadora exige o número do recibo da declaração substituída", ErrInvalidDeclaration)
	}
	if onlyDigits(d.Declarante.CPFResponsavel) != "" && !docDigits.MatchString(onlyDigits(d.Declarante.CPFResponsavel)) {
		return nil, fmt.Errorf("%w: CPF do responsável deve ter 11 dígitos", ErrInvalidDeclaration)
	}

	for i, r := range d.Rentals {
		if err := validateDoc(fmt.Sprintf("locação %d (locador)", i+1), r.LocadorDoc); err != nil {
			return nil, err
		}
		if err := validateDoc(fmt.Sprintf("locação %d (locatário)", i+1), r.LocatarioDoc); err != nil {
			return nil, err
		}
		if strings.TrimSpace(r.Endereco) == "" {
			return nil, fmt.Errorf("%w: locação %d sem endereço do imóvel — a RFB bloqueia a importação sem endereço", ErrInvalidDeclaration, i+1)
		}
		if !cepDigits.MatchString(onlyDigits(r.CEP)) {
			return nil, fmt.Errorf("%w: locação %d com CEP ausente ou inválido (%q) — a RFB bloqueia a importação sem CEP válido", ErrInvalidDeclaration, i+1, r.CEP)
		}
		if onlyDigits(r.LocadorDoc) == "" {
			warnings = append(warnings, fmt.Sprintf("locação %d sem CPF/CNPJ do locador — a RFB pode exigir o documento", i+1))
		}
		if onlyDigits(r.LocatarioDoc) == "" {
			warnings = append(warnings, fmt.Sprintf("locação %d sem CPF/CNPJ do locatário — a RFB pode exigir o documento", i+1))
		}
		if strings.TrimSpace(onlyDigits(r.Contrato)) == "" {
			warnings = append(warnings, fmt.Sprintf("locação %d sem número de contrato — o programa aceita com advertência", i+1))
		}
		if strings.TrimSpace(r.DataContrato) == "" {
			warnings = append(warnings, fmt.Sprintf("locação %d sem data de contrato — o programa aceita com advertência", i+1))
		}
		if onlyDigits(r.CodigoMunicipio) != "" && !municipioDigits.MatchString(onlyDigits(r.CodigoMunicipio)) {
			warnings = append(warnings, fmt.Sprintf("locação %d com código de município inválido (%q)", i+1, r.CodigoMunicipio))
		}
	}
	return warnings, nil
}

func validateDoc(label, doc string) error {
	d := onlyDigits(doc)
	if d != "" && !docDigits.MatchString(d) {
		return fmt.Errorf("%w: %s documento %q não é CPF/CNPJ válido — a RFB exige CPF/CNPJ brasileiro, inclusive para não residentes", ErrInvalidDeclaration, label, doc)
	}
	return nil
}

// ── Renderização ──────────────────────────────────────────────────────────

// Render produz o arquivo de importação no leiaute oficial.
func Render(d Declaration) (Result, error) {
	warnings, err := d.Validate()
	if err != nil {
		return Result{}, err
	}

	var b strings.Builder
	writeLine := func(fields ...string) {
		b.WriteString(strings.Join(fields, ""))
		b.WriteString(recordEOL)
	}

	ano := padLeft(fmt.Sprintf("%d", d.Declarante.AnoBase), 4)
	cnpj := padLeft(onlyDigits(d.Declarante.CNPJ), 14)
	nome := sanitizeASCII(d.Declarante.Nome)
	codigoLayout := onlyDigits(d.Declarante.CodigoLayout)
	if codigoLayout == "" {
		codigoLayout = "2020"
	}

	// Header (linha de abertura do arquivo).
	writeLine(
		"DIMOB",
		spaces(7),
		ano,
		spaces(5),
		cnpj,
		padLeft(codigoLayout, 4),
		padRight(nome, 60),
		padRight(sanitizeASCII(d.Declarante.UF), 2),
		spaces(273),
	)

	// R01 — Ficha 01, dados iniciais.
	retificadora := "0"
	if d.Declarante.Retificadora {
		retificadora = "1"
	}
	situacao := "0"
	sitCodigo := padLeft(onlyDigits(d.Declarante.SituacaoEspecialCodigo), 2)
	sitData := padLeft(onlyDigits(d.Declarante.SituacaoEspecialData), 8)
	if onlyDigits(d.Declarante.SituacaoEspecialCodigo) != "" {
		situacao = "1"
	} else {
		sitCodigo, sitData = "00", "00000000"
	}
	writeLine(
		"R01",
		cnpj,
		ano,
		retificadora,
		padLeft(onlyDigits(d.Declarante.Recibo), 10),
		situacao,
		sitData,
		sitCodigo,
		padRight(nome, 60),
		padLeft(onlyDigits(d.Declarante.CPFResponsavel), 11),
		padRight(sanitizeASCII(d.Declarante.Endereco), 120),
		padRight(sanitizeASCII(d.Declarante.UF), 2),
		padLeft(onlyDigits(d.Declarante.CodigoMunicipio), 4),
		spaces(20),
		spaces(10),
	)

	// R02 — Ficha 02, locação (uma linha por locação). A linha é montada com
	// writeLineContinue até o último campo, quando writeLineTail acrescenta o
	// delimitador CRLF — um writeLine no meio quebraria o registro.
	for i, r := range d.Rentals {
		writeLineContinue(&b,
			"R02",
			cnpj,
			ano,
			padLeft(fmt.Sprintf("%d", i+1), 7),
			padRight(onlyDigits(r.LocadorDoc), 14),
			padRight(sanitizeASCII(r.LocadorNome), 60),
			padRight(onlyDigits(r.LocatarioDoc), 14),
			padRight(sanitizeASCII(r.LocatarioNome), 60),
			padLeft(onlyDigits(r.Contrato), 6),
			padLeft(onlyDigits(r.DataContrato), 8),
		)
		for m := 0; m < 12; m++ {
			writeLineContinue(&b, amount(r.MonthlyRent[m]), amount(r.MonthlyCommission[m]), amount(r.MonthlyTax[m]))
		}
		writeLineTail(&b,
			tipoImovel(r.TipoImovel),
			padRight(sanitizeASCII(r.Endereco), 60),
			padLeft(onlyDigits(r.CEP), 8),
			padLeft(onlyDigits(r.CodigoMunicipio), 4),
			spaces(20),
			padRight(sanitizeASCII(r.UF), 2),
			spaces(10),
		)
	}

	// T9 — encerramento: total de linhas (header + R01 + registros + T9).
	total := 3 + len(d.Rentals) + len(d.SalesConstruction) + len(d.SalesIntermediation)
	writeLine(
		"T9",
		cnpj,
		padLeft(fmt.Sprintf("%d", total), 6),
		spaces(80),
	)

	return Result{Content: b.String(), Warnings: warnings}, nil
}

// writeLineContinue acrescenta campos ao final da linha corrente (sem EOL).
func writeLineContinue(b *strings.Builder, fields ...string) {
	for _, f := range fields {
		b.WriteString(f)
	}
}

// writeLineTail fecha a linha corrente com os campos finais + EOL.
func writeLineTail(b *strings.Builder, fields ...string) {
	for _, f := range fields {
		b.WriteString(f)
	}
	b.WriteString(recordEOL)
}

// amount formata um valor monetário em CENTAVOS, alinhado à direita em 14
// posições (ex.: R$ 15.000,50 → "000000001500050").
func amount(v float64) string {
	cents := int64(v*100 + 0.5)
	return padLeft(fmt.Sprintf("%d", cents), 14)
}

// tipoImovel normaliza U/R, caindo em "U" (urbano) por padrão.
func tipoImovel(t string) string {
	if onlyASCIIUpper(t) == "R" {
		return "R"
	}
	return "U"
}

// ── Helpers de formatação ─────────────────────────────────────────────────

func padLeft(s string, width int) string {
	if len(s) > width {
		return s[len(s)-width:]
	}
	return strings.Repeat("0", width-len(s)) + s
}

func padRight(s string, width int) string {
	if len(s) > width {
		return s[:width]
	}
	return s + spaces(width-len(s))
}

func spaces(n int) string {
	return strings.Repeat(" ", n)
}

func onlyASCIIUpper(s string) string {
	return strings.ToUpper(strings.TrimSpace(s))
}

// onlyDigits remove tudo que não é dígito (máscaras de CNPJ/CPF/CEP).
func onlyDigits(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// sanitizeASCII converte o texto para o padrão do programa: caixa alta, sem
// acentuação (transliterada), sem pontuação — só letras, números e espaços.
// Caracteres fora do conjunto viram espaço; espaços múltiplos colapsam.
func sanitizeASCII(s string) string {
	var b strings.Builder
	for _, r := range strings.ToUpper(s) {
		switch {
		case (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == ' ':
			b.WriteRune(r)
		case r == 'Á' || r == 'À' || r == 'Ã' || r == 'Â' || r == 'Ä':
			b.WriteRune('A')
		case r == 'É' || r == 'È' || r == 'Ê' || r == 'Ë':
			b.WriteRune('E')
		case r == 'Í' || r == 'Ì' || r == 'Î' || r == 'Ï':
			b.WriteRune('I')
		case r == 'Ó' || r == 'Ò' || r == 'Õ' || r == 'Ô' || r == 'Ö':
			b.WriteRune('O')
		case r == 'Ú' || r == 'Ù' || r == 'Û' || r == 'Ü':
			b.WriteRune('U')
		case r == 'Ç':
			b.WriteRune('C')
		case r == 'Ñ':
			b.WriteRune('N')
		default:
			b.WriteRune(' ')
		}
	}
	return strings.Join(strings.Fields(b.String()), " ")
}
