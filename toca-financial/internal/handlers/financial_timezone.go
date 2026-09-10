package handlers

import (
	"errors"
	"os"
	"strconv"
	"strings"
	"time"
)

// FinancialDayLocation devolve o fuso usado para interpretar o dia civil dos
// relatórios financeiros.
//
// Antes não havia configuração alguma: os limites eram montados em UTC, então
// em São Paulo (UTC-3) um movimento às 22h do dia 9 pertencia ao dia 10 — o
// operador conciliava o próprio dia e o sistema mostrava outro.
//
// O padrão é São Paulo porque o produto é operado no Brasil e, para um horário
// que é UTC-3 o ano inteiro, o deslocamento fixo mantém o resultado correto sem
// depender da base tzdata existir no contêiner. `FINANCIAL_TZ_OFFSET_MINUTES`
// permite ajustar sem recompilar; fusos com horário de verão exigiriam
// `time.LoadLocation` e tzdata embarcada, o que fica como evolução.
func FinancialDayLocation() *time.Location {
	const defaultOffsetMinutes = -3 * 60

	offset := defaultOffsetMinutes
	if raw := strings.TrimSpace(os.Getenv("FINANCIAL_TZ_OFFSET_MINUTES")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			offset = parsed
		}
	}
	return time.FixedZone("financial", offset*60)
}

var errInvertedRange = errors.New("'to' must be >= 'from'")

// resolveFinancialRange converte o par from/to da query nos instantes UTC que
// representam o período.
//
// Um limite em data-only significa o dia civil inteiro no fuso da empresa
// (00:00:00 até 23:59:59.999999 locais), não o dia UTC. Um limite em RFC3339 é
// um instante explícito e é preservado — quem informou o fuso não deve ter a
// intenção substituída.
//
// `to` data-only é inclusive; `from` data-only é o início do dia.
func resolveFinancialRange(fromStr, toStr string, loc *time.Location) (time.Time, time.Time, error) {
	if loc == nil {
		loc = time.UTC
	}
	now := time.Now().In(loc)
	from := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, loc)
	to := now

	if dateOnly(fromStr) {
		parsed, err := time.ParseInLocation("2006-01-02", strings.TrimSpace(fromStr), loc)
		if err != nil {
			return from, to, err
		}
		from = parsed
	} else if p, err := parseReportDate(fromStr); err != nil {
		return from, to, err
	} else if p != nil {
		from = *p
	}

	if dateOnly(toStr) {
		parsed, err := time.ParseInLocation("2006-01-02", strings.TrimSpace(toStr), loc)
		if err != nil {
			return from, to, err
		}
		// Último instante do dia civil local, com a precisão do Postgres.
		to = parsed.AddDate(0, 0, 1).Add(-time.Microsecond)
	} else if p, err := parseReportDate(toStr); err != nil {
		return from, to, err
	} else if p != nil {
		to = *p
	}

	if to.Before(from) {
		return from, to, errInvertedRange
	}
	return from, to, nil
}

// dateOnly reconhece "YYYY-MM-DD" sem hora. O teste é feito sobre a forma do
// valor, não sobre o resultado do parse, para que a regra não dependa de qual
// layout aceitou por acaso.
func dateOnly(value string) bool {
	trimmed := strings.TrimSpace(value)
	if len(trimmed) != len("2006-01-02") {
		return false
	}
	_, err := time.Parse("2006-01-02", trimmed)
	return err == nil
}
