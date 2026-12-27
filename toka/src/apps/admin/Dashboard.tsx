import {
  Users,
  Calendar,
  FileText,
  Wallet,
  ArrowRight,
  Check,
  CheckCircle2,
  TrendingUp,
  MapPin,
  MessageCircle,
  Phone,
  Home,
  Target,
  Navigation,
} from "lucide-react";
import { EmptyState } from "../../shared/ui/EmptyState";
import { useNavigate } from "react-router";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { useAuth } from "../../shared/context/AuthContext";
import { useFocusMode } from "../../shared/context/FocusModeContext";
import { usePermissionsContext } from "../../shared/context/PermissionsContext";
import { useEffect, useState, useRef, useMemo, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { resolvePropertyDisplay } from "../../shared/data";
import { formatLeadInterest } from "../../shared/lib/leads/format";
import { buildWhatsAppHref, leadSourceLabel } from "../../shared/lib/leads/labels";
import { useLeadsContext } from "../../shared/context/LeadsContext";
import { usePropertiesContext } from "../../shared/context/PropertiesContext";
import { useCalendarContext } from "../../shared/context/CalendarContext";
import { useEsteiraDeals } from "../../shared/hooks/useEsteiraDeals";
import { useTheme } from "../../shared/context/ThemeContext";
import { CompanyLogo } from "../../shared/components/CompanyLogo";
import { leadService } from "../../shared/services/lead.service";
import { dealService } from "../../shared/services/deal.service";
import { brokerService } from "../../shared/services/broker.service";
import { commissionService } from "../../shared/services/commission.service";
import { messageService, type Channel } from "../../shared/services/message.service";
import { settingsService } from "../../shared/services/settings.service";
import { getDealNextStep } from "../../shared/deals/dealStages";
import { DealStageProgress } from "../../features/esteira/components/esteira/DealStageProgress";

import { Button } from "../../shared/ui/button";
import { MetricValue } from "../../shared/ui/metric-value";
import { Avatar, AvatarFallback, AvatarImage } from "../../shared/ui/avatar";
import { MediaImage } from "../../shared/components/MediaImage";
import { getAvatarThumbUrl } from "../../shared/media";

function formatRelativeWait(iso?: string): string {
  if (!iso) return "";
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "";
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return "agora";
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH} h`;
  const diffD = Math.floor(diffH / 24);
  return diffD === 1 ? "há 1 dia" : `há ${diffD} dias`;
}

function getChannelInitials(name?: string): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function handleCardKeyDown(e: ReactKeyboardEvent<HTMLElement>, onActivate: () => void) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    onActivate();
  }
}

export function Dashboard() {
  const navigate = useNavigate();
  const { leads } = useLeadsContext();
  const { deals } = useEsteiraDeals();
  const { appointments, updateAppointment } = useCalendarContext();
  const { properties } = usePropertiesContext();
  const { user, companies, isLoading } = useAuth();
  const { theme } = useTheme();
  const { focusMode } = useFocusMode();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  const [leadStats, setLeadStats] = useState({ total: 0, conversion_rate: 0 });
  const [dealStats, setDealStats] = useState({ monthly_sales: 0 });
  const [monthlySalesGoal, setMonthlySalesGoal] = useState<number | null>(null);
  const [commissionValue, setCommissionValue] = useState(0);
  const [busyAppointmentId, setBusyAppointmentId] = useState<string | null>(null);
  const [awaitingChannels, setAwaitingChannels] = useState<Channel[]>([]);

  const redirectAttempted = useRef(false);

  useEffect(() => {
    if (!isLoading && user && (!companies || companies.length === 0)) {
      // Avoid immediate redirect on first paint — the auth context may still
      // be settling after company creation or token refresh. A brief delay
      // prevents aborting lazy chunks and API requests already in-flight.
      if (redirectAttempted.current) return;
      redirectAttempted.current = true;
      const timer = setTimeout(() => {
        navigate("/onboarding");
      }, 800);
      return () => clearTimeout(timer);
    }
  }, [user, companies, isLoading, navigate]);

  useEffect(() => {
    if (permissionsLoading || !user?.current_company_id) return;

    if (can("leads:read")) {
      leadService
        .getStats()
        .then((stats) => {
          setLeadStats({
            total: stats.total,
            conversion_rate: stats.conversion_rate,
          });
        })
        .catch(console.error);
    }

    if (can("finance:read")) {
      commissionService
        .list()
        .then((res) => {
          const total = (res.data || []).reduce((sum, c) => sum + c.amount, 0);
          setCommissionValue(total);
        })
        .catch(() => setCommissionValue(0));
    }

    settingsService
      .getCompanySettings()
      .then((cs) => {
        const goal = Number(cs?.monthlySalesGoal ?? 0);
        setMonthlySalesGoal(Number.isFinite(goal) && goal > 0 ? goal : null);
      })
      .catch(() => setMonthlySalesGoal(null));

    if (can("messages:read")) {
      messageService
        .listChannels()
        .then((channels) => {
          const waiting = (channels || [])
            .filter((c) => (c.unread_count ?? 0) > 0)
            .sort((a, b) => {
              const aTime = new Date(a.last_message?.sent_at || a.updated_at || 0).getTime();
              const bTime = new Date(b.last_message?.sent_at || b.updated_at || 0).getTime();
              return aTime - bTime;
            })
            .slice(0, 8);
          setAwaitingChannels(waiting);
        })
        .catch(() => setAwaitingChannels([]));
    }

    if (user?.permission === "corretor" || user?.permission === "broker") {
      brokerService
        .getPerformance(user.id)
        .then((response) => {
          if (response.data) {
            setDealStats({ monthly_sales: response.data.data.sales_volume || 0 });
            setLeadStats((prev) => ({ ...prev, conversion_rate: response.data.data.conversion_rate || 0 }));
          }
        })
        .catch(console.error);
    } else if (can("deals:read")) {
      dealService
        .getStats()
        .then((response) => {
          if (response.data) {
            setDealStats({ monthly_sales: response.data.data.monthly_sales || 0 });
          }
        })
        .catch(console.error);
    }
  }, [can, permissionsLoading, user?.current_company_id, user?.id, user?.permission]);

  const todayRaw = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
  const today = todayRaw.charAt(0).toUpperCase() + todayRaw.slice(1);

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(val);

  // O backend (lead stats e performance do corretor) devolve a taxa de
  // conversão como FRAÇÃO 0..1 (converted/total); o bloco exibe percentual.
  // Sem o ×100, 100% aparecia como "1%".
  const formatConversionRate = (rate: number | undefined) => `${Math.round((rate ?? 0) * 100)}%`;

  const todayDate = new Date();
  const todayStr =
    todayDate.getFullYear() +
    "-" +
    String(todayDate.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(todayDate.getDate()).padStart(2, "0");

  const dashboardTasks = useMemo(
    () =>
      appointments
        .filter((apt) => apt.date === todayStr && apt.status !== "Cancelado")
        .sort((a, b) => a.time.localeCompare(b.time))
        .slice(0, 5)
        .map((apt) => {
          const linkedLead = apt.leadId ? leads.find((l) => l.id === apt.leadId) : undefined;
          const whatsappHref = buildWhatsAppHref(linkedLead?.phone);
          const trimmedLocation = apt.location?.trim() || "";
          const routeHref = trimmedLocation
            ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmedLocation)}`
            : null;
          return {
            id: apt.id,
            type: apt.type.toLowerCase(),
            title: apt.title,
            time: apt.time,
            client: apt.client,
            location: trimmedLocation,
            routeHref,
            whatsappHref,
            originalStatus: apt.status,
            status: apt.status === "Concluido" ? "completed" : "pending",
          };
        }),
    [appointments, leads, todayStr],
  );

  const nextUpcomingTask = useMemo(
    () => dashboardTasks.find((t) => t.status !== "completed") ?? null,
    [dashboardTasks],
  );

  const handleToggleTaskStatus = async (taskId: string, currentlyCompleted: boolean) => {
    setBusyAppointmentId(taskId);
    try {
      await updateAppointment(taskId, {
        status: currentlyCompleted ? "Agendado" : "Concluido",
      });
    } finally {
      setBusyAppointmentId(null);
    }
  };

  const dashboardLeads = useMemo(
    () =>
      leads
        .filter((l) => l.status === "Novo" || l.status === "Em Atendimento")
        .slice(0, 5)
        .map((l) => ({
          id: l.id,
          name: l.name,
          interest: formatLeadInterest(resolvePropertyDisplay(l.property, properties), l.leadType, l.budget).text,
          status: l.status,
          source: leadSourceLabel(l.source),
          whatsappHref: buildWhatsAppHref(l.phone),
          avatar: l.avatar,
        })),
    [leads, properties],
  );

  const myNegotiations = useMemo(
    () =>
      deals
        .filter((d) => d.brokerId === user?.id && d.stage !== "Concluído" && d.stage !== "Perdido")
        .slice(0, 5)
        .map((d) => {
          const prop = properties.find((p) => p.id === d.propertyId);
          return {
            id: d.id,
            client: d.client,
            property: d.property,
            type: d.type,
            value: d.value,
            stage: d.stage,
            allSignersSigned: d.allSignersSigned,
            proposalAccepted: d.proposalAccepted,
            nextStep: getDealNextStep(d.stage, d.allSignersSigned, d.proposalAccepted),
            // Sem foto do imóvel, `MediaImage` já cai no próprio fallback — o
            // placeholder remoto do Unsplash saiu do projeto (a requisição externa
            // vazava do gate e2e).
            image: prop?.image,
          };
        }),
    [deals, properties, user?.id],
  );

  const activeLeadsCount = useMemo(
    () => leads.filter((l) => l.status !== "Perdido" && l.status !== "Convertido").length,
    [leads],
  );
  const visitsTodayCount = useMemo(
    () => appointments.filter((a) => a.date === todayStr && a.type === "Visita").length,
    [appointments, todayStr],
  );
  const pendingProposalsCount = useMemo(
    () => deals.filter((d) => d.stage === "Proposta" || d.stage === "Análise").length,
    [deals],
  );

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center bg-muted ">
        <div className="w-8 h-8 border-4 border-primary-500 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  const companiesList = Array.isArray(companies) ? companies : [];
  const currentCompany = companiesList.find((c) => c.id === user?.current_company_id) || companiesList[0];
  const companyName = currentCompany?.name || "Sua Imobiliária";

  return (
    <div className="flex flex-col h-full bg-muted overflow-auto">
      {/*
        `z-20` (e não `z-10`) porque a linha do tempo da Agenda do Dia usa
        `z-10` nos marcadores: como eles vêm DEPOIS no DOM, com o mesmo
        z-index os marcadores pintavam por cima deste cabeçalho sticky quando a
        Home rolava — o marcador do stepper aparecia solto sobre "Atender Novo
        Lead". Continua abaixo do cabeçalho do app (`z-40`, em Layout.tsx).
      */}
      <div className="flex-none px-4 py-4 sm:px-6 sm:py-5 lg:px-8 border-b border-border bg-card sm:sticky sm:top-0 z-20">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-foreground tracking-tight">Painel</h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-sm">
              <span className="font-medium text-foreground whitespace-nowrap">Olá, {user?.firstname || "Corretor"}</span>
              <span className="hidden sm:inline text-muted-foreground/60" aria-hidden="true">|</span>
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <CompanyLogo logoUrl={theme?.logoUrl} className="w-4 h-4 object-contain opacity-80 shrink-0" />
                <span className="font-medium text-foreground truncate">{companyName}</span>
              </span>
              <span className="hidden sm:inline text-muted-foreground/60" aria-hidden="true">|</span>
              <p className="text-muted-foreground whitespace-nowrap">{today}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={() => navigate("/leads")} className="flex items-center justify-center gap-2" variant="outline">
              <Users className="w-4 h-4" />
              <span>Atender Novo Lead</span>
            </Button>
          </div>
        </div>
      </div>

      <div className="flex-1 p-6 pb-24 lg:p-8 lg:pb-24 space-y-6">
        <AnimatePresence initial={false}>
          {!focusMode && (
            /* overflow-hidden evita que o conteúdo interno (height > 0) vaze
               sobre os cards abaixo durante a animação de entrada/saída —
               causa da sobreposição quando os KPIs estão zerados. */
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3, ease: "easeInOut" }}
              style={{ overflow: "hidden" }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate("/leads")}
                  onKeyDown={(e) => handleCardKeyDown(e, () => navigate("/leads"))}
                  className="min-w-0 bg-card p-5 rounded-2xl border border-border shadow-sm flex items-center justify-between gap-3 group cursor-pointer hover:border-primary-300 dark:hover:border-primary-600 transition-all"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-muted-foreground text-sm font-medium mb-1">Leads Ativos</p>
                    <MetricValue as="h2" value={activeLeadsCount} size="lg" className="text-foreground" />
                  </div>
                  <div className="p-3 shrink-0 bg-primary-50 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 rounded-xl group-hover:bg-primary-100 dark:group-hover:bg-primary-900/60 transition-colors">
                    <Users className="w-6 h-6" />
                  </div>
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate("/agenda")}
                  onKeyDown={(e) => handleCardKeyDown(e, () => navigate("/agenda"))}
                  className="min-w-0 bg-card p-5 rounded-2xl border border-border shadow-sm flex items-center justify-between gap-3 group cursor-pointer hover:border-stage-contract/40 dark:hover:border-stage-contract transition-all"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-muted-foreground text-sm font-medium mb-1">Visitas Hoje</p>
                    <MetricValue as="h2" value={visitsTodayCount} size="lg" className="text-foreground" />
                  </div>
                  <div className="p-3 shrink-0 bg-stage-contract/10 text-stage-contract rounded-xl group-hover:bg-stage-contract/15 transition-colors">
                    <Calendar className="w-6 h-6" />
                  </div>
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate("/esteira")}
                  onKeyDown={(e) => handleCardKeyDown(e, () => navigate("/esteira"))}
                  className="min-w-0 bg-card p-5 rounded-2xl border border-border shadow-sm flex items-center justify-between gap-3 group cursor-pointer hover:border-orange-300 dark:hover:border-orange-600 transition-all"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-muted-foreground text-sm font-medium mb-1">Propostas Pendentes</p>
                    <MetricValue as="h2" value={pendingProposalsCount} size="lg" className="text-foreground" />
                  </div>
                  <div className="p-3 shrink-0 bg-orange-50 dark:bg-orange-900/40 text-orange-600 dark:text-orange-400 rounded-xl group-hover:bg-orange-100 dark:group-hover:bg-orange-900/60 transition-colors">
                    <FileText className="w-6 h-6" />
                  </div>
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate("/financeiro/comissoes")}
                  onKeyDown={(e) => handleCardKeyDown(e, () => navigate("/financeiro/comissoes"))}
                  className="min-w-0 bg-card p-5 rounded-2xl border border-border shadow-sm flex items-center justify-between gap-3 group cursor-pointer hover:border-status-ok/40 dark:hover:border-status-ok transition-all"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-muted-foreground text-sm font-medium mb-1">Comissões (Est.)</p>
                    <MetricValue as="h2" value={formatCurrency(commissionValue)} size="lg" className="text-foreground" />
                  </div>
                  <div className="p-3 shrink-0 bg-status-ok-soft text-status-ok rounded-xl group-hover:bg-status-ok-soft dark:group-hover:bg-status-ok/60 transition-colors">
                    <Wallet className="w-6 h-6" />
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {awaitingChannels.length > 0 && (
          <section aria-label="Esperando sua resposta" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-primary" />
                Esperando sua resposta
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-micro font-bold text-primary tabular-nums">
                  {awaitingChannels.length}
                </span>
              </h2>
              <Button variant="ghost" size="sm" onClick={() => navigate("/mensagens")} className="text-xs h-auto py-1">
                Ver mensagens
              </Button>
            </div>
            <div className="flex gap-3 overflow-x-auto pb-1 snap-x snap-mandatory scrollbar-none">
              {awaitingChannels.map((channel) => {
                const waitTime = formatRelativeWait(channel.last_message?.sent_at || channel.updated_at);
                const unread = channel.unread_count ?? 0;
                const displayName = channel.name || channel.external_phone || "Conversa";
                return (
                  <button
                    key={channel.id}
                    type="button"
                    onClick={() => navigate(`/mensagens/${channel.id}`)}
                    className="snap-start shrink-0 w-64 rounded-2xl border border-border bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-card/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                  >
                    <div className="flex items-center gap-3 mb-2.5 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                        {getChannelInitials(displayName)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-foreground truncate">{displayName}</p>
                        <p className="text-micro font-medium text-primary tabular-nums">
                          {waitTime || "Aguardando retorno"}
                        </p>
                      </div>
                      {unread > 0 && (
                        <span className="shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-micro font-bold text-primary-foreground tabular-nums">
                          {unread > 99 ? "99+" : unread}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                      {channel.last_message?.content || "Nova mensagem recebida"}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col">
            <div className="p-5 border-b border-border flex items-center justify-between gap-2">
              <h3 className="font-bold text-foreground flex items-center gap-2 whitespace-nowrap">
                <Calendar className="w-5 h-5 text-primary-500 dark:text-primary-400 shrink-0" /> Agenda do Dia
              </h3>
              <Button variant="ghost" size="sm" onClick={() => navigate("/agenda")} className="text-xs h-auto py-1 shrink-0 whitespace-nowrap">
                Ver todas
              </Button>
            </div>
            <div className="p-5 flex-1">
              {dashboardTasks.length > 0 ? (
                <div className="space-y-4">
                  {nextUpcomingTask && (
                    <div
                      className="flex flex-wrap items-center gap-2 pb-4 border-b border-border/70"
                      aria-label="Ações rápidas do próximo compromisso"
                    >
                      {nextUpcomingTask.routeHref && (
                        <a
                          href={nextUpcomingTask.routeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex flex-1 min-w-[5.5rem] items-center justify-center gap-1.5 rounded-xl bg-primary/10 px-3 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                        >
                          <Navigation className="w-3.5 h-3.5 shrink-0" />
                          <span>Rota</span>
                        </a>
                      )}
                      {nextUpcomingTask.whatsappHref && (
                        <a
                          href={nextUpcomingTask.whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex flex-1 min-w-[6rem] items-center justify-center gap-1.5 rounded-xl bg-primary/10 px-3 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={busyAppointmentId === nextUpcomingTask.id}
                        onClick={() => void handleToggleTaskStatus(nextUpcomingTask.id, false)}
                        className="inline-flex flex-1 min-w-[5.5rem] items-center justify-center gap-1.5 rounded-xl bg-primary/10 px-3 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                      >
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>Concluir</span>
                      </button>
                    </div>
                  )}

                  <ul className="divide-y divide-border/60">
                    {dashboardTasks.map((task) => {
                      const isCompleted = task.status === "completed";
                      const isBusy = busyAppointmentId === task.id;
                      return (
                        <li key={task.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                          <span
                            className={clsx(
                              "w-12 shrink-0 pt-0.5 text-sm font-semibold tabular-nums",
                              isCompleted ? "text-muted-foreground line-through" : "text-foreground",
                            )}
                          >
                            {task.time}
                          </span>

                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => navigate(`/agenda?apt=${task.id}`)}
                            onKeyDown={(e) => handleCardKeyDown(e, () => navigate(`/agenda?apt=${task.id}`))}
                            className="min-w-0 flex-1 cursor-pointer rounded-lg px-1 -mx-1 py-0.5 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <h4
                                title={task.title}
                                className={clsx(
                                  "text-sm font-semibold text-foreground truncate",
                                  isCompleted && "line-through text-muted-foreground",
                                )}
                              >
                                {task.title}
                              </h4>
                              {(task.type === "visita" || task.type === "vistoria") && (
                                <MapPin className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                              )}
                              {task.type === "ligacao" && (
                                <Phone className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                              )}
                            </div>
                            <p
                              title={task.location ? `${task.client} · ${task.location}` : task.client}
                              className={clsx(
                                "text-xs text-muted-foreground mt-0.5 truncate",
                                isCompleted && "line-through opacity-75",
                              )}
                            >
                              {[task.client, task.location].filter(Boolean).join(" · ") || "Sem cliente vinculado"}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            aria-pressed={isCompleted}
                            aria-label={isCompleted ? `Reabrir ${task.title}` : `Concluir ${task.title}`}
                            title={isCompleted ? "Reabrir compromisso" : "Marcar como concluído"}
                            onClick={() => void handleToggleTaskStatus(task.id, isCompleted)}
                            className={clsx(
                              "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50",
                              isCompleted
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-muted-foreground/40 bg-transparent text-transparent hover:border-primary hover:bg-primary/10 hover:text-primary",
                            )}
                          >
                            <Check className="w-3.5 h-3.5" strokeWidth={2.75} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : (
                <div className="h-full flex items-center justify-center">
                  <EmptyState
                    icon={Calendar}
                    title="Sua agenda está livre"
                    message="Você não tem compromissos para hoje. Aproveite para organizar suas próximas atividades."
                    action={
                      <Button onClick={() => navigate("/agenda")} variant="secondary" className="text-xs">
                        Agendar Compromisso
                      </Button>
                    }
                    className="border-none shadow-none bg-transparent"
                  />
                </div>
              )}
            </div>
            <div className="p-4 border-t border-border bg-muted /50 rounded-b-2xl">
              <Button variant="outline" onClick={() => navigate("/agenda")} className="w-full bg-card">
                + Adicionar Tarefa
              </Button>
            </div>
          </div>

          <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col min-w-0">
            <div className="p-5 border-b border-border flex items-center justify-between">
              <h3 className="font-bold text-foreground flex items-center gap-2">
                <Users className="w-5 h-5 text-primary-600" /> Leads Recentes
              </h3>
            </div>
            <div className="p-5 flex-1 space-y-4">
              {dashboardLeads.length > 0 ? (
                dashboardLeads.map((lead) => (
                  <div
                    key={lead.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate(`/leads/${lead.id}`)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        navigate(`/leads/${lead.id}`);
                      }
                    }}
                    className="p-4 rounded-xl border border-border hover:border-border dark:hover:border-foreground/25 transition-colors cursor-pointer min-w-0"
                  >
                    <div className="flex items-start justify-between gap-2 mb-3 min-w-0">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <Avatar className="w-10 h-10 border border-border shrink-0">
                          {lead.avatar ? <AvatarImage src={getAvatarThumbUrl(lead.avatar, 80)} alt={lead.name} /> : null}
                          <AvatarFallback>{lead.name.charAt(0).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <h4 className="text-sm font-bold text-foreground truncate">{lead.name}</h4>
                          <span className="text-micro text-muted-foreground bg-muted px-1.5 py-0.5 rounded uppercase font-medium">
                            {lead.source}
                          </span>
                        </div>
                      </div>
                      <span className={clsx("text-micro font-bold px-2 py-1 rounded-md shrink-0 whitespace-nowrap", "bg-status-info-soft text-status-info")}>
                        {lead.status}
                      </span>
                    </div>
                    <div className="space-y-1.5 mb-4 min-w-0">
                      <p className="text-xs text-muted-foreground flex items-center gap-1.5 min-w-0">
                        <Home className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> <span className="truncate">{lead.interest}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!lead.whatsappHref}
                        title={lead.whatsappHref ? "Abrir conversa no WhatsApp" : "Telefone não informado"}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (lead.whatsappHref) window.open(lead.whatsappHref, "_blank", "noopener,noreferrer");
                        }}
                        className="flex-1 min-w-0 text-xs gap-1 px-2.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5 shrink-0" /> WhatsApp
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/leads/${lead.id}`);
                        }}
                        className="flex-1 min-w-0 text-xs gap-1 px-2.5"
                      >
                        Ver Ficha <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </Button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="h-full flex items-center justify-center">
                  <EmptyState
                    icon={Users}
                    title="Sem leads recentes"
                    message="Sua base de leads está vazia. Comece prospectando novos clientes para movimentar sua esteira."
                    action={
                      <Button onClick={() => navigate("/leads")} variant="secondary" className="text-xs">
                        Adicionar Novo Lead
                      </Button>
                    }
                    className="border-none shadow-none bg-transparent"
                  />
                </div>
              )}
            </div>
            <div className="p-4 border-t border-border ">
              <Button variant="ghost" onClick={() => navigate("/leads")} className="w-full text-sm font-medium">
                Ver todos os leads ativos
              </Button>
            </div>
          </div>

          <div className="space-y-6">
            <div className="bg-card rounded-2xl border border-border shadow-sm p-5">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className="font-bold text-foreground flex items-center gap-2 whitespace-nowrap">
                  <Target className="w-5 h-5 text-status-ok shrink-0" /> Metas do Mês
                </h3>
                {!monthlySalesGoal && can("settings:manage_general") && (
                  <button
                    type="button"
                    onClick={() => navigate("/configuracoes?tab=general")}
                    className="text-xs font-semibold text-primary hover:underline underline-offset-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded"
                  >
                    Definir meta
                  </button>
                )}
              </div>

              <div className="space-y-4">
                <div>
                  <div className="flex justify-between items-baseline gap-2 text-sm mb-1.5">
                    <span className="font-medium text-foreground">VGV Vendido</span>
                    <span className="font-bold text-foreground tabular-nums">
                      {formatCurrency(dealStats?.monthly_sales || 0)}
                    </span>
                  </div>
                  {monthlySalesGoal && monthlySalesGoal > 0 && (() => {
                    const actual = dealStats?.monthly_sales || 0;
                    const rawPct = Math.round((actual / monthlySalesGoal) * 100);
                    const visualPct = Math.min(100, Math.max(0, (actual / monthlySalesGoal) * 100));
                    return (
                      <div className="space-y-1.5">
                        <div
                          role="progressbar"
                          aria-label="Progresso da meta mensal de vendas"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.min(100, Math.max(0, rawPct))}
                          className="h-2 w-full overflow-hidden rounded-full bg-muted"
                        >
                          <div
                            className="h-full rounded-full bg-primary transition-all duration-500"
                            style={{ width: `${visualPct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                          <span>
                            {formatCurrency(actual)} de {formatCurrency(monthlySalesGoal)}
                          </span>
                          <span className="font-semibold text-primary">{rawPct}%</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="font-medium text-foreground">Taxa de Conversão</span>
                    <span className="font-bold text-foreground tabular-nums">{formatConversionRate(leadStats?.conversion_rate)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col flex-1">
              <div className="p-5 border-b border-border flex items-center justify-between">
                <h3 className="font-bold text-foreground flex items-center gap-2">
                  <TrendingUp className="w-5 h-5 text-primary-500 dark:text-primary-400" /> Negociações Ativas
                </h3>
              </div>
              <div className="p-5 space-y-4">
                {myNegotiations.length > 0 ? (
                  myNegotiations.map((neg) => (
                    <div
                      key={neg.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => navigate(`/esteira/deals/${neg.id}`)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          navigate(`/esteira/deals/${neg.id}`);
                        }
                      }}
                      className="flex gap-4 group cursor-pointer"
                    >
                      <MediaImage src={neg.image} alt={neg.property} className="w-16 h-16 rounded-xl object-cover border border-border shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <h4 className="text-sm font-bold text-foreground truncate group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors">
                            {neg.client}
                          </h4>
                          <span className="text-micro font-bold text-primary-700 dark:text-primary-300 bg-primary-50 dark:bg-primary-900/40 px-1.5 py-0.5 rounded whitespace-nowrap">
                            {neg.stage}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate mb-1">{neg.property}</p>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-foreground ">
                            {formatCurrency(neg.value)}
                            {neg.type === "Locação" && <span className="text-muted-foreground font-normal">/mês</span>}
                          </span>
                        </div>
                        <DealStageProgress
                          stage={neg.stage}
                          allSignersSigned={neg.allSignersSigned}
                          proposalAccepted={neg.proposalAccepted}
                          compact
                          className="mt-2"
                        />
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="h-full flex items-center justify-center">
                    <EmptyState
                      icon={TrendingUp}
                      title="Nenhuma negociação ativa"
                      message="Você ainda não possui negociações em andamento. Converta um lead para iniciar."
                      action={
                        <Button onClick={() => navigate("/esteira")} variant="secondary" className="text-xs">
                          Acessar Esteira Digital
                        </Button>
                      }
                      className="border-none shadow-none bg-transparent"
                    />
                  </div>
                )}
              </div>
              <div className="p-4 border-t border-border mt-auto">
                <Button variant="ghost" onClick={() => navigate("/esteira")} className="w-full text-sm font-medium">
                  Ir para Esteira Digital
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
