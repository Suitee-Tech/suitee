# Guia Análise — diagnóstico e proposta de UX

**Contexto:** guia **Análise** da esteira digital (due diligence por parte) no drawer do negócio.
**Data:** 20/10/2026.
**Escopo:** diagnosticar a experiência atual e propor uma evolução **sem remover nenhuma função**.
**Tela de referência:** captura anterior ao ajuste 2×2 (o 2×2 já está no beta `7212ae80`).

![Tela atual da guia Análise](atual.webp)

---

## 1. Resumo executivo

A guia hoje **funciona**, mas comunica-se em quatro camadas visuais concorrentes:

1. resumo agregado;
2. grupos por papel;
3. card da parte com 4 critérios e evidências;
4. formulário “Dados da análise” abaixo dos cards.

O operador vê o mesmo dado duas vezes (valor no card + campo no formulário), recebe o rótulo **“Pendente” em três níveis diferentes** e não tem um **próximo passo** explícito. A evidência existe, mas é pobre: mostra só o nome do arquivo e um botão “Anexar” repetido quatro vezes.

A proposta organiza a guia em **três níveis**:

1. **Visão geral da análise** — status, progresso e pendências acionáveis.
2. **Partes** — uma linha compacta por parte, com os 4 critérios em chips e o status.
3. **Análise da parte** — um painel expansível (ou drawer) com os 4 critérios em 2×2, evidências e um rodapé fixo de salvar/aprovar.

Tudo o que existe hoje permanece; a mudança é de **hierarquia, agrupamento e clareza de status**, com quick wins de frontend antes de qualquer mudança de backend.

**Ganho esperado:** menos rolagem, menos duplicidade, mais clareza sobre “o que falta” e “o que já foi comprovado”, com o mesmo conjunto de funções.

---

## 2. O que existe hoje (fatos do código)

### 2.1 Visão agregada
`MultiPartyAnalysis` mostra:
- status agregado (`PENDING`, `APPROVED`, `REJECTED`);
- **Partes analisadas**;
- **Quesitos preenchidos** (`preenchidos / total`);
- **Evidências vinculadas** (documentos com parte + critério);
- texto “O status geral é derivado das análises individuais…”.

O status agregado é derivado dos status das partes (`AggregatedDueDiligence`): qualquer parte `REJECTED` reprova; qualquer `PENDING` mantém pendente; todas aprovadas aprovam.

### 2.2 Partes e critérios
- Partes agrupadas por papel (`Inquilino`, `Proprietário`, etc.), com contagem por papel e “X de Y quesitos preenchidos”.
- Cada parte tem um `PartyDueDiligenceCard` com:
  - nome, e-mail, “Parte principal”, status geral;
  - botão **Editar análise**;
  - 4 critérios: **Score, CND, Parecer, Renda**;
  - por critério: descrição, valor (ou “não informado”), contagem de evidências, lista de arquivos, abrir/remover, **Anexar evidência** (ou **Anexar comprovante** na Renda);
  - formatos PDF/DOC/DOCX/JPG/PNG, até 25 MB.

### 2.3 Edição
No caminho multi-parte, o botão **Editar análise** abre um formulário abaixo dos cards com:
- status geral da parte;
- Score Serasa;
- Situação da CND;
- Renda mensal (máscara BRL + validação);
- Parecer jurídico;
- **Salvar análise** / **Cancelar**.

No caminho legado (sem multi-parte), `AnalysisTab` tem um editor agregado separado (status, score, CND, parecer), sem Renda.

### 2.4 Evidências e documentos gerais
- Upload por critério grava `analysis_party_id` + `analysis_criterion` no documento (`score`, `cnd`, `legal_opinion`, `income`).
- Abrir usa URL pré-assinada; remover usa `documentService.delete`.
- “Documentos gerais da análise” tem upload, abrir, remover, contagem, estado vazio, erro e “Tentar novamente”.

### 2.5 Estados e tratamento de erro
- Loading de evidências; erro de carregamento com retry;
- upload com spinner e toast;
- erro de salvamento com `notifyApiError`;
- guarda contra respostas antigas (`useRequestScopeGuard`) e duplo clique;
- validação de renda (1 a 1.000.000) e bloqueio do salvar.

---

## 3. Diagnóstico

### 3.1 Hierarquia fraca: quatro camadas com o mesmo peso visual
Resumo, grupos, cards e formulário usam cartões, bordas e títulos parecidos. O olho não sabe onde começar. Em uma tela de análise, a ordem mental esperada é:

> **Qual é o status? → O que falta? → Onde eu resolvo?**

Hoje a tela responde “quais são os critérios” antes de responder “o que falta”.

**Impacto:** rolagem e leitura repetida; o operador precisa varrer os 4 cards para descobrir o que está pendente.

### 3.2 Edição fragmentada: card mostra, formulário edita
O valor do Score/CND/Parecer/Renda aparece no card e novamente no formulário. O formulário fica **abaixo** dos cards; em uma parte com 4 critérios + evidências, o “Salvar” fica longe do que foi editado. A evidência continua no card, separada do formulário.

**Impacto:** sensação de duplicidade, perda de contexto e risco de editar sem ver a evidência.

### 3.3 “Pendente” em três níveis sem distinção
- **Agregado:** “Pendente”.
- **Parte:** “Pendente”.
- **Critério:** “Pendente” (valor ausente) ou “Preenchido” (valor presente).

O selo do critério não é um status de aprovação: ele só indica se há valor. Um comprovante anexado sem valor continua “Pendente”; um valor preenchido sem evidência fica “Preenchido”. O operador não consegue responder “este critério foi aceito?”.

**Impacto:** falsa sensação de conclusão e dificuldade de auditoria.

### 3.4 Progresso não acionável
“Quesitos preenchidos 0/8” conta **valores**, não evidências nem aprovações. “Evidências vinculadas 0” é um número separado. Não há lista de pendências, filtro ou CTA “resolver”.

**Impacto:** o número informa, mas não orienta.

### 3.5 Evidência pobre
A lista mostra apenas o nome do arquivo. Não há:
- tipo/tamanho/data;
- miniatura/preview;
- estado do upload;
- arrastar e soltar;
- distinção visual entre “comprovante anexado” e “comprovante validado”.

O botão “Anexar” é repetido 4 vezes por parte, com o mesmo peso.

**Impacto:** o operador não sabe se o arquivo certo foi anexado sem abrir um por um; o suporte gasta tempo.

### 3.6 Densidade e repetição
Cada card repete: ícone, título, descrição, selo, caixa de valor, “Evidências”, contagem, caixa vazia, botão e ajuda de formato. Em 4 colunas, a descrição quebra em muitas linhas; o 2×2 melhorou, mas a repetição continua.

**Impacto:** a tela fica longa e cara de ler, principalmente com 2+ partes.

### 3.7 Ações e próximo passo
- **Editar análise** é um toggle; o formulário aparece abaixo.
- Não há “Salvar” fixo enquanto se edita.
- Não há “Aprovar parte” explícito; o status é um select no formulário.
- Não há “Ver pendências” nem “Concluir análise”.
- Não há ação em lote.

**Impacto:** o operador precisa descobrir o fluxo; o fechamento da análise depende de rolagem e memória.

### 3.8 Documentos gerais separados
“Documentos gerais da análise” é uma seção própria, com a instrução “Para Score, CND, Parecer ou Renda…”. É útil, mas fica distante do contexto da parte e compete com os cards.

**Impacto:** dúvida sobre onde anexar cada coisa.

### 3.9 Mobile e acessibilidade
- No mobile os 4 critérios viram uma coluna e o formulário fica muito longo.
- Os labels de status/score/CND/parecer são visuais; a renda já tem `label` associado.
- O input de arquivo é oculto e acionado por botão; funciona, mas não há drag-and-drop nem anúncio de progresso.
- Cores de status têm texto, o que é bom; falta `aria-live` para o resultado do upload/salvamento.

**Impacto:** uso no celular é lento; leitores de tela não recebem feedback do upload.

### 3.10 Terminologia inconsistente
“Quesito”, “critério”, “evidência”, “comprovante”, “análise”, “due diligence”, “Score Serasa” vs “Score”, “Situação da CND”. O mesmo conceito aparece com nomes diferentes.

**Impacto:** curva de aprendizado e ruído de comunicação.

### 3.11 Resumo do diagnóstico (prioridade)

| # | Problema | Severidade | Impacto principal |
|---|---|---|---|
| 1 | Edição fragmentada (card + formulário) | Alta | Duplicidade e perda de contexto |
| 2 | “Pendente” ambíguo em 3 níveis | Alta | Falsa conclusão / auditoria |
| 3 | Progresso não acionável | Alta | Operador não sabe o próximo passo |
| 4 | Evidência pobre (só nome) | Média-Alta | Conferência lenta e suporte |
| 5 | Hierarquia fraca / repetição | Média | Leitura longa |
| 6 | Ações escondidas / sem rodapé fixo | Média | Fluxo lento e erros |
| 7 | Documentos gerais distantes | Média | Dúvida de onde anexar |
| 8 | Mobile / acessibilidade | Média | Uso no celular |
| 9 | Terminologia | Baixa | Ruído |

---

## 4. Proposta

### 4.1 Princípios

1. **Uma parte, quatro critérios, uma decisão.**
2. **Status explícito em cada nível** — agregado, parte e critério.
3. **A evidência mora no critério** — não em uma seção separada.
4. **O próximo passo está sempre visível** — pendências, salvar, aprovar.
5. **Aditivo, não destrutivo** — todas as funções atuais continuam existindo.

### 4.2 Arquitetura da informação (3 níveis)

**Nível 1 — Visão geral da análise**
- Status agregado.
- Progresso: partes, critérios preenchidos, evidências.
- **Pendências** (ex.: “3 critérios sem valor · 2 sem evidência”).
- CTA “Ver pendências” / “Concluir análise”.
- Lista de partes por papel, em linhas compactas.

**Nível 2 — Parte**
- Linha/cartão compacto:
  - nome, papel, “Parte principal”, status;
  - 4 chips: Score, CND, Parecer, Renda (com ícone de valor/evidência);
  - progresso “2/4”;
  - CTA “Abrir análise”.
- Expansível ou drawer; a parte não “explode” a tela inteira.

**Nível 3 — Análise da parte**
- Cabeçalho: parte, status, progresso, “Aprovar parte”/“Reprovar”.
- 4 critérios em **2×2** (já ajustado).
- Cada critério:
  - valor formatado;
  - status do critério (ver 4.5);
  - evidências com tipo, tamanho, data e ações;
  - **Anexar comprovante**;
  - edição inline do valor.
- Rodapé fixo: **Salvar** (quando houver alteração), **Cancelar**, **Aprovar parte**.

### 4.3 Wireframe — visão geral

```
┌ Análise ─────────────────────────────────────────────────────────────┐
│ Devido diligência agregada                    [Pendente]             │
│ 2 partes · 0/8 critérios · 0 evidências                              │
│ ▓▓▓▓░░░░░░░░░░░░  0/8                                                │
│ Pendências: 8 sem valor · 8 sem evidência      [Ver pendências]      │
├ Inquilino ───────────────────────────────────────────────────────────┤
│ Lana del Rey   [Pendente]   0/4   Score ○  CND ○  Parecer ○  Renda ○ │
│                                              [Abrir análise]         │
├ Proprietário ────────────────────────────────────────────────────────┤
│ ...                                                                  │
├ Documentos gerais da análise (3)                              [▸]    │
└──────────────────────────────────────────────────────────────────────┘
```

### 4.4 Wireframe — análise da parte

```
┌ Análise — Lana del Rey ──────────────────────────────────────────────┐
│ Inquilino · [Pendente] · 0/4 critérios · 0 evidências                │
│ [Score ○] [CND ○] [Parecer ○] [Renda ○]                              │
│                                                                      │
│ ┌ Score ───────────────┐  ┌ CND ─────────────────┐                  │
│ │ [Pendente]           │  │ [Pendente]           │                  │
│ │ Score: —             │  │ Situação: —          │                  │
│ │ Evidências 0         │  │ Evidências 0         │                  │
│ │ [Anexar comprovante] │  │ [Anexar comprovante] │                  │
│ └──────────────────────┘  └──────────────────────┘                  │
│ ┌ Parecer ─────────────┐  ┌ Renda ───────────────┐                  │
│ │ ...                  │  │ R$ —                 │                  │
│ └──────────────────────┘  └──────────────────────┘                  │
│                                                                      │
│ [Cancelar]                                   [Salvar] [Aprovar parte]│
└──────────────────────────────────────────────────────────────────────┘
```

### 4.5 Status do critério

O backend hoje só tem status **da parte**. Para não perder função, a proposta é **aditiva**:

**Fase 1/2 (frontend, sem backend):**
- `Sem valor` (cinza) — não preenchido;
- `Preenchido` (âmbar) — valor presente, sem evidência;
- `Com evidência` (azul) — evidência anexada;
- `Completo` (verde) — valor + evidência.
- O status geral da parte continua no select (Pendente/Aprovado/Reprovado).

**Fase 3 (backend, opcional):**
- `pending | in_review | approved | rejected | waived` por critério;
- `reviewed_by`, `reviewed_at`, `notes`;
- aprovação/rejeição por critério;
- status agregado derivado dos critérios (com fallback para o status atual).

Isso preserva o status global e adiciona granularidade sem quebrar o fluxo.

### 4.6 Evidência

Cada item da lista deve mostrar:
- ícone por tipo (PDF/imagem);
- nome truncado com tooltip;
- **tamanho** e **data**;
- status do upload (enviando/concluído/erro);
- ações **Abrir** e **Remover**;
- opção **arrastar e soltar** na área do critério;
- `aria-live` para anunciar “comprovante anexado” / “falha ao anexar”.

### 4.7 Fluxos

**Primeira análise**
1. Visão geral mostra “0/8” e “Ver pendências”.
2. Operador abre a parte.
3. Preenche os 4 valores (edição inline).
4. Anexa comprovantes por critério.
5. Salva; status do critério vira “Completo”.
6. “Aprovar parte” quando os 4 estiverem completos (ou com confirmação se faltar algo).

**Edição**
- Valores editáveis no próprio critério; sem formulário duplicado.
- Salvar fixo no rodapé; “Cancelar” restaura.
- Evidências continuam disponíveis durante a edição.

**Anexar**
- Botão no critério; drag-and-drop; validação de tipo/tamanho; progresso; erro com retry.

**Aprovar**
- Ação explícita no cabeçalho/rodapé; confirmação se houver pendência; status agregado recalculado.

### 4.8 Estados

- **Vazio:** “Nenhum critério preenchido. Comece pelo Score ou anexe um comprovante.” + CTA.
- **Carregando:** skeletons por card, sem bloquear a tela inteira.
- **Erro de evidências:** banner com “Tentar novamente” (já existe).
- **Erro de salvamento:** inline no rodapé + toast.
- **Sem parte:** manter o bloqueio atual (“Parte não identificada”).
- **Sem permissão:** desabilitar edição com explicação.

### 4.9 Mobile

- Visão geral compacta.
- Partes em accordion; ao abrir, os 4 critérios em 1 coluna.
- Rodapé fixo com Salvar/Aprovar.
- Evidências colapsadas por critério para reduzir rolagem.
- Alvos de toque ≥ 44 px.

### 4.10 Acessibilidade

- `label`/`htmlFor` em todos os campos (Renda já tem).
- `aria-invalid` + `aria-describedby` nos erros (Renda já tem).
- `aria-live="polite"` para upload/salvamento.
- Status com texto + cor (já).
- Foco visível e ordem de tabulação: status → valores → evidências → rodapé.
- Botões de ícone com `aria-label`.

### 4.11 Copy sugerida

| Hoje | Proposta |
|---|---|
| Quesitos preenchidos | **Critérios preenchidos** |
| Evidências vinculadas | **Comprovantes anexados** |
| Anexar evidência | **Anexar comprovante** (quando for comprovante) |
| Editar análise | **Abrir análise** / **Editar** |
| Dados da análise | **Preencher análise** |
| Pendente (critério) | **Sem valor** / **Preenchido** / **Completo** |
| Documentos gerais da análise | **Documentos de apoio** |
| Due Diligence agregada | **Resumo da análise** |

### 4.12 O que NÃO muda (funções preservadas)

- Status agregado e status por parte.
- Grupos por papel e contagem por papel.
- Edição de score, CND, parecer, renda e status.
- Upload/abrir/remover evidência por critério.
- Documentos gerais: upload/abrir/remover/retry.
- Formatos e limite de 25 MB.
- URL pré-assinada e visualizador.
- Estados de loading/erro/retry.
- Validação de renda e máscara BRL.
- Guarda de requisições e prevenção de duplo clique.
- Caminho legado (single-party) com editor agregado.

---

## 5. Matriz de preservação de funções

| # | Função atual | Onde fica na proposta | Status |
|---|---|---|---|
| 1 | Ver status agregado | Nível 1 — cabeçalho | Preservada |
| 2 | Ver partes analisadas | Nível 1 — contador + lista | Preservada |
| 3 | Ver critérios preenchidos | Nível 1 — progresso + por parte | Preservada |
| 4 | Ver evidências vinculadas | Nível 1 — contador + por critério | Preservada |
| 5 | Ver grupos por papel | Nível 1 — seções por papel | Preservada |
| 6 | Ver contagem/progresso por papel | Cabeçalho do grupo | Preservada |
| 7 | Ver nome/e-mail/parte principal | Linha da parte | Preservada |
| 8 | Ver status da parte | Linha + cabeçalho do painel | Preservada |
| 9 | Editar status da parte | Rodapé/cabeçalho do painel | Preservada |
| 10 | Editar Score | Critério Score (inline) | Preservada |
| 11 | Editar CND | Critério CND (inline) | Preservada |
| 12 | Editar Parecer | Critério Parecer (inline) | Preservada |
| 13 | Editar Renda (BRL + validação) | Critério Renda (inline) | Preservada |
| 14 | Ver valor por critério | Card do critério | Preservada |
| 15 | Anexar evidência por critério | Card do critério | Preservada |
| 16 | Abrir evidência | Lista de evidências | Preservada |
| 17 | Remover evidência | Lista de evidências | Preservada |
| 18 | Ver contagem de evidências | Card do critério | Preservada |
| 19 | Documentos gerais: upload | Seção “Documentos de apoio” | Preservada |
| 20 | Documentos gerais: abrir | Seção “Documentos de apoio” | Preservada |
| 21 | Documentos gerais: remover | Seção “Documentos de apoio” | Preservada |
| 22 | Documentos gerais: retry | Seção “Documentos de apoio” | Preservada |
| 23 | Loading/erro de evidências | Skeletons + banner | Preservada |
| 24 | Erro de salvamento | Inline + toast | Preservada |
| 25 | Limite de 25 MB / formatos | Validação no upload | Preservada |
| 26 | Visualizador pré-assinado | Modal existente | Preservada |
| 27 | Duplo clique / resposta antiga | Guards existentes | Preservada |
| 28 | Caminho legado single-party | Editor agregado mantido | Preservada |
| 29 | Renda no caminho legado | **Adicionar** ao editor agregado | Lacuna atual |

> A única lacuna encontrada é o **editor agregado legado** (single-party) não ter Renda. A proposta inclui adicioná-la para que “sem perder função” também valha nesse caminho.

---

## 6. Fases

### Fase 0 — já no beta
- 2×2 dos critérios.
- Máscara BRL + validação da Renda.
- Renda com comprovante.

### Fase 1 — quick wins (frontend, sem backend)
1. Cabeçalho da parte compacto com progresso e chips dos 4 critérios.
2. Lista de pendências na visão geral + “Ver pendências”.
3. Evidência com tipo, tamanho, data e `aria-live`.
4. Empty state guiado.
5. Copy/terminologia.
6. Rodapé fixo de salvar no formulário atual (antes do drawer).
7. Renda no editor agregado legado.

**Esforço:** pequeno/médio. **Risco:** baixo. **Sem migração.**

### Fase 2 — painel da parte (frontend)
1. Drawer/expansão por parte com 4 critérios 2×2.
2. Edição inline dos valores.
3. Rodapé fixo Salvar/Aprovar.
4. Evidências e upload no mesmo painel.
5. Mobile em accordion.
6. Manter o editor agregado legado.

**Esforço:** médio. **Risco:** médio (regressão de fluxo). **Sem migração.**

### Fase 3 — status por critério (backend, opcional)
1. Status por critério + revisor/data.
2. Aprovação/rejeição por critério.
3. Status agregado derivado dos critérios.
4. Auditoria/histórico.
5. Ações em lote e métricas.

**Esforço:** alto. **Risco:** médio. **Migração:** sim (aditiva).

---

## 7. Métricas de sucesso

- Tempo para preencher os 4 critérios de uma parte.
- % de critérios com valor **e** evidência.
- % de análises aprovadas sem retrabalho.
- Cliques até anexar um comprovante.
- Taxa de erro/retry de upload.
- Conclusão no mobile.
- Suporte: “onde anexo?” / “o que falta?”.

---

## 8. Riscos e mitigação

| Risco | Mitigação |
|---|---|
| Perder funções no drawer | Matriz acima + testes de regressão dos 29 itens |
| Nested drawer dentro do deal | Preferir expansão inline; drawer full-screen se necessário |
| Status por critério quebrar agregado | Fase 3 aditiva, com fallback para o status atual |
| Mobile piorar | Accordion + rodapé fixo + teste em 390 px |
| Evidência obrigatória bloquear aprovação | Aviso + confirmação, não bloqueio rígido na Fase 1 |

---

## 9. Decisões pendentes

1. **Status por critério** entra na Fase 3 ou já na Fase 2 (com campo local)?
2. **Evidência obrigatória** para aprovar a parte ou apenas aviso?
3. **Quem aprova** (permissão) e se há aprovação em lote.
4. **Drawer** vs **expansão inline** no drawer do negócio.
5. **Renda** também no editor agregado legado (recomendado: sim).
6. **Dispensar critério** (waived) é necessário?

---

## 10. Próximo passo recomendado

Validar esta proposta e implementar a **Fase 1** no beta — é frontend, sem migração, e resolve os três problemas de maior impacto (hierarquia, progresso acionável e evidência legível) sem tocar no fluxo de aprovação.
