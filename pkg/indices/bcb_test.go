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
