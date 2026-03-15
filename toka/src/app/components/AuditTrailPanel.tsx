import { useState } from "react";
import {
  X,
  Clock,
  Pencil,
  Plus,
  AlertTriangle,
  Trash2,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  History,
  User,
  Filter,
  Search,
  FileSpreadsheet,
  FileText as FileTextIcon,
  CalendarRange,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { clsx } from "clsx";
import { useCRM, AuditLogEntry } from "../context/CRMContext";
import { ExpandableSidePanel } from "./ExpandableSidePanel";

interface AuditTrailPanelProps {
  entityId?: string;
  entityLabel?: string;
  entityType?: AuditLogEntry['entityType'];
  onClose: () => void;
}

const ACTION_CONFIG: Record<
  AuditLogEntry["action"],
  { label: string; icon: typeof Clock; color: string; bg: string; border: string }
> = {
  criacao: {
    label: "Criacao",
    icon: Plus,
    color: "text-emerald-700",
    bg: "bg-emerald-50",
    border: "border-emerald-200",
  },
  edicao: {
    label: "Edicao",
    icon: Pencil,
    color: "text-indigo-700",
    bg: "bg-indigo-50",
    border: "border-indigo-200",
  },
  exclusao: {
    label: "Exclusao",
    icon: Trash2,
    color: "text-rose-700",
    bg: "bg-rose-50",
    border: "border-rose-200",
  },
  status_change: {
    label: "Alteracao de Status",
    icon: AlertTriangle,
    color: "text-amber-700",
    bg: "bg-amber-50",
    border: "border-amber-200",
  },
};

const ENTITY_TYPE_LABELS: Record<AuditLogEntry['entityType'], { label: string; color: string; bg: string }> = {
  transaction: { label: 'Transacao', color: 'text-blue-700', bg: 'bg-blue-50' },
  contract: { label: 'Contrato', color: 'text-violet-700', bg: 'bg-violet-50' },
  document: { label: 'Documento', color: 'text-cyan-700', bg: 'bg-cyan-50' },
  ticket: { label: 'Ticket', color: 'text-orange-700', bg: 'bg-orange-50' },
  property: { label: 'Imovel', color: 'text-green-700', bg: 'bg-green-50' },
  deal: { label: 'Negociacao', color: 'text-pink-700', bg: 'bg-pink-50' },
};

function formatTimestamp(ts: string): { date: string; time: string; relative: string } {
  const d = new Date(ts);
  const date = d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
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

export function AuditTrailPanel({ entityId, entityLabel, entityType, onClose }: AuditTrailPanelProps) {
  const { getAuditLog } = useCRM();
  const [expandedEntry, setExpandedEntry] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState<string>("Todos");
  const [entityTypeFilter, setEntityTypeFilter] = useState<string>(entityType || "Todos");
  const [filterOpen, setFilterOpen] = useState(false);
  const [entityFilterOpen, setEntityFilterOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [showDateFilter, setShowDateFilter] = useState(false);

  const allEntries = getAuditLog(entityId, entityType);
  const filteredEntries = allEntries.filter((e) => {
    const matchesAction = actionFilter === "Todos" || e.action === actionFilter;
    const matchesEntityType = entityTypeFilter === "Todos" || e.entityType === entityTypeFilter;
    
    // Date range filter
    let matchesDate = true;
    if (dateFrom) {
      matchesDate = matchesDate && e.timestamp >= dateFrom;
    }
    if (dateTo) {
      matchesDate = matchesDate && e.timestamp <= dateTo + "T23:59:59";
    }
    
    let matchesSearch = true;
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      const inUser = e.user.toLowerCase().includes(q);
      const inEntityId = e.entityId.toLowerCase().includes(q);
      const inChanges = e.changes.some(
        (ch) =>
          ch.field.toLowerCase().includes(q) ||
          ch.oldValue.toLowerCase().includes(q) ||
          ch.newValue.toLowerCase().includes(q)
      );
      const inAction = (ACTION_CONFIG[e.action]?.label || '').toLowerCase().includes(q);
      const inEntityType = (ENTITY_TYPE_LABELS[e.entityType]?.label || '').toLowerCase().includes(q);
      matchesSearch = inUser || inEntityId || inChanges || inAction || inEntityType;
    }
    
    return matchesAction && matchesEntityType && matchesSearch && matchesDate;
  });

  const toggleExpand = (id: string) => {
    setExpandedEntry((prev) => (prev === id ? null : id));
  };

  const handleExportCSV = () => {
    const BOM = "\uFEFF";
    const sep = ";";
    const lines: string[] = [];
    
    // Header
    lines.push(["Data/Hora", "Usuario", "Entidade", "ID", "Acao", "Campo", "Valor Anterior", "Novo Valor"].map(h => `"${h}"`).join(sep));
    
    // Rows - one row per change
    filteredEntries.forEach((entry) => {
      const ts = formatTimestamp(entry.timestamp);
      const entityTypeLabel = ENTITY_TYPE_LABELS[entry.entityType]?.label || entry.entityType;
      const actionLabel = ACTION_CONFIG[entry.action]?.label || entry.action;
      
      entry.changes.forEach((ch) => {
        lines.push([
          `${ts.date} ${ts.time}`,
          entry.user,
          entityTypeLabel,
          entry.entityId,
          actionLabel,
          ch.field,
          ch.oldValue,
          ch.newValue,
        ].map(v => `"${(v || '').replace(/"/g, '""')}"`).join(sep));
      });
    });
    
    const content = BOM + lines.join("\r\n");
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-trail-${entityId || "completo"}-${new Date().toISOString().split("T")[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportPDF = () => {
    const now = new Date();
    const dateStr = now.toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
    const timeStr = now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    
    const tableRows = filteredEntries.map((entry, i) => {
      const ts = formatTimestamp(entry.timestamp);
      const entityTypeLabel = ENTITY_TYPE_LABELS[entry.entityType]?.label || entry.entityType;
      const actionLabel = ACTION_CONFIG[entry.action]?.label || entry.action;
      const changesText = entry.changes.map(ch => {
        if (ch.oldValue) return `${ch.field}: ${ch.oldValue} → ${ch.newValue}`;
        return `${ch.field}: ${ch.newValue}`;
      }).join("; ");
      
      return `<tr style="background:${i % 2 === 0 ? "#fff" : "#f8fafc"};">
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;white-space:nowrap;">${ts.date}<br/><span style="color:#94a3b8;">${ts.time}</span></td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;">${entry.user}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;">${entityTypeLabel}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;font-weight:600;">${entry.entityId}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;">${actionLabel}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;max-width:280px;word-break:break-word;">${changesText}</td>
      </tr>`;
    }).join("");
    
    const titleText = entityId
      ? `Historico - ${entityLabel || entityId}`
      : "Historico de Alteracoes Completo";
    
    const filterText = [
      actionFilter !== "Todos" ? `Tipo: ${ACTION_CONFIG[actionFilter as AuditLogEntry["action"]]?.label}` : null,
      entityTypeFilter !== "Todos" ? `Entidade: ${ENTITY_TYPE_LABELS[entityTypeFilter as AuditLogEntry["entityType"]]?.label}` : null,
      searchTerm ? `Busca: "${searchTerm}"` : null,
    ].filter(Boolean).join(" | ");
    
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${titleText}</title>
      <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } @page { size: landscape; margin: 12mm; } }</style>
    </head><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;max-width:1100px;margin:0 auto;padding:32px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px;">
        <div>
          <h1 style="font-size:22px;font-weight:700;margin:0;">${titleText}</h1>
          <p style="font-size:12px;color:#64748b;margin:4px 0 0;">Gerado em ${dateStr} as ${timeStr} | ${filteredEntries.length} registro(s)${filterText ? ` | ${filterText}` : ""}</p>
        </div>
        <div style="text-align:right;">
          <p style="font-size:14px;font-weight:700;color:#0f172a;margin:0;">TOKA CRM</p>
          <p style="font-size:10px;color:#94a3b8;margin:2px 0 0;">Audit Trail</p>
        </div>
      </div>
      <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="padding:10px 12px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;border-bottom:2px solid #e2e8f0;">Data/Hora</th>
            <th style="padding:10px 12px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;border-bottom:2px solid #e2e8f0;">Usuario</th>
            <th style="padding:10px 12px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;border-bottom:2px solid #e2e8f0;">Entidade</th>
            <th style="padding:10px 12px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;border-bottom:2px solid #e2e8f0;">ID</th>
            <th style="padding:10px 12px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;border-bottom:2px solid #e2e8f0;">Acao</th>
            <th style="padding:10px 12px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;border-bottom:2px solid #e2e8f0;">Alteracoes</th>
          </tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>
      <div style="margin-top:24px;text-align:center;font-size:10px;color:#94a3b8;">
        Documento gerado automaticamente pelo TOKA CRM - Audit Trail
      </div>
    </body></html>`;
    
    const printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.write(html);
      printWindow.document.close();
      setTimeout(() => { printWindow.print(); }, 500);
    }
  };

  return (
    <ExpandableSidePanel
      open={true}
      onClose={onClose}
      defaultSize="lg"
      expandedSize="full"
      renderHeader={({ expandButton, closeButton }) => (
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-slate-100 rounded-xl">
              <History className="w-5 h-5 text-slate-600" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Historico de Alteracoes</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {entityId
                  ? `${entityLabel || entityId} - ${filteredEntries.length} registro(s)`
                  : `${filteredEntries.length} registro(s) no sistema`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {expandButton}
            {closeButton}
          </div>
        </div>
      )}
    >
          {/* Filter Bar */}
          <div className="px-6 py-3 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between flex-shrink-0 flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              
              {/* Entity Type Filter - only show when viewing all */}
              {!entityId && !entityType && (
                <div className="relative">
                  <button
                    onClick={() => { setEntityFilterOpen(!entityFilterOpen); setFilterOpen(false); }}
                    className="flex items-center gap-1.5 text-sm font-medium text-slate-700 px-3 py-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                  >
                    {entityTypeFilter === "Todos"
                      ? "Todas as entidades"
                      : ENTITY_TYPE_LABELS[entityTypeFilter as AuditLogEntry['entityType']]?.label || entityTypeFilter}
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  {entityFilterOpen && (
                    <div className="absolute top-full left-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-20 min-w-[180px] py-1">
                      {["Todos", "transaction", "contract", "document", "ticket", "deal", "property"].map((t) => (
                        <button
                          key={t}
                          onClick={() => {
                            setEntityTypeFilter(t);
                            setEntityFilterOpen(false);
                          }}
                          className={clsx(
                            "w-full text-left px-4 py-2 text-sm hover:bg-slate-50 transition-colors",
                            entityTypeFilter === t
                              ? "font-bold text-indigo-600 bg-indigo-50"
                              : "text-slate-700"
                          )}
                        >
                          {t === "Todos"
                            ? "Todas as entidades"
                            : ENTITY_TYPE_LABELS[t as AuditLogEntry['entityType']]?.label || t}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Action Filter */}
              <div className="relative">
              <button
                onClick={() => { setFilterOpen(!filterOpen); setEntityFilterOpen(false); }}
                className="flex items-center gap-1.5 text-sm font-medium text-slate-700 px-3 py-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
              >
                {actionFilter === "Todos"
                  ? "Todos os tipos"
                  : ACTION_CONFIG[actionFilter as AuditLogEntry["action"]]?.label || actionFilter}
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>
              {filterOpen && (
                <div className="absolute top-full left-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-20 min-w-[180px] py-1">
                  {["Todos", "criacao", "edicao", "status_change", "exclusao"].map((a) => (
                    <button
                      key={a}
                      onClick={() => {
                        setActionFilter(a);
                        setFilterOpen(false);
                      }}
                      className={clsx(
                        "w-full text-left px-4 py-2 text-sm hover:bg-slate-50 transition-colors",
                        actionFilter === a
                          ? "font-bold text-indigo-600 bg-indigo-50"
                          : "text-slate-700"
                      )}
                    >
                      {a === "Todos"
                        ? "Todos os tipos"
                        : ACTION_CONFIG[a as AuditLogEntry["action"]]?.label || a}
                    </button>
                  ))}
                </div>
              )}
              </div>

              {/* Date Range Filter */}
              <div className="relative">
                <button
                  onClick={() => { setShowDateFilter(!showDateFilter); setFilterOpen(false); setEntityFilterOpen(false); }}
                  className={clsx(
                    "flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 border rounded-lg transition-colors",
                    dateFrom || dateTo
                      ? "text-indigo-700 bg-indigo-50 border-indigo-200"
                      : "text-slate-700 bg-white border-slate-200 hover:bg-slate-50"
                  )}
                >
                  <CalendarRange className="w-3.5 h-3.5" />
                  {dateFrom || dateTo ? "Periodo" : "Periodo"}
                  {(dateFrom || dateTo) && (
                    <span className="w-1.5 h-1.5 bg-indigo-500 rounded-full" />
                  )}
                </button>
                {showDateFilter && (
                  <div className="absolute top-full left-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-20 p-3 min-w-[260px]">
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">Filtrar por periodo</p>
                    <div className="space-y-2">
                      <div>
                        <label className="text-xs text-slate-500 mb-0.5 block">De</label>
                        <input
                          type="date"
                          value={dateFrom}
                          onChange={(e) => setDateFrom(e.target.value)}
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-slate-500 mb-0.5 block">Ate</label>
                        <input
                          type="date"
                          value={dateTo}
                          onChange={(e) => setDateTo(e.target.value)}
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
                        />
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <button
                          onClick={() => { setDateFrom(""); setDateTo(""); }}
                          className="text-xs text-slate-500 hover:text-slate-700 transition-colors"
                        >
                          Limpar
                        </button>
                        <button
                          onClick={() => setShowDateFilter(false)}
                          className="text-xs font-bold text-indigo-600 hover:text-indigo-700 px-3 py-1 bg-indigo-50 rounded-lg transition-colors"
                        >
                          Aplicar
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wider">
              Ordenado por data
            </span>
          </div>

          {/* Search Bar */}
          <div className="px-6 py-2.5 border-b border-slate-100 flex-shrink-0">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar por usuario, ID, campo ou valor..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 transition-all placeholder:text-slate-400"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-200 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Timeline */}
          <div className="flex-1 overflow-y-auto px-6 py-4">
            {filteredEntries.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 text-center">
                <History className="w-10 h-10 text-slate-300 mb-3" />
                <p className="text-sm font-medium text-slate-500">
                  Nenhum registro de alteracao encontrado
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {searchTerm
                    ? "Tente ajustar os termos da busca"
                    : actionFilter !== "Todos" || entityTypeFilter !== "Todos" || dateFrom || dateTo
                      ? "Tente remover os filtros aplicados"
                      : "O historico sera preenchido automaticamente"}
                </p>
              </div>
            ) : (
              <div className="relative">
                {/* Vertical line */}
                <div className="absolute left-[19px] top-3 bottom-3 w-px bg-slate-200" />

                <div className="space-y-1">
                  {filteredEntries.map((entry, idx) => {
                    const config = ACTION_CONFIG[entry.action];
                    const Icon = config.icon;
                    const ts = formatTimestamp(entry.timestamp);
                    const isExpanded = expandedEntry === entry.id;

                    return (
                      <div key={entry.id} className="relative pl-12">
                        {/* Dot on timeline */}
                        <div
                          className={clsx(
                            "absolute left-[11px] top-4 w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center z-10",
                            config.bg,
                            config.border
                          )}
                        >
                          <div
                            className={clsx(
                              "w-2 h-2 rounded-full",
                              entry.action === "criacao"
                                ? "bg-emerald-500"
                                : entry.action === "edicao"
                                  ? "bg-indigo-500"
                                  : entry.action === "status_change"
                                    ? "bg-amber-500"
                                    : "bg-rose-500"
                            )}
                          />
                        </div>

                        <button
                          onClick={() => toggleExpand(entry.id)}
                          className={clsx(
                            "w-full text-left p-3 rounded-xl border transition-all",
                            isExpanded
                              ? "bg-white border-slate-200 shadow-sm"
                              : "bg-transparent border-transparent hover:bg-slate-50 hover:border-slate-200"
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={clsx(
                                  "inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-md border",
                                  config.bg,
                                  config.color,
                                  config.border
                                )}
                              >
                                <Icon className="w-3 h-3" />
                                {config.label}
                              </span>
                              {!entityId && (
                                <>
                                  <span className={clsx(
                                    "text-[10px] font-bold px-1.5 py-0.5 rounded border border-slate-200",
                                    ENTITY_TYPE_LABELS[entry.entityType]?.bg || "bg-slate-100",
                                    ENTITY_TYPE_LABELS[entry.entityType]?.color || "text-slate-500"
                                  )}>
                                    {ENTITY_TYPE_LABELS[entry.entityType]?.label || entry.entityType}
                                  </span>
                                  <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                                    {entry.entityId}
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="flex items-center gap-2 flex-shrink-0">
                              <span className="text-[10px] text-slate-400">{ts.relative}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                              )}
                            </div>
                          </div>

                          {/* Summary line */}
                          <p className="text-xs text-slate-600 mt-1.5">
                            {entry.changes.length === 1
                              ? `Campo "${entry.changes[0].field}" alterado`
                              : `${entry.changes.length} campos alterados`}
                          </p>

                          {/* Expanded details */}
                          {isExpanded && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: "auto" }}
                              className="mt-3 space-y-3"
                            >
                              {/* User + DateTime */}
                              <div className="flex items-center gap-3 text-xs text-slate-500">
                                <div className="flex items-center gap-1.5">
                                  <User className="w-3.5 h-3.5 text-slate-400" />
                                  <span className="font-medium">{entry.user}</span>
                                </div>
                                <span className="text-slate-300">|</span>
                                <div className="flex items-center gap-1.5">
                                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                                  <span>
                                    {ts.date} as {ts.time}
                                  </span>
                                </div>
                              </div>

                              {/* Changes */}
                              <div className="space-y-2">
                                {entry.changes.map((ch, ci) => (
                                  <div
                                    key={ci}
                                    className="bg-slate-50 rounded-lg p-2.5 border border-slate-100"
                                  >
                                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                                      {ch.field}
                                    </p>
                                    <div className="flex items-center gap-2 text-xs">
                                      {ch.oldValue ? (
                                        <>
                                          <span className="px-2 py-0.5 bg-rose-50 text-rose-700 rounded border border-rose-100 font-medium line-through">
                                            {ch.oldValue}
                                          </span>
                                          <ArrowRight className="w-3 h-3 text-slate-400 flex-shrink-0" />
                                          <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded border border-emerald-100 font-medium">
                                            {ch.newValue}
                                          </span>
                                        </>
                                      ) : (
                                        <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded border border-emerald-100 font-medium">
                                          {ch.newValue}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </motion.div>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-3 border-t border-slate-200 bg-slate-50/80 flex items-center justify-between flex-shrink-0">
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleExportCSV()}
                disabled={filteredEntries.length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                title="Exportar CSV"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                onClick={() => handleExportPDF()}
                disabled={filteredEntries.length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                title="Exportar PDF"
              >
                <FileTextIcon className="w-3.5 h-3.5" /> PDF
              </button>
              <span className="text-[10px] text-slate-400 ml-1">
                {filteredEntries.length} registro(s)
              </span>
            </div>
            <button
              onClick={onClose}
              className="px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors"
            >
              Fechar
            </button>
          </div>
    </ExpandableSidePanel>
  );
}