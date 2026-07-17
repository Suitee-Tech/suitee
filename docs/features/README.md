# Documentação de Features (BDD/Gherkin) — Suitee

> **Natureza:** especificação comportamental e cobertura documental, não prova automática de implementação. A situação técnica atual está no [diagnóstico](../ANALISE_DIAGNOSTICO.md); gaps ativos ficam no [TODO](../TODO.md).

Este diretório reúne a documentação comportamental da plataforma escrita em
[Gherkin](https://cucumber.io/docs/gherkin/) (PT-BR). O objetivo é descrever, do
ponto de vista da experiência entregue no frontend, **todas as funcionalidades
da plataforma** e seus principais casos de uso por perfil de usuário —
servindo de base para validação futura (QA + testes E2E).

> Documentos complementares
> - **[CATALOG.md](./CATALOG.md)** — inventário 100% das features da plataforma com status de cobertura BDD.
> - **[ROLES-MATRIX.md](./ROLES-MATRIX.md)** — matriz de 9 perfis funcionais × features (R/W/A/—).

---

## Convenções obrigatórias

### 1. Idioma — Português brasileiro

Todo arquivo `.feature` começa com a diretiva de idioma:

```gherkin
# lang: pt-BR
```

Use as palavras-chave em português: `Funcionalidade`, `Contexto`, `Cenário`,
`Esquema do Cenário`, `Exemplos`, `Dado`, `Quando`, `Então`, `E`, `Mas`.

### 2. Narrativa de persona

Após `Funcionalidade:`, descreva quem usa, o que quer e qual o valor:

```gherkin
Funcionalidade: <Nome da feature>
Como <persona / perfil>
Quero <intenção>
Para <valor de negócio>
```

### 3. Contexto (pré-condições)

Use `Contexto:` para fixar o que é verdadeiro para todos os cenários do arquivo
(rota acessada, usuário autenticado, permissões necessárias).

### 4. Sistema de tags hierárquico

Tags em três níveis, separadas por espaço, em letras minúsculas com `_` ou `-`:

```
@<categoria> @<subcategoria> @<perfil-ou-modificador>
```

- **Categoria** (fluxo): `@input`, `@submit`, `@navegacao`, `@filtros`, `@kanban`,
  `@drag-drop`, `@realtime`, `@integracao`, `@permissoes`, `@erro`, `@sucesso`,
  `@loading`, `@toggle`, `@visualizacao`, `@busca`, `@audit`.
- **Subcategoria** (estado/ação): `@validar`, `@email_valido`, `@email_invalido`,
  `@credenciais`, `@servidor`, `@rede`, `@clicksign`, `@websocket`, `@upload`,
  `@download`, `@assinatura`, `@reajuste`.
- **Perfil** (das 9 oficiais):
  `@admin`, `@gestor`, `@corretor`, `@operacoes`, `@financeiro`, `@marketing`,
  `@auditor`, `@parceiro`, `@cliente`.

Quando um cenário se aplica a vários perfis, liste todos: `@admin @gestor @corretor`.
Quando se aplica a todos os perfis logados, omita tag de perfil.

### 5. Status de cobertura (usado no [CATALOG.md](./CATALOG.md))

| Símbolo | Significado |
|---------|-------------|
| ✅ | Coberto — `.feature` com cenários detalhados (Dado/Quando/Então). |
| 🟡 | Piloto — `.feature` em **alto nível** (apenas linha `Cenário:` nomeada). |
| ⚪ | Pendente — feature ainda sem `.feature`. |

### 6. Alto nível vs detalhado

Esta rodada produz `.feature` em **alto nível**: apenas a linha do `Cenário:`
nomeando o comportamento, sem detalhar `Dado/Quando/Então`. O drill-down
(detalhamento dos passos, exemplos de payload, mensagens exatas) é feito em
rodadas posteriores, feature a feature, baseado neste alto nível.

Os arquivos legados em [auth/](./auth/), [home/](./home/), [leads/](./leads/) e
[onboarding/](./onboarding/) servem de **referência de padrão detalhado** —
veja por exemplo [auth/login.feature](./auth/login.feature) e
[leads/new-lead.feature](./leads/new-lead.feature).

### 7. Nomenclatura de arquivos

- kebab-case em inglês: `contract-detail.feature`, `properties-list.feature`.
- Um `.feature` por **rota ou agrupamento coeso** de comportamento.
- Subpasta por **módulo de produto** (esteira/, contratos/, imoveis/, portal/, …).
- Cada subpasta tem um `README.md` próprio com escopo, rotas cobertas,
  integrações relevantes e pendências de drill-down.

---

## Fontes de verdade

- Rotas e páginas: [toka/src/app/routes.tsx](../../toka/src/app/routes.tsx) e [toka/src/app/pages/](../../toka/src/app/pages/).
- Catálogo de perfis e permissões: [toka/src/lib/permissions/catalog.ts](../../toka/src/lib/permissions/catalog.ts).
- Componente de guard de UI: [toka/src/lib/permissions/Can.tsx](../../toka/src/lib/permissions/Can.tsx).

## Rodadas futuras (fora do escopo atual)

- Drill-down dos pilotos com `Dado/Quando/Então` detalhados.
- `.feature` para módulos pendentes (financeiro, locação, operações, comunicação, admin, roleta).
- Mapeamento `VALIDATION.md` (spec × código real) por feature — ver
  [auth/VALIDATION.md](./auth/VALIDATION.md) como referência de formato.
- Conexão dos cenários aos testes Playwright em [toka/e2e/](../../toka/e2e/).
