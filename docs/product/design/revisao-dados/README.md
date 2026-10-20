# Revisão de dados — estudo de UX

**Contexto:** esteira de Documentos (Suitee/Toca), revisão de campos preenchidos pelo cliente e campos extraídos por OCR de documento.
**Data:** 19/10/2026.
**Pergunta:** como o operador revisa, corrige e valida dados antes de gravá-los na parte — com evidência, prioridade e segurança?

![Mockup da revisão unificada](mockup-revisao.png)

## 1. Resumo executivo

Hoje existe um diálogo de revisão de OCR, mas ele é **escondido**, **não mostra o documento** e **não cobre os campos preenchidos no formulário**. Os valores de formulário vão direto para a parte e o item é aprovado/rejeitado no checklist sem uma tela que mostre o que o cliente enviou.

A proposta é uma **central de revisão** com dois níveis:

1. **Fila de revisões pendentes** na aba Documentos, agrupada por parte, com risco (divergências, baixa confiança, formulário, falha de OCR).
2. **Workspace de revisão** em tela cheia: documento à esquerda, campos à direita, agrupados por risco, com decisão campo a campo e ações de aplicar, aprovar ou solicitar correção.

O workspace preserva todas as capacidades do diálogo atual e adiciona o que falta: documento ao lado, grupos por risco, “manter atual” explícito, campos ausentes/inválidos, revisão de formulário e próximo passo claro.

**Dependência importante:** o backend **não guarda um snapshot da submissão do formulário**. Os valores vão para a party e não há registro imutável do que o cliente enviou. A fase 1 consegue revisar o **valor atual da parte + proveniência**; para auditoria fiel do formulário é necessário persistir a submissão (fase 2).

## 2. O que existe hoje (fatos do código)

### 2.1 Diálogo de OCR

`toka/src/shared/components/ReviewExtractedDataDialog.tsx`

- Abre em `ExpandableSidePanel` (`defaultSize="lg"`, `expandedSize="2xl"`).
- Só lista campos de OCR com `value` não vazio (`fields.filter((f) => f.value.trim() !== "")`); campos ausentes somem.
- Cada campo tem: checkbox de aceite, label, chip de confiança (`high`/`medium`/`low`), valor editável, valor atual da party e aviso de divergência, validação de CPF/CNPJ e `evidence` truncada.
- Campos de alta confiança e validação diferente de `invalid` vêm pré-selecionados.
- Ações: “Validar todos de alta confiança” e “Aplicar (N)”; ao aplicar, chama `dealService.applyExtractedFields`, fecha o painel e refaz a consulta.
- Título: “Revisar dados identificados pela IA”. Não há nome do documento, da parte, nem preview.
- Acesso: bloco “Dados identificados pela IA” em `DocumentationTab`, que só aparece quando `extractionDocs.length > 0`.

### 2.2 Contrato de dados de OCR

`toka/src/shared/services/document.service.ts`

```ts
DocumentDTO.extraction?: {
  status, error, fields[], overall_confidence, model,
  ocr_provider, ocr_confidence, applied_party_id,
  duration_ms, extracted_at
}

ExtractedFieldDTO = {
  name, label?, target?, value, raw_value?,
  evidence?, confidence, tier, source,
  validation_status, validation_message?, applied?
}
```

Há `file_url`, `file_type` e um `DocumentViewerDialog` já usado na esteira. `ExtractionStatus` cobre `pending | processing | completed | failed | empty`.

### 2.3 Campos preenchidos pelo cliente

- `ChecklistItemDTO` tem `request_mode: "upload" | "form"` e `requested_fields` (key, label, type, required).
- No Portal, o cliente preenche os campos; o backend grava direto na party (`Name`, `Document`, `BirthDate`, `Phone`, `CustomFields`) e, quando todos os obrigatórios existem, muda o item para `UPLOADED`, sem arquivo (`toca-deal/internal/services/deal_portal_service.go`).
- `PartyDTO.field_provenance` registra `source` (`ocr | ai | manual | validated`), `confidence`, `document_id`, `validated_by/at`, `updated_at` (`toka/src/shared/services/deal.service.ts`).
- **Não existe snapshot por item** com os valores enviados, data e autor. O valor da party é mutável; se outra pessoa editar depois, a revisão não consegue provar o que o cliente enviou.

### 2.4 Aprovação do item

- O operador aprova/rejeita o item no checklist (`updateChecklistItemStatus`), separado da aplicação dos campos de OCR.
- Formulário e OCR, portanto, têm hoje dois caminhos desconectados: aplicar dados (OCR) e aprovar item (checklist).

## 3. Diagnóstico

| # | Problema | Impacto |
|---|---|---|
| 1 | **Revisão escondida** no bloco de IA, sem fila | O operador não sabe o que está pendente; revisões ficam para trás |
| 2 | **Só OCR** | Campos preenchidos no formulário não têm tela de revisão; o item é aprovado sem ver os valores |
| 3 | **Sem documento ao lado** | A evidência é um trecho truncado; não dá para conferir no PDF/imagem, página ou contexto |
| 4 | **Sem priorização** | Alta, média e baixa confiança ficam na mesma lista; divergências não vêm primeiro |
| 5 | **Decisão ambígua** | Checkbox + input; não existe “manter atual” ou “ignorar” explícito; divergência é só um aviso |
| 6 | **Estados incompletos** | Campos vazios são filtrados; não há “não identificado”, “inválido” bloqueando apply ou correção por campo |
| 7 | **Fluxo quebrado** | Aplicar campos e aprovar o documento são passos separados, sem próximo passo claro |
| 8 | **Sem auditoria do formulário** | Não há snapshot da submissão; a origem “cliente/portal” não existe no enum de proveniência |
| 9 | **Acessibilidade e responsividade** | Painel lateral denso, sem estratégia mobile; documento em outro diálogo |

## 4. Usuários e trabalhos

**Operador de documentação / analista** (primário)
- Ver o que a IA leu e confirmar/corrigir antes de gravar.
- Conferir os campos que o cliente preencheu e aprovar o item.
- Priorizar divergências e baixa confiança.
- Pedir correção com contexto, sem perder o documento de vista.

**Gestor / operações**
- Enxergar fila, idade e risco; auditar decisões.

**Cliente**
- Enviar documento/formulário e receber uma correção clara.

## 5. Princípios

1. **Evidência primeiro**: documento (ou formulário) ao lado da decisão, não atrás de outro clique.
2. **Triagem por risco**: divergências e baixa confiança primeiro; alta confiança em lote.
3. **Decisão por campo**: usar, manter, editar ou ignorar — nunca sobrescrever em silêncio.
4. **Uma central de revisão**: OCR e formulário no mesmo lugar, com a origem sempre visível.
5. **Honestidade da origem**: OCR ≠ formulário ≠ valor atual da party. Não chamar valor atual de “o que o cliente enviou” sem snapshot.
6. **Auditoria**: o que foi aplicado, por quem, quando e com qual evidência.
7. **Divulgação progressiva**: resumo → grupos → detalhe do campo.
8. **Sem becos sem saída**: campo ausente, inválido ou documento ilegível têm ação (preencher, solicitar, rejeitar).

## 6. Arquitetura da informação

### 6.1 Entrada: fila de revisões

Na aba **Documentos**, acima do checklist, um bloco **“Revisões pendentes”** com:

- contagem e risco: “3 pendentes · 2 divergências · 1 baixa confiança”;
- filtros: Pendentes / Divergências / Baixa confiança / Formulário / Falha de OCR;
- linhas com parte, documento/fonte, idade e CTA **Revisar**;
- “Ver todas” para a fila completa.

A fila pode ser derivada dos documentos com `extraction_status` e dos itens `form` em `UPLOADED`; não exige endpoint novo na fase 1.

**Unidade recomendada: a parte.** Os campos de formulário são da parte e o OCR grava na parte; agrupar por parte evita revisar a mesma pessoa em telas diferentes. Na fase 1, se a agregação for custosa, a mesma tela funciona por documento/item, mantendo a parte no cabeçalho.

### 6.2 Workspace de revisão

Tela cheia (ou rota), três zonas:

```
┌──────────────────────────────────────────────────────────────────────┐
│ ← Revisões   Revisão de dados        OCR concluído · 92%             │
│              Extrato do FGTS · Comprador — Fernando Pessoa           │
│                              Salvar rascunho  Solicitar correção  X  │
├───────────────────────────────┬──────────────────────────────────────┤
│ Documento | Formulário |      │ Campos para revisar                  │
│ Dados atuais                  │ 12 campos · 2 divergências · ...     │
│                               │ [Todos] [Divergências] [Baixa] ...   │
│  ┌─────────────────────────┐  │ ┌──────────────────────────────────┐ │
│  │                         │  │ │ Divergências (2)                 │ │
│  │   PDF / imagem          │  │ │ Nome  OCR 96%  [Usar][Manter]    │ │
│  │   página 1/3            │  │ │ CPF   OCR 88%  [Usar][Manter]    │ │
│  │                         │  │ ├──────────────────────────────────┤ │
│  │                         │  │ │ Baixa confiança (1)              │ │
│  └─────────────────────────┘  │ ├──────────────────────────────────┤ │
│  Evidência: “Nome: ...”       │ │ Formulário do cliente (2)        │ │
│                               │ ├──────────────────────────────────┤ │
│                               │ │ Alta confiança (7)  [Aceitar]    │ │
│                               │ └──────────────────────────────────┘ │
├───────────────────────────────┴──────────────────────────────────────┤
│ 8 de 12 campos selecionados          Cancelar   Aplicar 8 campos     │
└──────────────────────────────────────────────────────────────────────┘
```

**Coluna de evidência**
- Abas **Documento** / **Formulário do cliente** / **Dados atuais**.
- Documento: preview com página, zoom e navegação; reusa o viewer existente.
- Formulário: visão somente leitura dos campos solicitados e valores; se houver snapshot, mostra o snapshot; senão, o valor atual da parte + proveniência.
- Dados atuais: party com proveniência por campo (IA, manual, validado).

**Coluna de decisão**
- Cabeçalho: contagem, confiança geral, barra segmentada por risco, filtros.
- Grupos, nesta ordem:
  1. **Divergências** — OCR diverge do valor atual; decisão obrigatória.
  2. **Baixa confiança** — `medium`/`low`; revisão recomendada.
  3. **Formulário do cliente** — campos de `request_mode=form`; aprovar/editar.
  4. **Não identificados** — campos solicitados/esperados sem valor; preencher ou solicitar.
  5. **Alta confiança** — colapsado; “Aceitar todos” quando não há divergência/invalidez.
- Rodapé fixo: “N de M selecionados”, Cancelar, **Aplicar N campos**.

**Cabeçalho**
- Parte + documento/fonte; status de OCR; confiança geral.
- Ações: Salvar rascunho (opcional), **Solicitar correção**, fechar.
- A aprovação do documento/item fica no fim do fluxo, com próximo passo explícito.

### 6.3 Anatomia do campo

| Elemento | Conteúdo |
|---|---|
| Seleção | checkbox “aplicar” (ou tri-estado Aplicar/Manter/Ignorar) |
| Identidade | label + badge de origem (`OCR`, `Formulário`, `Atual`) |
| Confiança | chip `high`/`medium`/`low` ou “Preenchido” |
| Valor | input editável do valor extraído/preenchido |
| Valor atual | valor da party, com destaque de divergência |
| Evidência | trecho do documento + página (quando houver); link “ver no documento” |
| Validação | CPF/CNPJ, obrigatório, mensagem; bloqueia apply |
| Ações | **Usar OCR** / **Manter atual** / **Editar** / **Ignorar**; no formulário: **Aprovar** / **Editar** / **Ignorar** |
| Estado | divergente, baixa confiança, inválido, ausente, aplicado |

**Semântica das ações**
- **Usar OCR / Aprovar**: seleciona o valor para aplicar; grava com proveniência validada.
- **Manter atual**: não aplica o extraído; mantém a party; registra a decisão.
- **Editar**: permite corrigir o valor antes de aplicar.
- **Ignorar**: não aplica e marca o campo como resolvido (não fica pendente).
- **Não identificado**: preencher manualmente ou solicitar ao cliente; não some da tela.

### 6.4 Ações do workspace

- **Aplicar N campos**: aplica somente os selecionados; usa o endpoint atual de OCR; para formulário, atualiza a party e/ou marca o item como aprovado (fase 2).
- **Aprovar documento**: aprova o item do checklist; separado do apply para evitar aprovação por engano, mas com próximo passo visível (“Campos aplicados. Aprovar documento?”).
- **Solicitar correção**: escolhe campos + motivo; item volta/rejeita e o cliente é notificado com contexto.
- **Salvar rascunho**: local na fase 1; backend na fase 2 (se necessário).
- **Cancelar**: descarta o rascunho e volta à fila.

### 6.5 Fila — linha

```
Fernando Pessoa · Comprador            OCR + Formulário
Extrato do FGTS                        2 divergências · 1 baixa confiança
há 2 h                                 [Revisar]
```

- Risco primeiro; idade como critério de desempate.
- Origem visível; não misturar OCR e formulário sem badge.
- Item de formulário sem arquivo: “Formulário · sem anexo”.

## 7. Mockup

O mockup em [mockup-revisao.png](mockup-revisao.png) mostra:

- workspace em tela cheia com **documento à esquerda** e **campos à direita**;
- resumo por risco e filtros;
- grupo **Divergências** primeiro, com “Usar OCR” / “Manter atual” / “Ignorar”;
- grupo **Baixa confiança**;
- grupo **Formulário do cliente** com valores e origem;
- **Alta confiança** colapsado com “Aceitar todos”;
- rodapé com “8 de 12” e “Aplicar 8 campos”.

**Nota de fidelidade:** o destaque amarelo no documento é o alvo de UX. O backend hoje entrega `evidence` em texto, sem bbox/página; na fase 1 o painel mostra o trecho e a página quando disponível; o destaque ancorado fica para a fase 3.

## 8. O que preserva do diálogo atual

| Capacidade atual | Onde fica no workspace |
|---|---|
| Label, valor, confiança (`tier`) | Card do campo |
| Valor atual da party + divergência | Coluna “Valor atual” + grupo Divergências |
| Validação de CPF/CNPJ | Validação no card; bloqueia apply |
| Evidência | Linha de evidência + painel do documento |
| Aceitar/editar campo | Checkbox + input + ações |
| “Validar todos de alta confiança” | Grupo Alta confiança → “Aceitar todos” |
| “Aplicar (N)” | Rodapé “Aplicar N campos” |
| CPF/CNPJ inválido | Estado inválido + mensagem |
| Documento | Aba Documento (viewer reutilizado) |
| Aprovar/rejeitar item | Ações do workspace (separadas, com próximo passo) |
| Formulário do cliente | Grupo Formulário + aba Formulário (novo) |

Nenhuma capacidade é removida; o diálogo atual pode ser substituído pelo workspace depois da fase 1.

## 9. Lacunas de backend

| Lacuna | Por que importa | Fase |
|---|---|---|
| **Snapshot da submissão do formulário** (item, party, valores, `requested_fields`, autor, data) | Sem isso, a revisão mostra o valor atual da party, não o que o cliente enviou; não há auditoria | 2 (essencial para formulário) |
| **Proveniência “cliente/portal”** no `FieldProvenance` (hoje `ocr/ai/manual/validated`) | Distinguir formulário de digitação manual | 2 |
| **bbox/página** no campo de OCR | Destacar o trecho no documento; hoje só há `evidence` textual | 3 |
| **Auditoria por campo** (quem aceitou/ignorou/editou) | Prova de revisão e métricas | 3 |
| **Endpoint de fila/contagens** | Evitar calcular no cliente; útil com volume | 2/3 |
| **Aplicar + aprovar** em uma transação | Reduzir cliques e estados intermediários | 2 |

**Fase 1 sem backend:** fila derivada + workspace de OCR + documento + grupos + decisões + apply atual. Para formulário, modo somente leitura com valor atual/proveniência, rotulado honestamente; edição/auditoria na fase 2.

## 10. Estados e casos de borda

- **OCR pendente/processando**: mostra status e “avisar quando terminar”; não abre revisão vazia.
- **OCR falhou**: mostra erro, “tentar novamente” e opção de revisão manual.
- **OCR vazio**: nenhum campo; “Nenhum campo identificado”; permitir preencher manualmente/solicitar.
- **Documento ilegível**: solicitar novo upload; motivo.
- **Sem party**: bloquear apply; explicar.
- **Campo inválido**: bloquear apply daquele campo; mensagem; não bloquear os demais.
- **Divergência**: exigir decisão (usar/manter) antes de considerar o campo resolvido.
- **Formulário sem snapshot**: rotular “valor atual da parte”; não afirmar “enviado pelo cliente” sem proveniência.
- **Item já aprovado**: somente leitura; reabrir exige permissão.
- **Duas pessoas revisando**: aviso de concorrência/versão; última gravação vence com auditoria (fase 3).
- **Muitos documentos**: seletor de documento na aba Documento.
- **Mobile**: abas Evidência/Campos; rodapé fixo; cards empilhados.

## 11. Métricas

- Tempo médio de revisão por documento/parte.
- % de campos de alta confiança aceitos em lote.
- % de divergências resolvidas com “manter atual” vs “usar OCR”.
- Taxa de correção pós-aprovação (campo aplicado errado).
- Backlog e idade média das revisões pendentes.
- % de formulários revisados antes da aprovação.
- Erros por tipo de campo (CPF, data, nome).

## 12. Fases

**Fase 0 — estudo e mockup** (este documento)
- Validar direção, unidade de revisão e prioridade.

**Fase 1 — workspace de OCR + fila** (frontend, ~2 sprints)
- Bloco “Revisões pendentes” na aba Documentos.
- Workspace com documento, grupos, filtros, decisões e apply atual.
- Preserva o diálogo atual até o workspace estar completo.
- Sem mudança de backend.

**Fase 2 — formulário + auditoria** (full-stack, ~1–2 sprints)
- Snapshot da submissão; proveniência “cliente/portal”.
- Grupo Formulário com aprovar/editar; correção por campo.
- Aprovação do item integrada ao fluxo; auditoria.
- Fila com contagens por parte.

**Fase 3 — evidência ancorada e escala**
- bbox/página no OCR; destaque no documento.
- Auditoria por campo, teclado, métricas, mobile, endpoint de fila.

## 13. Decisões pendentes

1. **Unidade da revisão:** parte (recomendado) ou documento/item na fase 1?
2. **Apply + aprovar:** separar (recomendado) ou combinar com confirmação?
3. **Snapshot do formulário:** implementar já na fase 1 ou aceitar a limitação de “valor atual” até a fase 2?
4. **bbox/página:** o provedor de OCR expõe coordenadas? Se não, a evidência textual é o limite.
5. **Permissões:** quem pode revisar, aplicar, aprovar e reabrir?
6. **Rascunho:** local ou persistido?

## 14. Próximo passo

Validar o estudo e o mockup. Se a direção estiver aprovada, implemento a **fase 1 no beta**: fila + workspace de OCR + documento + grupos + decisões + apply, sem tocar no backend e preservando o fluxo atual. A fase 2 (formulário com snapshot/auditoria) entra depois, com a dependência de backend explicitada.
