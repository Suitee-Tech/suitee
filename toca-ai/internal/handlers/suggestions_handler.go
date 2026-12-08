package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-ai/internal/services"
)

const (
	defaultSuggestionsGenerateTimeout = 8 * time.Second
	defaultSuggestionsCacheTTL        = 2 * time.Minute
	defaultFallbackCacheTTL           = 30 * time.Second
	maxSuggestionToolsInPrompt        = 20
	maxSuggestionToolDescRunes        = 100
	maxSuggestionsCacheEntries        = 512
)

type Suggestion struct {
	Label  string `json:"label"`
	Prompt string `json:"prompt"`
}

type SuggestionsHandler struct {
	deepseek   *services.DeepseekClient
	mcp        *services.MCPClient
	chat       *services.ChatService
	cache      *suggestionsCache
	genTimeout time.Duration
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

func NewSuggestionsHandler(deepseek *services.DeepseekClient, mcp *services.MCPClient) *SuggestionsHandler {
	return &SuggestionsHandler{
		deepseek:   deepseek,
		mcp:        mcp,
		cache:      newSuggestionsCache(),
		genTimeout: defaultSuggestionsGenerateTimeout,
	}
}

func (h *SuggestionsHandler) WithChatService(chat *services.ChatService) *SuggestionsHandler {
	h.chat = chat
	return h
}

// Suggestions godoc
// @Summary      Sugestões contextuais de prompt
// @Description  Gera sugestões de prompts contextualizadas para a tela atual do usuário, usando o modelo de IA e as ferramentas MCP disponíveis. Respostas são cacheadas por 2 minutos.
// @Tags         ai
// @Produce      json
// @Param        Authorization  header  string  true  "Bearer token"
// @Param        screen_label   query   string  false "Rótulo legível da tela atual (ex: 'CRM - Leads')"
// @Param        screen_path    query   string  false "Path da tela atual (ex: '/crm/leads')"
// @Success      200  {object}  map[string]interface{}
// @Failure      401  {object}  map[string]string
// @Failure      500  {object}  map[string]string
// @Router       /ai/suggestions [get]
// @Security     BearerAuth
func (h *SuggestionsHandler) Suggestions(c *gin.Context) {
	ctx := c.Request.Context()

	tenantID, err := appCtx.RequireTenantID(ctx)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	role, _ := appCtx.GetUserRole(ctx)
	functionalRole, _ := appCtx.GetFunctionalRole(ctx)
	permission, _ := appCtx.GetUserPermission(ctx)
	authToken, _ := appCtx.GetAuthToken(ctx)

	label := strings.TrimSpace(c.Query("screen_label"))
	if label == "" {
		label = "Tela atual"
	}
	screenPath := strings.TrimSpace(c.Query("screen_path"))
	entity := strings.TrimSpace(c.Query("entity"))
	entityID := strings.TrimSpace(c.Query("entity_id"))
	cacheKey := tenantID + ":" + strings.ToLower(strings.TrimSpace(functionalRole)) + ":" + strings.ToLower(strings.TrimSpace(role)) + ":" + strings.ToLower(strings.TrimSpace(permission)) + ":" + strings.ToLower(label) + ":" + strings.ToLower(screenPath) + ":" + strings.ToLower(entity) + ":" + strings.TrimSpace(entityID)

	if suggestions, ok := h.cacheGet(cacheKey); ok {
		response.Success(c, "ok", gin.H{"suggestions": suggestions})
		return
	}

	genTimeout := h.genTimeout
	if genTimeout <= 0 {
		genTimeout = defaultSuggestionsGenerateTimeout
	}
	genCtx, cancel := context.WithTimeout(ctx, genTimeout)
	defer cancel()

	tools := []services.DeepseekTool{}
	if h.mcp != nil && authToken != "" {
		session, err := h.mcp.Connect(genCtx, tenantID, authToken)
		if err == nil {
			if t, err := h.mcp.ListTools(genCtx, session); err == nil {
				tools = t
			}
			_ = session.Close()
		}
	}
	if h.chat != nil && len(tools) > 0 {
		tools = h.chat.FilterAuthorizedTools(genCtx, tools)
	}

	suggestions, err := h.generateSuggestions(genCtx, label, screenPath, entity, entityID, role, permission, tools)
	cacheTTL := defaultSuggestionsCacheTTL
	if err != nil || len(suggestions) == 0 {
		suggestions = defaultSuggestionsForScreen(screenPath, entity, entityID)
		cacheTTL = defaultFallbackCacheTTL
	}

	h.cacheSet(cacheKey, suggestions, cacheTTL)
	response.Success(c, "ok", gin.H{"suggestions": suggestions})
}

func defaultSuggestionsForScreen(screenPath, entity, entityID string) []Suggestion {
	p := strings.ToLower(strings.TrimSpace(screenPath))
	e := strings.ToLower(strings.TrimSpace(entity))
	switch {
	case e == "lead" || strings.Contains(p, "/leads/") && strings.TrimSpace(entityID) != "":
		return []Suggestion{
			{Label: "Resumir este lead", Prompt: "Resuma este lead, seu interesse de imóvel e sugira os próximos passos."},
			{Label: "Imóveis compatíveis", Prompt: "Encontre imóveis compatíveis com o perfil e orçamento deste lead."},
			{Label: "Registrar nota", Prompt: "Registre uma nota no histórico deste lead."},
			{Label: "Agendar visita", Prompt: "Agende uma visita ou retorno com este lead."},
		}
	case strings.Contains(p, "/leads"):
		return []Suggestion{
			{Label: "Leads sem atendimento", Prompt: "Liste os leads novos ou aguardando atendimento para contato imediato."},
			{Label: "Resumo do funil", Prompt: "Analise a distribuição atual dos leads por status e aponte prioridades."},
			{Label: "Criar novo lead", Prompt: "Quero cadastrar um novo lead no CRM."},
		}
	case e == "property" || strings.Contains(p, "/imoveis/") && strings.TrimSpace(entityID) != "":
		return []Suggestion{
			{Label: "Resumir este imóvel", Prompt: "Resuma os detalhes, valores e pendências deste imóvel."},
			{Label: "Agendar visita", Prompt: "Agende uma visita para este imóvel."},
			{Label: "Vincular interessado", Prompt: "Vincule um lead interessado a este imóvel."},
		}
	case strings.Contains(p, "/imoveis"):
		return []Suggestion{
			{Label: "Imóveis disponíveis", Prompt: "Liste os imóveis disponíveis com valores e características principais."},
			{Label: "Cadastrar imóvel", Prompt: "Cadastre um novo imóvel no catálogo."},
			{Label: "Checar vistorias", Prompt: "Liste as vistorias agendadas ou em andamento."},
		}
	case e == "deal" || strings.Contains(p, "/esteira/deals/"):
		return []Suggestion{
			{Label: "Pendências do checklist", Prompt: "Resuma este deal, os itens pendentes do checklist e o que falta para avançar."},
			{Label: "Avançar etapa", Prompt: "Qual a próxima etapa recomendada para este deal e o que falta validar?"},
			{Label: "Gerar contrato", Prompt: "Prepare a criação do contrato para esta negociação."},
		}
	case strings.Contains(p, "/esteira"):
		return []Suggestion{
			{Label: "Visão do pipeline", Prompt: "Mostre os deals ativos por etapa e os gargalos na Esteira Digital."},
			{Label: "Indicadores de vendas", Prompt: "Mostre as estatísticas atuais de propostas e volume em negociação."},
			{Label: "Templates de checklist", Prompt: "Liste os templates de checklist disponíveis para negociações."},
		}
	case strings.Contains(p, "/financeiro") || strings.Contains(p, "/inadimplencia"):
		return []Suggestion{
			{Label: "Painel de inadimplência", Prompt: "Mostre os indicadores de inadimplência e valores em atraso."},
			{Label: "Cobranças em atraso", Prompt: "Liste as cobranças em atraso (OVERDUE) com valores e vencimentos."},
			{Label: "Repasses pendentes", Prompt: "Liste os repasses a proprietários que estão pendentes."},
			{Label: "Resumo financeiro", Prompt: "Traga o resumo financeiro consolidado do período atual."},
		}
	case strings.Contains(p, "/contratos"):
		return []Suggestion{
			{Label: "Contratos ativos", Prompt: "Liste os contratos ativos ou pendentes de assinatura."},
			{Label: "Modelos de contrato", Prompt: "Liste os templates de contrato disponíveis."},
			{Label: "Documentos vinculados", Prompt: "Mostre os documentos recentes vinculados a contratos."},
		}
	case strings.Contains(p, "/agenda"):
		return []Suggestion{
			{Label: "Próximos compromissos", Prompt: "Liste os próximos compromissos e visitas da minha agenda."},
			{Label: "Agendar visita", Prompt: "Agende uma nova visita ou reunião na agenda."},
			{Label: "Checar vistorias", Prompt: "Liste as próximas vistorias agendadas."},
		}
	case strings.Contains(p, "/manutencao") || strings.Contains(p, "/chamados") || strings.Contains(p, "/locacao"):
		return []Suggestion{
			{Label: "Vistorias agendadas", Prompt: "Liste as vistorias agendadas ou em andamento."},
			{Label: "Chamados abertos", Prompt: "Liste os chamados operacionais em aberto."},
			{Label: "Contratos de locação", Prompt: "Liste os contratos de locação ativos."},
		}
	default:
		return []Suggestion{
			{Label: "Resumir contexto", Prompt: "Resuma o contexto desta tela e sugira os próximos passos prioritários."},
			{Label: "Pipeline ativo", Prompt: "Mostre o status atual da Esteira Digital e propostas em aberto."},
			{Label: "Minha agenda", Prompt: "Liste meus próximos compromissos e visitas."},
		}
	}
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
	now := time.Now()
	h.cache.mu.Lock()
	defer h.cache.mu.Unlock()
	if len(h.cache.m) >= maxSuggestionsCacheEntries {
		for k, entry := range h.cache.m {
			if now.After(entry.expiresAt) {
				delete(h.cache.m, k)
			}
		}
		if len(h.cache.m) >= maxSuggestionsCacheEntries {
			var oldestKey string
			var oldestExp time.Time
			for k, entry := range h.cache.m {
				if oldestKey == "" || entry.expiresAt.Before(oldestExp) {
					oldestKey = k
					oldestExp = entry.expiresAt
				}
			}
			if oldestKey != "" {
				delete(h.cache.m, oldestKey)
			}
		}
	}
	h.cache.m[key] = suggestionsCacheEntry{expiresAt: now.Add(ttl), suggestions: suggestions}
}

func (h *SuggestionsHandler) generateSuggestions(
	ctx context.Context,
	screenLabel string,
	screenPath string,
	entity string,
	entityID string,
	role string,
	permission string,
	tools []services.DeepseekTool,
) ([]Suggestion, error) {
	if h.deepseek == nil {
		return nil, errors.New("deepseek client not configured")
	}

	toolLines := compactToolsForSuggestions(screenPath, entity, tools)
	toolText := "Ferramentas disponíveis: nenhuma"
	if len(toolLines) > 0 {
		toolText = "Ferramentas disponíveis:\n" + strings.Join(toolLines, "\n")
	}

	system := services.DeepseekMessage{
		Role: "system",
		Content: "Você gera sugestões curtas e acionáveis para a Suitee Intelligence.\n" +
			"Retorne somente um JSON válido no formato:\n" +
			"{\"suggestions\":[{\"label\":\"...\",\"prompt\":\"...\"}]}\n" +
			"Regras:\n" +
			"- 3 a 5 sugestões.\n" +
			"- label curto (2-4 palavras).\n" +
			"- prompt em pt-BR, sem emojis, sem cumprimentos.\n",
	}
	entityHint := ""
	if strings.TrimSpace(entity) != "" || strings.TrimSpace(entityID) != "" {
		entityHint = "\nEntidade aberta: " + strings.TrimSpace(entity) + " (id: " + strings.TrimSpace(entityID) + ")"
	}
	user := services.DeepseekMessage{
		Role: "user",
		Content: "Tela: " + screenLabel + "\nPath: " + strings.TrimSpace(screenPath) + entityHint + "\n" +
			"Contexto de usuário:\n" +
			"- role: " + strings.TrimSpace(role) + "\n" +
			"- permission: " + strings.TrimSpace(permission) + "\n\n" +
			toolText + "\n\n" +
			"Instruções:\n" +
			"- Sugestões devem mapear para ações que as ferramentas disponíveis suportam para esta tela/entidade.\n" +
			"- Não invente capacidades.\n" +
			"- Não mencione nomes de ferramentas no texto (ex.: get_*, search_*, update_*). Escreva a intenção do usuário.\n" +
			"- Evite verbos genéricos como \"buscar\" no label. Prefira verbos como: Liste, Mostre, Resuma, Compare, Agende, Filtre.\n" +
			"- Cada prompt deve ser uma instrução direta e específica em pt-BR.\n",
	}

	msg, _, err := h.deepseek.ChatNoTools(ctx, []services.DeepseekMessage{system, user}, 420)
	if err != nil {
		return nil, err
	}

	raw := strings.TrimSpace(msg.Content)
	raw = strings.TrimPrefix(raw, "```")
	raw = strings.TrimSuffix(raw, "```")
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

func compactToolsForSuggestions(screenPath, entity string, tools []services.DeepseekTool) []string {
	keywords := suggestionDomainKeywords(screenPath, entity)
	var prioritized, fallback []string
	for _, t := range tools {
		name := strings.TrimSpace(t.Function.Name)
		desc := truncateRunes(strings.TrimSpace(t.Function.Description), maxSuggestionToolDescRunes)
		if name == "" || desc == "" {
			continue
		}
		line := "- " + name + ": " + desc
		if matchesAnyKeyword(strings.ToLower(name), keywords) {
			prioritized = append(prioritized, line)
		} else {
			fallback = append(fallback, line)
		}
	}
	if len(prioritized) == 0 {
		if len(fallback) > maxSuggestionToolsInPrompt {
			return fallback[:maxSuggestionToolsInPrompt]
		}
		return fallback
	}
	if len(prioritized) > maxSuggestionToolsInPrompt {
		return prioritized[:maxSuggestionToolsInPrompt]
	}
	return prioritized
}

func suggestionDomainKeywords(screenPath, entity string) []string {
	p := strings.ToLower(strings.TrimSpace(screenPath))
	e := strings.ToLower(strings.TrimSpace(entity))
	switch {
	case e == "lead" || strings.Contains(p, "/leads"):
		return []string{"lead", "matched", "propert", "deal", "appointment", "help"}
	case e == "property" || strings.Contains(p, "/imoveis"):
		return []string{"propert", "owner", "inspection", "lead", "appointment", "deal", "help"}
	case e == "deal" || strings.Contains(p, "/esteira"):
		return []string{"deal", "checklist", "contract", "document", "lead", "propert", "help"}
	case e == "contract" || strings.Contains(p, "/contratos") || strings.Contains(p, "/documentos"):
		return []string{"contract", "document", "deal", "inspection", "charge", "transfer", "help"}
	case strings.Contains(p, "/financeiro") || strings.Contains(p, "/inadimplencia"):
		return []string{"financial", "charge", "transaction", "transfer", "invoice", "fiscal", "broker", "help"}
	case strings.Contains(p, "/agenda"):
		return []string{"appointment", "lead", "propert", "deal", "inspection", "help"}
	case strings.Contains(p, "/manutencao") || strings.Contains(p, "/chamados") || strings.Contains(p, "/locacao"):
		return []string{"inspection", "ticket", "contract", "propert", "charge", "lead", "help"}
	default:
		return nil
	}
}

func matchesAnyKeyword(target string, keywords []string) bool {
	for _, kw := range keywords {
		if strings.Contains(target, kw) {
			return true
		}
	}
	return false
}

func truncateRunes(s string, max int) string {
	runes := []rune(s)
	if len(runes) <= max {
		return s
	}
	return strings.TrimSpace(string(runes[:max])) + "..."
}
