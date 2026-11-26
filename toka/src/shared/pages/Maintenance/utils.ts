import React from "react";
import { AlertCircle, CheckCircle2, Clock } from "lucide-react";
import type { PanelDraft } from "./types";

export const PANEL_DRAFT_KEY = 'maintenance:open-panel';

export function readPanelDraft(): PanelDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PANEL_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PanelDraft;
    if (!parsed || parsed.activeModal === 'none') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writePanelDraft(draft: PanelDraft | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!draft) window.sessionStorage.removeItem(PANEL_DRAFT_KEY);
    else window.sessionStorage.setItem(PANEL_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Sessão indisponível (modo privado): o painel segue só em memória.
  }
}

export function getStatusStyle(status: string): string {
  switch (status) {
    case 'Em Análise': return 'bg-status-warning-soft text-status-warning border border-status-warning/30';
    case 'Em Andamento': return 'bg-primary-100 text-primary-800 border border-primary-200';
    case 'Concluído': return 'bg-status-ok-soft text-status-ok border border-status-ok/30';
    case 'Cancelado': return 'bg-status-critical-soft text-status-critical border border-status-critical/30';
    default: return 'bg-muted text-muted-foreground border border-border';
  }
}

export function getPriorityIcon(prioridade: string): React.ReactNode {
  switch (prioridade) {
    case 'Alta': return React.createElement(AlertCircle, { className: "w-4 h-4 text-status-critical" });
    case 'Média': return React.createElement(Clock, { className: "w-4 h-4 text-status-warning" });
    case 'Baixa': return React.createElement(CheckCircle2, { className: "w-4 h-4 text-status-ok" });
    default: return null;
  }
}
