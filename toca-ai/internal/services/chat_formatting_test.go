package services

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

// ── sanitizeAssistantOutput ──────────────────────────────────────────────────

func TestSanitizeAssistantOutput_RemovesEmojis(t *testing.T) {
	in := "Olá! 🏠 Aqui está o relatório 📊 do mês."
	out := sanitizeAssistantOutput(in)
	assert.NotContains(t, out, "🏠", "emoji de casa deve ser removido")
	assert.NotContains(t, out, "📊", "emoji de gráfico deve ser removido")
	assert.Contains(t, out, "relatório", "texto útil deve permanecer")
}

func TestSanitizeAssistantOutput_EmptyInputReturnsEmpty(t *testing.T) {
	assert.Equal(t, "", sanitizeAssistantOutput(""))
	assert.Equal(t, "", sanitizeAssistantOutput("   "))
}

func TestSanitizeAssistantOutput_StripsGreetingBoilerplate(t *testing.T) {
	in := "Olá! Sou a Suitee IA.\nAqui está o resumo dos leads do mês."
	out := sanitizeAssistantOutput(in)
	assert.NotContains(t, strings.ToLower(out), "olá", "saudação deve ser removida")
	assert.Contains(t, out, "resumo dos leads", "conteúdo útil deve permanecer")
}

func TestSanitizeAssistantOutput_StripsCapabilitiesMenu(t *testing.T) {
	in := "Como posso ajudar?\n- Consultas de leads\n- Relatórios\nAqui estão seus dados."
	out := sanitizeAssistantOutput(in)
	assert.NotContains(t, strings.ToLower(out), "como posso ajudar")
	assert.NotContains(t, out, "Consultas de leads", "menu de capacidades deve ser removido")
}

func TestSanitizeAssistantOutput_PreservesNormalContent(t *testing.T) {
	in := "O corretor fechou 3 negócios no mês com valor total de R$ 450.000."
	out := sanitizeAssistantOutput(in)
	assert.Contains(t, out, "3 negócios")
	assert.Contains(t, out, "R$ 450.000")
}

func TestSanitizeAssistantOutput_StripsExecutableCodeBlocks(t *testing.T) {
	in := strings.Join([]string{
		"Não executo código.",
		"```python",
		"print(sum([2, 3, 5]))",
		"```",
		"```BASH",
		"rm -rf /",
		"```",
		"```suitee_a2ui",
		`[{"version":"1.0","surfaceId":"s1"}]`,
		"```",
		"```sql",
		"SELECT * FROM leads;",
	}, "\n")
	out := sanitizeAssistantOutput(in)
	assert.NotContains(t, out, "print(sum")
	assert.NotContains(t, out, "rm -rf")
	assert.NotContains(t, out, "SELECT * FROM leads")
	assert.Contains(t, out, blockedCodeBlockPlaceholder)
	assert.Contains(t, out, "```suitee_a2ui")
	assert.Contains(t, out, `"surfaceId":"s1"`)
	assert.Contains(t, out, "Não executo código.")
}

// ── humanizePropertyType ─────────────────────────────────────────────────────

func TestHumanizePropertyType_KnownTypes(t *testing.T) {
	cases := []struct{ in, want string }{
		{"apartment", "Apartamento"},
		{"APARTMENT", "Apartamento"},
		{"house", "Casa"},
		{"commercial", "Comercial"},
		{"land", "Terreno"},
		{"casa", "Casa"},
		{"apto", "Apartamento"},
	}
	for _, tc := range cases {
		got := humanizePropertyType(tc.in)
		assert.Equal(t, tc.want, got, "humanizePropertyType(%q)", tc.in)
	}
}

func TestHumanizePropertyType_UnknownPassthrough(t *testing.T) {
	got := humanizePropertyType("studio")
	assert.Equal(t, "studio", got)
}

// ── humanizeDealStage ────────────────────────────────────────────────────────

func TestHumanizeDealStage_AllStages(t *testing.T) {
	cases := []struct{ in, want string }{
		{"NEGOTIATION", "Negociação"},
		{"PROPOSAL", "Proposta"},
		{"ANALYSIS", "Análise"},
		{"CONTRACT", "Contrato"},
		{"CONVERTED", "Convertido"},
		{"CANCELLED", "Cancelado"},
		{"negotiation", "Negociação"}, // case-insensitive via ToUpper
	}
	for _, tc := range cases {
		got := humanizeDealStage(tc.in)
		assert.Equal(t, tc.want, got, "humanizeDealStage(%q)", tc.in)
	}
}

// ── humanizeDealType ─────────────────────────────────────────────────────────

func TestHumanizeDealType(t *testing.T) {
	assert.Equal(t, "Venda", humanizeDealType("SALE"))
	assert.Equal(t, "Locação", humanizeDealType("RENT"))
	assert.Equal(t, "BARTER", humanizeDealType("BARTER"))
}

// ── checklistStatusColor ─────────────────────────────────────────────────────

func TestChecklistStatusColor(t *testing.T) {
	cases := []struct{ in, want string }{
		{"APPROVED", "green"},
		{"REJECTED", "red"},
		{"UPLOADED", "yellow"},
		{"PENDING", "gray"},
		{"approved", "green"}, // case-insensitive
	}
	for _, tc := range cases {
		got := checklistStatusColor(tc.in)
		assert.Equal(t, tc.want, got, "checklistStatusColor(%q)", tc.in)
	}
}

// ── truncateToolResult ───────────────────────────────────────────────────────

func TestTruncateToolResult_ShortContentUnchanged(t *testing.T) {
	in := "resultado curto"
	out := truncateToolResult(in)
	assert.Equal(t, in, out)
}

func TestTruncateToolResult_LongContentTruncated(t *testing.T) {
	in := strings.Repeat("x", maxToolResultChars+100)
	out := truncateToolResult(in)
	assert.LessOrEqual(t, len(out), maxToolResultChars+200,
		"output deve ficar próximo do limite")
	assert.Contains(t, out, "truncado", "deve sinalizar o corte")
}

// ── formatCurrencyBRL ────────────────────────────────────────────────────────

func TestFormatCurrencyBRL_AlreadyFormatted(t *testing.T) {
	in := "R$ 60.000"
	out := formatCurrencyBRL(in)
	assert.Equal(t, in, out, "valor já formatado não deve ser alterado")
}

func TestFormatCurrencyBRL_ParsesFloat(t *testing.T) {
	out := formatCurrencyBRL("60000")
	assert.Contains(t, out, "60.000", "deve formatar em BRL com separadores")
}

func TestFormatCurrencyBRL_EmptyInput(t *testing.T) {
	assert.Equal(t, "", formatCurrencyBRL(""))
	assert.Equal(t, "", formatCurrencyBRL("   "))
}

// ── boolFromAny ──────────────────────────────────────────────────────────────

func TestBoolFromAny(t *testing.T) {
	assert.True(t, boolFromAny(true))
	assert.False(t, boolFromAny(false))
	assert.True(t, boolFromAny("true"))
	assert.True(t, boolFromAny("1"))
	assert.True(t, boolFromAny("yes"))
	assert.False(t, boolFromAny("false"))
	assert.True(t, boolFromAny(float64(1)))
	assert.False(t, boolFromAny(float64(0)))
	assert.False(t, boolFromAny(nil))
}

// ── firstString ─────────────────────────────────────────────────────────────

func TestFirstString_ReturnsFirstNonEmptyKey(t *testing.T) {
	m := map[string]any{
		"a": "",
		"b": "valor-b",
		"c": "valor-c",
	}
	got := firstString(m, "a", "b", "c")
	assert.Equal(t, "valor-b", got)
}

func TestFirstString_NilMapReturnsEmpty(t *testing.T) {
	assert.Equal(t, "", firstString(nil, "a", "b"))
}

func TestFirstString_MissingKeyReturnsEmpty(t *testing.T) {
	m := map[string]any{"x": "v"}
	assert.Equal(t, "", firstString(m, "a", "b"))
}

// ── ToolWritePermission ──────────────────────────────────────────────────────

func TestToolWritePermission_KnownToolReturnsPerm(t *testing.T) {
	perm, ok := ToolWritePermission("create_lead")
	assert.True(t, ok)
	assert.Equal(t, "leads:write", perm)
}

func TestToolWritePermission_ReadOnlyToolNotFound(t *testing.T) {
	_, ok := ToolWritePermission("get_lead")
	assert.False(t, ok, "ferramenta de leitura não deve estar no mapa de escrita")
}

func TestToolWritePermission_UnknownToolNotFound(t *testing.T) {
	_, ok := ToolWritePermission("tool_inexistente_xyz")
	assert.False(t, ok)
}

func TestHumanizeOperationalAndLeadStatus_FullPtBRCoverage(t *testing.T) {
	opCases := []struct{ in, want string }{
		{"ACCEPTED", "Aceito"},
		{"DECLINED", "Recusado"},
		{"REFUSED", "Recusado"},
		{"EXPIRED", "Expirado"},
		{"PARTIAL", "Parcial"},
		{"PROCESSING", "Processando"},
		{"RENEWED", "Renovado"},
		{"APPROVED", "Aprovado"},
		{"REJECTED", "Rejeitado"},
	}
	for _, tc := range opCases {
		assert.Equal(t, tc.want, humanizeOperationalStatus(tc.in), "humanizeOperationalStatus(%q)", tc.in)
	}

	leadCases := []struct{ in, want string }{
		{"NEW", "Novo"},
		{"CONTACTED", "Em contato"},
		{"QUALIFIED", "Qualificado"},
		{"VISIT_SCHEDULED", "Visita agendada"},
		{"PROPOSAL", "Proposta"},
		{"NEGOTIATION", "Negociação"},
		{"CONVERTED", "Convertido"},
		{"LOST", "Perdido"},
		{"DISQUALIFIED", "Desqualificado"},
		{"ACCEPTED", "Aceito"},
	}
	for _, tc := range leadCases {
		assert.Equal(t, tc.want, humanizeLeadStatus(tc.in), "humanizeLeadStatus(%q)", tc.in)
	}
}
