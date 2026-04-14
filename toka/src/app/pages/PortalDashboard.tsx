import { useEffect, useState } from "react";
import { Link } from "react-router";
import { usePortalAuth } from "../context/PortalAuthContext";
import { portalService } from "../services/portal.service";
import { DealDTO, DealStatus, ChecklistItemDTO } from "../services/deal.service";
import {
  Bell,
  Home,
  Clock,
  CheckCircle2,
  FileText,
  ChevronRight,
  CalendarDays,
  Receipt,
  Wrench,
  MessageSquareText,
  Building2,
} from "lucide-react";
import { clsx } from "clsx";
import { Toaster, toast } from "sonner";

// ── Stage helpers ──

const STAGE_LABELS: Record<DealStatus, string> = {
  NEGOTIATION: "Em negociação",
  PROPOSAL: "Proposta enviada",
  ANALYSIS: "Análise de crédito",
  CONTRACT: "Aguardando assinatura do contrato",
  CONVERTED: "Concluído",
  CANCELLED: "Cancelado",
};

const STAGE_ORDER: DealStatus[] = [
  "NEGOTIATION",
  "PROPOSAL",
  "ANALYSIS",
  "CONTRACT",
  "CONVERTED",
];

function getStageProgress(status: DealStatus) {
  const idx = STAGE_ORDER.indexOf(status);
  if (idx < 0) return { current: 0, total: STAGE_ORDER.length, pct: 0 };
  return {
    current: idx + 1,
    total: STAGE_ORDER.length,
    pct: Math.round(((idx + 1) / STAGE_ORDER.length) * 100),
  };
}

function getStageCTA(status: DealStatus): string | null {
  switch (status) {
    case "CONTRACT":
      return "Assinar contrato";
    case "ANALYSIS":
      return "Acompanhar análise";
    case "PROPOSAL":
      return "Ver proposta";
    default:
      return null;
  }
}

// ── Reminder helpers ──

interface Reminder {
  id: string;
  icon: typeof Clock;
  text: string;
  iconColor: string;
}

function deriveReminders(deal: DealDTO): Reminder[] {
  const reminders: Reminder[] = [];

  const pending = deal.checklist?.filter(
    (c: ChecklistItemDTO) => c.status === "PENDING" || c.status === "REJECTED"
  );
  if (pending && pending.length > 0) {
    reminders.push({
      id: "docs",
      icon: FileText,
      text: `${pending.length} documento${pending.length > 1 ? "s" : ""} pendente${pending.length > 1 ? "s" : ""}`,
      iconColor: "text-amber-500",
    });
  }

  if (deal.status === "CONTRACT") {
    reminders.push({
      id: "contract",
      icon: Clock,
      text: "Contrato disponível para assinatura",
      iconColor: "text-primary-600",
    });
  }

  if (deal.status === "ANALYSIS") {
    reminders.push({
      id: "analysis",
      icon: CheckCircle2,
      text:
        deal.due_diligence?.status === "IN_PROGRESS"
          ? "Análise de crédito em andamento"
          : "Análise de crédito pendente",
      iconColor: "text-blue-500",
    });
  }

  return reminders;
}

// ── Quick access ──

const QUICK_ACCESS = [
  { label: "Agendar visita", icon: CalendarDays, href: "/portal/menu" },
  { label: "Meus boletos", icon: Receipt, href: "/portal/menu" },
  { label: "Chamado", icon: Wrench, href: "/portal/menu" },
  { label: "Falar com IA", icon: MessageSquareText, href: "/portal/menu" },
];

// ── Component ──

export function PortalDashboard() {
  const { user } = usePortalAuth();
  const [deals, setDeals] = useState<DealDTO[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const data = await portalService.getDeals();
        setDeals(Array.isArray(data) ? data : []);
      } catch {
        toast.error("Não foi possível carregar seus negócios.");
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const firstName = user?.name?.split(" ")[0] || "Cliente";
  const activeDeal = deals.find(
    (d) => d.status !== "CONVERTED" && d.status !== "CANCELLED"
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-muted-foreground">Carregando...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto">
      <Toaster position="top-center" richColors />

      {/* Header */}
      <header className="px-5 pt-8 pb-4 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground italic leading-tight">
            Olá {firstName},
          </h1>
          <p className="text-lg font-bold text-foreground italic leading-tight">
            {activeDeal ? "seu novo lar está quase pronto." : "bem-vindo ao portal."}
          </p>
        </div>
        <button className="relative p-2 rounded-full bg-card border border-border mt-1">
          <Bell className="w-5 h-5 text-foreground" />
          {deals.length > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 bg-destructive text-white text-[10px] font-bold rounded-full flex items-center justify-center">
              {deals.length}
            </span>
          )}
        </button>
      </header>

      {/* Hero deal card */}
      {activeDeal && <HeroDealCard deal={activeDeal} />}

      {/* Other deals */}
      {deals.filter((d) => d.id !== activeDeal?.id).length > 0 && (
        <section className="px-5 mt-6">
          <h2 className="text-sm font-bold text-foreground mb-3">
            Outros negócios
          </h2>
          <div className="space-y-3">
            {deals
              .filter((d) => d.id !== activeDeal?.id)
              .map((deal) => (
                <Link
                  key={deal.id}
                  to={`/portal/deals/${deal.id}`}
                  className="flex items-center gap-3 bg-card rounded-xl border border-border p-4 hover:shadow-sm transition-shadow"
                >
                  <div className="w-10 h-10 rounded-lg bg-primary-50 flex items-center justify-center flex-shrink-0">
                    <Building2 className="w-5 h-5 text-primary-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      Ref: {deal.display_id || deal.id.substring(0, 8)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {deal.type === "SALE" ? "Compra" : "Locação"} ·{" "}
                      {STAGE_LABELS[deal.status] || deal.status}
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                </Link>
              ))}
          </div>
        </section>
      )}

      {/* Reminders */}
      {activeDeal && deriveReminders(activeDeal).length > 0 && (
        <section className="px-5 mt-8">
          <h2 className="text-base font-bold text-foreground mb-3">
            Lembretes
          </h2>
          <div className="space-y-2">
            {deriveReminders(activeDeal).map((r) => {
              const Icon = r.icon;
              return (
                <Link
                  key={r.id}
                  to={`/portal/deals/${activeDeal.id}`}
                  className="flex items-center justify-between bg-card rounded-xl border border-border p-4 hover:shadow-sm transition-shadow"
                >
                  <div className="flex items-center gap-3">
                    <Icon className={clsx("w-5 h-5", r.iconColor)} />
                    <span className="text-sm text-foreground">{r.text}</span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground" />
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Quick access */}
      <section className="px-5 mt-8">
        <h2 className="text-sm font-bold text-muted-foreground uppercase tracking-wider mb-3">
          Acesso rápido
        </h2>
        <div className="grid grid-cols-2 gap-3">
          {QUICK_ACCESS.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                to={item.href}
                className="bg-card border border-border rounded-xl p-4 hover:shadow-sm transition-shadow"
              >
                <Icon className="w-5 h-5 text-muted-foreground mb-2" />
                <span className="text-sm font-medium text-foreground">
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Empty state */}
      {deals.length === 0 && (
        <section className="px-5 mt-8">
          <div className="bg-card border border-border rounded-2xl p-10 text-center">
            <Home className="w-12 h-12 text-muted-foreground mx-auto mb-4 opacity-50" />
            <h3 className="text-lg font-bold text-foreground mb-2">
              Nenhum negócio encontrado
            </h3>
            <p className="text-sm text-muted-foreground max-w-xs mx-auto">
              Você ainda não possui negócios vinculados a esta conta.
            </p>
          </div>
        </section>
      )}

      <div className="h-8" />
    </div>
  );
}

// ── Hero deal card ──

function HeroDealCard({ deal }: { deal: DealDTO }) {
  const progress = getStageProgress(deal.status);
  const cta = getStageCTA(deal.status);

  return (
    <section className="px-5">
      <Link
        to={`/portal/deals/${deal.id}`}
        className="block bg-card rounded-2xl border border-border overflow-hidden shadow-sm hover:shadow-md transition-shadow"
      >
        {/* Image placeholder */}
        <div className="relative h-44 bg-gradient-to-br from-primary-100 to-primary-50 flex items-center justify-center">
          <Home className="w-16 h-16 text-primary-300" />
          <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 bg-card/90 backdrop-blur-sm rounded-full px-3 py-1 text-xs font-semibold text-foreground border border-border">
            <span className="w-2 h-2 rounded-full bg-primary-500" />
            Em andamento
          </span>
        </div>

        <div className="p-4 space-y-3">
          <div>
            <p className="font-bold text-foreground">
              {deal.display_id
                ? `Negócio ${deal.display_id}`
                : `Ref: ${deal.property_id.substring(0, 8)}`}
            </p>
            <p className="text-sm text-muted-foreground">
              {deal.type === "SALE" ? "Compra e Venda" : "Locação"}
            </p>
          </div>

          {/* Stage info */}
          <div className="bg-muted rounded-xl p-3">
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">
              Etapa atual
            </p>
            <p className="text-sm font-bold text-foreground mt-0.5">
              {STAGE_LABELS[deal.status] || deal.status}
            </p>
          </div>

          {/* Progress bar */}
          <div>
            <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-primary-500 to-primary-400 rounded-full transition-all"
                style={{ width: `${progress.pct}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground mt-1.5">
              Etapa {progress.current} de {progress.total} — {progress.pct}%
              concluído
            </p>
          </div>

          {/* CTA */}
          {cta && (
            <button className="w-full flex items-center justify-center gap-2 py-3 bg-primary-600 text-white font-bold rounded-xl text-sm">
              <FileText className="w-4 h-4" />
              {cta}
            </button>
          )}
        </div>
      </Link>
    </section>
  );
}
