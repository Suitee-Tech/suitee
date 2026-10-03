package helpcorpus

import (
	"os"
	"path/filepath"
	"testing"
)

// escreve um corpus mínimo em disco para os testes.
func writeTestCorpus(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	manifest := `topics:
  - id: leads
    file: topicos/03-leads.md
    title: CRM de Leads
    summary: Captar, qualificar e converter leads.
    tags: [leads, captação]
    roles: [admin, corretor]
  - id: fiscal
    file: topicos/13-fiscal.md
    title: Fiscal e Relatórios
    summary: DIMOB, NFS-e e informes.
    tags: [fiscal, dimob]
    roles: [admin, financeiro]
`
	if err := os.WriteFile(filepath.Join(dir, "manifest.yaml"), []byte(manifest), 0o644); err != nil {
		t.Fatal(err)
	}
	leads := `---
title: CRM de Leads
summary: Captar, qualificar e converter leads.
tags: [leads, captação]
roles: [admin, corretor]
---
# CRM de Leads

## Passo a passo: cadastrar um lead
1. Clique em Novo lead e preencha o contato.
`
	fiscal := `---
title: Fiscal e Relatórios
summary: DIMOB, NFS-e e informes.
tags: [fiscal, dimob]
roles: [admin, financeiro]
---
# Fiscal e Relatórios

## Gerar DIMOB
1. Em Fiscal, clique em Gerar DIMOB.
`
	td := filepath.Join(dir, "topicos")
	if err := os.MkdirAll(td, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(td, "03-leads.md"), []byte(leads), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(td, "13-fiscal.md"), []byte(fiscal), 0o644); err != nil {
		t.Fatal(err)
	}
	return dir
}

func TestLoad(t *testing.T) {
	c, err := Load(writeTestCorpus(t))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if len(c.Topics) != 2 {
		t.Fatalf("esperava 2 tópicos, veio %d", len(c.Topics))
	}
	if c.Topics[0].ID != "leads" || c.Topics[0].Title != "CRM de Leads" {
		t.Fatalf("primeiro tópico inesperado: %+v", c.Topics[0])
	}
	if topic, ok := c.Topic("fiscal"); !ok || topic.Title != "Fiscal e Relatórios" {
		t.Fatalf("Topic(fiscal) inesperado: %+v ok=%v", topic, ok)
	}
	if _, ok := c.Topic("inexistente"); ok {
		t.Fatal("Topic(inexistente) deveria falhar")
	}
}

func TestSearchRanking(t *testing.T) {
	c, err := Load(writeTestCorpus(t))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	// "gerar dimob" deve ranquear o tópico fiscal primeiro.
	hits := c.Search("como eu gero o dimob", 5)
	if len(hits) == 0 {
		t.Fatal("busca deveria retornar resultados")
	}
	if hits[0].Topic.ID != "fiscal" {
		t.Fatalf("esperava fiscal em primeiro, veio %s", hits[0].Topic.ID)
	}
	// "cadastrar lead" deve ranquear leads.
	hits = c.Search("cadastrar lead", 5)
	if len(hits) == 0 || hits[0].Topic.ID != "leads" {
		t.Fatalf("esperava leads em primeiro, veio %+v", hits)
	}
	// Sem correspondência: vazio.
	if hits = c.Search("zzz qqq", 5); len(hits) != 0 {
		t.Fatalf("busca sem correspondência deveria ser vazia, veio %+v", hits)
	}
}

func TestExcerpt(t *testing.T) {
	c, err := Load(writeTestCorpus(t))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	hits := c.Search("dimob", 5)
	if len(hits) == 0 || hits[0].Excerpt == "" {
		t.Fatal("excerpt deveria vir preenchido")
	}
}
