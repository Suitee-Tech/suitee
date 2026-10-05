import { useState, useId, useMemo, useCallback, useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Calendar as CalendarIcon,
  Clock,
  MapPin,
  User,
  Phone,
  Video,
  Home,
  Search,
  Filter,
  LayoutGrid,
  List,
  Columns3,
  CalendarDays,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Edit3,
  Trash2,
  Bell,
  FileText,
  ClipboardCheck,
  ChevronDown,
  Loader2,
  UserPlus,
  ChevronsUpDown,
  Check,
  X,
} from "lucide-react";
import {
  format,
  addDays,
  addMonths,
  subMonths,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  isSameDay,
  isSameMonth,
  isToday,
  parseISO,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { EmptyState } from "../ui/EmptyState";
import { Button } from "../ui/button";
import { useAgentsContext } from "../context/AgentsContext";
import { useCalendarContext } from "../context/CalendarContext";
import { useEsteiraDeals } from "../hooks/useEsteiraDeals";
import { useLeadsContext } from "../context/LeadsContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import { useViewPreferences } from "../context/ViewPreferencesContext";
import { Appointment, AppointmentType, AppointmentStatus, AppointmentPriority } from "../data";
import { ExpandableSidePanel } from "../components/ExpandableSidePanel";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { AddToCalendarButton } from "../components/AddToCalendarButton";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "../ui/command";
import { PropertyPicker } from "../components/PropertyPicker";
import { dealOptionLabel } from "../lib/deals/dealOptionLabel";
import { leadService, ApiLead } from "../services/lead.service";
import { propertyService } from "../services/property.service";
import { dealService, DealDTO } from "../services/deal.service";
import { PropertyDTO } from "../services/property.service";
import { formatPhoneBR } from "../utils/masks";

type ViewMode = "mes" | "semana" | "dia" | "lista";

const TYPE_CONFIG: Record<
  AppointmentType,
  { color: string; bg: string; border: string; icon: any; label: string }
> = {
  Entrega: { color: "text-foreground", bg: "bg-muted", border: "border-border", icon: Home, label: "Entrega" },
  Visita: {
    color: "text-stage-contract",
    bg: "bg-stage-contract/15",
    border: "border-stage-contract/30",
    icon: Home,
    label: "Visita",
  },
  Reuniao: {
    color: "text-primary-700",
    bg: "bg-primary-100",
    border: "border-primary-200",
    icon: Video,
    label: "Reunião",
  },
  Reunião: {
    color: "text-primary-700",
    bg: "bg-primary-100",
    border: "border-primary-200",
    icon: Video,
    label: "Reunião",
  },
  Ligacao: {
    color: "text-status-warning",
    bg: "bg-status-warning-soft",
    border: "border-status-warning/30",
    icon: Phone,
    label: "Ligação",
  },
  Assinatura: {
    color: "text-status-ok",
    bg: "bg-status-ok-soft",
    border: "border-status-ok/30",
    icon: FileText,
    label: "Assinatura",
  },
  Vistoria: {
    color: "text-status-info",
    bg: "bg-cyan-100",
    border: "border-cyan-200",
    icon: ClipboardCheck,
    label: "Vistoria",
  },
  Lembrete: {
    color: "text-status-critical",
    bg: "bg-status-critical-soft",
    border: "border-status-critical/30",
    icon: Bell,
    label: "Lembrete",
  },
  Outro: {
    color: "text-foreground",
    bg: "bg-muted",
    border: "border-border",
    icon: CalendarIcon,
    label: "Outro",
  },
};

const DEFAULT_TYPE_CONFIG = {
  color: "text-foreground",
  bg: "bg-muted",
  border: "border-border",
  icon: CalendarIcon,
  label: "Outro",
};

const STATUS_CONFIG: Record<AppointmentStatus, { color: string; bg: string; label: string }> = {
  "Em Andamento": { color: "text-status-info", bg: "bg-status-info-soft", label: "Em andamento" },
  Pendente: { color: "text-muted-foreground", bg: "bg-muted", label: "Pendente" },
  Confirmado: { color: "text-status-ok", bg: "bg-status-ok-soft", label: "Confirmado" },
  Concluido: { color: "text-status-info", bg: "bg-status-info-soft", label: "Concluído" },
  Cancelado: { color: "text-status-critical", bg: "bg-status-critical-soft", label: "Cancelado" },
  Reagendado: { color: "text-orange-700", bg: "bg-orange-50", label: "Reagendado" },
  Agendado: { color: "text-muted-foreground", bg: "bg-muted", label: "Agendado" },
};

const PRIORITY_CONFIG: Record<AppointmentPriority, { color: string; bg: string; dot: string }> =
  {
    Alta: {
      color: "text-status-critical",
      bg: "bg-status-critical-soft",
      dot: "bg-status-critical",
    },
    Media: {
      color: "text-status-warning",
      bg: "bg-status-warning-soft",
      dot: "bg-status-warning",
    },
    Baixa: {
      color: "text-muted-foreground",
      bg: "bg-muted",
      dot: "bg-muted-foreground/30",
    },
  };

const ALL_TYPES: AppointmentType[] = [
  "Entrega",
  "Visita",
  "Reuniao",
  "Reunião",
  "Ligacao",
  "Assinatura",
  "Vistoria",
  "Lembrete",
  "Outro",
];
const HOURS = Array.from({ length: 14 }, (_, i) => i + 7);

const EMPTY_FORM = {
  title: "",
  client: "",
  type: "Visita" as AppointmentType,
  date: "",
  time: "09:00",
  endTime: "10:00",
  location: "",
  status: "Pendente" as AppointmentStatus,
  priority: "Media" as AppointmentPriority,
  description: "",
  notes: "",
  agentId: "",
  propertyId: "",
  contractId: "",
  leadId: "",
  isAllDay: false,
  reminder: 30,
  visibility: "team" as "team" | "private",
};

export function Calendar() {
  const { appointments, isLoading, error, refreshAppointments, addAppointment, updateAppointment, deleteAppointment, scope = "mine", setScope = () => {}, canViewTeam = false, currentUserId } = useCalendarContext();
  const { agents } = useAgentsContext();
  const { properties } = usePropertiesContext();
  const { leads } = useLeadsContext();
  const { deals, dealsError, refreshDeals } = useEsteiraDeals();
  const [searchParams, setSearchParams] = useSearchParams();

  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [calendarView, setCalendarView] = useViewPreferences<{ viewMode: ViewMode }>("calendar", {
    viewMode: "semana",
  });
  const { viewMode } = calendarView;
  const setViewMode = (v: ViewMode) => setCalendarView({ viewMode: v });
  const [search, setSearch] = useState("");
  const [activeTypes, setActiveTypes] = useState<Set<AppointmentType>>(new Set(ALL_TYPES));
  const [activeStatuses, setActiveStatuses] = useState<Set<AppointmentStatus>>(
    new Set(Object.keys(STATUS_CONFIG) as AppointmentStatus[]),
  );
  const [showFilters, setShowFilters] = useState(false);

  const [detailApt, setDetailApt] = useState<Appointment | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [showCreatePanel, setShowCreatePanel] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [visitsOnly, setVisitsOnly] = useState(false);
  const assignableAgents = useMemo(
    () => scope === "team" && canViewTeam ? agents : agents.filter((agent) => agent.id === currentUserId),
    [agents, canViewTeam, currentUserId, scope],
  );

  useEffect(() => {
    const refresh = () => { if (document.visibilityState !== "hidden") void refreshAppointments(); };
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, [refreshAppointments]);

  useEffect(() => {
    if (!detailApt || editMode || saving) return;
    const current = appointments.find((appointment) => appointment.id === detailApt.id);
    if (current) setDetailApt(current);
  }, [appointments, editMode, saving]);

  const pendingVisits = useMemo(() => appointments.filter((appointment) =>
    appointment.requestedByClient && appointment.type === "Visita" &&
    ["Pendente", "Agendado", "Reagendado"].includes(appointment.status),
  ).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)), [appointments]);

  const filteredAppointments = useMemo(() => {
    return appointments.filter((a) => {
      if (visitsOnly && !pendingVisits.some((visit) => visit.id === a.id)) return false;
      if (ALL_TYPES.includes(a.type) && !activeTypes.has(a.type)) return false;
      if (a.status in STATUS_CONFIG && !activeStatuses.has(a.status)) return false;
      if (search) {
        const q = search.toLowerCase();
        return (
          a.title.toLowerCase().includes(q) ||
          a.client.toLowerCase().includes(q) ||
          (a.location || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [appointments, activeTypes, activeStatuses, search, visitsOnly, pendingVisits]);

  const getAppointmentsForDate = useCallback(
    (date: Date) => {
      const ds = format(date, "yyyy-MM-dd");
      return filteredAppointments
        .filter((a) => a.date === ds)
        .sort((a, b) => a.time.localeCompare(b.time));
    },
    [filteredAppointments],
  );

  const navigateBack = () => {
    if (viewMode === "mes") setCurrentDate(subMonths(currentDate, 1));
    else if (viewMode === "semana") setCurrentDate(addDays(currentDate, -7));
    else setCurrentDate(addDays(currentDate, -1));
  };
  const navigateForward = () => {
    if (viewMode === "mes") setCurrentDate(addMonths(currentDate, 1));
    else if (viewMode === "semana") setCurrentDate(addDays(currentDate, 7));
    else setCurrentDate(addDays(currentDate, 1));
  };
  const goToday = () => {
    setCurrentDate(new Date());
    setSelectedDate(new Date());
  };

  const toggleType = (t: AppointmentType) => {
    setActiveTypes((prev) => {
      const n = new Set(prev);
      n.has(t) ? n.delete(t) : n.add(t);
      return n;
    });
  };

  const openCreate = (date?: Date) => {
    setForm({ ...EMPTY_FORM, date: format(date || selectedDate, "yyyy-MM-dd"), agentId: currentUserId || "" });
    setEditMode(false);
    setShowCreatePanel(true);
  };

  const openEdit = (apt: Appointment) => {
    setDetailApt(apt);
    if (apt.inspectionId) return;
    setForm({
      title: apt.title,
      client: apt.client,
      type: apt.type,
      date: apt.date,
      time: apt.time,
      endTime: apt.endTime,
      location: apt.location,
      status: apt.status,
      priority: apt.priority,
      description: apt.description || "",
      notes: apt.notes || "",
      agentId: apt.agentId || "",
      propertyId: apt.propertyId || "",
      contractId: apt.contractId || "",
      leadId: apt.leadId || "",
      isAllDay: apt.isAllDay || false,
      reminder: apt.reminder ?? 30,
      visibility: apt.visibility || "team",
    });
    setEditMode(true);
    setShowCreatePanel(true);
  };

  useEffect(() => {
    const aptId = searchParams.get("compromisso") || searchParams.get("apt");
    if (!aptId || isLoading || error) return;
    const appointment = appointments.find((item) => item.id === aptId);
    if (appointment) {
      setCurrentDate(parseISO(appointment.date));
      setSelectedDate(parseISO(appointment.date));
      setDetailApt(appointment);
      if (searchParams.has("compromisso")) openEdit(appointment);
    } else {
      toast.error("Este compromisso não existe mais.");
    }
    const next = new URLSearchParams(searchParams);
    next.delete("compromisso"); next.delete("apt");
    setSearchParams(next, { replace: true });
  }, [appointments, isLoading, error, searchParams, setSearchParams]);

  const handleSave = async () => {
    if (saving) return;
    const errors: string[] = [];
    if (!form.title.trim()) errors.push("Título");
    if (form.visibility !== "private" && !form.client.trim()) errors.push("Cliente");
    if (!form.date) errors.push("Data");
    if (!form.time) errors.push("Hora");
    if (form.time && form.endTime && form.time >= form.endTime) {
      errors.push("Horário de fim deve ser posterior ao início");
    }
    if (form.date && form.time) {
      const scheduled = new Date(`${form.date}T${form.time}:00`);
      if (scheduled <= new Date() && (!editMode || form.date !== detailApt?.date || form.time !== detailApt?.time)) {
        errors.push("Não é possível agendar no passado");
      }
    }
    if (errors.length) {
      toast.error(`Campos obrigatórios: ${errors.join(", ")}`);
      return;
    }

    setSaving(true);
    try {
      const saved = editMode && detailApt
        ? await updateAppointment(detailApt.id, Object.fromEntries(Object.entries(form).filter(([key, value]) => value !== detailApt[key as keyof Appointment])) as Partial<Appointment>)
        : await addAppointment(form);
      if (!saved) return;
      if (editMode) toast.success("Compromisso atualizado");
      setShowCreatePanel(false);
      setEditMode(false);
      setDetailApt(saved);
    } finally {
      setSaving(false);
    }
  };

  const handleVisitStatus = async (appointment: Appointment, status: "Confirmado" | "Cancelado") => {
    if (saving) return;
    setSaving(true);
    try {
      const saved = await updateAppointment(appointment.id, { status });
      if (saved) {
        setDetailApt(saved);
        toast.success(status === "Confirmado" ? "Visita confirmada. O cliente acompanhará pelo portal." : "Visita cancelada. O cliente acompanhará pelo portal.");
      }
    } finally { setSaving(false); }
  };

  const handleDelete = (id: string) => {
    setConfirmDelete(id);
  };

  const confirmDeleteNow = async () => {
    if (!confirmDelete || saving) return;
    if (!(await deleteAppointment(confirmDelete))) return;
    if (detailApt?.id === confirmDelete) setDetailApt(null);
    setConfirmDelete(null);
  };

  const daysForMonth = useMemo(() => {
    const start = startOfWeek(startOfMonth(currentDate), { weekStartsOn: 0 });
    const end = endOfWeek(endOfMonth(currentDate), { weekStartsOn: 0 });
    return eachDayOfInterval({ start, end });
  }, [currentDate]);

  const weekRange = useMemo(() => {
    const start = startOfWeek(currentDate, { weekStartsOn: 0 });
    const end = endOfWeek(currentDate, { weekStartsOn: 0 });
    return { start, end };
  }, [currentDate]);

  const daysForWeek = useMemo(() => {
    return eachDayOfInterval({ start: weekRange.start, end: weekRange.end });
  }, [weekRange]);

  const dayLabel = useMemo(() => format(currentDate, "PPPP", { locale: ptBR }), [currentDate]);

  const headerLabel = useMemo(() => {
    if (viewMode === "mes") return format(currentDate, "MMMM yyyy", { locale: ptBR });
    if (viewMode === "semana")
      return `${format(weekRange.start, "dd MMM", { locale: ptBR })} - ${format(weekRange.end, "dd MMM yyyy", { locale: ptBR })}`;
    return format(currentDate, "dd MMM yyyy", { locale: ptBR });
  }, [currentDate, viewMode, weekRange]);

  const updateField = (field: string, value: any) => setForm((prev) => ({ ...prev, [field]: value }));

  const viewButtons = [
    { id: "mes" as const, label: "Mês", icon: CalendarDays },
    { id: "semana" as const, label: "Semana", icon: Columns3 },
    { id: "dia" as const, label: "Dia", icon: LayoutGrid },
    { id: "lista" as const, label: "Lista", icon: List },
  ];

  return (
    <div className="flex flex-col h-full bg-muted overflow-auto">
      {dealsError && <div role="alert" className="mx-6 mt-4 rounded-xl border border-destructive/30 bg-card p-4 flex items-center justify-between gap-4 text-sm">
        <p>{dealsError}</p><Button variant="outline" onClick={() => void refreshDeals()}>Tentar novamente</Button>
      </div>}
      {error && <div role="alert" className="mx-6 mt-4 rounded-xl border border-destructive/30 bg-card p-4 flex items-center justify-between gap-4 text-sm">
        <p>{error}</p><Button variant="outline" onClick={() => void refreshAppointments()}>Tentar novamente</Button>
      </div>}
      {isLoading && <p role="status" className="px-6 py-3 text-sm text-muted-foreground">Carregando agenda…</p>}
      {pendingVisits.length > 0 && <div className="mx-6 mt-4 rounded-xl border border-primary/20 bg-card p-4">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div><h2 className="text-sm font-bold">Solicitações de visita do portal ({pendingVisits.length})</h2><p className="text-xs text-muted-foreground">Confira o imóvel e o horário antes de confirmar com o cliente.</p></div>
          <Button variant="outline" onClick={() => { setVisitsOnly(!visitsOnly); setViewMode("lista"); }}>{visitsOnly ? "Ver toda a agenda" : "Ver solicitações"}</Button>
        </div>
        <div className="flex flex-wrap gap-2">{pendingVisits.slice(0, 6).map((visit) => <button
          key={visit.id} type="button" onClick={() => { setDetailApt(visit); setCurrentDate(parseISO(visit.date)); }}
          aria-label={`Ver solicitação de ${visit.client}`}
          className="rounded-lg border border-border p-3 text-left text-sm hover:bg-muted"
        ><span className="block font-semibold">{visit.client}</span><span className="text-xs text-muted-foreground">{format(parseISO(visit.date), "dd/MM/yyyy")} · {visit.time}–{visit.endTime}</span></button>)}</div>
      </div>}
      <div className="flex-none px-6 py-4 lg:px-8 border-b border-border bg-card sticky top-0 z-10">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground tracking-tight">Agenda</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Organize visitas, ligações, vistorias e lembretes com o time.
            </p>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            {canViewTeam ? (
              <div className="flex rounded-lg border border-border bg-muted p-1" aria-label="Escopo da agenda">
                <button type="button" onClick={() => setScope("mine")} className={clsx("rounded-md px-3 py-1.5 text-xs font-semibold", scope === "mine" && "bg-card shadow-sm text-primary-700")}>Minha agenda</button>
                <button type="button" onClick={() => setScope("team")} className={clsx("rounded-md px-3 py-1.5 text-xs font-semibold", scope === "team" && "bg-card shadow-sm text-primary-700")}>Agenda da equipe</button>
              </div>
            ) : null}
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar compromissos..."
                className="w-full pl-9 pr-4 py-2 bg-muted border-transparent rounded-lg text-sm focus:bg-card focus:border-primary-500 focus:ring-2 focus:ring-primary-200 outline-none transition-all"
              />
            </div>
            <Button
              variant="outline"
              onClick={() => setShowFilters((v) => !v)}
              className={clsx(
                "whitespace-nowrap",
                showFilters &&
                  "bg-primary-50 border-primary-300 text-primary-700 hover:bg-primary-100 hover:text-primary-700",
              )}
            >
              <Filter className="w-4 h-4" />
              <span className="hidden sm:inline">Filtros</span>
            </Button>
            <Button onClick={() => openCreate()}>
              <Plus className="w-4 h-4" /> Novo
            </Button>
          </div>
        </div>

        <AnimatePresence>
          {showFilters && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="pt-3 mt-3 border-t border-border">
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">
                  Tipos
                </p>
                <div className="flex flex-wrap gap-2">
                  {ALL_TYPES.map((t) => {
                    const cfg = TYPE_CONFIG[t] ?? DEFAULT_TYPE_CONFIG;
                    const active = activeTypes.has(t);
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => toggleType(t)}
                        className={clsx(
                          "px-2.5 py-1 rounded-lg text-xs font-medium border transition-all",
                          active
                            ? `${cfg.bg} ${cfg.border} ${cfg.color}`
                            : "bg-muted text-muted-foreground border-border line-through",
                        )}
                      >
                        {cfg.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" onClick={navigateBack}>
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <Button variant="outline" size="icon" onClick={goToday}>
              <RotateCcw className="w-4 h-4" />
            </Button>
            <Button variant="outline" size="icon" onClick={navigateForward}>
              <ChevronRight className="w-4 h-4" />
            </Button>
            <div className="ml-1">
              <p className="text-sm font-bold text-foreground capitalize">{headerLabel}</p>
              {viewMode === "dia" ? (
                <p className="text-xs text-muted-foreground">{dayLabel}</p>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-1.5 bg-muted rounded-lg border border-border p-1">
            {viewButtons.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setViewMode(b.id)}
                className={clsx(
                  "px-3 py-2 rounded-md text-xs font-bold flex items-center gap-2 transition-colors",
                  viewMode === b.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <b.icon className="w-4 h-4" />
                <span className="hidden sm:inline">{b.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 p-6 lg:p-8">
        {appointments.length === 0 ? (
          <EmptyState
            icon={CalendarIcon}
            title="Nenhum compromisso"
            message="Crie o primeiro compromisso para começar a organizar sua agenda."
            className="border-none bg-transparent"
            action={
              <Button onClick={() => openCreate()}>
                <Plus className="w-4 h-4" /> Criar compromisso
              </Button>
            }
          />
        ) : viewMode === "mes" ? (
          <MonthView
            days={daysForMonth}
            currentDate={currentDate}
            selectedDate={selectedDate}
            onSelectDate={(d) => {
              setSelectedDate(d);
              setCurrentDate(d);
            }}
            getAppointmentsForDate={getAppointmentsForDate}
            onOpenCreate={(d) => openCreate(d)}
            onOpenDetail={(apt) => setDetailApt(apt)}
            showAgent={scope === "team"}
          />
        ) : viewMode === "semana" ? (
          <WeekView
            days={daysForWeek}
            selectedDate={selectedDate}
            setSelectedDate={setSelectedDate}
            hours={HOURS}
            getAppointmentsForDate={getAppointmentsForDate}
            onOpenCreate={(d) => openCreate(d)}
            onOpenDetail={(apt) => setDetailApt(apt)}
            showAgent={scope === "team"}
          />
        ) : viewMode === "dia" ? (
          <DayView
            date={selectedDate}
            hours={HOURS}
            getAppointmentsForDate={getAppointmentsForDate}
            onOpenCreate={() => openCreate(selectedDate)}
            onOpenDetail={(apt) => setDetailApt(apt)}
            showAgent={scope === "team"}
          />
        ) : (
          <ListView
            appointments={filteredAppointments}
            onOpenDetail={(apt) => setDetailApt(apt)}
            onOpenCreate={() => openCreate()}
            showAgent={scope === "team"}
          />
        )}
      </div>

      <ExpandableSidePanel
        ariaLabel="Detalhes do compromisso"
        open={!!detailApt && !showCreatePanel}
        onClose={() => {
          setDetailApt(null);
          setEditMode(false);
        }}
        renderHeader={({ expandButton, closeButton }) => (
          <div className="px-6 py-4 border-b border-border bg-muted/50 flex items-center justify-between flex-shrink-0">
            <h3 className="text-base font-bold text-foreground tracking-tight">Detalhes</h3>
            <div className="flex items-center gap-2">
              {expandButton}
              {closeButton}
            </div>
          </div>
        )}
      >
        {detailApt ? (
          <EventDetail
            apt={detailApt}
            agents={assignableAgents}
            properties={properties}
            leads={leads}
            deals={deals}
            onEdit={() => openEdit(detailApt)}
            onDelete={() => handleDelete(detailApt.id)}
            saving={saving}
            onConfirm={() => void handleVisitStatus(detailApt, "Confirmado")}
            onCancel={() => void handleVisitStatus(detailApt, "Cancelado")}
          />
        ) : null}
      </ExpandableSidePanel>

      <ExpandableSidePanel
        ariaLabel={editMode ? "Editar compromisso" : "Novo compromisso"}
        open={showCreatePanel}
        onClose={() => {
          setShowCreatePanel(false);
          setEditMode(false);
        }}
        renderHeader={({ expandButton, closeButton }) => (
          <div className="px-6 py-4 border-b border-border bg-muted/50 flex items-center justify-between flex-shrink-0">
            <h3 className="text-base font-bold text-foreground tracking-tight">
              {editMode ? "Editar compromisso" : "Novo compromisso"}
            </h3>
            <div className="flex items-center gap-2">
              {expandButton}
              {closeButton}
            </div>
          </div>
        )}
      >
        {/* Corpo rolável — o rodapé com os botões de ação fica sempre visível */}
        <div className="flex-1 overflow-y-auto min-h-0 px-6 py-5 space-y-4">
          <EventForm
            form={form}
            updateField={updateField}
            agents={assignableAgents}
            properties={properties}
            leads={leads}
          />
        </div>
        <div className="px-6 py-4 border-t border-border flex items-center justify-end gap-2 flex-shrink-0">
          <Button variant="outline" onClick={() => setShowCreatePanel(false)}>
            Cancelar
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            <CheckCircle2 className="w-4 h-4" /> {saving ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      </ExpandableSidePanel>

      <ConfirmDialog
        open={!!confirmDelete}
        title="Remover compromisso"
        description="Esta ação não pode ser desfeita."
        confirmLabel="Remover"
        variant="danger"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={confirmDeleteNow}
      />
    </div>
  );
}

function MonthView({
  days,
  currentDate,
  selectedDate,
  onSelectDate,
  getAppointmentsForDate,
  onOpenCreate,
  onOpenDetail,
  showAgent,
}: {
  days: Date[];
  currentDate: Date;
  selectedDate: Date;
  onSelectDate: (d: Date) => void;
  getAppointmentsForDate: (d: Date) => Appointment[];
  onOpenCreate: (d: Date) => void;
  onOpenDetail: (apt: Appointment) => void;
  showAgent: boolean;
}) {
  return (
    <div className="grid grid-cols-7 gap-px bg-border rounded-2xl overflow-hidden border border-border">
      {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((d) => (
        <div key={d} className="bg-card px-3 py-2 text-xs font-bold text-muted-foreground">
          {d}
        </div>
      ))}
      {days.map((day) => {
        const dayApts = getAppointmentsForDate(day);
        const inMonth = isSameMonth(day, currentDate);
        const selected = isSameDay(day, selectedDate);
        const today = isToday(day);
        return (
          <button
            key={day.toISOString()}
            type="button"
            onClick={() => onSelectDate(day)}
            onDoubleClick={() => onOpenCreate(day)}
            className={clsx(
              "bg-card p-2 text-left min-h-[96px] hover:bg-muted/40 transition-colors relative",
              !inMonth && "opacity-40",
              selected && "ring-2 ring-primary-600 ring-inset",
            )}
          >
            <div className="flex items-center justify-between">
              <span
                className={clsx(
                  "text-xs font-bold",
                  today ? "text-primary-700" : "text-foreground",
                )}
              >
                {format(day, "d")}
              </span>
              <span className="text-[10px] text-muted-foreground">{dayApts.length || ""}</span>
            </div>
            <div className="mt-1 space-y-1">
              {dayApts.slice(0, 3).map((apt) => {
                const cfg = TYPE_CONFIG[apt.type] ?? { ...DEFAULT_TYPE_CONFIG, label: apt.type || "Tipo desconhecido" };
                return (
                  <button
                    key={apt.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDetail(apt);
                    }}
                    className={clsx(
                      "w-full text-left px-2 py-1 rounded-md text-[10px] font-bold truncate border",
                      cfg.bg,
                      cfg.border,
                      cfg.color,
                    )}
                  >
                    {apt.time} {apt.title}{showAgent && apt.agentName ? ` · ${apt.agentName}` : ""}
                  </button>
                );
              })}
              {dayApts.length > 3 ? (
                <div className="text-[10px] text-muted-foreground font-medium">
                  +{dayApts.length - 3} mais
                </div>
              ) : null}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function WeekView({
  days,
  selectedDate,
  setSelectedDate,
  hours,
  getAppointmentsForDate,
  onOpenCreate,
  onOpenDetail,
  showAgent,
}: {
  days: Date[];
  selectedDate: Date;
  setSelectedDate: (d: Date) => void;
  hours: number[];
  getAppointmentsForDate: (d: Date) => Appointment[];
  onOpenCreate: (d: Date) => void;
  onOpenDetail: (apt: Appointment) => void;
  showAgent: boolean;
}) {
  return (
    <div className="bg-card rounded-2xl border border-border overflow-hidden">
      <div className="grid grid-cols-8 border-b border-border">
        <div className="p-3 text-xs font-bold text-muted-foreground">Hora</div>
        {days.map((d) => (
          <button
            key={d.toISOString()}
            type="button"
            onClick={() => setSelectedDate(d)}
            className={clsx(
              "p-3 text-left border-l border-border hover:bg-muted/40 transition-colors",
              isSameDay(d, selectedDate) && "bg-primary-50",
            )}
          >
            <div className="text-xs font-bold text-foreground capitalize">
              {format(d, "EEE", { locale: ptBR })}
            </div>
            <div className="text-xs text-muted-foreground">{format(d, "d MMM", { locale: ptBR })}</div>
          </button>
        ))}
      </div>
      <div className="max-h-[680px] overflow-auto">
        <div className="grid grid-cols-8">
          {hours.map((h) => (
            <div key={h} className="contents">
              <div className="p-3 text-xs font-bold text-muted-foreground border-b border-border">
                {String(h).padStart(2, "0")}:00
              </div>
              {days.map((d) => {
                const ds = d.toISOString().split("T")[0];
                const slots = getAppointmentsForDate(d).filter((a) => a.time.startsWith(String(h).padStart(2, "0")));
                return (
                  <div
                    key={`${ds}-${h}`}
                    className="p-2 border-b border-l border-border hover:bg-muted/30 transition-colors relative"
                    onDoubleClick={() => onOpenCreate(d)}
                  >
                    {slots.map((apt) => {
                      const cfg = TYPE_CONFIG[apt.type] ?? { ...DEFAULT_TYPE_CONFIG, label: apt.type || "Tipo desconhecido" };
                      return (
                        <button
                          key={apt.id}
                          type="button"
                          onClick={() => onOpenDetail(apt)}
                          className={clsx(
                            "w-full text-left px-2 py-1 rounded-lg text-xs font-bold truncate border",
                            cfg.bg,
                            cfg.border,
                            cfg.color,
                          )}
                        >
                          {apt.time} {apt.title}{showAgent && apt.agentName ? ` · ${apt.agentName}` : ""}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function DayView({
  date,
  hours,
  getAppointmentsForDate,
  onOpenCreate,
  onOpenDetail,
  showAgent,
}: {
  date: Date;
  hours: number[];
  getAppointmentsForDate: (d: Date) => Appointment[];
  onOpenCreate: () => void;
  onOpenDetail: (apt: Appointment) => void;
  showAgent: boolean;
}) {
  const dayApts = getAppointmentsForDate(date);
  return (
    <div className="bg-card rounded-2xl border border-border overflow-hidden">
      <div className="p-4 border-b border-border flex items-center justify-between">
        <div className="text-sm font-bold text-foreground capitalize">
          {format(date, "PPPP", { locale: ptBR })}
        </div>
        <Button variant="outline" size="sm" onClick={onOpenCreate}>
          <Plus className="w-4 h-4" /> Novo
        </Button>
      </div>
      <div className="max-h-[720px] overflow-auto">
        {hours.map((h) => {
          const hh = String(h).padStart(2, "0");
          const slots = dayApts.filter((a) => a.time.startsWith(hh));
          return (
            <div key={h} className="border-b border-border grid grid-cols-12">
              <div className="col-span-2 p-3 text-xs font-bold text-muted-foreground">
                {hh}:00
              </div>
              <div className="col-span-10 p-2">
                {slots.length === 0 ? (
                  <div className="h-10 rounded-lg bg-muted/30" />
                ) : (
                  <div className="space-y-2">
                    {slots.map((apt) => {
                      const cfg = TYPE_CONFIG[apt.type] ?? { ...DEFAULT_TYPE_CONFIG, label: apt.type || "Tipo desconhecido" };
                      return (
                        <button
                          key={apt.id}
                          type="button"
                          onClick={() => onOpenDetail(apt)}
                          className={clsx(
                            "w-full text-left px-3 py-2 rounded-xl text-sm font-bold truncate border",
                            cfg.bg,
                            cfg.border,
                            cfg.color,
                          )}
                        >
                          {apt.time} {apt.title}{apt.client ? ` • ${apt.client}` : ""}{showAgent && apt.agentName ? ` · ${apt.agentName}` : ""}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ListView({
  appointments,
  onOpenDetail,
  onOpenCreate,
  showAgent,
}: {
  appointments: Appointment[];
  onOpenDetail: (apt: Appointment) => void;
  onOpenCreate: () => void;
  showAgent: boolean;
}) {
  return (
    <div className="bg-card rounded-2xl border border-border overflow-hidden">
      <div className="p-4 border-b border-border flex items-center justify-between">
        <div className="text-sm font-bold text-foreground">Todos os compromissos</div>
        <Button variant="outline" size="sm" onClick={onOpenCreate}>
          <Plus className="w-4 h-4" /> Novo
        </Button>
      </div>
      <div className="divide-y divide-border">
        {appointments
          .slice()
          .sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`))
          .map((apt) => {
            const cfg = TYPE_CONFIG[apt.type] ?? { ...DEFAULT_TYPE_CONFIG, label: apt.type || "Tipo desconhecido" };
            const statusCfg = STATUS_CONFIG[apt.status] ?? { ...STATUS_CONFIG.Pendente, label: apt.status || "Status desconhecido" };
            return (
              <button
                key={apt.id}
                type="button"
                onClick={() => onOpenDetail(apt)}
                className="w-full text-left p-4 hover:bg-muted/40 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={clsx("px-2 py-0.5 rounded-md border text-[10px] font-bold", cfg.bg, cfg.border, cfg.color)}>
                        {cfg.label}
                      </span>
                      <span className={clsx("px-2 py-0.5 rounded-md text-[10px] font-bold", statusCfg.bg, statusCfg.color)}>
                        {statusCfg.label}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-bold text-foreground truncate">{apt.title}</p>
                    <p className="text-xs text-muted-foreground truncate">{apt.client}</p>
                    {showAgent && apt.agentName ? <p className="text-xs font-medium text-primary-700 truncate">Corretor: {apt.agentName}</p> : null}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-bold text-foreground">
                      {format(parseISO(`${apt.date}T${apt.time}`), "dd/MM/yyyy HH:mm")}
                    </p>
                    {apt.location ? (
                      <p className="text-xs text-muted-foreground truncate max-w-[160px]">
                        {apt.location}
                      </p>
                    ) : null}
                  </div>
                </div>
              </button>
            );
          })}
        {appointments.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={CalendarIcon}
              message="Nenhum compromisso encontrado."
              className="border-none bg-transparent"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function EventDetail({
  apt,
  agents,
  properties,
  leads,
  deals,
  onEdit,
  onDelete,
  onConfirm,
  onCancel,
  saving,
}: {
  apt: Appointment;
  agents: any[];
  properties: any[];
  leads: any[];
  deals: any[];
  onEdit: () => void;
  onDelete: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const typeCfg = TYPE_CONFIG[apt.type] ?? { ...DEFAULT_TYPE_CONFIG, label: apt.type || "Tipo desconhecido" };
  const statusCfg = STATUS_CONFIG[apt.status] ?? { ...STATUS_CONFIG.Pendente, label: apt.status || "Status desconhecido" };
  const prioCfg = PRIORITY_CONFIG[apt.priority];

  const agent = agents?.find((a: any) => a.id === apt.agentId);
  const lead = leads?.find((l: any) => l.id === apt.leadId);
  const property = properties?.find((p: any) => p.id === apt.propertyId);
  const deal = deals?.find((d: any) => d.id === apt.contractId);

  return (
    <div className="flex flex-col h-full">
      <div className="px-6 py-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-foreground">{apt.title}</p>
            <p className="text-xs text-muted-foreground">{apt.client}</p>
          </div>
          <button type="button" disabled={Boolean(apt.inspectionId)} aria-label="Editar compromisso" onClick={onEdit} className="text-primary-600 hover:text-primary-700 disabled:hidden">
            <Edit3 className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <span className={clsx("px-2.5 py-1 rounded-md border text-[10px] font-bold uppercase tracking-wider", typeCfg.bg, typeCfg.border, typeCfg.color)}>
            {typeCfg.label}
          </span>
          <span className={clsx("px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider", statusCfg.bg, statusCfg.color)}>
            {statusCfg.label}
          </span>
          <span className={clsx("px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider", prioCfg.bg, prioCfg.color)}>
            <span className={clsx("inline-block w-2 h-2 rounded-full mr-1", prioCfg.dot)} />
            {apt.priority === "Media" ? "Média" : apt.priority}
          </span>
          {apt.visibility === "private" ? (
            <span className="px-2.5 py-1 rounded-md border border-border bg-muted text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Particular · somente responsável</span>
          ) : null}
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Clock className="w-4 h-4" />
            <span>
              {apt.isAllDay
                ? `${format(parseISO(`${apt.date}T00:00:00`), "dd/MM/yyyy")} (dia inteiro)`
                : `${format(parseISO(`${apt.date}T${apt.time}`), "dd/MM/yyyy HH:mm")} - ${apt.endTime}`}
            </span>
          </div>
          {apt.location ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <MapPin className="w-4 h-4" />
              <span>{apt.location}</span>
            </div>
          ) : null}
          {agent ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <User className="w-4 h-4" />
              <span>{agent.name || agent.fullname || agent.email}</span>
            </div>
          ) : null}
          {lead?.phone ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Phone className="w-4 h-4" />
              <span>{formatPhoneBR(lead.phone)}</span>
            </div>
          ) : null}
        </div>

        {property ? (
          <div className="p-3 rounded-xl border border-border bg-muted/30">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
              Imóvel
            </p>
            <p className="text-sm font-bold text-foreground truncate">
              {property.displayId ? `${property.displayId} - ${property.title}` : property.title}
            </p>
          </div>
        ) : null}

        {deal ? (
          <div className="p-3 rounded-xl border border-border bg-muted/30">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
              Negócio
            </p>
            <p className="text-sm font-bold text-foreground truncate">
              {dealOptionLabel({
                deal,
                propertyTitle: property?.title,
                customerName: lead?.name,
              }).full}
            </p>
          </div>
        ) : null}

        {apt.description ? (
          <div className="p-3 rounded-xl border border-border bg-card">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
              Descrição
            </p>
            <p className="text-sm text-muted-foreground whitespace-pre-wrap">{apt.description}</p>
          </div>
        ) : null}
      </div>

      {apt.requestedByClient && apt.type === "Visita" && !["Cancelado", "Concluido"].includes(apt.status) && (
        <div className="px-6 py-4 border-t border-border space-y-2">
          <p className="text-xs text-muted-foreground">Solicitada pelo cliente no portal. Mudanças de horário e status aparecem na conta do cliente.</p>
          <div className="flex flex-wrap gap-2">
            {apt.status !== "Confirmado" && <Button onClick={onConfirm} disabled={saving}><CheckCircle2 className="w-4 h-4" /> Confirmar visita</Button>}
            <Button variant="outline" onClick={onEdit} disabled={saving}>Ajustar horário</Button>
            <Button variant="outline" onClick={onCancel} disabled={saving}>Cancelar visita</Button>
          </div>
        </div>
      )}
      {apt.inspectionId ? <div className="mt-auto border-t border-border px-6 py-4 space-y-2">
        <p className="text-label text-muted-foreground">Este compromisso acompanha a vistoria. Alterações devem ser feitas no contrato de origem.</p>
        <p className="text-label">Vistoriador: {apt.inspectorName || "A definir"}</p>
        {apt.inspectionContractId && <Button asChild><Link to={`/contratos/${apt.inspectionContractId}?aba=locacao&secao=vistorias`}>Abrir contrato da vistoria</Link></Button>}
      </div> : <div className="mt-auto px-6 py-4 border-t border-border flex items-center justify-end gap-2 flex-shrink-0">
        {/* Cópia pontual do compromisso no calendário de quem consulta. O próprio
            botão se esconde quando o compromisso não é elegível (pendente, cancelado
            ou sem horário de término). */}
        <AddToCalendarButton
          appointmentId={apt.id}
          status={apt.status}
          date={apt.date}
          time={apt.time}
          endTime={apt.endTime}
        />
        <Button
          variant="outline"
          size="icon"
          onClick={onDelete}
          className="border-status-critical/30 text-status-critical hover:bg-status-critical-soft hover:text-status-critical"
        >
          <Trash2 className="w-4 h-4" />
        </Button>
        <Button onClick={onEdit}>
          <Edit3 className="w-4 h-4" /> Editar
        </Button>
      </div>}
    </div>
  );
}

function EventForm({
  form,
  updateField,
  agents,
  properties,
  leads,
}: {
  form: typeof EMPTY_FORM;
  updateField: (f: string, v: any) => void;
  agents: any[];
  properties: any[];
  leads: any[];
}) {
  const [searchLeadTerm, setSearchLeadTerm] = useState("");
  const [suggestedLeads, setSuggestedLeads] = useState<ApiLead[]>([]);
  const [searchingLeads, setSearchingLeads] = useState(false);
  const [manualEntryMode, setManualEntryMode] = useState(false);
  const [selectedLead, setSelectedLead] = useState<ApiLead | any | null>(null);
  const fieldId = useId();
  const [leadComboOpen, setLeadComboOpen] = useState(false);

  const [selectedProperty, setSelectedProperty] = useState<PropertyDTO | null>(null);

  const [searchDealTerm, setSearchDealTerm] = useState("");
  const [suggestedDeals, setSuggestedDeals] = useState<DealDTO[]>([]);
  const [searchingDeals, setSearchingDeals] = useState(false);
  const [dealComboOpen, setDealComboOpen] = useState(false);
  const [selectedDeal, setSelectedDeal] = useState<DealDTO | null>(null);

  const propertyOptions = useMemo(
    () =>
      (Array.isArray(properties) ? properties : []).map((p: any) => ({
        id: p.id,
        title: p.title,
        displayId: p.displayId || p.display_id,
        address: p.address,
      })),
    [properties],
  );

  useEffect(() => {
    if (form.propertyId && !selectedProperty) {
      propertyService
        .getById(form.propertyId)
        .then((p) => {
          if (p.data) setSelectedProperty(p.data as any);
        })
        .catch((err) => console.error("Error loading property:", err));
    }
    if (form.contractId && !selectedDeal) {
      dealService
        .getById(form.contractId)
        .then((d) => {
          if (d.data) setSelectedDeal(d.data as any);
        })
        .catch((err) => console.error("Error loading deal:", err));
    }
  }, []);

  useEffect(() => {
    if (form.client && !selectedLead && !manualEntryMode) {
      setManualEntryMode(true);
    }
  }, [form.client]);

  useEffect(() => {
    if (!leadComboOpen) return;

    if (!searchLeadTerm || searchLeadTerm.length < 2) {
      if (suggestedLeads.length === 0) {
        setSearchingLeads(true);
        leadService
          .getAll({ limit: 10 })
          .then((data) => setSuggestedLeads(data.data || []))
          .catch((err) => console.error("Error loading leads:", err))
          .finally(() => setSearchingLeads(false));
      }
      return;
    }

    const timer = setTimeout(() => {
      setSearchingLeads(true);
      leadService
        .getAll({ search: searchLeadTerm, limit: 10 })
        .then((data) => setSuggestedLeads(data.data || []))
        .catch((err) => console.error("Error searching leads:", err))
        .finally(() => setSearchingLeads(false));
    }, 300);

    return () => clearTimeout(timer);
  }, [searchLeadTerm, leadComboOpen]);

  useEffect(() => {
    if (!dealComboOpen) return;

    if (!searchDealTerm || searchDealTerm.length < 2) {
      if (suggestedDeals.length === 0) {
        setSearchingDeals(true);
        dealService
          .getAll()
          .then((data) => setSuggestedDeals(data.data.data || []))
          .catch((err) => console.error("Error loading deals:", err))
          .finally(() => setSearchingDeals(false));
      }
      return;
    }

    const timer = setTimeout(() => {
      setSearchingDeals(true);
      dealService
        .getAll()
        .then((data) => {
          const deals: DealDTO[] = data.data.data || [];
          const term = searchDealTerm.toLowerCase();
          const filtered = deals.filter((d) => dealLabelFor(d).searchText.includes(term));
          setSuggestedDeals(filtered);
        })
        .catch((err) => console.error("Error searching deals:", err))
        .finally(() => setSearchingDeals(false));
    }, 300);

    return () => clearTimeout(timer);
  }, [searchDealTerm, dealComboOpen]);

  const handleSelectLead = (lead: ApiLead) => {
    setSelectedLead(lead);
    updateField("client", lead.name);
    updateField("leadId", lead.id);
    setLeadComboOpen(false);
  };

  const handleClearSelection = () => {
    setSelectedLead(null);
    updateField("client", "");
    updateField("leadId", "");
    setManualEntryMode(false);
  };

  const handleEnterManualMode = () => {
    setManualEntryMode(true);
    setSelectedLead(null);
    updateField("leadId", "");
    setLeadComboOpen(false);
  };

  const handleClearProperty = () => {
    setSelectedProperty(null);
    updateField("propertyId", "");
  };

  const handleSelectDeal = (deal: DealDTO) => {
    setSelectedDeal(deal);
    updateField("contractId", deal.id);
    updateField("propertyTitle", deal.property_id || deal.display_id);
    setDealComboOpen(false);
  };

  const handleClearDeal = () => {
    setSelectedDeal(null);
    updateField("contractId", "");
  };

  const leadRoleToBadgeColor = (role?: string): string => {
    switch (role) {
      case "owner":
        return "bg-stage-contract/10 text-stage-contract";
      case "tenant":
        return "bg-status-info-soft text-status-info";
      case "buyer":
        return "bg-status-ok-soft text-status-ok";
      default:
        return "bg-muted text-muted-foreground";
    }
  };

  // O rótulo do negócio é montado com dados identificáveis (imóvel, cliente,
  // tipo, valor, etapa) — antes o dropdown mostrava `display_id || id`, ou seja
  // um UUID, quando o negócio não tinha display_id.
  const dealLabelContext = (deal: DealDTO) => {
    const property = properties.find((p: any) => p.id === deal.property_id);
    const customer = leads.find(
      (l: any) => l.id === deal.customer_id || (deal.lead_id && l.id === deal.lead_id),
    );
    const owner = leads.find((l: any) => l.id === deal.owner_id);
    return {
      propertyTitle: (property as any)?.title || "",
      customerName: (customer as any)?.name || "",
      ownerName: (owner as any)?.name || "",
    };
  };

  const dealLabelFor = (deal: DealDTO) => dealOptionLabel({ deal, ...dealLabelContext(deal) });

  const selectedLeadLabel = selectedLead?.name || form.client || "";

  const selectedDealLabel = selectedDeal
    ? dealLabelFor(selectedDeal).full
    : form.contractId
      ? form.contractId
      : "";

  const selectedPropertyLabel = selectedProperty
    ? selectedProperty.display_id
      ? `${selectedProperty.display_id} - ${selectedProperty.title}`
      : selectedProperty.title
    : form.propertyId
      ? form.propertyId
      : "";

  const selectedAgent = agents?.find((a: any) => a.id === form.agentId);

  return (
    <div className="px-6 py-5 space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <label htmlFor={`${fieldId}-title`} className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
            Título *
          </label>
          <input
            id={`${fieldId}-title`}
            value={form.title}
            onChange={(e) => updateField("title", e.target.value)}
            className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
            placeholder="Ex: Visita ao imóvel"
          />
        </div>

        <label className="sm:col-span-2 flex items-start gap-3 rounded-xl border border-border bg-muted/40 p-4 cursor-pointer">
          <input
            type="checkbox"
            checked={form.visibility === "private"}
            onChange={(event) => updateField("visibility", event.target.checked ? "private" : "team")}
            className="mt-0.5 h-4 w-4 rounded border-border text-primary-600"
          />
          <span>
            <span className="block text-sm font-semibold text-foreground">Compromisso particular</span>
            <span className="block text-xs text-muted-foreground">Visível somente para o corretor responsável, inclusive para gestores.</span>
          </span>
        </label>

        <div>
          <label htmlFor={`${fieldId}-date`} className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
            Data *
          </label>
          <input
            id={`${fieldId}-date`}
            type="date"
            value={form.date}
            onChange={(e) => updateField("date", e.target.value)}
            className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor={`${fieldId}-time`} className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
              Início *
            </label>
            <input
              id={`${fieldId}-time`}
              type="time"
              value={form.time}
              onChange={(e) => {
                const newTime = e.target.value;
                updateField("time", newTime);
                // Auto-fill fim = início + 1h como padrão
                if (newTime) {
                  const [h, m] = newTime.split(":").map(Number);
                  const endH = (h + 1) % 24;
                  updateField("endTime", `${String(endH).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
                }
              }}
              className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
            />
          </div>
          <div>
            <label htmlFor={`${fieldId}-endTime`} className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
              Fim
            </label>
            <input
              id={`${fieldId}-endTime`}
              type="time"
              value={form.endTime}
              onChange={(e) => updateField("endTime", e.target.value)}
              className={`w-full px-4 py-3 bg-muted border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none ${
                form.time && form.endTime && form.time >= form.endTime
                  ? "border-destructive"
                  : "border-border"
              }`}
            />
          </div>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor={`${fieldId}-client`} className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
            Cliente{form.visibility === "private" ? " (opcional)" : " *"}
          </label>
          <div className="space-y-2">
            <Popover open={leadComboOpen} onOpenChange={setLeadComboOpen}>
              <PopoverTrigger asChild>
                <button
                  id={`${fieldId}-client`}
                  type="button"
                  className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-sm flex items-center justify-between focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
                >
                  <span className={clsx("truncate", !selectedLeadLabel && "text-muted-foreground")}>
                    {selectedLeadLabel || "Selecione um lead/cliente"}
                  </span>
                  <ChevronsUpDown className="w-4 h-4 text-muted-foreground opacity-60" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50"
                align="start"
              >
                <Command>
                  <CommandInput
                    placeholder="Buscar lead/cliente..."
                    value={searchLeadTerm}
                    onValueChange={setSearchLeadTerm}
                  />
                  <CommandList className="max-h-[240px] overflow-y-auto">
                    <CommandEmpty className="py-3 text-sm text-muted-foreground text-center">
                      Nenhum lead encontrado.
                    </CommandEmpty>
                    <CommandGroup heading="Sugestões">
                      {searchingLeads ? (
                        <div className="p-3 text-sm text-muted-foreground flex items-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin" /> Buscando...
                        </div>
                      ) : (
                        suggestedLeads.map((lead) => (
                          <CommandItem
                            key={lead.id}
                            value={lead.name}
                            onSelect={() => handleSelectLead(lead)}
                            className="cursor-pointer flex items-center justify-between"
                          >
                            <span className="truncate">{lead.name}</span>
                            <span
                              className={clsx(
                                "text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded",
                                leadRoleToBadgeColor((lead as any).role),
                              )}
                            >
                              {(lead as any).role || "Lead"}
                            </span>
                          </CommandItem>
                        ))
                      )}
                    </CommandGroup>
                    <CommandSeparator />
                    <CommandGroup heading="Ações">
                      <CommandItem onSelect={handleEnterManualMode} className="cursor-pointer">
                        <UserPlus className="w-4 h-4 mr-2" /> Digitar manualmente
                      </CommandItem>
                      {selectedLeadLabel ? (
                        <CommandItem onSelect={handleClearSelection} className="cursor-pointer">
                          <X className="w-4 h-4 mr-2" /> Limpar seleção
                        </CommandItem>
                      ) : null}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>

            {manualEntryMode ? (
              <input
                aria-label="Nome do cliente (entrada manual)"
                value={form.client}
                onChange={(e) => updateField("client", e.target.value)}
                className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
                placeholder="Nome do cliente"
              />
            ) : null}
          </div>
        </div>

        <div>
          <label htmlFor={`${fieldId}-type`} className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
            Tipo
          </label>
          <select
            id={`${fieldId}-type`}
            value={form.type}
            onChange={(e) => updateField("type", e.target.value)}
            className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
          >
            {!ALL_TYPES.includes(form.type) && <option value={form.type}>{form.type}</option>}
            {ALL_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_CONFIG[t]?.label ?? t}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={`${fieldId}-status`} className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
            Status
          </label>
          <select
            id={`${fieldId}-status`}
            value={form.status}
            onChange={(e) => updateField("status", e.target.value)}
            className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
          >
            {!(form.status in STATUS_CONFIG) && <option value={form.status}>{form.status}</option>}
            {Object.keys(STATUS_CONFIG).map((s) => (
              <option key={s} value={s}>
                {STATUS_CONFIG[s as AppointmentStatus].label}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor={`${fieldId}-agent`} className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
            Corretor
          </label>
          <Popover>
            <PopoverTrigger asChild>
              <button
                id={`${fieldId}-agent`}
                type="button"
                className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-sm flex items-center justify-between focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
              >
                <span className={clsx("truncate", !selectedAgent && "text-muted-foreground")}>
                  {selectedAgent ? selectedAgent.name || selectedAgent.fullname || selectedAgent.email : "Selecione um corretor"}
                </span>
                <ChevronDown className="w-4 h-4 text-muted-foreground opacity-60" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
              <Command>
                <CommandInput placeholder="Buscar corretor..." />
                <CommandList className="max-h-[240px] overflow-y-auto">
                  <CommandEmpty className="py-3 text-sm text-muted-foreground text-center">
                    Nenhum corretor encontrado.
                  </CommandEmpty>
                  <CommandGroup heading="Corretores">
                    {(agents || []).map((a: any) => (
                      <CommandItem
                        key={a.id}
                        value={a.name || a.fullname || a.email}
                        onSelect={() => updateField("agentId", a.id)}
                        className="cursor-pointer"
                      >
                        <span className="truncate">{a.name || a.fullname || a.email}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor={`${fieldId}-property`} className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
            Imóvel (opcional)
          </label>
          <div className="flex items-center gap-2">
            {/*
              `min-w-0` é obrigatório: sem ele um item flex não encolhe abaixo do
              conteúdo (min-width: auto), o `truncate` do seletor nunca age e o
              rótulo longo do imóvel empurra o botão de remover para fora do
              painel — o corpo rolável ganhava scroll horizontal no mobile.
            */}
            <div className="flex-1 min-w-0">
              <PropertyPicker
                id={`${fieldId}-property`}
                properties={propertyOptions}
                value={form.propertyId}
                includeNone
                placeholder="Selecione um imóvel..."
                inputPlaceholder="Buscar por código ou título..."
                onChange={(id) => updateField("propertyId", id)}
              />
            </div>
            {selectedPropertyLabel ? (
              <button
                type="button"
                aria-label="Remover imóvel vinculado"
                onClick={handleClearProperty}
                className="p-2 rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted"
              >
                <X className="w-4 h-4" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor={`${fieldId}-deal`} className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
            Negócio (opcional)
          </label>
          <Popover open={dealComboOpen} onOpenChange={setDealComboOpen}>
            <PopoverTrigger asChild>
              <button
                id={`${fieldId}-deal`}
                type="button"
                className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-sm flex items-center justify-between focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
              >
                <span className={clsx("truncate", !selectedDealLabel && "text-muted-foreground")}>
                  {selectedDealLabel || "Selecione um negócio"}
                </span>
                <ChevronsUpDown className="w-4 h-4 text-muted-foreground opacity-60" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
              <Command>
                <CommandInput
                  placeholder="Buscar negócio..."
                  value={searchDealTerm}
                  onValueChange={setSearchDealTerm}
                />
                <CommandList className="max-h-[240px] overflow-y-auto">
                  <CommandEmpty className="py-3 text-sm text-muted-foreground text-center">
                    Nenhum negócio encontrado.
                  </CommandEmpty>
                  <CommandGroup heading="Sugestões">
                    {searchingDeals ? (
                      <div className="p-3 text-sm text-muted-foreground flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Buscando...
                      </div>
                    ) : (
                      suggestedDeals.map((d) => {
                        const label = dealLabelFor(d);
                        return (
                          <CommandItem
                            key={d.id}
                            value={label.full}
                            onSelect={() => handleSelectDeal(d)}
                            className="cursor-pointer"
                          >
                            <div className="flex min-w-0 flex-col">
                              <span className="truncate font-medium">{label.title}</span>
                              <span className="truncate text-xs text-muted-foreground">
                                {label.detail}
                              </span>
                            </div>
                          </CommandItem>
                        );
                      })
                    )}
                  </CommandGroup>
                  {selectedDealLabel ? (
                    <>
                      <CommandSeparator />
                      <CommandGroup heading="Ações">
                        <CommandItem onSelect={handleClearDeal} className="cursor-pointer">
                          <X className="w-4 h-4 mr-2" /> Limpar seleção
                        </CommandItem>
                      </CommandGroup>
                    </>
                  ) : null}
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </div>
      </div>
    </div>
  );
}
