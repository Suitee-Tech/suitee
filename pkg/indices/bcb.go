// Package indices fornece clientes para APIs de índices econômicos brasileiros.
// Uso: buscar IGPM/IPCA/INCC acumulados para cálculo de reajuste de aluguel.
package indices

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Códigos das séries SGS do Banco Central do Brasil.
const (
	SeriesIGPM    = 189
	SeriesINPC    = 188
	SeriesIPCA    = 433
	SeriesINCC    = 192
	SeriesIGPDI   = 190
	SeriesIPCFIPE = 193
)

// ErrBCBUnavailable é retornado quando a API do Banco Central não pode ser
// alcançada ou retorna um status de erro (5xx / rede).
var ErrBCBUnavailable = errors.New("indices: API BCB indisponível")

// MonthlyValue representa um valor mensal retornado pela API SGS.
type MonthlyValue struct {
	Date  time.Time
	Value float64
}

// BCBClient é um cliente HTTP para a API pública de Séries Temporais (SGS)
// do Banco Central do Brasil.
type BCBClient struct {
	httpClient  *http.Client
	urlTemplate string // deve conter dois %d: seriesCode e months
	timeout     time.Duration
}

// BCBOption é uma opção funcional para configurar o BCBClient.
type BCBOption func(*BCBClient)

// WithBaseURL substitui a URL base da API (útil em testes).
// A URL fornecida deve ser o prefixo sem trailing slash; o cliente concatena
// o restante do path BCB normalmente: `{url}/dados/serie/bcdata.sgs.{code}/dados/ultimos/{n}?formato=json`.
// Para testes com httptest.Server, passe o URL do servidor diretamente — o
// cliente usará um template alternativo sem o segmento `bcdata.sgs.{code}`.
func WithBaseURL(rawURL string) BCBOption {
	return func(c *BCBClient) {
		base := strings.TrimRight(rawURL, "/")
		// Template para servidor de teste: a URL já aponta direto ao endpoint
		c.urlTemplate = base + "?serie=%d&n=%d"
	}
}

// WithTimeout define o timeout HTTP do cliente.
func WithTimeout(d time.Duration) BCBOption {
	return func(c *BCBClient) {
		c.timeout = d
		c.httpClient.Timeout = d
	}
}

// NewBCBClient cria um BCBClient pronto para uso com a API pública BCB.
func NewBCBClient(opts ...BCBOption) *BCBClient {
	c := &BCBClient{
		httpClient:  &http.Client{Timeout: 10 * time.Second},
		urlTemplate: "https://api.bcb.gov.br/dados/serie/bcdata.sgs.%d/dados/ultimos/%d?formato=json",
		timeout:     10 * time.Second,
	}
	for _, o := range opts {
		o(c)
	}
	return c
}

// SeriesCodeForIndex mapeia o nome do índice de reajuste (campo adjust_index
// do contrato) para o código SGS correspondente.
// Retorna (code, true) para índices conhecidos e (0, false) para "OUTROS" ou
// valores desconhecidos. A comparação é case-insensitive.
func SeriesCodeForIndex(adjustIndex string) (int, bool) {
	switch strings.ToUpper(strings.TrimSpace(adjustIndex)) {
	case "IGPM", "IGP-M":
		return SeriesIGPM, true
	case "INPC":
		return SeriesINPC, true
	case "IPCA":
		return SeriesIPCA, true
	case "INCC":
		return SeriesINCC, true
	case "IGPDI", "IGP-DI":
		return SeriesIGPDI, true
	case "IPC-FIPE", "IPCFIPE":
		return SeriesIPCFIPE, true
	default:
		return 0, false
	}
}

// bcbRawEntry é a estrutura interna usada para decodificar o JSON da API BCB.
type bcbRawEntry struct {
	Data  string `json:"data"`
	Valor string `json:"valor"`
}

// FetchMonthly busca os últimos `months` valores mensais da série `seriesCode`
// na API SGS do Banco Central.
//
// Retorna ErrBCBUnavailable em caso de falha de rede ou resposta HTTP != 2xx.
func (c *BCBClient) FetchMonthly(ctx context.Context, seriesCode int, months int) ([]MonthlyValue, error) {
	url := fmt.Sprintf(c.urlTemplate, seriesCode, months)

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, fmt.Errorf("%w: build request: %v", ErrBCBUnavailable, err)
	}
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrBCBUnavailable, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("%w: HTTP %d", ErrBCBUnavailable, resp.StatusCode)
	}

	var raw []bcbRawEntry
	const maxBCBResponseBytes = 1 << 20
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxBCBResponseBytes)).Decode(&raw); err != nil {
		return nil, fmt.Errorf("%w: decode JSON: %v", ErrBCBUnavailable, err)
	}

	byMonth := make(map[string]MonthlyValue, len(raw))
	for _, entry := range raw {
		// Formato da API: "dd/MM/yyyy"
		date, err := time.Parse("02/01/2006", entry.Data)
		if err != nil {
			// Entrada mal-formada: ignora e continua
			continue
		}
		val, err := strconv.ParseFloat(strings.TrimSpace(entry.Valor), 64)
		if err != nil || math.IsNaN(val) || math.IsInf(val, 0) {
			continue
		}
		byMonth[date.Format("2006-01")] = MonthlyValue{Date: date, Value: val}
	}

	result := make([]MonthlyValue, 0, len(byMonth))
	for _, mv := range byMonth {
		result = append(result, mv)
	}
	sort.Slice(result, func(i, j int) bool {
		return result[i].Date.Before(result[j].Date)
	})

	return result, nil
}

// AccumulatedQuote contém o acumulado 12M composto junto com a janela
// mensal usada no cálculo ("YYYY-MM").
type AccumulatedQuote struct {
	SeriesCode     int
	AccumulatedPct float64
	ReferenceStart string
	ReferenceEnd   string
	Months         int
}

// FetchAccumulated12MQuote busca os últimos 13 meses da série e devolve o
// acumulado composto dos 12 meses mais recentes junto com o período coberto.
func (c *BCBClient) FetchAccumulated12MQuote(ctx context.Context, seriesCode int) (AccumulatedQuote, error) {
	// Pede 13 para garantir que haja pelo menos 12 meses completos disponíveis
	entries, err := c.FetchMonthly(ctx, seriesCode, 13)
	if err != nil {
		return AccumulatedQuote{}, err
	}

	// Usa os 12 mais recentes
	if len(entries) < 12 {
		return AccumulatedQuote{}, fmt.Errorf("indices: dados insuficientes: %d meses retornados, mínimo 12", len(entries))
	}
	last12 := entries[len(entries)-12:]

	accumulated := 1.0
	for _, mv := range last12 {
		accumulated *= 1 + mv.Value/100
	}
	return AccumulatedQuote{
		SeriesCode:     seriesCode,
		AccumulatedPct: (accumulated - 1) * 100,
		ReferenceStart: last12[0].Date.Format("2006-01"),
		ReferenceEnd:   last12[len(last12)-1].Date.Format("2006-01"),
		Months:         len(last12),
	}, nil
}

// FetchAccumulated12M busca os últimos 13 meses da série e devolve o
// acumulado composto dos 12 meses mais recentes em pontos percentuais.
//
// Fórmula: acumulado = (∏(1 + vi/100) − 1) × 100
//
// Exemplo: 12 meses de 1% cada → ≈ 12.6825%.
//
// Retorna ErrBCBUnavailable se a API não estiver acessível, ou um erro se
// houver dados insuficientes (< 12 meses retornados).
func (c *BCBClient) FetchAccumulated12M(ctx context.Context, seriesCode int) (float64, error) {
	quote, err := c.FetchAccumulated12MQuote(ctx, seriesCode)
	if err != nil {
		return 0, err
	}
	return quote.AccumulatedPct, nil
}
