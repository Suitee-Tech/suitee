package services

import (
	"bufio"
	"encoding/csv"
	"fmt"
	"io"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/oginoino/toca/toca-financial/internal/domain/report"
)

// CSVConfig configura o mapeamento de colunas de um arquivo CSV bancário.
// Índices são baseados em 0.
type CSVConfig struct {
	// Separador de campo. Padrão ',' se zero.
	Comma rune

	// ColDate é o índice da coluna de data (obrigatória).
	ColDate int

	// ColAmount é o índice da coluna de valor (obrigatória).
	ColAmount int

	// ColDescription é o índice da coluna de descrição (obrigatória).
	ColDescription int

	// ColTransactionID é o índice da coluna de ID de transação (-1 = ausente).
	ColTransactionID int

	// DateLayout é o layout de data Go (padrão "02/01/2006" = dd/mm/yyyy).
	DateLayout string

	// SkipHeader indica se a primeira linha é cabeçalho e deve ser ignorada.
	SkipHeader bool

	// DecimalComma indica que o separador decimal é vírgula (padrão BR).
	DecimalComma bool
}

// DefaultCSVConfig retorna uma configuração padrão compatível com exportações
// comuns de bancos brasileiros (OFX ou CSV com colunas data/valor/descrição).
func DefaultCSVConfig() CSVConfig {
	return CSVConfig{
		Comma:            ';',
		ColDate:          0,
		ColAmount:        1,
		ColDescription:   2,
		ColTransactionID: -1,
		DateLayout:       "02/01/2006",
		SkipHeader:       true,
		DecimalComma:     true,
	}
}

// ParseOFX lê um extrato no formato OFX v1 (SGML plano, não XML) e devolve
// um BankStatement. Suporta o subconjunto necessário para conciliação:
// DTSTART/DTEND (período), BANKID/ACCTID (conta), e por transação:
// TRNTYPE, DTPOSTED, TRNAMT, FITID, MEMO/NAME.
//
// A função é tolerante: campos desconhecidos são ignorados e erros de parse
// em campos individuais não interrompem a leitura.
func ParseOFX(r io.Reader) (*report.BankStatement, error) {
	stmt := &report.BankStatement{Source: "ofx"}

	scanner := bufio.NewScanner(r)
	var current *report.BankEntry
	var inStmtTrn bool

	for scanner.Scan() {
		raw := strings.TrimSpace(scanner.Text())
		if raw == "" {
			continue
		}

		tag, value, ok := parseOFXLine(raw)
		if !ok {
			continue
		}

		switch tag {
		case "BANKID":
			stmt.BankName = value
		case "ACCTID":
			stmt.AccountNumber = value
		case "DTSTART":
			if t, err := parseOFXDate(value); err == nil {
				stmt.Period[0] = t
			}
		case "DTEND":
			if t, err := parseOFXDate(value); err == nil {
				stmt.Period[1] = t
			}
		case "STMTTRN":
			inStmtTrn = true
			current = &report.BankEntry{}
		case "/STMTTRN":
			inStmtTrn = false
			if current != nil {
				stmt.Entries = append(stmt.Entries, *current)
				current = nil
			}
		}

		if !inStmtTrn || current == nil {
			continue
		}

		switch tag {
		case "TRNTYPE":
			upper := strings.ToUpper(value)
			switch upper {
			case "CREDIT", "INT", "DIV", "DEP", "DIRECTDEP":
				current.TransactionType = "credit"
			default:
				current.TransactionType = "debit"
			}
		case "DTPOSTED":
			if t, err := parseOFXDate(value); err == nil {
				current.Date = t
			}
		case "TRNAMT":
			if v, err := parseOFXAmount(value); err == nil {
				current.Amount = v
				if current.TransactionType == "" {
					if v > 0 {
						current.TransactionType = "credit"
					} else if v < 0 {
						current.TransactionType = "debit"
					}
				}
			}
		case "FITID":
			current.TransactionID = value
		case "MEMO", "NAME":
			if current.Description == "" {
				current.Description = value
			}
		}
	}

	if err := scanner.Err(); err != nil {
		return nil, fmt.Errorf("ofx: erro de leitura: %w", err)
	}

	// Ordena por data crescente para consistência.
	sort.Slice(stmt.Entries, func(i, j int) bool {
		return stmt.Entries[i].Date.Before(stmt.Entries[j].Date)
	})

	return stmt, nil
}

// ParseCSV lê um extrato em formato CSV e devolve um BankStatement.
// A configuração de colunas é flexível (ver CSVConfig).
func ParseCSV(r io.Reader, cfg CSVConfig) (*report.BankStatement, error) {
	if cfg.DateLayout == "" {
		cfg.DateLayout = "02/01/2006"
	}
	if cfg.Comma == 0 {
		cfg.Comma = ','
	}

	stmt := &report.BankStatement{Source: "csv"}

	cr := csv.NewReader(r)
	cr.Comma = cfg.Comma
	cr.LazyQuotes = true
	cr.TrimLeadingSpace = true

	lineNum := 0
	for {
		record, err := cr.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("csv: erro de leitura na linha %d: %w", lineNum+1, err)
		}
		lineNum++

		if lineNum == 1 && cfg.SkipHeader {
			continue
		}

		entry, err := parseCSVRecord(record, cfg)
		if err != nil {
			// Linha inválida é ignorada (tolerante).
			continue
		}
		stmt.Entries = append(stmt.Entries, entry)
	}

	// Ordena por data crescente.
	sort.Slice(stmt.Entries, func(i, j int) bool {
		return stmt.Entries[i].Date.Before(stmt.Entries[j].Date)
	})

	return stmt, nil
}

// ---------------------------------------------------------------------------
// helpers internos
// ---------------------------------------------------------------------------

// parseOFXLine extrai tag e valor de uma linha OFX do tipo <TAG>VALOR.
// Retorna ok=false para linhas que não seguem o padrão.
func parseOFXLine(line string) (tag, value string, ok bool) {
	if !strings.HasPrefix(line, "<") {
		return "", "", false
	}
	end := strings.Index(line, ">")
	if end < 0 {
		return "", "", false
	}
	tag = strings.ToUpper(line[1:end])
	value = strings.TrimSpace(line[end+1:])
	ok = true
	return
}

// parseOFXDate interpreta datas OFX no formato YYYYMMDDHHMMSS ou YYYYMMDD.
func parseOFXDate(s string) (time.Time, error) {
	// Remove sufixo de timezone: "20261001120000[-03:BRST]" → "20261001120000"
	if idx := strings.Index(s, "["); idx >= 0 {
		s = s[:idx]
	}
	s = strings.TrimSpace(s)

	layouts := []string{"20060102150405", "20060102"}
	for _, l := range layouts {
		if t, err := time.Parse(l, s); err == nil {
			return t.UTC(), nil
		}
	}
	return time.Time{}, fmt.Errorf("ofx: data inválida: %q", s)
}

// parseOFXAmount converte string de valor OFX ("1500.00", "-750,50") em float64.
func parseOFXAmount(s string) (float64, error) {
	// OFX v1 usa ponto como decimal; alguns exportadores BR usam vírgula.
	s = strings.TrimSpace(s)
	s = strings.ReplaceAll(s, ",", ".")
	return strconv.ParseFloat(s, 64)
}

// parseCSVRecord converte uma linha CSV em BankEntry usando a configuração.
func parseCSVRecord(record []string, cfg CSVConfig) (report.BankEntry, error) {
	maxIdx := maxOf(cfg.ColDate, cfg.ColAmount, cfg.ColDescription)
	if cfg.ColTransactionID >= 0 && cfg.ColTransactionID > maxIdx {
		maxIdx = cfg.ColTransactionID
	}
	if len(record) <= maxIdx {
		return report.BankEntry{}, fmt.Errorf("csv: linha com colunas insuficientes (%d, precisa de %d)", len(record), maxIdx+1)
	}

	dateStr := strings.TrimSpace(record[cfg.ColDate])
	amountStr := strings.TrimSpace(record[cfg.ColAmount])
	desc := strings.TrimSpace(record[cfg.ColDescription])

	amountStr = sanitizeAmount(amountStr, cfg.DecimalComma)

	t, err := time.Parse(cfg.DateLayout, dateStr)
	if err != nil {
		return report.BankEntry{}, fmt.Errorf("csv: data inválida %q: %w", dateStr, err)
	}

	amount, err := strconv.ParseFloat(amountStr, 64)
	if err != nil {
		return report.BankEntry{}, fmt.Errorf("csv: valor inválido %q: %w", amountStr, err)
	}

	entry := report.BankEntry{
		Date:        t.UTC(),
		Amount:      amount,
		Description: desc,
	}

	if amount > 0 {
		entry.TransactionType = "credit"
	} else if amount < 0 {
		entry.TransactionType = "debit"
	}

	if cfg.ColTransactionID >= 0 {
		entry.TransactionID = strings.TrimSpace(record[cfg.ColTransactionID])
	}

	return entry, nil
}

// sanitizeAmount normaliza uma string de valor monetário:
//   - Remove símbolos de moeda e espaços.
//   - Se decimalComma=true, troca vírgula→ponto e remove pontos de milhar.
func sanitizeAmount(s string, decimalComma bool) string {
	s = strings.Map(func(r rune) rune {
		if r == '-' || r == '+' || unicode.IsDigit(r) || r == ',' || r == '.' {
			return r
		}
		return -1
	}, s)

	if decimalComma && strings.Count(s, ",") == 1 {
		// Formato BR: "1.500,75" → "1500.75"
		s = strings.ReplaceAll(s, ".", "")
		s = strings.ReplaceAll(s, ",", ".")
	}
	return s
}

func maxOf(a, b, c int) int {
	m := a
	if b > m {
		m = b
	}
	if c > m {
		m = c
	}
	return m
}
