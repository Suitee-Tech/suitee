package indices_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/oginoino/toca/pkg/indices"
)

// --- helpers ---

type fakeEntry struct {
	Data  string `json:"data"`
	Valor string `json:"valor"`
}

func serveFakeEntries(t *testing.T, entries []fakeEntry, statusCode int) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(statusCode)
		if statusCode >= 200 && statusCode < 300 {
			_ = json.NewEncoder(w).Encode(entries)
		}
	}))
}

func make12MonthEntries(valuePct float64) []fakeEntry {
	entries := make([]fakeEntry, 12)
	for i := 0; i < 12; i++ {
		entries[i] = fakeEntry{
			Data:  fmt.Sprintf("01/%02d/2025", i+1),
			Valor: fmt.Sprintf("%.2f", valuePct),
		}
	}
	return entries
}

// --- TestFetchMonthly_success ---

func TestFetchMonthly_success(t *testing.T) {
	entries := []fakeEntry{
		{Data: "01/08/2025", Valor: "1.50"},
		{Data: "01/09/2025", Valor: "1.57"},
		{Data: "01/10/2025", Valor: "1.47"},
	}
	srv := serveFakeEntries(t, entries, http.StatusOK)
	defer srv.Close()

	client := indices.NewBCBClient(indices.WithBaseURL(srv.URL))
	got, err := client.FetchMonthly(context.Background(), indices.SeriesIGPM, 3)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(got) != 3 {
		t.Fatalf("expected 3 entries, got %d", len(got))
	}
	// Verifica datas e valores
	tests := []struct {
		wantMonth int
		wantVal   float64
	}{
		{8, 1.50},
		{9, 1.57},
		{10, 1.47},
	}
	for i, tt := range tests {
		if int(got[i].Date.Month()) != tt.wantMonth {
			t.Errorf("entry %d: expected month %d, got %d", i, tt.wantMonth, int(got[i].Date.Month()))
		}
		if got[i].Value != tt.wantVal {
			t.Errorf("entry %d: expected value %.2f, got %.2f", i, tt.wantVal, got[i].Value)
		}
	}
}

// --- TestFetchMonthly_serverError ---

func TestFetchMonthly_serverError(t *testing.T) {
	srv := serveFakeEntries(t, nil, http.StatusInternalServerError)
	defer srv.Close()

	client := indices.NewBCBClient(indices.WithBaseURL(srv.URL))
	_, err := client.FetchMonthly(context.Background(), indices.SeriesIPCA, 3)
	if err == nil {
		t.Fatal("expected error, got nil")
	}
	if !isErrBCBUnavailable(err) {
		t.Errorf("expected ErrBCBUnavailable, got: %v", err)
	}
}

func TestFetchMonthly_networkError(t *testing.T) {
	// Usar URL que não existe para simular falha de rede
	client := indices.NewBCBClient(indices.WithBaseURL("http://127.0.0.1:1"))
	_, err := client.FetchMonthly(context.Background(), indices.SeriesIPCA, 3)
	if err == nil {
		t.Fatal("expected error for unreachable server")
	}
	if !isErrBCBUnavailable(err) {
		t.Errorf("expected ErrBCBUnavailable, got: %v", err)
	}
}

// --- TestFetchAccumulated12M_math ---

func TestFetchAccumulated12M_math(t *testing.T) {
	// 12 meses de 1% cada → produto composto = (1.01^12 - 1)*100 ≈ 12.6825%
	entries := make12MonthEntries(1.0)
	srv := serveFakeEntries(t, entries, http.StatusOK)
	defer srv.Close()

	client := indices.NewBCBClient(indices.WithBaseURL(srv.URL))
	got, err := client.FetchAccumulated12M(context.Background(), indices.SeriesIGPM)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	expected := 12.6825 // 1.01^12 - 1)*100
	if abs(got-expected) > 0.01 {
		t.Errorf("expected accumulated ≈ %.4f%%, got %.4f%%", expected, got)
	}
}

func TestFetchAccumulated12M_zeroValues(t *testing.T) {
	// 12 meses de 0% cada → 0% acumulado
	entries := make12MonthEntries(0.0)
	srv := serveFakeEntries(t, entries, http.StatusOK)
	defer srv.Close()

	client := indices.NewBCBClient(indices.WithBaseURL(srv.URL))
	got, err := client.FetchAccumulated12M(context.Background(), indices.SeriesIPCA)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if abs(got) > 0.0001 {
		t.Errorf("expected 0%%, got %.4f%%", got)
	}
}

func TestFetchAccumulated12MQuote_Metadata(t *testing.T) {
	entries := make12MonthEntries(0.5)
	srv := serveFakeEntries(t, entries, http.StatusOK)
	defer srv.Close()

	client := indices.NewBCBClient(indices.WithBaseURL(srv.URL))
	quote, err := client.FetchAccumulated12MQuote(context.Background(), indices.SeriesINPC)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if quote.SeriesCode != indices.SeriesINPC {
		t.Errorf("SeriesCode = %d, want %d", quote.SeriesCode, indices.SeriesINPC)
	}
	if quote.Months != 12 {
		t.Errorf("Months = %d, want 12", quote.Months)
	}
	if quote.ReferenceStart != "2025-01" || quote.ReferenceEnd != "2025-12" {
		t.Errorf("window = %s..%s, want 2025-01..2025-12", quote.ReferenceStart, quote.ReferenceEnd)
	}
}

func TestFetchAccumulated12M_insufficientData(t *testing.T) {
	// Apenas 5 entradas — deve retornar erro (< 12 meses)
	entries := make([]fakeEntry, 5)
	for i := 0; i < 5; i++ {
		entries[i] = fakeEntry{Data: fmt.Sprintf("01/%02d/2025", i+1), Valor: "1.00"}
	}
	srv := serveFakeEntries(t, entries, http.StatusOK)
	defer srv.Close()

	client := indices.NewBCBClient(indices.WithBaseURL(srv.URL))
	_, err := client.FetchAccumulated12M(context.Background(), indices.SeriesINCC)
	if err == nil {
		t.Fatal("expected error for insufficient data, got nil")
	}
}

func TestFetchMonthly_RejectsNonFiniteValues(t *testing.T) {
	for _, bad := range []string{"NaN", "Inf", "-Inf"} {
		t.Run(bad, func(t *testing.T) {
			entries := []fakeEntry{{Data: "01/01/2025", Valor: bad}}
			srv := serveFakeEntries(t, entries, http.StatusOK)
			defer srv.Close()

			client := indices.NewBCBClient(indices.WithBaseURL(srv.URL))
			got, err := client.FetchMonthly(context.Background(), indices.SeriesIPCA, 1)
			if err != nil {
				t.Fatalf("unexpected error skipping malformed entry: %v", err)
			}
			if len(got) != 0 {
				t.Fatalf("expected non-finite value %q to be skipped, got %+v", bad, got)
			}
		})
	}
}

func TestFetchAccumulated12MQuote_SortsAndDeduplicatesMonths(t *testing.T) {
	// 14 meses fora de ordem + duplicata de 02/2025 (o valor mais recente vence)
	entries := []fakeEntry{
		{Data: "01/12/2025", Valor: "1.00"},
		{Data: "01/01/2025", Valor: "0.50"},
		{Data: "01/02/2025", Valor: "9.99"}, // antigo para 02/2025
		{Data: "01/02/2025", Valor: "0.50"}, // mais recente sobrescreve
		{Data: "01/11/2024", Valor: "0.10"}, // fora da janela final de 12 meses
		{Data: "01/12/2024", Valor: "0.10"}, // fora da janela final de 12 meses
		{Data: "01/03/2025", Valor: "0.50"},
		{Data: "01/04/2025", Valor: "0.50"},
		{Data: "01/05/2025", Valor: "0.50"},
		{Data: "01/06/2025", Valor: "0.50"},
		{Data: "01/07/2025", Valor: "0.50"},
		{Data: "01/08/2025", Valor: "0.50"},
		{Data: "01/09/2025", Valor: "0.50"},
		{Data: "01/10/2025", Valor: "0.50"},
		{Data: "01/11/2025", Valor: "0.50"},
	}
	srv := serveFakeEntries(t, entries, http.StatusOK)
	defer srv.Close()

	client := indices.NewBCBClient(indices.WithBaseURL(srv.URL))
	quote, err := client.FetchAccumulated12MQuote(context.Background(), indices.SeriesIGPM)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if quote.ReferenceStart != "2025-01" || quote.ReferenceEnd != "2025-12" {
		t.Fatalf("window = %s..%s, want 2025-01..2025-12", quote.ReferenceStart, quote.ReferenceEnd)
	}
	// (1.005^11 * 1.01 - 1)*100 ≈ 6.6966% (se 9.99 não foi sobrescrito, seria > 16%)
	if quote.AccumulatedPct > 7.5 || quote.AccumulatedPct < 6.0 {
		t.Fatalf("unexpected accumulated pct %.4f (dedup/sort failed)", quote.AccumulatedPct)
	}
}

// --- TestSeriesCodeForIndex ---

func TestSeriesCodeForIndex(t *testing.T) {
	tests := []struct {
		input     string
		wantCode  int
		wantFound bool
	}{
		// IGP-M: aceita ambas as formas
		{"IGPM", indices.SeriesIGPM, true},
		{"IGP-M", indices.SeriesIGPM, true},
		{"igpm", indices.SeriesIGPM, true},
		{"igp-m", indices.SeriesIGPM, true},
		// IPCA
		{"IPCA", indices.SeriesIPCA, true},
		{"ipca", indices.SeriesIPCA, true},
		// INPC
		{"INPC", indices.SeriesINPC, true},
		{"inpc", indices.SeriesINPC, true},
		// INCC
		{"INCC", indices.SeriesINCC, true},
		{"incc", indices.SeriesINCC, true},
		// IGP-DI
		{"IGP-DI", indices.SeriesIGPDI, true},
		{"IGPDI", indices.SeriesIGPDI, true},
		{"igp-di", indices.SeriesIGPDI, true},
		// IPC-FIPE
		{"IPC-FIPE", indices.SeriesIPCFIPE, true},
		{"IPCFIPE", indices.SeriesIPCFIPE, true},
		{"ipc-fipe", indices.SeriesIPCFIPE, true},
		// OUTROS e desconhecidos
		{"OUTROS", 0, false},
		{"outros", 0, false},
		{"", 0, false},
		{"CDI", 0, false},
		{"SELIC", 0, false},
	}

	for _, tt := range tests {
		t.Run(tt.input, func(t *testing.T) {
			code, found := indices.SeriesCodeForIndex(tt.input)
			if found != tt.wantFound {
				t.Errorf("SeriesCodeForIndex(%q): found=%v, want %v", tt.input, found, tt.wantFound)
			}
			if code != tt.wantCode {
				t.Errorf("SeriesCodeForIndex(%q): code=%d, want %d", tt.input, code, tt.wantCode)
			}
		})
	}
}

// --- helpers internos ---

func isErrBCBUnavailable(err error) bool {
	return err != nil && (err == indices.ErrBCBUnavailable ||
		containsError(err, indices.ErrBCBUnavailable))
}

func containsError(err, target error) bool {
	type unwrapper interface{ Unwrap() error }
	for err != nil {
		if err == target {
			return true
		}
		u, ok := err.(unwrapper)
		if !ok {
			break
		}
		err = u.Unwrap()
	}
	return false
}

func abs(x float64) float64 {
	if x < 0 {
		return -x
	}
	return x
}
