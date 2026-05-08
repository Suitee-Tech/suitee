# Design Tokens

Centralized visual constants for the Suitee frontend. This module is the single
source of truth for colors, radii, shadows, typography and z-index — both as
**Tailwind classes** and as **TypeScript constants**.

```
toka/src/app/tokens/
├── index.ts      ← runtime constants + Tailwind class lookups
├── types.ts      ← public types (StatusTone, RadiusToken, ...)
└── README.md     ← this file
```

The CSS variables that back these tokens live in:

- `toka/src/styles/tailwind.css` — declares HSL triples in `:root` and `.dark`
- `toka/src/styles/theme.css` — exposes them as Tailwind v4 `@theme` colors so
  utility classes like `bg-status-ok` exist

## Two layers, two rules

The platform has two parallel theming layers. Knowing which is which is the
core mental model:

| Layer | Examples | Tenant-customizable? | Where it comes from |
|---|---|---|---|
| **Brandable** | `--primary`, `--color-primary-{50..950}`, `--accent` | ✅ Yes (white-label) | `ThemeContext` reads `AppearanceSettings` from the backend and writes to the DOM at runtime |
| **Fixed** | `--status-ok`, `--stage-contract`, `--shadow-token-md`, `--radius-lg`, `text-caption` | ❌ No (uniform across all tenants) | Defined statically in `styles/tailwind.css` and `styles/theme.css` |

**Rule of thumb**: if the value carries semantic meaning that should mean the
same thing for every imobiliária ("erro" is always rose, "concluído" is always
emerald), it belongs in the fixed layer. Brand identity (the imobiliária's
primary color) belongs in the brandable layer.

## Usage in JSX (preferred)

Use Tailwind utility classes. They're statically extracted at build time and
work with autocomplete.

```tsx
import { Badge } from "@/app/components/ui/badge";

<Badge variant="success">Aprovado</Badge>
<Badge variant="critical">Rejeitado</Badge>

// Status-aware containers
<div className="bg-status-warning-soft text-status-warning border-status-warning/20 rounded-lg p-3">
  Documento pendente de revisão
</div>

// Centralized elevation + radius
<section className="bg-card border border-border rounded-lg shadow-token-sm p-4">…</section>
```

## Usage in TS (when you need the value)

Use the `tokens` object when a CSS class won't do the job — for example in a
chart, an inline SVG, or a dynamic style prop.

```ts
import { tokens } from "@/app/tokens";

const dotColor = isResolved ? tokens.color.status.ok.solid : tokens.color.status.pending.solid;
// → "hsl(var(--status-ok))" / "hsl(var(--status-pending))"

<svg><circle fill={dotColor} r={4} /></svg>
```

## Migration cheat sheet

When migrating an old hardcoded class, find the closest semantic intent and
swap to the token equivalent:

| Hardcoded (old) | Semantic token (new) |
|---|---|
| `bg-emerald-50 text-emerald-700 border-emerald-200` | `bg-status-ok-soft text-status-ok border-status-ok/20` |
| `bg-amber-50 text-amber-700` | `bg-status-warning-soft text-status-warning` |
| `bg-rose-50 text-rose-700 border-rose-100` | `bg-status-critical-soft text-status-critical border-status-critical/20` |
| `bg-blue-50 text-blue-700` | `bg-status-info-soft text-status-info` |
| `bg-slate-100 text-slate-600 border-slate-200` | `bg-muted text-muted-foreground border-border` |
| `bg-emerald-500` (status dot) | `bg-status-ok` |
| `bg-amber-500` | `bg-status-warning` |
| `bg-rose-500` | `bg-status-critical` |
| `text-[10px]` | `text-micro` |
| `text-[11px]` | `text-caption` |
| `text-[13px]` | `text-label` |
| `text-[15px]` | `text-title` |
| `text-[17px]` | `text-title-lg` |
| `text-[22px]` | `text-section` |
| `shadow-sm` (default Tailwind) | `shadow-token-sm` |

## Esteira pipeline stages

Pipeline stages have their own dedicated tokens because each stage has
semantic identity, not just a color:

| Stage | Token | Default color (light) |
|---|---|---|
| Em Negociação | `bg-stage-negotiation` | slate |
| Proposta | `bg-stage-proposal` | blue |
| Análise | `bg-stage-analysis` | amber |
| Contrato | `bg-stage-contract` | purple |
| Concluído | `bg-stage-converted` | emerald |
| Perdido | `bg-stage-cancelled` | rose |

## Adding a new variant

For a new `Badge` variant, follow the CVA pattern — extend `badgeVariants` in
`toka/src/app/components/ui/badge.tsx`. Reference status tokens via Tailwind
classes (never hex values):

```ts
processing:
  "border-status-info/20 bg-status-info-soft text-status-info",
```

## Outstanding migration debt

Snapshot after the second migration pass:

**Completed migration:**
- All UI base components in `components/ui/*` (button, badge, card, alert, surface).
- All esteira side panels (EsteiraDealDetails, PartiesPanel, AuditTrailPanel, PanelPrimitives).
- All portal pages (PortalDashboard, PortalDealDetail, PortalMenu, PortalChamados, PortalFinance, PortalBuscar, PortalNotifications, PortalLeads, PortalState, DealStageStepper, DealPartiesSection).
- BoardView kanban — leads funnel using stage tokens for universal outcomes.
- Top admin hardcoded pages: Settings (75 → 5), Rentals (41 → 5), Empresas (34 → 29), Messages (59 → 49).
- Typography migrations: `text-[10px..22px]` → semantic scale (`text-micro` … `text-section`).

**Remaining patterns** (kept intentionally — not raw token regressions):

1. **`dark:hover:bg-slate-700` style overrides** (~30 occurrences). These are
   redundant with the token system because `bg-muted` already has its own
   `.dark` value. Cleanup PR can simply delete the `dark:` overrides.
2. **JS-driven dark/light pairs** like `dark ? "bg-emerald-900/50" : "bg-emerald-100"`.
   Pattern usually appears in Empresas.tsx and similar pages. The clean fix is to
   stop branching on `dark` from JS and let the `.dark` CSS selector handle it
   via tokens — but that's a separate refactor in those files' theming logic.
3. **Pages not yet touched** (visible in `grep -rcE "bg-(slate|emerald|...)-[0-9]+"`):
   DocumentsTab (71), Finance (69), LeadDetails (51), PropertyDetails (34),
   LeadRoulette (31), Reports (29), Calendar (29), QualificationFormBuilder
   (28), PortalSupport (27), Inadimplencia (27), Login (25). These follow the
   same migration pattern — convert opportunistically when touching them.

**Other debt:**
- `dark-mode.css` (638 lines) makes hardcoded class overrides — kept intact
  for backwards compat. Post-migration, much of it can be deleted because
  tokens already provide their own `.dark` overrides.

## Migration recipe (perl one-liner)

For other files, the same mechanical batch can be applied. Run from
`toka/` directory:

```bash
for f in path/to/file.tsx; do
  perl -i -pe '
    s/\bbg-slate-50\b/bg-muted\/50/g;
    s/\bbg-slate-100\b/bg-muted/g;
    s/\bbg-slate-200\b/bg-border/g;
    s/\btext-slate-500\b/text-muted-foreground/g;
    s/\btext-slate-700\b/text-foreground\/80/g;
    s/\btext-slate-800\b/text-foreground/g;
    s/\bborder-slate-100\b/border-border/g;
    s/\bborder-slate-200\b/border-border/g;
    s/\bbg-emerald-50\b/bg-status-ok-soft/g;
    s/\bbg-emerald-500\b/bg-status-ok/g;
    s/\btext-emerald-700\b/text-status-ok/g;
    s/\bbg-amber-50\b/bg-status-warning-soft/g;
    s/\btext-amber-700\b/text-status-warning/g;
    s/\bbg-rose-50\b/bg-status-critical-soft/g;
    s/\btext-rose-700\b/text-status-critical/g;
    s/\bbg-blue-50\b/bg-status-info-soft/g;
    s/\btext-blue-700\b/text-status-info/g;
    s/\bbg-white\b/bg-card/g;
    s/\btext-\[10px\]/text-micro/g;
    s/\btext-\[11px\]/text-caption/g;
    s/\btext-\[13px\]/text-label/g;
    s/\btext-\[15px\]/text-title/g;
  ' "$f"
done
```

Then `pnpm lint` and visually verify in the preview.

## Don't

- ❌ Don't import `tokens` to compose className strings dynamically. Tailwind
  needs static class names to extract them at build time:
  ```tsx
  // bad — Tailwind can't see the class
  <div className={`bg-status-${tone}`}>
  ```
  Use the static `.tw` lookups exposed on the token shape instead, or branch
  on tone with literal classes:
  ```tsx
  <div className={statusTokens[tone].tw.bg}>  // ok, static at build time
  ```

- ❌ Don't redefine status colors per tenant. The whole point is consistency —
  if a stakeholder asks for "our brand red", route it to `--accent` /
  `accentColor` instead.

- ❌ Don't use the elevation tokens for inputs/buttons that already have
  shadcn shadows defined. Use the centralized `shadow-token-*` only on
  bespoke surfaces.
