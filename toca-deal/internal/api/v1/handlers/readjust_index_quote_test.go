package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/indices"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
)

type fakeIndexQuoteFetcher struct {
	quotes map[int]indices.AccumulatedQuote
	err    error
	calls  int
}

func (f *fakeIndexQuoteFetcher) FetchAccumulated12MQuote(_ context.Context, seriesCode int) (indices.AccumulatedQuote, error) {
	f.calls++
	if f.err != nil {
		return indices.AccumulatedQuote{}, f.err
	}
	q, ok := f.quotes[seriesCode]
	if !ok {
		return indices.AccumulatedQuote{}, indices.ErrBCBUnavailable
	}
	return q, nil
}

func runQuoteRequest(h *ContractHandler, tenantID, contractID, rawQuery string) *httptest.ResponseRecorder {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	target := "/contracts/" + contractID + "/readjust-index-quote"
	if rawQuery != "" {
		target += "?" + rawQuery
	}
	req := httptest.NewRequest(http.MethodGet, target, nil)
	if tenantID != "" {
		req = req.WithContext(pkgcontext.WithTenantID(req.Context(), tenantID))
	}
	c.Request = req
	c.Params = gin.Params{{Key: "id", Value: contractID}}
	h.GetReadjustIndexQuote(c)
	return w
}

func TestContractHandler_GetReadjustIndexQuote(t *testing.T) {
	t.Parallel()

	sampleContract := &contract.Contract{
		ID:          "c1",
		TenantID:    "tenant-1",
		AdjustIndex: "INPC",
	}

	t.Run("sem tenant retorna 403", func(t *testing.T) {
		t.Parallel()
		h := NewContractHandler(newTestContractService(&fakeContractRepo{c: sampleContract}, &fakeDealRepo{}))
		w := runQuoteRequest(h, "", "c1", "")
		if w.Code != http.StatusForbidden {
			t.Fatalf("status = %d; want 403", w.Code)
		}
	})

	t.Run("contrato inexistente retorna 404", func(t *testing.T) {
		t.Parallel()
		h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
		w := runQuoteRequest(h, "tenant-1", "missing", "")
		if w.Code != http.StatusNotFound {
			t.Fatalf("status = %d; want 404", w.Code)
		}
	})

	t.Run("usa adjust_index do contrato quando query vazia e arredonda para 2 casas", func(t *testing.T) {
		t.Parallel()
		fetcher := &fakeIndexQuoteFetcher{
			quotes: map[int]indices.AccumulatedQuote{
				indices.SeriesINPC: {
					SeriesCode:     indices.SeriesINPC,
					AccumulatedPct: 4.186,
					ReferenceStart: "2025-11",
					ReferenceEnd:   "2026-10",
					Months:         12,
				},
			},
		}
		h := NewContractHandler(newTestContractService(&fakeContractRepo{c: sampleContract}, &fakeDealRepo{})).
			WithIndexQuoteFetcher(fetcher)

		w := runQuoteRequest(h, "tenant-1", "c1", "")
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d; body = %s", w.Code, w.Body.String())
		}
		var env struct {
			Data ReadjustIndexQuoteResponse `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
			t.Fatalf("decode response: %v", err)
		}
		if !env.Data.Supported || !env.Data.Available {
			t.Fatalf("expected supported+available quote, got %+v", env.Data)
		}
		if env.Data.IndexName != "INPC" || env.Data.SeriesCode != indices.SeriesINPC {
			t.Errorf("unexpected index/series: %+v", env.Data)
		}
		if env.Data.Accumulated12MPct != 4.19 {
			t.Errorf("Accumulated12MPct = %v; want 4.19", env.Data.Accumulated12MPct)
		}
		if env.Data.Source != "BCB_SGS" {
			t.Errorf("Source = %q; want BCB_SGS", env.Data.Source)
		}
	})

	t.Run("OUTROS retorna supported=false sem chamar BCB", func(t *testing.T) {
		t.Parallel()
		fetcher := &fakeIndexQuoteFetcher{}
		h := NewContractHandler(newTestContractService(&fakeContractRepo{c: sampleContract}, &fakeDealRepo{})).
			WithIndexQuoteFetcher(fetcher)

		w := runQuoteRequest(h, "tenant-1", "c1", "index=OUTROS")
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d; body = %s", w.Code, w.Body.String())
		}
		var env struct {
			Data ReadjustIndexQuoteResponse `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
			t.Fatalf("decode response: %v", err)
		}
		if env.Data.Supported || env.Data.Available || env.Data.Source != "MANUAL" {
			t.Errorf("expected unsupported manual response, got %+v", env.Data)
		}
		if fetcher.calls != 0 {
			t.Errorf("fetcher called %d times; want 0", fetcher.calls)
		}
	})

	t.Run("BCB indisponível degrada com available=false sem 500", func(t *testing.T) {
		t.Parallel()
		fetcher := &fakeIndexQuoteFetcher{err: indices.ErrBCBUnavailable}
		h := NewContractHandler(newTestContractService(&fakeContractRepo{c: sampleContract}, &fakeDealRepo{})).
			WithIndexQuoteFetcher(fetcher)

		w := runQuoteRequest(h, "tenant-1", "c1", "index=IGPM")
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d; want 200 fallback", w.Code)
		}
		var env struct {
			Data ReadjustIndexQuoteResponse `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
			t.Fatalf("decode response: %v", err)
		}
		if !env.Data.Supported || env.Data.Available || env.Data.SeriesCode != indices.SeriesIGPM {
			t.Errorf("unexpected fallback payload: %+v", env.Data)
		}
	})
}
