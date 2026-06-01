import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  User,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { clsx } from "clsx";
import { EmptyState } from "../ui/EmptyState";
import { Button } from "../ui/button";
import type { AuditLogEntry } from "../types/auditLog";
import { useAuditLogContext } from "../context/AuditLogContext";
import { useFocusMode } from "../context/FocusModeContext";
import { maskAuditValue } from "../utils/pii-mask";

const ACTION_CONFIG: Record<
  AuditLogEntry["action"],
  { label: string; icon: typeof Clock; color: string; bg: string; border: string }
> = {
  criacao: { label: "Criacao", icon: Plus, color: "text-status-ok", bg: "bg-status-ok-soft", border: "border-status-ok/30" },
  edicao: { label: "Edicao", icon: Pencil, color: "text-primary-700", bg: "bg-primary-50", border: "border-primary-200" },
  exclusao: { label: "Exclusao", icon: Trash2, color: "text-status-critical", bg: "bg-status-critical-soft", border: "border-status-critical/30" },
  status_change: { label: "Alteracao de Status", icon: AlertTriangle, color: "text-status-warning", bg: "bg-status-warning-soft", border: "border-status-warning/30" },
};

const ENTITY_TYPE_LABELS: Record<AuditLogEntry["entityType"], { label: string; color: string; bg: string; border: string }> = {
  transaction: { label: "Transacao", color: "text-status-info", bg: "bg-status-info-soft", border: "border-status-info/30" },
  contract: { label: "Contrato", color: "text-violet-700", bg: "bg-violet-50", border: "border-violet-200" },
  document: { label: "Documento", color: "text-cyan-700", bg: "bg-cyan-50", border: "border-cyan-200" },
  ticket: { label: "Ticket", color: "text-orange-700", bg: "bg-orange-50", border: "border-orange-200" },
  property: { label: "Imovel", color: "text-green-700", bg: "bg-green-50", border: "border-green-200" },
  deal: { label: "Negociacao", color: "text-pink-700", bg: "bg-pink-50", border: "border-pink-200" },
  lead: { label: "Lead", color: "text-amber-700", bg: "bg-amber-50", border: "border-amber-200" },
  roulette_config: { label: "Config Roleta", color: "text-yellow-700", bg: "bg-yellow-50", border: "border-yellow-200" },
  auth: { label: "Autenticacao", color: "text-slate-700", bg: "bg-slate-50", border: "border-slate-200" },
  setting: { label: "Configuracao", color: "text-stone-700", bg: "bg-stone-50", border: "border-stone-200" },
};

const ENTITY_TYPES = [
  "Todos",
  "transaction",
  "contract",
  "document",
  "ticket",
  "deal",
  "property",
  "lead",
  "roulette_config",
  "auth",
  "setting",
] as const;
const ACTION_TYPES = ["Todos", "criacao", "edicao", "status_change", "exclusao"] as const;

function formatTimestamp(ts: string): { date: string; time: string; relative: string } {
  const d = new Date(ts);
  const date = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  let relative = "";
  if (diffMins < 1) relative = "Agora mesmo";
  else if (diffMins < 60) relative = `Ha ${diffMins} min`;
  else if (diffHours < 24) relative = `Ha ${diffHours}h`;
  else if (diffDays < 7) relative = `Ha ${diffDays} dia${diffDays > 1 ? "s" : ""}`;
  else relative = date;

  return { date, time, relative };
}

export function AuditTrail() {
  const { getAuditLog } = useAuditLogContext();
  const { focusMode } = useFocusMode();
  const [expandedEntry, setExpandedEntry] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState<string>("Todos");
  const [entityTypeFilter, setEntityTypeFilter] = useState<string>("Todos");
  const [searchTerm, setSearchTerm] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [entityFilterOpen, setEntityFilterOpen] = useState(false);
  const [userFilter, setUserFilter] = useState<string>("Todos");
  const [userFilterOpen, setUserFilterOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 25;

  const allEntries = getAuditLog();

  const uniqueUsers = useMemo(() => {
    const users = new Set(allEntries.map((e) => e.user));
    return Array.from(users).sort();
  }, [allEntries]);

  const filteredEntries = useMemo(() => {
    return allEntries.filter((e) => {
      const matchesAction = actionFilter === "Todos" || e.action === actionFilter;
      const matchesEntityType = entityTypeFilter === "Todos" || e.entityType === entityTypeFilter;
      const matchesUser = userFilter === "Todos" || e.user === userFilter;

      let matchesDate = true;
      if (dateFrom) matchesDate = matchesDate && e.timestamp >= dateFrom;
      if (dateTo) matchesDate = matchesDate && e.timestamp <= dateTo + "T23:59:59";

      let matchesSearch = true;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        matchesSearch =
          e.user.toLowerCase().includes(q) ||
          e.entityId.toLowerCase().includes(q) ||
          e.changes.some(
            (ch) =>
              ch.field.toLowerCase().includes(q) ||
              ch.oldValue.toLowerCase().includes(q) ||
              ch.newValue.toLowerCase().includes(q),
          ) ||
          (ACTION_CONFIG[e.action]?.label || "").toLowerCase().includes(q) ||
          (ENTITY_TYPE_LABELS[e.entityType]?.label || "").toLowerCase().includes(q);
      }

      return matchesAction && matchesEntityType && matchesSearch && matchesDate && matchesUser;
    });
  }, [allEntries, actionFilter, entityTypeFilter, searchTerm, dateFrom, dateTo, userFilter]);

  const stats = useMemo(() => {
    const byAction: Record<string, number> = { criacao: 0, edicao: 0, status_change: 0, exclusao: 0 };
    const byEntity: Record<string, number> = {};
    filteredEntries.forEach((e) => {
      byAction[e.action] = (byAction[e.action] || 0) + 1;
      byEntity[e.entityType] = (byEntity[e.entityType] || 0) + 1;
    });
    return { byAction, byEntity };
  }, [filteredEntries]);

  const hasActiveFilters =
    actionFilter !== "Todos" || entityTypeFilter !== "Todos" || searchTerm || dateFrom || dateTo || userFilter !== "Todos";

  useEffect(() => {
    setCurrentPage(1);
  }, [actionFilter, entityTypeFilter, searchTerm, dateFrom, dateTo, userFilter]);

  const clearFilters = () => {
    setActionFilter("Todos");
    setEntityTypeFilter("Todos");
    setSearchTerm("");
    setDateFrom("");
    setDateTo("");
    setUserFilter("Todos");
  };

  const handleExportCSV = () => {
    const BOM = "\uFEFF";
    const sep = ";";
    const lines: string[] = [];
    lines.push(
      ["Data/Hora", "Usuario", "Entidade", "ID", "Acao", "Campo", "Valor Anterior", "Novo Valor"]
        .map((h) => `"${h}"`)
        .join(sep),
    );
    filteredEntries.forEach((entry) => {
      const ts = formatTimestamp(entry.timestamp);
      const entityTypeLabel = ENTITY_TYPE_LABELS[entry.entityType]?.label || entry.entityType;
      const actionLabel = ACTION_CONFIG[entry.action]?.label || entry.action;
      entry.changes.forEach((ch) => {
        const oldMasked = maskAuditValue(ch.field, ch.oldValue);
        const newMasked = maskAuditValue(ch.field, ch.newValue);
        lines.push(
          [`${ts.date} ${ts.time}`, entry.user, entityTypeLabel, entry.entityId, actionLabel, ch.field, oldMasked, newMasked]
            .map((v) => `"${(v || "").replace(/"/g, '""')}"`)
            .join(sep),
        );
      });
    });
    const content = BOM + lines.join("\r\n");
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-trail-global-${new Date().toISOString().split("T")[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportPDF = () => {
    const now = new Date();
    const dateStr = now.toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
    const timeStr = now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const tableRows = filteredEntries
      .map((entry, i) => {
        const ts = formatTimestamp(entry.timestamp);
        const entityTypeLabel = ENTITY_TYPE_LABELS[entry.entityType]?.label || entry.entityType;
        const actionLabel = ACTION_CONFIG[entry.action]?.label || entry.action;
        const changesText = entry.changes
          .map((ch) => {
            const oldMasked = maskAuditValue(ch.field, ch.oldValue);
            const newMasked = maskAuditValue(ch.field, ch.newValue);
            return ch.oldValue ? `${ch.field}: ${oldMasked} -> ${newMasked}` : `${ch.field}: ${newMasked}`;
          })
          .join("; ");

        return [
          `<tr style="background:${i % 2 === 0 ? "#fff" : "#f8fafc"};">`,
          `<td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;white-space:nowrap;">`,
          `${ts.date}<br/><span style="color:#94a3b8;">${ts.time}</span>`,
          `</td>`,
          `<td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;">${entry.user}</td>`,
          `<td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;">${entityTypeLabel}</td>`,
          `<td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;font-weight:600;">${entry.entityId}</td>`,
          `<td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;">${actionLabel}</td>`,
          `<td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;max-width:280px;word-break:break-word;">${changesText}</td>`,
          `</tr>`,
        ].join("");
      })
      .join("");

    const filterText = [
      actionFilter !== "Todos" ? `Tipo: ${ACTION_CONFIG[actionFilter as AuditLogEntry["action"]]?.label}` : null,
      entityTypeFilter !== "Todos"
        ? `Entidade: ${ENTITY_TYPE_LABELS[entityTypeFilter as AuditLogEntry["entityType"]]?.label}`
        : null,
      searchTerm ? `Busca: "${searchTerm}"` : null,
      dateFrom ? `De: ${dateFrom}` : null,
      dateTo ? `Ate: ${dateTo}` : null,
      userFilter !== "Todos" ? `Usuario: ${userFilter}` : null,
    ]
      .filter(Boolean)
      .join(" | ");

    const html = [
      `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Historico de Alteracoes Completo</title>`,
      `<style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }`,
      `@page { size: landscape; margin: 12mm; } }</style></head>`,
      `<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;max-width:1100px;margin:0 auto;padding:32px;">`,
      `<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px;">`,
      `<div>`,
      `<h1 style="font-size:22px;font-weight:700;margin:0;">Historico de Alteracoes Completo</h1>`,
      `<p style="font-size:12px;color:#64748b;margin:4px 0 0;">`,
      `Gerado em ${dateStr} as ${timeStr} | ${filteredEntries.length} registro(s)`,
      filterText ? ` | ${filterText}` : ``,
      `</p>`,
      `</div>`,
      `<div style="text-align:right;">`,
      `<p style="font-size:14px;font-weight:700;color:#0f172a;margin:0;">suitee</p>`,
      `<p style="font-size:10px;color:#94a3b8;margin:2px 0 0;">Audit Trail Global</p>`,
      `</div>`,
      `</div>`,
      `<table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">`,
      `<thead><tr style="background:#f1f5f9;">`,
      `<th style="padding:10px 12px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;border-bottom:2px solid #e2e8f0;">Data/Hora</th>`,
      `<th style="padding:10px 12px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;border-bottom:2px solid #e2e8f0;">Usuario</th>`,
      `<th style="padding:10px 12px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;border-bottom:2px solid #e2e8f0;">Entidade</th>`,
      `<th style="padding:10px 12px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;border-bottom:2px solid #e2e8f0;">ID</th>`,
      `<th style="padding:10px 12px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;border-bottom:2px solid #e2e8f0;">Acao</th>`,
      `<th style="padding:10px 12px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;border-bottom:2px solid #e2e8f0;">Mudancas</th>`,
      `</tr></thead>`,
      `<tbody>`,
      tableRows,
      `</tbody></table>`,
      `</body></html>`,
    ].join("");

    const printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.write(html);
      printWindow.document.close();
      setTimeout(() => {
        printWindow.print();
      }, 500);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1400px] mx-auto min-h-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-muted rounded-2xl">
            <History className="w-6 h-6 text-foreground" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-foreground">Audit Trail</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Historico completo de alteracoes do sistema</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={handleExportCSV} disabled={filteredEntries.length === 0}>
            <FileSpreadsheet className="w-4 h-4" /> Exportar CSV
          </Button>
          <Button onClick={handleExportPDF} disabled={filteredEntries.length === 0}>
            <FileText className="w-4 h-4" /> Exportar PDF
          </Button>
        </div>
      </div>

      <AnimatePresence>
        {!focusMode && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3, ease: "easeInOut" }}
            className="mb-6"
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              <button
                onClick={() => setEntityTypeFilter("Todos")}
                className={clsx(
                  "p-3 rounded-xl border transition-all text-left",
                  entityTypeFilter === "Todos" ? "bg-primary-50 border-primary-200 ring-2 ring-primary-600/20" : "bg-card border-border hover:bg-muted",
                )}
              >
                <p className="text-micro font-bold text-muted-foreground uppercase tracking-wider">Total</p>
                <p className="text-2xl font-bold text-foreground mt-1">{filteredEntries.length}</p>
              </button>
              {(["transaction", "contract", "document", "ticket", "deal", "property"] as const).map((type) => {
                const config = ENTITY_TYPE_LABELS[type];
                const count = stats.byEntity[type] || 0;
                return (
                  <button
                    key={type}
                    onClick={() => setEntityTypeFilter(entityTypeFilter === type ? "Todos" : type)}
                    className={clsx(
                      "p-3 rounded-xl border transition-all text-left",
                      entityTypeFilter === type ? `${config.bg} ${config.border} ring-2 ring-primary-600/20` : "bg-card border-border hover:bg-muted",
                    )}
                  >
                    <p
                      className={clsx(
                        "text-micro font-bold uppercase tracking-wider",
                        entityTypeFilter === type ? config.color : "text-muted-foreground",
                      )}
                    >
                      {config.label}
                    </p>
                    <p className="text-2xl font-bold text-foreground mt-1">{count}</p>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="bg-card rounded-2xl border border-border p-4 mb-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
          <div className="relative flex-1 min-w-0 w-full sm:w-auto">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Buscar por usuario, ID, campo ou valor..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-8 py-2.5 bg-muted border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all placeholder:text-muted-foreground"
            />
            {searchTerm && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setSearchTerm("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 size-6 rounded-full text-muted-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Filter className="w-4 h-4 text-muted-foreground" />

            <div className="relative">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setEntityFilterOpen(!entityFilterOpen);
                  setFilterOpen(false);
                }}
                className="font-medium"
              >
                {entityTypeFilter === "Todos"
                  ? "Todas as entidades"
                  : ENTITY_TYPE_LABELS[entityTypeFilter as AuditLogEntry["entityType"]]?.label || entityTypeFilter}
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
              </Button>
              {entityFilterOpen && (
                <div className="absolute top-full left-0 mt-1 bg-card border border-border rounded-xl shadow-lg z-20 min-w-[200px] py-1">
                  {ENTITY_TYPES.map((t) => (
                    <Button
                      key={t}
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEntityTypeFilter(t);
                        setEntityFilterOpen(false);
                      }}
                      className={clsx(
                        "w-full justify-start font-normal",
                        entityTypeFilter === t ? "font-bold text-primary-600 bg-primary-50" : "text-foreground",
                      )}
                    >
                      {t === "Todos" ? "Todas as entidades" : ENTITY_TYPE_LABELS[t as AuditLogEntry["entityType"]]?.label || t}
                    </Button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFilterOpen(!filterOpen);
                  setEntityFilterOpen(false);
                }}
                className="font-medium"
              >
                {actionFilter === "Todos" ? "Todos os tipos" : ACTION_CONFIG[actionFilter as AuditLogEntry["action"]]?.label || actionFilter}
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
              </Button>
              {filterOpen && (
                <div className="absolute top-full left-0 mt-1 bg-card border border-border rounded-xl shadow-lg z-20 min-w-[200px] py-1">
                  {ACTION_TYPES.map((a) => (
                    <Button
                      key={a}
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setActionFilter(a);
                        setFilterOpen(false);
                      }}
                      className={clsx(
                        "w-full justify-start font-normal",
                        actionFilter === a ? "font-bold text-primary-600 bg-primary-50" : "text-foreground",
                      )}
                    >
                      {a === "Todos" ? "Todos os tipos" : ACTION_CONFIG[a as AuditLogEntry["action"]]?.label || a}
                    </Button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setUserFilterOpen(!userFilterOpen);
                  setFilterOpen(false);
                  setEntityFilterOpen(false);
                }}
                className="font-medium"
              >
                {userFilter === "Todos" ? "Todos os usuarios" : userFilter}
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
              </Button>
              {userFilterOpen && (
                <div className="absolute top-full left-0 mt-1 bg-card border border-border rounded-xl shadow-lg z-20 min-w-[200px] py-1">
                  <Button
                    key="Todos"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setUserFilter("Todos");
                      setUserFilterOpen(false);
                    }}
                    className={clsx(
                      "w-full justify-start font-normal",
                      userFilter === "Todos" ? "font-bold text-primary-600 bg-primary-50" : "text-foreground",
                    )}
                  >
                    Todos os usuarios
                  </Button>
                  {uniqueUsers.map((u) => (
                    <Button
                      key={u}
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setUserFilter(u);
                        setUserFilterOpen(false);
                      }}
                      className={clsx("w-full justify-start font-normal", userFilter === u ? "font-bold text-primary-600 bg-primary-50" : "text-foreground")}
                    >
                      {u}
                    </Button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <CalendarRange className="w-4 h-4 text-muted-foreground" />
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="px-2 py-1.5 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 bg-card"
                title="Data inicial"
              />
              <span className="text-xs text-muted-foreground">ate</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="px-2 py-1.5 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 bg-card"
                title="Data final"
              />
            </div>

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={clearFilters}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Limpar
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="bg-card rounded-2xl border border-border">
        <div className="px-6 py-3 border-b border-border flex items-center justify-between">
          <p className="text-sm font-medium text-foreground">
            {filteredEntries.length > PAGE_SIZE
              ? `Mostrando ${(currentPage - 1) * PAGE_SIZE + 1}-${Math.min(currentPage * PAGE_SIZE, filteredEntries.length)} de ${filteredEntries.length} registros`
              : `${filteredEntries.length} registro${filteredEntries.length !== 1 ? "s" : ""} encontrado${filteredEntries.length !== 1 ? "s" : ""}`}
          </p>
          <span className="text-micro text-muted-foreground font-medium uppercase tracking-wider">Ordenado por data (mais recente)</span>
        </div>

        <div className="p-6">
          {filteredEntries.length === 0 ? (
            <EmptyState
              icon={History}
              title="Nenhum registro de alteração encontrado"
              message={hasActiveFilters ? "Tente ajustar os filtros ou busca" : "O histórico será preenchido automaticamente"}
              action={
                hasActiveFilters && (
                  <Button variant="link" size="sm" onClick={clearFilters} className="mx-auto">
                    <RotateCcw className="w-4 h-4" /> Limpar todos os filtros
                  </Button>
                )
              }
              className="border-none bg-transparent my-12"
            />
          ) : (
            <div className="relative">
              <div className="absolute left-[19px] top-3 bottom-3 w-px bg-muted" />

              <div className="space-y-1">
                {filteredEntries.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map((entry) => {
                  const config = ACTION_CONFIG[entry.action];
                  const Icon = config.icon;
                  const ts = formatTimestamp(entry.timestamp);
                  const isExpanded = expandedEntry === entry.id;
                  const entityConfig = ENTITY_TYPE_LABELS[entry.entityType];

                  return (
                    <div key={entry.id} className="relative pl-12">
                      <div className={clsx("absolute left-[11px] top-4 w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center z-10", config.bg, config.border)}>
                        <div
                          className={clsx(
                            "w-2 h-2 rounded-full",
                            entry.action === "criacao"
                              ? "bg-status-ok"
                              : entry.action === "edicao"
                                ? "bg-primary-500"
                                : entry.action === "status_change"
                                  ? "bg-status-warning"
                                  : "bg-status-critical",
                          )}
                        />
                      </div>

                      <button
                        onClick={() => setExpandedEntry(isExpanded ? null : entry.id)}
                        className={clsx(
                          "w-full text-left p-3 rounded-xl border transition-all",
                          isExpanded ? "bg-card border-border shadow-sm" : "bg-transparent border-transparent hover:bg-muted hover:border-border",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={clsx("inline-flex items-center gap-1 px-2 py-0.5 text-micro font-bold rounded-md border", config.bg, config.color, config.border)}>
                              <Icon className="w-3 h-3" /> {config.label}
                            </span>
                            <span
                              className={clsx(
                                "text-micro font-bold px-1.5 py-0.5 rounded border",
                                entityConfig?.bg || "bg-muted",
                                entityConfig?.color || "text-muted-foreground",
                                entityConfig?.border || "border-border",
                              )}
                            >
                              {entityConfig?.label || entry.entityType}
                            </span>
                            <span className="text-micro font-bold text-muted-foreground bg-muted px-1.5 py-0.5 rounded border border-border">{entry.entityId}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-micro text-muted-foreground">{ts.relative}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
                            )}
                          </div>
                        </div>

                        <p className="text-xs text-muted-foreground mt-1.5">
                          {entry.changes.length === 1 ? `Campo "${entry.changes[0].field}" alterado` : `${entry.changes.length} campos alterados`}
                        </p>

                        <AnimatePresence>
                          {isExpanded && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: "auto" }}
                              exit={{ opacity: 0, height: 0 }}
                              className="mt-3 space-y-3"
                            >
                              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                                <div className="flex items-center gap-1.5">
                                  <User className="w-3.5 h-3.5 text-muted-foreground" />
                                  <span className="font-medium">{entry.user}</span>
                                </div>
                                <span className="text-muted-foreground/60">|</span>
                                <div className="flex items-center gap-1.5">
                                  <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                                  <span>
                                    {ts.date} as {ts.time}
                                  </span>
                                </div>
                              </div>

                              <div className="space-y-2">
                                {entry.changes.map((ch, ci) => (
                                  <div key={ci} className="bg-muted rounded-lg p-2.5 border border-border">
                                    <p className="text-micro font-bold text-muted-foreground uppercase tracking-wider mb-1.5">{ch.field}</p>
                                    <div className="flex items-center gap-2 text-xs">
                                      {ch.oldValue ? (
                                        <>
                                          <span className="px-2 py-0.5 bg-status-critical-soft text-status-critical rounded border border-status-critical/20 font-medium line-through">
                                            {maskAuditValue(ch.field, ch.oldValue)}
                                          </span>
                                          <ArrowRight className="w-3 h-3 text-muted-foreground shrink-0" />
                                          <span className="px-2 py-0.5 bg-status-ok-soft text-status-ok rounded border border-status-ok/20 font-medium">
                                            {maskAuditValue(ch.field, ch.newValue)}
                                          </span>
                                        </>
                                      ) : (
                                        <span className="px-2 py-0.5 bg-status-ok-soft text-status-ok rounded border border-status-ok/20 font-medium">
                                          {maskAuditValue(ch.field, ch.newValue)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </button>
                    </div>
                  );
                })}
              </div>

              {filteredEntries.length > PAGE_SIZE && (
                <div className="flex items-center justify-between mt-6">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                    disabled={currentPage === 1}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <ChevronLeft className="w-4 h-4" /> Anterior
                  </Button>
                  <p className="text-sm text-muted-foreground">
                    Pagina {currentPage} de {Math.ceil(filteredEntries.length / PAGE_SIZE)}
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setCurrentPage((prev) => Math.min(prev + 1, Math.ceil(filteredEntries.length / PAGE_SIZE)))}
                    disabled={currentPage === Math.ceil(filteredEntries.length / PAGE_SIZE)}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    Proximo <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

