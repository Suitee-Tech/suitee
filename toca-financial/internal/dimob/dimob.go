// Package dimob gera o arquivo TXT da DIMOB (Declaração de Informações
// sobre Atividades Imobiliárias) no layout pipe-delimited da Receita
// Federal. Issue #418.
//
// ⚠️  VALIDAÇÃO DE LAYOUT — LEIA ANTES DE USAR EM PRODUÇÃO
//
// O layout exato da DIMOB (ordem dos campos, tamanhos, máscaras) é
// definido pelo Ato Declaratório Executivo COFIS vigente e MUDA entre
// anos-calendário. Este gerador implementa a ESTRUTURA documentada
// (registros R01/R02/T9, separador "|"), mas a posição/formato exato
// de cada campo DEVE ser conferida contra o leiaute oficial do
// ano-base antes da entrega à RFB. Tratar o TXT gerado como rascunho
// até validação por contador/especialista fiscal.
//
// Estrutura geral (uma linha por registro, campos separados por "|",
// linha terminada por "|" + CRLF — padrão dos arquivos RFB):
//
//	R01 — Identificação da declarante (CNPJ, ano-base, retificadora)
//	R02 — Operação imobiliária (locação ou venda) — um por contrato
//	T9  — Encerramento (total de registros R02)
package dimob

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
)

// OperationType distingue locação de venda no registro R02.
type OperationType string

const (
	OperationRental OperationType = "LOCACAO"
	OperationSale   OperationType = "VENDA"
)

// Declarante — a pessoa jurídica que entrega a DIMOB (a imobiliária).
type Declarante struct {
	CNPJ string // 14 dígitos, sem máscara
	Nome string
	// AnoBase é o ano-calendário das operações declaradas (ex.: 2025
	// para a DIMOB entregue em 2026).
	AnoBase int
	// Retificadora indica se esta declaração substitui uma anterior.
	Retificadora bool
}

// Operation — uma operação imobiliária declarada (registro R02).
// Valores em reais (float). MonthlyAmounts tem 12 posições (jan..dez);
// posições não preenchidas ficam zero.
type Operation struct {
	Type OperationType
	// ContraparteCNPJ ou CPF — documento de quem pagou (locatário) ou
	// comprou (comprador). Só dígitos.
	ContraparteDocumento string
	ContraparteNome      string
	// PropertyAddress — endereço do imóvel objeto da operação.
	PropertyAddress string
	// MonthlyAmounts — valores mensais recebidos (aluguel) ou o valor
	// da venda no mês correspondente. Índice 0 = janeiro.
	MonthlyAmounts [12]float64
	// CommissionAmount — comissão/taxa de administração retida no ano.
	CommissionAmount float64
}

// TotalAmount soma os 12 meses da operação.
func (o Operation) TotalAmount() float64 {
	var total float64
	for _, v := range o.MonthlyAmounts {
		total += v
	}
	return total
}

// Declaration — entrada completa do gerador.
type Declaration struct {
	Declarante Declarante
	Operations []Operation
}

var cnpjDigits = regexp.MustCompile(`^\d{14}$`)
var docDigits = regexp.MustCompile(`^\d{11}$|^\d{14}$`) // CPF (11) ou CNPJ (14)

// Validate confere o mínimo necessário para gerar um TXT coerente.
// NÃO valida o layout RFB campo-a-campo (ver aviso no topo do pacote)
// — valida só consistência interna que evita gerar lixo óbvio.
func (d Declaration) Validate() error {
	digits := onlyDigits(d.Declarante.CNPJ)
	if !cnpjDigits.MatchString(digits) {
		return fmt.Errorf("%w: CNPJ da declarante deve ter 14 dígitos", ErrInvalidDeclaration)
	}
	if strings.TrimSpace(d.Declarante.Nome) == "" {
		return fmt.Errorf("%w: nome da declarante obrigatório", ErrInvalidDeclaration)
	}
	if d.Declarante.AnoBase < 2000 || d.Declarante.AnoBase > 2100 {
		return fmt.Errorf("%w: ano-base %d fora de faixa plausível", ErrInvalidDeclaration, d.Declarante.AnoBase)
	}
	for i, op := range d.Operations {
		if op.Type != OperationRental && op.Type != OperationSale {
			return fmt.Errorf("%w: operação %d com tipo inválido %q", ErrInvalidDeclaration, i, op.Type)
		}
		doc := onlyDigits(op.ContraparteDocumento)
		// Documento da contraparte é opcional na nossa validação
		// interna (pode faltar no dado de origem), mas se vier, exige
		// formato CPF/CNPJ — documento torto trava a recepção na RFB.
		if doc != "" && !docDigits.MatchString(doc) {
			return fmt.Errorf("%w: operação %d documento %q não é CPF/CNPJ", ErrInvalidDeclaration, i, op.ContraparteDocumento)
		}
	}
	return nil
}

// ErrInvalidDeclaration — input inconsistente. Caller trata como 400.
var ErrInvalidDeclaration = errors.New("dimob: declaração inválida")

// Render produz o conteúdo TXT da DIMOB. Linhas terminadas em CRLF
// (padrão dos arquivos da RFB). Cada campo é separado por "|" e a
// linha termina com "|" antes do CRLF.
func Render(d Declaration) (string, error) {
	if err := d.Validate(); err != nil {
		return "", err
	}

	var b strings.Builder
	writeLine := func(fields ...string) {
		b.WriteString(strings.Join(fields, "|"))
		b.WriteString("|\r\n")
	}

	// ── R01 — Identificação da declarante ──
	retific := "N"
	if d.Declarante.Retificadora {
		retific = "S"
	}
	writeLine(
		"R01",
		onlyDigits(d.Declarante.CNPJ),
		sanitizeText(d.Declarante.Nome),
		fmt.Sprintf("%d", d.Declarante.AnoBase),
		retific,
	)

	// ── R02 — uma linha por operação ──
	for _, op := range d.Operations {
		fields := []string{
			"R02",
			string(op.Type),
			onlyDigits(op.ContraparteDocumento),
			sanitizeText(op.ContraparteNome),
			sanitizeText(op.PropertyAddress),
		}
		// 12 valores mensais.
		for _, v := range op.MonthlyAmounts {
			fields = append(fields, formatAmount(v))
		}
		fields = append(fields, formatAmount(op.CommissionAmount))
		fields = append(fields, formatAmount(op.TotalAmount()))
		writeLine(fields...)
	}

	// ── T9 — Encerramento (total de registros R02) ──
	writeLine("T9", fmt.Sprintf("%d", len(d.Operations)))

	return b.String(), nil
}

// formatAmount formata um valor monetário no padrão RFB: sem separador
// de milhar, vírgula como separador decimal, 2 casas. Ex.: 1500.5 →
// "1500,50".
func formatAmount(v float64) string {
	s := fmt.Sprintf("%.2f", v)
	return strings.Replace(s, ".", ",", 1)
}

// onlyDigits remove tudo que não é dígito (máscaras de CNPJ/CPF).
func onlyDigits(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// sanitizeText remove o caractere separador "|" e quebras de linha de
// campos de texto livre — senão o nome de um locatário com "|" no meio
// quebraria o parser da RFB. Também colapsa espaços e faz upper (a
// DIMOB historicamente espera texto em caixa alta).
func sanitizeText(s string) string {
	s = strings.ReplaceAll(s, "|", " ")
	s = strings.ReplaceAll(s, "\r", " ")
	s = strings.ReplaceAll(s, "\n", " ")
	s = strings.Join(strings.Fields(s), " ")
	return strings.ToUpper(s)
}
