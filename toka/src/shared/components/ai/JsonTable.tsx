import { ExternalLink } from "lucide-react";
import { useNavigate } from "react-router";
import type { RevealablePII } from "../../services/ai.service";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { normalizeAiPath } from "../../utils/aiPaths";
import { maskAuditValue, maskPiiText } from "../../utils/pii-mask";
import { UserAvatar } from "../UserAvatar";
import { MaskedValue } from "./MaskedValue";
import {
  formatCurrencyBRLPtBR,
  isCurrencyFieldKey,
  translateFieldLabelPtBR,
  translateStatusTextPtBR,
  translateStatusTokenPtBR,
} from "./components/chatConstants";

interface JsonTableProps {
  content: string;
  revealablePii?: RevealablePII[];
  conversationId?: string | null;
}

const HIDDEN_COLUMNS = new Set(["path", "open_path"]);
const OPERATIONAL_NAME_COLUMNS = new Set(["name", "nome", "firstname", "lastname", "fullname", "holdername", "holder_name"]);
const MAX_DESKTOP_COLUMNS = 5;

const HEADER_LABELS: Record<string, string> = {
  title: "Título",
  name: "Nome",
  nome: "Nome",
  client: "Cliente",
  owner: "Proprietário",
  broker: "Corretor",
  property: "Imóvel",
  property_title: "Imóvel",
  subtitle: "Detalhe",
  description: "Descrição",
  descricao: "Descrição",
  status: "Status",
  stage: "Etapa",
  type: "Tipo",
  role: "Perfil",
  email: "E-mail",
  phone: "Telefone",
  neighborhood: "Bairro",
  city: "Cidade",
  created_at: "Cadastro",
  updated_at: "Atualizado",
  due_date: "Vencimento",
  date: "Data",
  amount: "Valor",
  value: "Valor",
  total: "Total",
};

const STATUS_META: Record<string, { label: string; variant: "pending" | "success" | "warning" | "critical" | "neutral" }> = {
  NEW: { label: "Novo", variant: "pending" },
  PENDING_ACCEPTANCE: { label: "Aguardando aceite", variant: "pending" },
  CONTACTED: { label: "Em atendimento", variant: "pending" },
  QUALIFIED: { label: "Qualificado", variant: "success" },
  VISIT_SCHEDULED: { label: "Visita agendada", variant: "pending" },
  LOST: { label: "Perdido", variant: "critical" },
  DISQUALIFIED: { label: "Desqualificado", variant: "critical" },
  PENDING: { label: "Pendente", variant: "pending" },
  SOLICITED: { label: "Solicitado", variant: "pending" },
  APPROVED: { label: "Aprovado", variant: "success" },
  PAID: { label: "Pago", variant: "success" },
  SIGNED: { label: "Assinado", variant: "success" },
  TRANSFERRED: { label: "Transferido", variant: "success" },
  COMPLETED: { label: "Concluído", variant: "success" },
  CONVERTED: { label: "Convertido", variant: "success" },
  ACTIVE: { label: "Ativo", variant: "success" },
  INACTIVE: { label: "Inativo", variant: "neutral" },
  DRAFT: { label: "Rascunho", variant: "neutral" },
  UPLOADED: { label: "Enviado", variant: "pending" },
  NEGOTIATION: { label: "Em negociação", variant: "pending" },
  PROPOSAL: { label: "Proposta", variant: "pending" },
  ANALYSIS: { label: "Em análise", variant: "pending" },
  CONTRACT: { label: "Contrato", variant: "pending" },
  REJECTED: { label: "Recusado", variant: "critical" },
  DECLINED: { label: "Recusado", variant: "critical" },
  REFUSED: { label: "Recusado", variant: "critical" },
  ACCEPTED: { label: "Aceito", variant: "success" },
  EXPIRED: { label: "Expirado", variant: "critical" },
  OPEN: { label: "Aberto", variant: "pending" },
  IN_PROGRESS: { label: "Em andamento", variant: "pending" },
  RESOLVED: { label: "Resolvido", variant: "success" },
  CLOSED: { label: "Fechado", variant: "neutral" },
  PARTIAL: { label: "Parcial", variant: "warning" },
  PARTIALLY_PAID: { label: "Parcialmente pago", variant: "warning" },
  TERMINATED: { label: "Encerrado", variant: "neutral" },
  RENEWED: { label: "Renovado", variant: "success" },
  PUBLISHED: { label: "Publicado", variant: "success" },
  UNPUBLISHED: { label: "Não publicado", variant: "neutral" },
  WAITING: { label: "Aguardando", variant: "pending" },
  QUEUED: { label: "Na fila", variant: "pending" },
  PROCESSING: { label: "Em processamento", variant: "pending" },
  CONFIRMED: { label: "Confirmado", variant: "success" },
  SCHEDULED: { label: "Agendado", variant: "pending" },
  RESERVED: { label: "Reservado", variant: "warning" },
  AVAILABLE: { label: "Disponível", variant: "success" },
  SOLD: { label: "Vendido", variant: "neutral" },
  RENTED: { label: "Alugado", variant: "neutral" },
  FAILED: { label: "Com falha", variant: "critical" },
  CANCELLED: { label: "Cancelado", variant: "critical" },
  OVERDUE: { label: "Em atraso", variant: "warning" },
};

const TONE_LABELS_PT: Record<string, string> = {
  ok: "Adequado",
  success: "Adequado",
  info: "Informativo",
  warning: "Atenção",
  critical: "Crítico",
};

function friendlyEntity(path: string): string {
  if (path.startsWith("/leads/")) return "Lead";
  if (path.startsWith("/imoveis/")) return "Imóvel";
  if (path.startsWith("/esteira/deals/")) return "Negócio";
  if (path.startsWith("/esteira")) return "Esteira";
  if (path.startsWith("/contratos/")) return "Contrato";
  if (path.startsWith("/contratos")) return "Contratos";
  if (path.startsWith("/financeiro/repasses")) return "Repasse";
  if (path.startsWith("/financeiro/cobrancas")) return "Cobrança";
  if (path.startsWith("/financeiro/comissoes")) return "Comissão";
  if (path.startsWith("/financeiro/impostos")) return "Imposto";
  if (path.startsWith("/financeiro/payouts")) return "Repasse";
  if (path.startsWith("/financeiro")) return "Financeiro";
  if (path.startsWith("/documentos")) return "Documento";
  if (path.startsWith("/agenda")) return "Agenda";
  if (path.startsWith("/mensagens")) return "Mensagem";
  if (path.startsWith("/relatorios")) return "Relatório";
  if (path.startsWith("/parceiros")) return "Parceiro";
  if (path.startsWith("/locacao/")) return "Locação";
  if (path.startsWith("/locacao")) return "Locações";
  if (path.startsWith("/manutencao")) return "Manutenção";
  if (path.startsWith("/chamados")) return "Chamado";
  return "Abrir";
}

function isAppPath(value: string): boolean {
  return /^\/(leads|imoveis|esteira|contratos|financeiro|documentos|mensagens|agenda|relatorios|parceiros|locacao|manutencao|chamados)(\/|$)/i.test(
    value,
  );
}

function isImageKey(key: string): boolean {
  const k = key.toLowerCase();
  return k === "image" || k === "avatar" || k === "avatar_url" || k === "photo" || k === "picture" || k === "img" || k === "icon";
}

function headerLabel(key: string): string {
  return HEADER_LABELS[key] ?? translateFieldLabelPtBR(key);
}

function getOpenPath(item: Record<string, unknown>): string | undefined {
  const value = item.open_path ?? item.path;
  if (typeof value !== "string") return undefined;
  const normalized = normalizeAiPath(value);
  return isAppPath(normalized) ? normalized : undefined;
}

export function JsonTable({ content, revealablePii, conversationId }: JsonTableProps) {
  const navigate = useNavigate();

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }

  if (!Array.isArray(parsed) || parsed.length === 0 || typeof parsed[0] !== "object" || parsed[0] === null) {
    return null;
  }

  const items = parsed as Record<string, unknown>[];
  const allKeys = new Set<string>();
  for (const item of items) {
    for (const key of Object.keys(item)) allKeys.add(key);
  }

  const priorityKeys = ["title", "name", "nome", "subtitle", "status", "value", "total", "description", "descricao"];
  const keys = Array.from(allKeys).sort((a, b) => {
    const aImg = isImageKey(a);
    const bImg = isImageKey(b);
    if (aImg && !bImg) return 1;
    if (!aImg && bImg) return -1;
    const aIdx = priorityKeys.indexOf(a);
    const bIdx = priorityKeys.indexOf(b);
    if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
    if (aIdx !== -1) return -1;
    if (bIdx !== -1) return 1;
    return a.localeCompare(b);
  });

  const imageKeys = keys.filter(isImageKey);
  const allTableKeys = keys.filter((key) => !imageKeys.includes(key) && !HIDDEN_COLUMNS.has(key));
  const tableKeys = allTableKeys.slice(0, MAX_DESKTOP_COLUMNS);
  const omittedCount = Math.max(0, allTableKeys.length - tableKeys.length);
  const hasActions = items.some((item) => Boolean(getOpenPath(item)));
  const titleOf = (item: Record<string, unknown>) => maskPiiText(String(item.title ?? item.name ?? item.nome ?? ""));
  const getImage = (item: Record<string, unknown>) => {
    for (const key of imageKeys) {
      const value = item[key];
      if (typeof value === "string" && value.startsWith("http")) return value;
    }
    return undefined;
  };

  const renderActions = (item: Record<string, unknown>) => {
    const path = getOpenPath(item);
    if (!path) return null;
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-7 gap-1 px-2 text-caption"
        onClick={() => navigate(path)}
      >
        <ExternalLink className="h-3.5 w-3.5" />
        {friendlyEntity(path)}
      </Button>
    );
  };

  return (
    <div className="@container my-3 min-w-0">
      <div className="hidden overflow-x-auto rounded-lg border border-border bg-card shadow-token-xs @[700px]:block">
        <table className="w-full border-collapse text-xs">
          <caption className="sr-only">Resultados da consulta</caption>
          <thead>
            <tr className="bg-muted/50">
              {imageKeys.length > 0 && <th className="w-8 px-3 py-2 text-left font-semibold text-muted-foreground" />}
              {tableKeys.map((key) => (
                <th key={key} className="whitespace-nowrap px-3 py-2 text-left font-semibold text-muted-foreground">
                  {headerLabel(key)}
                </th>
              ))}
              {hasActions && <th className="px-3 py-2 text-right font-semibold text-muted-foreground">Ação</th>}
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => (
              <tr key={index} className="border-t border-border/50 transition-colors hover:bg-muted/20">
                {imageKeys.length > 0 && (
                  <td className="px-3 py-2">
                    {getImage(item) ? (
                      <UserAvatar
                        name={titleOf(item)}
                        avatarUrl={getImage(item)}
                        className="h-6 w-6"
                        fallbackClassName="bg-secondary text-secondary-foreground text-caption"
                      />
                    ) : (
                      <div className="h-6 w-6" />
                    )}
                  </td>
                )}
                {tableKeys.map((key) => (
                  <td key={key} className="max-w-[260px] px-3 py-2 align-top text-foreground">
                    <CellValue
                      value={item[key]}
                      columnKey={key}
                      navigate={navigate}
                      revealablePii={revealablePii}
                      conversationId={conversationId}
                    />
                  </td>
                ))}
                {hasActions && <td className="px-3 py-2 text-right">{renderActions(item)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-center justify-between border-t border-border/50 bg-muted/20 px-3 py-1.5 text-caption text-muted-foreground">
          <span>
            {items.length} {items.length === 1 ? "registro" : "registros"}
          </span>
          {omittedCount > 0 && <span>+{omittedCount} colunas adicionais</span>}
        </div>
      </div>

      <div className="space-y-2 @[700px]:hidden">
        {items.map((item, index) => {
          const title = titleOf(item);
          const details = allTableKeys.filter((key) => !["title", "name", "nome", "subtitle"].includes(key));
          return (
            <div key={index} className="rounded-xl border border-border bg-card p-3 shadow-token-xs">
              <div className="flex items-start gap-2">
                {getImage(item) && (
                  <UserAvatar
                    name={title}
                    avatarUrl={getImage(item)}
                    className="h-7 w-7"
                    fallbackClassName="bg-secondary text-secondary-foreground text-caption"
                  />
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">{title || `Registro ${index + 1}`}</p>
                  {typeof item.subtitle === "string" && item.subtitle && (
                    <p className="mt-0.5 text-xs text-muted-foreground">{maskPiiText(item.subtitle)}</p>
                  )}
                </div>
              </div>
              <div className="mt-2 space-y-1.5">
                {details.map((key) => (
                  <div key={key} className="grid grid-cols-[minmax(84px,34%)_1fr] gap-2 text-xs">
                    <span className="font-semibold text-muted-foreground">{headerLabel(key)}</span>
                    <span className="min-w-0 break-words text-foreground">
                      <CellValue
                        value={item[key]}
                        columnKey={key}
                        navigate={navigate}
                        revealablePii={revealablePii}
                        conversationId={conversationId}
                      />
                    </span>
                  </div>
                ))}
              </div>
              {renderActions(item) && <div className="mt-3 flex justify-end">{renderActions(item)}</div>}
            </div>
          );
        })}
        <p className="px-1 text-caption text-muted-foreground">
          {items.length} {items.length === 1 ? "registro" : "registros"}
        </p>
      </div>
    </div>
  );
}

function CellValue({
  value,
  columnKey,
  navigate,
  revealablePii,
  conversationId,
}: {
  value: unknown;
  columnKey: string;
  navigate: ReturnType<typeof useNavigate>;
  revealablePii?: RevealablePII[];
  conversationId?: string | null;
}) {
  if (value === null || value === undefined) return <span className="text-muted-foreground/40">—</span>;

  if (typeof value === "boolean") {
    return <span className={value ? "font-medium text-status-ok" : "text-muted-foreground"}>{value ? "Sim" : "Não"}</span>;
  }

  if (typeof value === "number") {
    if (isCurrencyFieldKey(columnKey)) {
      return <span className="tabular-nums">{formatCurrencyBRLPtBR(value)}</span>;
    }
    if ((value > 1_000_000_000 && value < 2_000_000_000) || (value > 1_000_000_000_000 && value < 2_000_000_000_000)) {
      const date = new Date(value > 1_000_000_000_000 ? value : value * 1000);
      if (!Number.isNaN(date.getTime())) return <span>{date.toLocaleDateString("pt-BR")}</span>;
    }
    return <span>{value.toLocaleString("pt-BR")}</span>;
  }

  if (typeof value === "string") {
    const colKey = columnKey.toLowerCase();
    if (colKey === "status" || colKey === "stage" || colKey === "new_status" || colKey === "previous_status") {
      const upper = value.trim().toUpperCase();
      const meta = STATUS_META[upper];
      return (
        <Badge variant={meta?.variant ?? "neutral"} className="rounded-full text-caption">
          {meta?.label ?? translateStatusTextPtBR(value)}
        </Badge>
      );
    }
    if (colKey === "tone") {
      return <span>{TONE_LABELS_PT[value.trim().toLowerCase()] ?? translateStatusTextPtBR(value)}</span>;
    }
    if (colKey === "role" || colKey === "source" || colKey === "type" || colKey === "priority" || colKey === "category" || colKey === "listing_type" || colKey === "action") {
      const tok = translateStatusTokenPtBR(value);
      return <span>{tok !== value ? tok : translateStatusTextPtBR(value)}</span>;
    }
    const normalized = normalizeAiPath(value);
    if (isAppPath(normalized)) {
      return (
        <button type="button" className="font-medium text-primary hover:underline" onClick={() => navigate(normalized)}>
          {friendlyEntity(normalized)}
        </button>
      );
    }
    if (/^[a-f0-9-]{32,}$/i.test(value.trim())) {
      return (
        <span className="break-all font-mono text-muted-foreground" title={value}>
          {value.slice(0, 8)}…
        </span>
      );
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) {
        return <span>{date.toLocaleDateString("pt-BR", { timeZone: "UTC" })}</span>;
      }
    }
    if (value.startsWith("http://") || value.startsWith("https://")) {
      return (
        <a href={value} target="_blank" rel="noopener noreferrer" className="break-all text-primary hover:underline">
          {value.length > 50 ? `${value.slice(0, 47)}…` : value}
        </a>
      );
    }

    const safeCell = OPERATIONAL_NAME_COLUMNS.has(colKey)
      ? maskPiiText(value)
      : maskAuditValue(columnKey, value);

    return (
      <MaskedValue
        value={safeCell}
        revealablePii={revealablePii}
        conversationId={conversationId}
        className="break-words"
      />
    );
  }

  if (Array.isArray(value)) {
    const objectItems = value.filter((v): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v)));
    if (objectItems.length > 0 && objectItems.length <= 6) {
      return (
        <div className="space-y-1 text-caption">
          {objectItems.map((entry, idx) => {
            const act = typeof entry.action === "string" ? translateStatusTextPtBR(entry.action) : "";
            const prevSt = typeof entry.previous_status === "string" ? translateStatusTextPtBR(entry.previous_status) : "";
            const newSt = typeof entry.new_status === "string" ? translateStatusTextPtBR(entry.new_status) : "";
            if (act) {
              return (
                <div key={idx} className="break-words text-foreground">
                  {act}
                  {(prevSt || newSt) && ` (${prevSt || "—"} → ${newSt || "—"})`}
                </div>
              );
            }
            return (
              <div key={idx} className="break-words text-foreground">
                {Object.entries(entry)
                  .slice(0, 5)
                  .map(([ek, ev]) => {
                    const keyLow = ek.trim().toLowerCase();
                    const rawStr = String(ev ?? "—");
                    const valPt =
                      keyLow === "tone"
                        ? (TONE_LABELS_PT[rawStr.trim().toLowerCase()] ?? translateStatusTextPtBR(rawStr))
                        : translateStatusTextPtBR(rawStr);
                    return `${translateFieldLabelPtBR(ek)}: ${valPt}`;
                  })
                  .join(" · ")}
              </div>
            );
          })}
        </div>
      );
    }
  }

  if (value && typeof value === "object" && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > 0 && entries.length <= 8) {
      return (
        <div className="space-y-0.5 text-caption">
          {entries.map(([k, v]) => {
            const label = translateFieldLabelPtBR(k);
            const display =
              typeof v === "number" && isCurrencyFieldKey(k)
                ? formatCurrencyBRLPtBR(v)
                : typeof v === "boolean"
                  ? v
                    ? "Sim"
                    : "Não"
                  : typeof v === "string"
                    ? translateStatusTextPtBR(maskPiiText(v))
                    : JSON.stringify(v);
            return (
              <div key={k} className="break-words">
                <span className="font-medium text-muted-foreground">{label}: </span>
                <span className="text-foreground">{display}</span>
              </div>
            );
          })}
        </div>
      );
    }
  }

  try {
    return <span className="break-all font-mono text-caption text-muted-foreground">{JSON.stringify(value)}</span>;
  } catch {
    return <span className="text-muted-foreground">—</span>;
  }
}
