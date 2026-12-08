package helpcorpus

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// helpers de fixture ──────────────────────────────────────────────────────────

// makeTempCorpus cria um corpus mínimo em t.TempDir() e retorna o dir.
func makeTempCorpus(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	manifest := `topics:
  - id: contratos
    file: topicos/contratos.md
    title: Contratos
    summary: Como gerenciar contratos.
    tags: [contratos, assinatura]
    roles: [admin, gestor]
  - id: leads
    file: topicos/leads.md
    title: CRM de Leads
    summary: Gestão de leads.
    tags: [leads, crm]
    roles: [admin, corretor]
  - id: financeiro
    file: topicos/financeiro.md
    title: Financeiro
    summary: Repasses e cobranças.
    tags: [financeiro, repasse, cobranca]
    roles: [admin]
`
	writeFile := func(name, content string) {
		t.Helper()
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	writeFile("manifest.yaml", manifest)
	writeFile("topicos/contratos.md", `---
title: Contratos
summary: Como gerenciar contratos.
tags: [contratos, assinatura]
roles: [admin, gestor]
---
# Contratos

Use esta seção para assinar e acompanhar contratos digitais.

## Como assinar

1. Acesse /contratos
2. Clique em "Assinar"
`)
	writeFile("topicos/leads.md", `---
title: CRM de Leads
summary: Gestão de leads.
tags: [leads, crm]
roles: [admin, corretor]
---
# CRM de Leads

Gerencie todos os leads recebidos de portais e campanhas.

## Roleta de leads

A roleta distribui leads automaticamente entre corretores.
`)
	writeFile("topicos/financeiro.md", `---
title: Financeiro
summary: Repasses e cobranças.
tags: [financeiro, repasse, cobranca]
roles: [admin]
---
# Financeiro

Registre pagamentos, cobranças e repasses para proprietários.
`)
	return dir
}

// ── parseFrontmatter ─────────────────────────────────────────────────────────

func TestParseFrontmatter_HappyPath(t *testing.T) {
	raw := "---\ntitle: Teste\nsummary: Um resumo\ntags: [a, b]\n---\nCorpo do arquivo."
	meta, body, err := parseFrontmatter(raw)
	if err != nil {
		t.Fatalf("parseFrontmatter: %v", err)
	}
	if meta["title"] != "Teste" {
		t.Errorf("title = %q, want %q", meta["title"], "Teste")
	}
	if meta["summary"] != "Um resumo" {
		t.Errorf("summary = %q", meta["summary"])
	}
	if !strings.Contains(body, "Corpo do arquivo.") {
		t.Errorf("body não contém o corpo: %q", body)
	}
}

func TestParseFrontmatter_MissingFrontmatterErrors(t *testing.T) {
	raw := "# Título sem frontmatter\n\nConteúdo."
	_, _, err := parseFrontmatter(raw)
	if err == nil {
		t.Fatal("deveria retornar erro quando frontmatter ausente")
	}
}

func TestParseFrontmatter_UnclosedDelimiterErrors(t *testing.T) {
	raw := "---\ntitle: Teste\n# sem fechamento"
	_, _, err := parseFrontmatter(raw)
	if err == nil {
		t.Fatal("deveria retornar erro quando frontmatter não fechado")
	}
}

// ── splitList ────────────────────────────────────────────────────────────────

func TestSplitList_CommaSeparated(t *testing.T) {
	got := splitList("leads, crm, portal")
	if len(got) != 3 {
		t.Fatalf("esperava 3 items, veio %d: %v", len(got), got)
	}
	if got[0] != "leads" || got[1] != "crm" || got[2] != "portal" {
		t.Errorf("resultado inesperado: %v", got)
	}
}

func TestSplitList_WithBrackets(t *testing.T) {
	got := splitList("[admin, gestor, corretor]")
	if len(got) != 3 {
		t.Fatalf("esperava 3 items, veio %d: %v", len(got), got)
	}
}

func TestSplitList_EmptyString(t *testing.T) {
	got := splitList("")
	if len(got) != 0 {
		t.Errorf("string vazia deve retornar slice vazio, veio %v", got)
	}
}

// ── LoadManifest ─────────────────────────────────────────────────────────────

func TestLoadManifest_ParsesTopic(t *testing.T) {
	dir := makeTempCorpus(t)
	topics, err := LoadManifest(dir)
	if err != nil {
		t.Fatalf("LoadManifest: %v", err)
	}
	if len(topics) < 3 {
		t.Fatalf("esperava ao menos 3 tópicos, veio %d", len(topics))
	}
	var contratos *Topic
	for i := range topics {
		if topics[i].ID == "contratos" {
			contratos = &topics[i]
		}
	}
	if contratos == nil {
		t.Fatal("tópico 'contratos' não encontrado no manifest")
	}
	if contratos.Title != "Contratos" {
		t.Errorf("title = %q", contratos.Title)
	}
	if len(contratos.Tags) == 0 {
		t.Error("tags não carregadas")
	}
	if len(contratos.Roles) == 0 {
		t.Error("roles não carregadas")
	}
}

func TestLoadManifest_MissingFileErrors(t *testing.T) {
	_, err := LoadManifest(t.TempDir()) // sem manifest.yaml
	if err == nil {
		t.Fatal("deveria retornar erro quando manifest.yaml ausente")
	}
}

// ── Load ─────────────────────────────────────────────────────────────────────

func TestLoad_CorpusHasAllTopics(t *testing.T) {
	dir := makeTempCorpus(t)
	c, err := Load(dir)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if len(c.Topics) != 3 {
		t.Fatalf("esperava 3 tópicos, veio %d", len(c.Topics))
	}
}

func TestLoad_TopicBodyStripsFrontmatter(t *testing.T) {
	dir := makeTempCorpus(t)
	c, err := Load(dir)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	topic, ok := c.Topic("contratos")
	if !ok {
		t.Fatal("tópico contratos não encontrado")
	}
	if strings.Contains(topic.Body, "summary:") {
		t.Error("frontmatter não deve aparecer no Body")
	}
	if !strings.Contains(topic.Body, "Contratos") {
		t.Error("corpo deve conter o título do tópico")
	}
}

func TestLoad_PlainHasNoMarkdown(t *testing.T) {
	dir := makeTempCorpus(t)
	c, err := Load(dir)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	for _, topic := range c.Topics {
		if strings.Contains(topic.Plain, "##") {
			t.Errorf("tópico %s: Plain contém cabeçalho markdown '##'", topic.ID)
		}
		if strings.Contains(topic.Plain, "**") {
			t.Errorf("tópico %s: Plain contém negrito markdown '**'", topic.ID)
		}
	}
}

// ── Corpus.Topic ─────────────────────────────────────────────────────────────

func TestCorpusTopic_ExistingID(t *testing.T) {
	dir := makeTempCorpus(t)
	c, err := Load(dir)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	topic, ok := c.Topic("leads")
	if !ok {
		t.Fatal("Topic('leads') deveria existir")
	}
	if topic.ID != "leads" {
		t.Errorf("ID = %q", topic.ID)
	}
}

func TestCorpusTopic_MissingIDReturnsFalse(t *testing.T) {
	dir := makeTempCorpus(t)
	c, err := Load(dir)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	_, ok := c.Topic("inexistente")
	if ok {
		t.Fatal("Topic de ID inexistente deveria retornar false")
	}
}

// ── Corpus.Search ─────────────────────────────────────────────────────────────

func TestCorpusSearch_ReturnsRelevantResult(t *testing.T) {
	dir := makeTempCorpus(t)
	c, err := Load(dir)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	hits := c.Search("assinar contrato", 3)
	if len(hits) == 0 {
		t.Fatal("busca por 'assinar contrato' deveria retornar resultados")
	}
	found := false
	for _, h := range hits {
		if h.Topic.ID == "contratos" {
			found = true
		}
	}
	if !found {
		t.Errorf("tópico 'contratos' deveria estar nos resultados de 'assinar contrato': %+v", hits)
	}
}

func TestCorpusSearch_ExcerptHasNoMarkdown(t *testing.T) {
	dir := makeTempCorpus(t)
	c, err := Load(dir)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	hits := c.Search("leads", 5)
	for _, h := range hits {
		for _, bad := range []string{"##", "**", "```"} {
			if strings.Contains(h.Excerpt, bad) {
				t.Errorf("excerpt de %q contém marcação %q: %s", h.Topic.ID, bad, h.Excerpt)
			}
		}
	}
}

func TestCorpusSearch_LimitRespected(t *testing.T) {
	dir := makeTempCorpus(t)
	c, err := Load(dir)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	hits := c.Search("a", 1)
	if len(hits) > 1 {
		t.Errorf("Search com limit=1 retornou %d resultados", len(hits))
	}
}

func TestCorpusSearch_EmptyQueryReturnsEmpty(t *testing.T) {
	dir := makeTempCorpus(t)
	c, err := Load(dir)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	hits := c.Search("", 5)
	if len(hits) > 0 {
		t.Errorf("busca vazia deveria retornar 0 resultados, veio %d", len(hits))
	}
}

// ── normalize e tokenize (funções internas) ──────────────────────────────────

// normalize faz apenas ToLower+Trim (sem remoção de acentos Unicode).
// O teste verifica o comportamento real: lowercasing.
func TestNormalize_LowercasesInput(t *testing.T) {
	got := normalize("Gestão de Imóveis")
	if got != "gestão de imóveis" {
		t.Errorf("normalize deveria fazer lowercase: got %q", got)
	}
	if strings.Contains(got, "G") || strings.Contains(got, "I") {
		t.Errorf("normalize não fez lowercase: %q", got)
	}
}

func TestNormalize_TrimsWhitespace(t *testing.T) {
	got := normalize("  leads  ")
	if got != "leads" {
		t.Errorf("normalize deveria fazer trim: got %q", got)
	}
}

func TestTokenize_SplitsWords(t *testing.T) {
	tokens := tokenize("roleta de leads")
	if len(tokens) == 0 {
		t.Fatal("tokenize deveria retornar tokens")
	}
	found := false
	for _, tok := range tokens {
		if tok == "roleta" {
			found = true
		}
	}
	if !found {
		t.Errorf("'roleta' deveria estar nos tokens: %v", tokens)
	}
}

func TestSearch_MatchesAccentedAndUnaccentedPortugueseTerms(t *testing.T) {
	corpus, err := Load(writeTestCorpus(t))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	accHits := corpus.Search("captação", 5)
	plainHits := corpus.Search("captacao", 5)
	if len(accHits) == 0 || len(plainHits) == 0 {
		t.Fatalf("expected hits for both accented and unaccented queries, got %d vs %d", len(accHits), len(plainHits))
	}
	if accHits[0].Topic.ID != plainHits[0].Topic.ID {
		t.Fatalf("expected top topic match %q == %q", accHits[0].Topic.ID, plainHits[0].Topic.ID)
	}
}
