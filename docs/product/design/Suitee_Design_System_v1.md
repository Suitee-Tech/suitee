# Suitee — Design System & Token Specification

**Referência visual v1.0 · Março 2026 — instruções operacionais revisadas em 26/09/2026**

A implementação atual, os caminhos canônicos e as regras executáveis estão em
[Design system operacional](../../../toka/src/shared/tokens/README.md).
Os valores históricos abaixo são referência de marca; os tokens CSS e o
`ThemeContext` definem o comportamento efetivo do produto.
CRM Imobiliário com Inteligência Artificial

---

## Logo & Ícone

| Logo completo | Ícone isolado |
|:---:|:---:|
| ![Suitee Logo](logo.png) | ![Suitee Icon](apple-touch-icon.png) |

- **Logo oficial:** `logo.png` — uso em headers, páginas de marketing, documentos.
- **Ícone isolado:** `apple-touch-icon.png` / `favicon.ico` — uso em favicons, avatars, app icons.
- O produto utiliza gênero masculino em português: **"o Suitee"**.

---

## 1. Brand Overview

O Suitee é um CRM imobiliário com inteligência artificial para o mercado brasileiro. A identidade visual transmite confiança, tecnologia e modernidade, com uma estética "photo-forward" inspirada no Nubank — tipografia limpa, imagens de pessoas reais e experiência mobile-first.

### Design Principles

| Princípio | Descrição |
|---|---|
| **Clarity** | Interfaces limpas com forte hierarquia visual. Todo elemento tem um propósito. |
| **Trust** | Tons de verde transmitem segurança e profissionalismo no mercado imobiliário. |
| **Intelligence** | Elementos de IA usam gradiente animado (`#00BABC` → `#1B8F5B` → `#00E6C3`). |
| **Accessibility** | Contraste mínimo WCAG AA em todos os textos e componentes interativos. |

---

## 2. Color Palette

### Primary Colors

| Swatch | Nome | Hex | Token |
|---|---|---|---|
| 🟩 | Green Flag | `#1C905B` | `--primary` |
| 🟢 | Dark Green | `#064E3B` | `--primary-dark` |
| 🟩 | Medium Green | `#059669` | `--primary-medium` |
| 🟢 | Light Green | `#D1FAE5` | `--primary-light` |

### AI Gradient Colors

| Nome | Hex | Posição |
|---|---|---|
| Teal AI | `#00BABC` | `gradient-start` |
| Green AI | `#1B8F5B` | `gradient-mid` |
| Mint AI | `#00E6C3` | `gradient-end` |

Uso: `linear-gradient(135deg, #00BABC, #1B8F5B, #00E6C3)`

### Neutral & UI Colors

| Nome | Hex | Token |
|---|---|---|
| Background | `#F6F5EC` | `--background` |
| Foreground | `#1E293B` | `--foreground` |
| Card | `#FFFFFF` | `--card` |
| Muted | `#F5F5DC` | `--muted` |

### Semantic Colors

| Nome | Hex | Token |
|---|---|---|
| Destructive | `#DC2626` | `--destructive` |
| Border | `#E5E7EB` | `--border` |
| Accent | `#D1FAE5` | `--accent` |
| Ring / Focus | `#1C905B` | `--ring` |

---

## 3. Typography

**Fonte primária:** Inter (Google Fonts)
**Fallback:** `system-ui, sans-serif`

### Type Scale

| Token | Tamanho | Line Height | Letter Spacing | Weight | Classe |
|---|---|---|---|---|---|
| Display | 4.5rem (72px) | 1.05 | -0.03em | 700 | `text-display` |
| Display SM | 2.75rem (44px) | 1.08 | -0.02em | 700 | `text-display-sm` |
| Heading | 3rem (48px) | 1.12 | -0.02em | 600 | `text-heading` |
| Heading SM | 1.75rem (28px) | 1.2 | -0.01em | 600 | `text-heading-sm` |
| Body LG | 1.125rem (18px) | 1.7 | — | 400 | `text-body-lg` |
| Body | 1rem (16px) | 1.7 | — | 400 | `text-body` |

### Available Weights

`300` Light · `400` Regular · `500` Medium · `600` SemiBold · `700` Bold · `800` ExtraBold · `900` Black

---

## 4. Spacing & Border Radius

### Spacing System

Baseado na escala de 4px do Tailwind CSS. Container centralizado com padding responsivo:

| Contexto | Valor | Descrição |
|---|---|---|
| Container default | `1rem` (16px) | Mobile padding |
| Container sm | `1.5rem` (24px) | Tablet padding |
| Container lg | `2rem` (32px) | Desktop padding |
| Max width | `1280px` | Breakpoint `2xl` |

### Border Radius

Variável base: `--radius = 1rem (16px)`

| Token | Cálculo | Valor | Classe |
|---|---|---|---|
| `lg` | `var(--radius)` | 16px | `rounded-lg` |
| `md` | `calc(var(--radius) - 2px)` | 14px | `rounded-md` |
| `sm` | `calc(var(--radius) - 4px)` | 12px | `rounded-sm` |

---

## 5. Components

### Button

Componente base com CVA (class-variance-authority). Suporta composição via `asChild` (Radix Slot).

| Variant | Classes | Uso |
|---|---|---|
| `default` | `bg-primary text-primary-fg` | CTA principal, formulários |
| `destructive` | `bg-destructive text-destr-fg` | Ações destrutivas |
| `outline` | `border-input bg-background` | Ação secundária |
| `secondary` | `bg-secondary text-sec-fg` | Ação terciária |
| `ghost` | `hover:bg-accent` | Navegação, ícones |
| `link` | `text-primary underline` | Links inline |

**Sizes:** `default` (h-10 px-4) · `sm` (h-9 px-3) · `lg` (h-11 px-8) · `icon` (h-10 w-10)

### Ação que coleta dados × confirmação crítica (regra vinculante)

Uma única superfície para **formulário** e uma única para **confirmação**. A mesma
ação não pode aparecer com duas UX no produto (ex.: baixa abrindo AlertDialog em
uma tela e painel em outra).

| Situação | Superfície obrigatória |
|---|---|
| Coleta qualquer dado (valor, data, método, destino, comprovante, motivo, observação) — inclusive baixa de cobrança, baixa de lançamento, comprovante de ordem de pagamento e repasse | **Painel lateral direito padrão** |
| Confirmação de ação crítica/destrutiva **sem** coleta de dados (cancelar, estornar, aprovar em lote, excluir) | `ConfirmDialog` / `AlertDialog` |

- Painel padrão: `toka/src/shared/components/finance/FinancialActionPanel.tsx`
  (shell: cabeçalho com ícone/título/subtítulo, corpo rolável em `PanelSection`,
  rodapé fixo com Cancelar + ação primária ligada por `formId`, erro com
  `role="alert"`, safe-area no mobile). Comprovante sempre pelos campos
  compartilhados `lancamentos/ProofAttachmentFields.tsx` + `useProofUpload`
  + `useProofPolicy`.
- `ConfirmDialog`/`AlertDialog` **nunca** substituem formulário: não são o lugar
  de capturar comprovante, valor ou motivo de baixa.
- Fluxo de comprovante não pode importar `ui/alert-dialog` diretamente — regra
  verificada por `pnpm lint:design` (`proof-flow-in-alert-dialog`).
- Confirmação crítica pode existir **dentro** de um fluxo de painel (ex.:
  cancelar a ordem enquanto o painel está aberto): o painel conduz o fluxo e o
  `ConfirmDialog` confirma o passo destrutivo.

### Responsividade: truncar sem estourar o painel

Todo texto longo que precisa conviver com um botão ao lado (seletor com o nome
completo + ação de remover, por exemplo) vive numa linha flex. Nessa linha, o
invólucro flexível precisa de **`min-w-0`** junto com `flex-1`: sem ele o item
não encolhe abaixo do próprio conteúdo (`min-width: auto`), o `truncate` nunca
age e o painel lateral ganha rolagem horizontal no mobile — o sintoma medido no
seletor de imóvel da agenda (206px de estouro em 375px de viewport).

Regra prática: `flex-1 min-w-0` no invólucro, `truncate` no texto e `shrink-0`
no ícone/ação. A verificação vive em `toka/e2e/calendar-portal-ux.spec.ts`
("seletor de imóvel com rótulo longo não gera overflow horizontal"), que mede a
caixa de cada elemento contra a borda do painel nos dois viewports.

### Identificação semântica em listas e seletores

Nunca apresente um identificador técnico como rótulo principal. Em qualquer lista,
card ou dropdown, o item é identificado pelo que uma pessoa reconhece — no
negócio: imóvel, cliente, tipo, valor e etapa; no imóvel: título + código; no
lead: nome + papel. O id serve para busca e para o link, não para o rótulo.

- Rótulo do negócio: `shared/lib/deals/dealOptionLabel.ts` (imóvel como título;
  complemento com tipo · cliente · valor · etapa; `display_id` ou `#<8 chars>`
  só como último recurso, quando não há nada semântico). A busca usa o mesmo
  texto normalizado (sem acentos e com espaço comum no lugar do espaço não
  separável do formatador de moeda) — cobrindo cliente, imóvel e valor.
- O dropdown de negócio da agenda é o caso de referência: antes exibia
  `display_id || id` e, sem `display_id`, o operador via um UUID.
- Verificação: `dealOptionLabel.test.ts` (unidade) e o e2e da agenda
  ("dropdown de negócio identifica o negócio em vez de mostrar o UUID").

### Listas de seleção com busca no celular

Um dropdown flutuante ancorado ao campo é frágil com o teclado virtual aberto:
no iOS a viewport de **layout** não encolhe (só a visual), então o conteúdo é
posicionado para uma faixa que na prática está sob o teclado e as opções ficam
intocáveis — "o teclado cobre a área impedindo a seleção".

Regra: em tela pequena (`< 640px`) a lista abre como **painel fixo no topo da
área visível**, com altura máxima = viewport visível (tela menos a altura
coberta pelo teclado), busca no topo e lista rolável dentro dele. O teclado
cobre apenas a parte de baixo e qualquer opção continua alcançável. No desktop o
dropdown ancorado ao campo segue como está.

Implementação: `shared/ui/searchable-select.tsx` (usado por todo
`SelectField searchable` — contrato, profissional, conta, composição) com
`useVisibleViewportHeight`/`useIsSmallScreen` de
`shared/hooks/useVisualViewportInset.ts`. Verificação em
`toka/e2e/inspection-suppliers.spec.ts` ("seletor com busca permanece
selecionável com o teclado aberto"), que simula o teclado encolhendo apenas a
viewport visual e exige o último item alcançável.

### Galeria de fotos do imóvel (detalhe no portal)

A foto é o ativo principal da decisão do cliente, então a galeria precisa ser
navegável e ampliável — e não um enfeite que ocupa a primeira dobra.

- A caixa da foto e a faixa de miniaturas são elementos **separados**: a altura
  fixa (e o `overflow-hidden`) vale só para a foto. Quando as miniaturas ficam
  dentro da caixa alta, elas são cortadas e o cliente nunca as alcança.
- Toda foto é acessível por três caminhos: arraste/setas, miniatura (ou ponto na
  tela cheia) e **tela cheia** (toque na foto ou botão "Ampliar"), onde a imagem
  usa `object-contain` e o contador/legenda seguem visíveis.
- Um gesto horizontal é arraste (troca de foto) e **não** abre a tela cheia; o
  toque abre. O contador (`n/N`) fica no canto oposto à legenda, sem colidir com
  selos de compatibilidade — selo sobre a foto vai para o canto que o contador
  não usa, e o mesmo número não aparece duas vezes na tela.
- Implementação: `apps/portal/components/PropertyGallery.tsx`. Verificação:
  `PropertyGallery.test.tsx` (toque abre, arraste não abre, uma foto não tem
  contador/miniaturas, sem foto mostra o estado de preparação) e
  `e2e/portal-deal-tracking.spec.ts` (miniatura clicável e tela cheia).

### Valor do imóvel: negociação × anúncio

O detalhe do imóvel no portal do cliente **não anuncia** preço de venda ou
aluguel do cadastro. Quem conduz valor é a negociação, e o número que vale para
o cliente é o do negócio (tela de acompanhamento); mostrar o preço de anúncio ali
abre divergência entre o que ele vê e o que está sendo negociado. O preço
continua nas telas de vitrine/busca, onde a comparação é o objetivo.

### AI Elements

Elementos relacionados à IA recebem tratamento visual especial:

- **Gradiente animado:** `linear-gradient(135deg, #00BABC, #1B8F5B, #00E6C3)`
- **Animação "living glow"** (pulse/breathing), sem rotação
- A palavra **"smart"** exibe preenchimento com gradiente animado
- Cards de IA possuem bordas arredondadas com gradiente
- Componentes: `SuiteeAnimatedIcon` (ícone animado) e `SuiteeAISmallIcon` (uso inline)

---

## 6. Animations & Transitions

### Keyframes

| Nome | Descrição | Duração |
|---|---|---|
| `accordion-down` | `height: 0` → `var(--radix-accordion-content-height)` | 0.2s ease-out |
| `accordion-up` | `height: var(...)` → `0` | 0.2s ease-out |
| `fade-up` | `opacity:0 translateY(30px)` → `opacity:1 translateY(0)` | 0.7s ease-out forwards |

### Scroll Animation Hook

`useScrollAnimation` — hook customizado com Intersection Observer para animações de entrada baseadas em scroll. Usado em seções de conteúdo para efeito fade-up.

### UI Transitions

Todos os componentes interativos utilizam `transition-colors` do Tailwind para hover/focus suave. Scroll behavior: `smooth` (global no `html`).

---

## 7. Dark Mode

Sistema suporta dark mode via classe `.dark` no root element (gerenciada pelo `ThemeContext`). Todos os tokens possuem variantes dark:

| Token | Light | Dark | Descrição |
|---|---|---|---|
| `--background` | `#F6F5EC` | `#0D1117` | Background principal |
| `--foreground` | `#1E293B` | `#F2F2F2` | Texto principal |
| `--primary` | `#1C905B` | `hsl(160, 84%, 45%)` | Primária (mais brilhante no dark) |
| `--card` | `#FFFFFF` | `hsl(222, 47%, 8%)` | Background de cards |
| `--muted` | `hsl(55, 40%, 95%)` | `hsl(220, 15%, 15%)` | Elementos sutis |
| `--border` | `#E5E7EB` | `hsl(220, 15%, 18%)` | Bordas |

---

## 8. File Structure & Assets

### Tokens & Configuração

| Arquivo | Descrição |
|---|---|
| `src/index.css` | CSS variables (design tokens), temas light/dark |
| `tailwind.config.ts` | Extensões Tailwind, tipografia, cores, animações |

### UI Components (shadcn/ui)

Todos em `src/components/ui/`. Baseados em Radix UI com CVA + Tailwind styling:

`accordion` · `alert` · `alert-dialog` · `avatar` · `badge` · `button` · `calendar` · `card` · `carousel` · `checkbox` · `collapsible` · `command` · `context-menu` · `dialog` · `drawer` · `dropdown-menu` · `form` · `hover-card` · `input` · `label` · `menubar` · `navigation-menu` · `pagination` · `popover` · `progress` · `radio-group` · `resizable` · `scroll-area` · `select` · `separator` · `sheet` · `sidebar` · `skeleton` · `slider` · `sonner` · `switch` · `table` · `tabs` · `textarea` · `toast` · `toggle` · `toggle-group` · `tooltip`

### Assets

| Arquivo | Uso |
|---|---|
| `logo.png` | Logo completo com nome |
| `apple-touch-icon.png` | Ícone isolado (touch icon) |
| `favicon.ico` | Ícone para navegador |
| `hero-person.jpg` | Imagem principal do hero |
| `carousel-*.jpg` | 6 imagens do carrossel de features |
| `avatar-*.jpg` | 3 avatares de depoimentos |
| `og-image.jpg` | Imagem de compartilhamento social (Open Graph) |

---

## 9. Complete CSS Token Reference

Todos os tokens são definidos como variáveis CSS em formato HSL (sem a função `hsl()`) e consumidos via `hsl(var(--token))` no Tailwind.

| Tipo | Token | Valor (Light) | Descrição |
|---|---|---|---|
| Color | `--background` | `53 33% 95%` | Page background |
| Color | `--foreground` | `222 47% 11%` | Main text |
| Color | `--primary` | `152 68% 34%` | Green flag |
| Color | `--primary-foreground` | `0 0% 100%` | Text on primary |
| Color | `--primary-dark` | `163 94% 16%` | Dark sections |
| Color | `--primary-medium` | `160 96% 30%` | Medium green |
| Color | `--primary-light` | `149 80% 90%` | Soft background |
| Color | `--secondary` | `55 40% 95%` | Alternating sections |
| Color | `--muted` | `55 40% 95%` | Subtle elements |
| Color | `--muted-foreground` | `220 9% 46%` | Secondary text |
| Color | `--accent` | `149 80% 90%` | Mint highlight |
| Color | `--destructive` | `0 84% 60%` | Errors and alerts |
| Color | `--border` | `220 13% 91%` | Borders |
| Color | `--ring` | `152 68% 34%` | Focus ring |
| Layout | `--radius` | `1rem` | Base border radius |

---

*Suitee Design System v1.0 — Março 2026*
