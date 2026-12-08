package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-ai/internal/services"
)

func TestDefaultSuggestionsForScreenDomainAwareness(t *testing.T) {
	leadDetail := defaultSuggestionsForScreen("/leads/lead-1", "lead", "lead-1")
	if len(leadDetail) < 3 || leadDetail[1].Label != "Imóveis compatíveis" {
		t.Fatalf("expected lead detail match suggestion, got %#v", leadDetail)
	}

	finance := defaultSuggestionsForScreen("/financeiro/cobrancas", "", "")
	if len(finance) < 3 || finance[1].Label != "Cobranças em atraso" {
		t.Fatalf("expected finance overdue suggestion, got %#v", finance)
	}

	ops := defaultSuggestionsForScreen("/manutencao", "", "")
	if len(ops) < 3 || ops[0].Label != "Vistorias agendadas" {
		t.Fatalf("expected ops inspection suggestion, got %#v", ops)
	}
}

func TestCompactToolsForSuggestions_FiltersDomainAndTruncates(t *testing.T) {
	longDesc := strings.Repeat("a", 150)
	tools := []services.DeepseekTool{
		{Function: services.DeepseekToolFunction{Name: "get_lead_by_id", Description: longDesc}},
		{Function: services.DeepseekToolFunction{Name: "get_matched_properties", Description: "Find matched properties"}},
		{Function: services.DeepseekToolFunction{Name: "search_fiscal_reports", Description: "Tax reports"}},
	}

	got := compactToolsForSuggestions("/leads/lead-1", "lead", tools)
	if len(got) != 2 {
		t.Fatalf("expected 2 domain-filtered tools, got %d: %#v", len(got), got)
	}
	if !strings.HasSuffix(got[0], "...") {
		t.Fatalf("expected truncated description, got %q", got[0])
	}
}

func TestSuggestions_FallsBackBeforeGatewayTimeout(t *testing.T) {
	gin.SetMode(gin.TestMode)

	slowLLM := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
			return
		case <-time.After(300 * time.Millisecond):
			w.WriteHeader(http.StatusOK)
		}
	}))
	defer slowLLM.Close()

	ds := services.NewDeepseekClient("test-key", slowLLM.URL, "deepseek-chat", 2*time.Second)
	h := NewSuggestionsHandler(ds, nil)
	h.genTimeout = 40 * time.Millisecond

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodGet, "/api/v1/ai/suggestions?screen_label=Leads&screen_path=%2Fleads%2Flead-1&entity=lead&entity_id=lead-1", nil)
	ctx := appCtx.WithTenantID(req.Context(), "tenant-1")
	c.Request = req.WithContext(ctx)

	start := time.Now()
	h.Suggestions(c)
	elapsed := time.Since(start)

	if w.Code != http.StatusOK {
		t.Fatalf("expected HTTP 200 fallback, got %d (%s)", w.Code, w.Body.String())
	}
	if elapsed > 200*time.Millisecond {
		t.Fatalf("expected fast fallback under timeout budget, took %s", elapsed)
	}

	var resp struct {
		Success bool `json:"success"`
		Data    struct {
			Suggestions []Suggestion `json:"suggestions"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("invalid json: %v", err)
	}
	if !resp.Success || len(resp.Data.Suggestions) == 0 || resp.Data.Suggestions[0].Label != "Resumir este lead" {
		t.Fatalf("unexpected fallback suggestions: %#v", resp)
	}
}

func TestSuggestions_SeparatesCacheByFunctionalRoleAndBoundsSize(t *testing.T) {
	gin.SetMode(gin.TestMode)
	calls := 0
	dsSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"role":"assistant","content":"{\"suggestions\":[{\"label\":\"Sugestao\",\"prompt\":\"Prompt valido\"}]}"}}]}`))
	}))
	defer dsSrv.Close()

	ds := services.NewDeepseekClient("test-key", dsSrv.URL, "deepseek-chat", 2*time.Second)
	h := NewSuggestionsHandler(ds, nil)

	callForRole := func(funcRole string) {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		req := httptest.NewRequest(http.MethodGet, "/api/v1/ai/suggestions?screen_label=Leads&screen_path=%2Fleads", nil)
		ctx := appCtx.WithTenantID(req.Context(), "tenant-1")
		ctx = appCtx.WithUserRole(ctx, "authenticated")
		ctx = appCtx.WithUserPermission(ctx, "member")
		ctx = appCtx.WithFunctionalRole(ctx, funcRole)
		c.Request = req.WithContext(ctx)
		h.Suggestions(c)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200 for %s, got %d", funcRole, w.Code)
		}
	}

	callForRole("corretor")
	callForRole("financeiro")
	if calls != 2 {
		t.Fatalf("expected separate cache entries per functional role (2 calls), got %d", calls)
	}

	// Cache size stays bounded even after inserting more than maxSuggestionsCacheEntries keys.
	for i := 0; i < maxSuggestionsCacheEntries+25; i++ {
		h.cacheSet("k-"+time.Now().String()+"-"+string(rune('a'+(i%26)))+string(rune(i)), []Suggestion{{Label: "x", Prompt: "y"}}, time.Minute)
	}
	h.cache.mu.Lock()
	cacheLen := len(h.cache.m)
	h.cache.mu.Unlock()
	if cacheLen > maxSuggestionsCacheEntries {
		t.Fatalf("expected cache len <= %d, got %d", maxSuggestionsCacheEntries, cacheLen)
	}
}
