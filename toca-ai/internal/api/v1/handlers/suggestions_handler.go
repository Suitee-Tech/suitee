package handlers

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-ai/internal/service"
)

type Suggestion struct {
	Label  string `json:"label"`
	Prompt string `json:"prompt"`
}

type SuggestionsHandler struct {
	deepseek *service.DeepseekClient
	cache   *suggestionsCache
}

type suggestionsCache struct {
	mu sync.Mutex
	m  map[string]suggestionsCacheEntry
}

type suggestionsCacheEntry struct {
	expiresAt   time.Time
	suggestions []Suggestion
}

func newSuggestionsCache() *suggestionsCache {
	return &suggestionsCache{m: map[string]suggestionsCacheEntry{}}
}

func NewSuggestionsHandler(deepseek *service.DeepseekClient) *SuggestionsHandler {
	return &SuggestionsHandler{
		deepseek: deepseek,
		cache:   newSuggestionsCache(),
	}
}

func (h *SuggestionsHandler) Suggestions(c *gin.Context) {
	ctx := c.Request.Context()

	tenantID, err := appCtx.RequireTenantID(ctx)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	label := strings.TrimSpace(c.Query("screen_label"))
	if label == "" {
		label = "Tela atual"
	}
	cacheKey := tenantID + ":" + strings.ToLower(label)

	if suggestions, ok := h.cacheGet(cacheKey); ok {
		response.Success(c, "ok", gin.H{"suggestions": suggestions})
		return
	}

	suggestions, err := h.generateSuggestions(ctx, label)
	if err != nil || len(suggestions) == 0 {
		suggestions = []Suggestion{
			{Label: "Resumir contexto", Prompt: "Resuma o contexto da tela e sugira os próximos 3 passos."},
			{Label: "Próximos passos", Prompt: "Liste os 3 próximos passos mais prováveis e o porquê."},
			{Label: "Checar pendências", Prompt: "O que eu devo checar agora nesta tela? Seja objetivo."},
		}
	}

	h.cacheSet(cacheKey, suggestions, 30*time.Second)
	response.Success(c, "ok", gin.H{"suggestions": suggestions})
}

func (h *SuggestionsHandler) cacheGet(key string) ([]Suggestion, bool) {
	h.cache.mu.Lock()
	defer h.cache.mu.Unlock()
	e, ok := h.cache.m[key]
	if !ok {
		return nil, false
	}
	if time.Now().After(e.expiresAt) {
		delete(h.cache.m, key)
		return nil, false
	}
	return e.suggestions, true
}

func (h *SuggestionsHandler) cacheSet(key string, suggestions []Suggestion, ttl time.Duration) {
	h.cache.mu.Lock()
	defer h.cache.mu.Unlock()
	h.cache.m[key] = suggestionsCacheEntry{expiresAt: time.Now().Add(ttl), suggestions: suggestions}
}

func (h *SuggestionsHandler) generateSuggestions(ctx context.Context, screenLabel string) ([]Suggestion, error) {
	system := service.DeepseekMessage{
		Role: "system",
		Content: "Você gera sugestões curtas e acionáveis para a Suitee Intelligence.\n" +
			"Retorne somente um JSON válido no formato:\n" +
			"{\"suggestions\":[{\"label\":\"...\",\"prompt\":\"...\"}]}\n" +
			"Regras:\n" +
			"- 3 a 5 sugestões.\n" +
			"- label curto (2-4 palavras).\n" +
			"- prompt em pt-BR, sem emojis, sem cumprimentos.\n",
	}
	user := service.DeepseekMessage{
		Role:    "user",
		Content: "Tela: " + screenLabel + "\nGere sugestões relevantes para esta tela.",
	}

	msg, _, err := h.deepseek.ChatNoTools(ctx, []service.DeepseekMessage{system, user}, 220)
	if err != nil {
		return nil, err
	}

	raw := strings.TrimSpace(msg.Content)
	raw = strings.Trim(raw, "```")
	raw = strings.TrimSpace(raw)

	var parsed struct {
		Suggestions []Suggestion `json:"suggestions"`
	}
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		start := strings.Index(raw, "{")
		end := strings.LastIndex(raw, "}")
		if start >= 0 && end > start {
			_ = json.Unmarshal([]byte(raw[start:end+1]), &parsed)
		}
	}

	out := make([]Suggestion, 0, len(parsed.Suggestions))
	for _, s := range parsed.Suggestions {
		if strings.TrimSpace(s.Label) == "" || strings.TrimSpace(s.Prompt) == "" {
			continue
		}
		out = append(out, s)
	}
	return out, nil
}
