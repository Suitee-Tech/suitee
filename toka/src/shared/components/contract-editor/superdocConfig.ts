import type { SuperDocEditorProps } from "@superdoc-dev/react";
import type { ContextMenuSelectPayload, SearchStrings, ToolbarStringId } from "superdoc";

/**
 * Font family shared across SuperDoc UI chrome (toolbar, dropdowns, tooltips,
 * find/replace) so it inherits the Suitee typography.
 */
export const SUPERDOC_DISPLAY_FONT =
  '"Figtree", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

/**
 * Resets scrollable containers inside a contained SuperDoc mount to top=0 after
 * SuperDoc completes its initial layout/auto-focus pass so compact embedded
 * previews never open mid-document.
 */
export function resetSuperDocScrollToTop(containerEl?: HTMLElement | null): void {
  if (typeof window === "undefined" || !containerEl) return;
  const reset = () => {
    const selectors = ".superdoc__sub-document, .superdoc-editor-container, .superdoc-wrapper";
    containerEl.querySelectorAll<HTMLElement>(selectors).forEach((el) => {
      if (el.scrollTop > 0) el.scrollTop = 0;
    });
    if (containerEl.scrollTop > 0) containerEl.scrollTop = 0;
  };
  reset();
  window.requestAnimationFrame(reset);
  window.setTimeout(reset, 120);
}

export const SUPERDOC_MEASUREMENT_UNIT = "cm" as const;

/**
 * Shared zoom defaults for embedded SuperDoc viewers/editors so pages fit
 * cleanly inside both sidebars and full-screen canvases without clipping the
 * toolbar or producing unwanted horizontal scrollbars at initial load.
 */
export const SUPERDOC_ZOOM_CONFIG: NonNullable<SuperDocEditorProps["zoom"]> = {
  mode: "fit-width",
  initial: 100,
  fitWidth: {
    min: 55,
    max: 105,
    padding: 32,
  },
};

export const SUPERDOC_TOOLBAR_STRINGS_PT_BR: Readonly<Record<ToolbarStringId, string>> = {
  undo: "Desfazer",
  redo: "Refazer",
  zoom: "Zoom",
  "measurement-unit": "Unidade de medida",
  "font-family": "Fonte",
  "font-size": "Tamanho da fonte",
  bold: "Negrito",
  italic: "Itálico",
  underline: "Sublinhado",
  strikethrough: "Tachado",
  "text-color": "Cor do texto",
  "highlight-color": "Cor de destaque",
  link: "Inserir link",
  image: "Inserir imagem",
  "table-of-contents": "Sumário",
  watermark: "Marca d'água",
  "page-number": "Número de página",
  table: "Inserir tabela",
  "table-actions": "Opções de tabela",
  "insert-row-before": "Inserir linha acima",
  "insert-row-after": "Inserir linha abaixo",
  "insert-column-before": "Inserir coluna à esquerda",
  "insert-column-after": "Inserir coluna à direita",
  "delete-row": "Excluir linha",
  "delete-column": "Excluir coluna",
  "delete-table": "Excluir tabela",
  "remove-borders": "Remover bordas",
  "merge-cells": "Mesclar células",
  "split-cell": "Dividir célula",
  "fix-tables": "Ajustar tabelas",
  "text-align": "Alinhamento",
  "bullet-list": "Lista com marcadores",
  "numbered-list": "Lista numerada",
  "indent-decrease": "Diminuir recuo",
  "indent-increase": "Aumentar recuo",
  "line-height": "Espaçamento entre linhas",
  "linked-style": "Estilos de texto",
  "linked-style-label": "Estilo",
  ruler: "Mostrar ou ocultar régua",
  "formatting-marks": "Mostrar ou ocultar marcas de formatação",
  "copy-format": "Pincel de formatação",
  "clear-formatting": "Limpar formatação",
  search: "Localizar no documento",
  ai: "Assistente IA",
  "track-changes-accept-selection": "Aceitar alteração selecionada",
  "track-changes-reject-selection": "Rejeitar alteração selecionada",
  "document-mode-editing": "Edição",
  "document-mode-suggesting": "Sugestões",
  "document-mode-viewing": "Visualização",
  "document-mode-editing-description": "Editar o documento diretamente",
  "document-mode-suggesting-description": "Edições viram sugestões revisáveis",
  "document-mode-viewing-description": "Apenas visualizar sem editar",
  "comments-layout": "Layout dos comentários",
  "comments-layout-auto": "Automático",
  "comments-layout-inline": "Na linha",
  "comments-layout-sidebar": "Barra lateral",
};

export const SUPERDOC_SEARCH_STRINGS_PT_BR: Readonly<SearchStrings> = {
  findPlaceholder: "Localizar no documento...",
  findAriaLabel: "Localizar texto no documento",
  replacePlaceholder: "Substituir por...",
  replaceAriaLabel: "Substituir texto por",
  noResults: "Nenhum resultado",
  previousMatchTitle: "Anterior",
  previousMatchAriaLabel: "Ocorrência anterior",
  nextMatchTitle: "Próxima",
  nextMatchAriaLabel: "Próxima ocorrência",
  closeTitle: "Fechar",
  closeAriaLabel: "Fechar busca",
  replace: "Substituir",
  replaceAll: "Substituir tudo",
  toggleReplaceTitle: "Substituir",
  toggleReplaceAriaLabel: "Alternar campos de substituição",
  matchCase: "Diferenciar maiúsculas/minúsculas",
  matchCaseAriaLabel: "Diferenciar maiúsculas e minúsculas",
  ignoreDiacritics: "Ignorar acentos",
  ignoreDiacriticsAriaLabel: "Ignorar acentuação",
  regex: "Expressão regular",
  regexAriaLabel: "Usar expressão regular",
  invalidPattern: "Expressão de busca inválida",
};

const AUTHORING_EXCLUDED_ITEMS = [
  "track-changes-accept-selection",
  "track-changes-reject-selection",
  "document-mode",
] as const;

const AUTHORING_INCLUDED_ITEMS = ["watermark", "page-number"] as const;

let appliedThemeClass: string | null = null;
let themeApplyPromise: Promise<string | null> | null = null;

/**
 * Dynamically calls SuperDoc `createTheme()` once and applies its generated
 * class onto `<html>` so even body-teleported dialogs/menus/surfaces inherit
 * Suitee design tokens while pinning white DOCX pages in dark mode.
 */
export function ensureSuperDocTheme(): Promise<string | null> {
  if (typeof document === "undefined") return Promise.resolve(null);
  if (appliedThemeClass) {
    document.documentElement.classList.add(appliedThemeClass);
    return Promise.resolve(appliedThemeClass);
  }
  if (!themeApplyPromise) {
    themeApplyPromise = import("superdoc")
      .then((mod) => {
        if (typeof mod.createTheme !== "function") return null;
        const className = mod.createTheme({
          name: "suitee",
          font: SUPERDOC_DISPLAY_FONT,
          radius: "0.5rem",
          colors: {
            action: "hsl(var(--primary))",
            actionHover: "hsl(var(--primary))",
            actionText: "hsl(var(--primary-foreground))",
            bg: "hsl(var(--card))",
            hoverBg: "hsl(var(--muted))",
            activeBg: "hsl(var(--accent))",
            text: "hsl(var(--foreground))",
            textMuted: "hsl(var(--muted-foreground))",
            border: "hsl(var(--border))",
          },
          vars: {
            "--sd-layout-page-bg": "#ffffff",
            "--sd-layout-page-shadow": "0 2px 12px rgb(15 23 42 / 0.12)",
            "--sd-ui-toolbar-bg": "hsl(var(--card))",
            "--sd-ui-dropdown-bg": "hsl(var(--popover))",
            "--sd-ui-dropdown-text": "hsl(var(--popover-foreground))",
            "--sd-ui-menu-bg": "hsl(var(--popover))",
            "--sd-ui-menu-text": "hsl(var(--popover-foreground))",
            "--sd-ui-tooltip-bg": "hsl(var(--foreground))",
            "--sd-ui-tooltip-text": "hsl(var(--background))",
            "--sd-ui-find-replace-input-bg": "hsl(var(--background))",
          },
        });
        appliedThemeClass = className;
        document.documentElement.classList.add(className);
        return className;
      })
      .catch(() => null);
  }
  return themeApplyPromise;
}

export const SUPERDOC_UI_CONFIG: NonNullable<SuperDocEditorProps["ui"]> = {
  toolbar: {
    responsiveTo: "container",
    overflow: "menu",
    strings: SUPERDOC_TOOLBAR_STRINGS_PT_BR,
    excludeItems: [...AUTHORING_EXCLUDED_ITEMS],
    includeItems: [...AUTHORING_INCLUDED_ITEMS],
  },
  search: {
    strings: SUPERDOC_SEARCH_STRINGS_PT_BR,
  },
};

export const SUPERDOC_AMEND_UI_CONFIG: NonNullable<SuperDocEditorProps["ui"]> = {
  toolbar: {
    responsiveTo: "container",
    overflow: "menu",
    strings: SUPERDOC_TOOLBAR_STRINGS_PT_BR,
    includeItems: [...AUTHORING_INCLUDED_ITEMS],
  },
  search: {
    strings: SUPERDOC_SEARCH_STRINGS_PT_BR,
  },
};

export const SUPERDOC_VIEWING_UI_CONFIG: NonNullable<SuperDocEditorProps["ui"]> = {
  comments: false,
  toolbar: {
    strings: SUPERDOC_TOOLBAR_STRINGS_PT_BR,
  },
  search: {
    replaceControls: false,
    strings: SUPERDOC_SEARCH_STRINGS_PT_BR,
  },
};

const SUPERDOC_ARIA_LABELS_PT_BR: Readonly<Record<string, string>> = {
  "SuperDoc body (v2)": "Corpo do documento",
  Toolbar: "Barra de ferramentas",
  "Toolbar separator": "Separador da barra de ferramentas",
  "Undo Redo": "Desfazer e refazer",
  Undo: "Desfazer",
  Redo: "Refazer",
  Zoom: "Zoom",
  "Font family": "Fonte",
  "Font size": "Tamanho da fonte",
  Bold: "Negrito",
  Italic: "Itálico",
  Underline: "Sublinhado",
  Strikethrough: "Tachado",
  Color: "Cor do texto",
  Highlight: "Cor de destaque",
  "Link dropdown": "Inserir link",
  Link: "Inserir link",
  Image: "Inserir imagem",
  "Table of contents": "Sumário",
  Watermark: "Marca d'água",
  "Page number": "Número de página",
  Table: "Inserir tabela",
  "Table actions": "Opções de tabela",
  "Add row before": "Inserir linha acima",
  "Add row after": "Inserir linha abaixo",
  "Add column before": "Inserir coluna à esquerda",
  "Add column after": "Inserir coluna à direita",
  "Delete row": "Excluir linha",
  "Delete column": "Excluir coluna",
  "Delete table": "Excluir tabela",
  "Delete cell and table borders": "Remover bordas",
  "Merge cells": "Mesclar células",
  "Split cells": "Dividir célula",
  "Fix tables": "Ajustar tabelas",
  "Text align": "Alinhamento",
  "Align left": "Alinhar à esquerda",
  "Align center": "Centralizar",
  "Align right": "Alinhar à direita",
  Justify: "Justificar",
  "Bullet list": "Lista com marcadores",
  "Numbered list": "Lista numerada",
  "Left indent": "Diminuir recuo",
  "Right indent": "Aumentar recuo",
  "Line height": "Espaçamento entre linhas",
  "Linked styles": "Estilos de texto",
  "Clear formatting": "Limpar formatação",
  "Copy formatting": "Pincel de formatação",
  Ruler: "Mostrar ou ocultar régua",
  "Formatting marks": "Marcas de formatação",
  "Overflow items": "Mais ferramentas",
  Search: "Localizar no documento",
  "Measurement unit": "Unidade de medida",
  "Document mode": "Modo do documento",
  "Accept tracked changes": "Aceitar alteração selecionada",
  "Reject tracked changes": "Rejeitar alteração selecionada",
  AI: "Assistente IA",
};

export function translateSuperDocAriaLabel(rawLabel: string): string {
  const trimmed = rawLabel.trim();
  if (!trimmed) return rawLabel;
  if (SUPERDOC_ARIA_LABELS_PT_BR[trimmed]) {
    return SUPERDOC_ARIA_LABELS_PT_BR[trimmed];
  }
  if (trimmed.endsWith(" options")) {
    const base = trimmed.slice(0, -" options".length).trim();
    const ptBase = SUPERDOC_ARIA_LABELS_PT_BR[base] ?? base;
    return `Opções de ${ptBase.charAt(0).toLowerCase()}${ptBase.slice(1)}`;
  }
  if (trimmed.endsWith(" unset")) {
    const base = trimmed.slice(0, -" unset".length).trim();
    return SUPERDOC_ARIA_LABELS_PT_BR[base] ?? base;
  }
  if (trimmed.endsWith(" selected")) {
    const base = trimmed.slice(0, -" selected".length).trim();
    const ptBase = SUPERDOC_ARIA_LABELS_PT_BR[base] ?? base;
    return `${ptBase} (ativo)`;
  }
  return rawLabel;
}

const localizedHostObservers = new WeakMap<HTMLElement, MutationObserver>();

function applySuperDocAriaTranslations(root: HTMLElement): void {
  const nodes = [root, ...Array.from(root.querySelectorAll<HTMLElement>("[aria-label]"))];
  for (const el of nodes) {
    const raw = el.getAttribute("aria-label");
    if (!raw) continue;
    const translated = translateSuperDocAriaLabel(raw);
    if (translated !== raw) {
      el.setAttribute("aria-label", translated);
    }
  }
}

/**
 * Localiza rótulos ARIA nativos da barra e superfície interna do SuperDoc
 * que a biblioteca ainda emite em inglês (e mantém a tradução quando itens
 * mudam entre os estados "unset" e "selected").
 */
export function localizeSuperDocUi(containerEl?: HTMLElement | null): void {
  if (typeof window === "undefined" || !containerEl) return;
  applySuperDocAriaTranslations(containerEl);
  window.requestAnimationFrame(() => applySuperDocAriaTranslations(containerEl));

  if (typeof MutationObserver === "undefined" || localizedHostObservers.has(containerEl)) return;
  const observer = new MutationObserver(() => {
    applySuperDocAriaTranslations(containerEl);
  });
  observer.observe(containerEl, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["aria-label"],
  });
  localizedHostObservers.set(containerEl, observer);
}

export function createTemplateEditorUiConfig(
  onConvertSelection?: (selectedText: string, payload?: ContextMenuSelectPayload) => void,
): NonNullable<SuperDocEditorProps["ui"]> {
  return {
    toolbar: {
      responsiveTo: "container",
      overflow: "menu",
      strings: SUPERDOC_TOOLBAR_STRINGS_PT_BR,
      excludeItems: [...AUTHORING_EXCLUDED_ITEMS],
      includeItems: [...AUTHORING_INCLUDED_ITEMS],
    },
    search: {
      strings: SUPERDOC_SEARCH_STRINGS_PT_BR,
    },
    ...(onConvertSelection
      ? {
          contextMenu: {
            sections: [
              {
                id: "suitee-variables",
                items: [
                  {
                    id: "convert-selection-to-variable",
                    label: "Transformar seleção em variável",
                    showWhen: (ctx) => Boolean(ctx.isEditable && ctx.selectedText?.trim()),
                    enabledWhen: (ctx) => Boolean(ctx.isEditable && ctx.selectedText?.trim()),
                    onSelect: (payload) => {
                      const text = payload.context?.selectedText?.trim() ?? "";
                      if (text) onConvertSelection(text, payload);
                    },
                  },
                ],
              },
            ],
          },
        }
      : {}),
  };
}
