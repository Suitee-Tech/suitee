import { useState, useMemo, useCallback, useEffect, useRef } from "react";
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
import { EmptyState } from "../components/ui/EmptyState";
import { ViewMode, TYPE_CONFIG, DEFAULT_TYPE_CONFIG, STATUS_CONFIG, ALL_TYPES, EMPTY_FORM } from "../../features/calendar/utils/constants";
import { MonthView, WeekView, DayView, ListView, DetailContent, EventForm } from "../../features/calendar/components/CalendarViews";
import { useCRM } from "../context/CRMContext";
import { Appointment, AppointmentType, AppointmentStatus, AppointmentPriority } from "../data";
import { ExpandableSidePanel } from "../components/ExpandableSidePanel";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "../components/ui/command";
import { leadService, ApiLead } from "../services/lead.service";
import { propertyService } from "../services/property.service";
import { dealService, DealDTO } from "../services/deal.service";
import { PropertyDTO } from "../services/property.service";

export function Calendar() {
 const { appointments, addAppointment, updateAppointment, deleteAppointment, agents, properties, leads, deals } = useCRM();

 // === State ===
 const [currentDate, setCurrentDate] = useState(new Date());
 const [selectedDate, setSelectedDate] = useState(new Date());
 const [viewMode, setViewMode] = useState<ViewMode>("semana");
 const [search, setSearch] = useState("");
 const [activeTypes, setActiveTypes] = useState<Set<AppointmentType>>(new Set(ALL_TYPES));
 const [activeStatuses, setActiveStatuses] = useState<Set<AppointmentStatus>>(new Set(["Pendente", "Confirmado", "Concluido", "Cancelado", "Reagendado", "Agendado"]));
 const [showFilters, setShowFilters] = useState(false);

 // Panel states
 const [detailApt, setDetailApt] = useState<Appointment | null>(null);
 const [editMode, setEditMode] = useState(false);
 const [showCreatePanel, setShowCreatePanel] = useState(false);
 const [form, setForm] = useState(EMPTY_FORM);
 const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

 // === Derived ===
 const filteredAppointments = useMemo(() => {
 return appointments.filter(a => {
 if (!activeTypes.has(a.type)) return false;
 if (!activeStatuses.has(a.status)) return false;
 if (search) {
 const q = search.toLowerCase();
 return a.title.toLowerCase().includes(q) || a.client.toLowerCase().includes(q) || (a.location || "").toLowerCase().includes(q);
 }
 return true;
 });
 }, [appointments, activeTypes, activeStatuses, search]);

 const getAppointmentsForDate = useCallback((date: Date) => {
 const ds = date.toISOString().split("T")[0];
 return filteredAppointments.filter(a => a.date === ds).sort((a, b) => a.time.localeCompare(b.time));
 }, [filteredAppointments]);

 // === Navigation ===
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
 const goToday = () => { setCurrentDate(new Date()); setSelectedDate(new Date()); };

 // === Handlers ===
 const toggleType = (t: AppointmentType) => {
 setActiveTypes(prev => { const n = new Set(prev); n.has(t) ? n.delete(t) : n.add(t); return n; });
 };

 const openCreate = (date?: Date) => {
 setForm({ ...EMPTY_FORM, date: (date || selectedDate).toISOString().split("T")[0] });
 setEditMode(false);
 setShowCreatePanel(true);
 };

 const openEdit = (apt: Appointment) => {
 setForm({
 title: apt.title, client: apt.client, type: apt.type, date: apt.date,
 time: apt.time, endTime: apt.endTime, location: apt.location, status: apt.status,
 priority: apt.priority, description: apt.description || "", notes: apt.notes || "",
 agentId: apt.agentId || "", propertyId: apt.propertyId || "",
 contractId: apt.contractId || "", leadId: apt.leadId || "",
 isAllDay: apt.isAllDay || false, reminder: apt.reminder ?? 30,
 });
 setEditMode(true);
 setShowCreatePanel(true);
 };

 const handleSave = () => {
 const errors: string[] = [];
 if (!form.title.trim()) errors.push("Titulo");
 if (!form.client.trim()) errors.push("Cliente");
 if (!form.date) errors.push("Data");
 if (!form.time) errors.push("Horario de inicio");
 if (!form.endTime) errors.push("Horario de fim");
 if (!form.type) errors.push("Tipo de evento");

 if (errors.length > 0) {
 toast.error(`Preencha os campos obrigatorios: ${errors.join(", ")}.`);
 return;
 }

 if (editMode && detailApt) {
 updateAppointment(detailApt.id, form);
 toast.success("Evento atualizado com sucesso.");
 setDetailApt({ ...detailApt, ...form });
 } else {
 addAppointment(form);
 }
 setShowCreatePanel(false);
 };

 const handleStatusChange = (apt: Appointment, status: AppointmentStatus) => {
 updateAppointment(apt.id, { status });
 setDetailApt(prev => prev?.id === apt.id ? { ...prev, status } : prev);
 toast.success(`Status alterado para "${status}".`);
 };

 const handleDeleteConfirm = () => {
 if (confirmDelete) {
 deleteAppointment(confirmDelete);
 toast.success("Evento removido.");
 setDetailApt(null);
 setConfirmDelete(null);
 }
 };

 const updateField = (field: string, value: any) => {
 setForm(prev => ({ ...prev, [field]: value }));
 };

 // === Month view ===
 const monthStart = startOfMonth(currentDate);
 const monthEnd = endOfMonth(currentDate);
 const calendarStart = startOfWeek(monthStart, { weekStartsOn: 0 });
 const calendarEnd = endOfWeek(monthEnd, { weekStartsOn: 0 });
 const calendarDays = eachDayOfInterval({ start: calendarStart, end: calendarEnd });

 // === Week view ===
 const weekStart = startOfWeek(currentDate, { weekStartsOn: 0 });
 const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

 // === Get navigation label ===
 const navLabel = viewMode === "mes"
 ? format(currentDate, "MMMM yyyy", { locale: ptBR })
 : viewMode === "semana"
 ? `${format(weekStart, "d MMM", { locale: ptBR })} - ${format(addDays(weekStart, 6), "d MMM yyyy", { locale: ptBR })}`
 : format(currentDate, "EEEE, d 'de' MMMM", { locale: ptBR });

 // === Stats ===
 const todayApts = appointments.filter(a => a.date === new Date().toISOString().split("T")[0]);
 const pendingCount = todayApts.filter(a => a.status === "Pendente").length;
 const confirmedCount = todayApts.filter(a => a.status === "Confirmado").length;

 // ======================== RENDER ========================
 return (
 <div className="flex flex-col h-full bg-muted ">
 {/* === HEADER === */}
 <div className="flex-none px-6 py-4 lg:px-8 border-b border-border bg-card">
 <div className="flex flex-col gap-4">
 {/* Top row */}
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
 <div>
 <h1 className="text-2xl font-bold text-foreground tracking-tight">Agenda</h1>
 <p className="text-sm text-muted-foreground mt-1">
 {todayApts.length} evento{todayApts.length !== 1 ? "s" : ""} hoje
 {pendingCount > 0 && <span className="text-amber-600 ml-1">({pendingCount} pendente{pendingCount !== 1 ? "s" : ""})</span>}
 {confirmedCount > 0 && <span className="text-emerald-600 ml-1">({confirmedCount} confirmado{confirmedCount !== 1 ? "s" : ""})</span>}
 </p>
 </div>

 <div className="flex items-center gap-2 flex-wrap">
 {/* Search */}
 <div className="relative">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={search}
 onChange={(e) => setSearch(e.target.value)}
 placeholder="Buscar evento..."
 className="pl-9 pr-4 py-2 w-52 bg-muted border border-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 />
 </div>

 {/* Filter toggle */}
 <button
 onClick={() => setShowFilters(!showFilters)}
 className={clsx(
 "flex items-center gap-1.5 px-3 py-2 border rounded-lg text-sm transition-all",
 showFilters ? "bg-primary-50 border-primary-300 text-primary-700" : "bg-card border-border text-muted-foreground hover:bg-muted"
 )}
 >
 <Filter className="w-4 h-4" />
 Filtros
 </button>

 {/* New Event */}
 <button
 onClick={() => openCreate()}
 className="flex items-center gap-2 px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-lg hover:bg-primary-700 transition-colors shadow-sm"
 >
 <Plus className="w-4 h-4" />
 <span className="hidden sm:inline">Novo Evento</span>
 </button>
 </div>
 </div>

 {/* Nav + view toggle row */}
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
 {/* Navigation */}
 <div className="flex items-center gap-2">
 <button
 onClick={goToday}
 className="px-3 py-1.5 bg-card border border-border text-sm font-bold text-foreground rounded-lg hover:bg-muted transition-colors"
 >
 Hoje
 </button>
 <div className="flex items-center bg-card border border-border rounded-lg">
 <button onClick={navigateBack} className="p-1.5 text-muted-foreground hover:text-foreground rounded-l-lg hover:bg-muted transition-colors">
 <ChevronLeft className="w-5 h-5" />
 </button>
 <div className="px-4 py-1.5 text-sm font-bold text-foreground capitalize min-w-[180px] text-center border-x border-border">
 {navLabel}
 </div>
 <button onClick={navigateForward} className="p-1.5 text-muted-foreground hover:text-foreground rounded-r-lg hover:bg-muted transition-colors">
 <ChevronRight className="w-5 h-5" />
 </button>
 </div>
 </div>

 {/* View mode */}
 <div className="flex items-center bg-muted rounded-lg p-1 border border-border">
 {([
 { mode: "mes" as ViewMode, icon: LayoutGrid, label: "Mes" },
 { mode: "semana" as ViewMode, icon: Columns3, label: "Semana" },
 { mode: "dia" as ViewMode, icon: CalendarDays, label: "Dia" },
 { mode: "lista" as ViewMode, icon: List, label: "Lista" },
 ]).map(v => (
 <button
 key={v.mode}
 onClick={() => setViewMode(v.mode)}
 className={clsx(
 "flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-md transition-all",
 viewMode === v.mode ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
 )}
 >
 <v.icon className="w-4 h-4" />
 <span className="hidden md:inline">{v.label}</span>
 </button>
 ))}
 </div>
 </div>

 {/* Filter bar */}
 <AnimatePresence>
 {showFilters && (
 <motion.div
 initial={{ height: 0, opacity: 0 }}
 animate={{ height: "auto", opacity: 1 }}
 exit={{ height: 0, opacity: 0 }}
 transition={{ duration: 0.2 }}
 className="overflow-hidden"
 >
 <div className="flex flex-wrap items-center gap-2 pt-2 pb-1 border-t border-border">
 <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider mr-1">Tipos:</span>
 {ALL_TYPES.map(t => {
 const cfg = TYPE_CONFIG[t] || DEFAULT_TYPE_CONFIG;
 return (
 <button
 key={t}
 onClick={() => toggleType(t)}
 className={clsx(
 "flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-all",
 activeTypes.has(t) ? `${cfg.bg} ${cfg.color} ${cfg.border}` : "bg-muted text-muted-foreground border-border line-through"
 )}
 >
 <cfg.icon className="w-3 h-3" />
 {cfg.label}
 </button>
 );
 })}
 <div className="w-px h-5 bg-muted mx-1" />
 <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider mr-1">Status:</span>
 {(["Pendente", "Confirmado", "Concluido", "Cancelado", "Reagendado", "Agendado"] as AppointmentStatus[]).map(s => {
 const cfg = STATUS_CONFIG[s];
 return (
 <button
 key={s}
 onClick={() => setActiveStatuses(prev => { const n = new Set(prev); n.has(s) ? n.delete(s) : n.add(s); return n; })}
 className={clsx(
 "px-2.5 py-1 rounded-lg text-xs font-medium border transition-all",
 activeStatuses.has(s) ? `${cfg.bg} ${cfg.color} border-current/20` : "bg-muted text-muted-foreground border-border line-through"
 )}
 >
 {cfg.label}
 </button>
 );
 })}
 </div>
 </motion.div>
 )}
 </AnimatePresence>
 </div>
 </div>

 {/* === BODY === */}
 <div className="flex-1 overflow-hidden">
 <AnimatePresence mode="wait">
 <motion.div
 key={viewMode}
 initial={{ opacity: 0, y: 8 }}
 animate={{ opacity: 1, y: 0 }}
 exit={{ opacity: 0, y: -8 }}
 transition={{ duration: 0.15 }}
 className="h-full overflow-auto"
 >
 {viewMode === "mes" && (
 <MonthView
 days={calendarDays}
 currentDate={currentDate}
 selectedDate={selectedDate}
 onSelectDate={(d) => { setSelectedDate(d); setCurrentDate(d); }}
 getAppointments={getAppointmentsForDate}
 onClickEvent={(a) => setDetailApt(a)}
 onClickEmpty={(d) => openCreate(d)}
 />
 )}
 {viewMode === "semana" && (
 <WeekView
 days={weekDays}
 getAppointments={getAppointmentsForDate}
 onClickEvent={(a) => setDetailApt(a)}
 onClickEmpty={(d) => openCreate(d)}
 selectedDate={selectedDate}
 onSelectDate={setSelectedDate}
 />
 )}
 {viewMode === "dia" && (
 <DayView
 date={currentDate}
 appointments={getAppointmentsForDate(currentDate)}
 onClickEvent={(a) => setDetailApt(a)}
 onClickEmpty={() => openCreate(currentDate)}
 />
 )}
 {viewMode === "lista" && (
 <ListView
 appointments={filteredAppointments}
 onClickEvent={(a) => setDetailApt(a)}
 />
 )}
 </motion.div>
 </AnimatePresence>
 </div>

 {/* === DETAIL PANEL === */}
 <ExpandableSidePanel
 open={!!detailApt && !showCreatePanel}
 onClose={() => setDetailApt(null)}
 defaultSize="lg"
 expandedSize="full"
 renderHeader={({ expandButton, closeButton }) => {
 if (!detailApt) return null;
 const cfg = TYPE_CONFIG[detailApt.type] || DEFAULT_TYPE_CONFIG;
 return (
 <div className="px-6 py-4 border-b border-border flex items-center justify-between flex-shrink-0">
 <div className="flex items-center gap-3">
 <div className={clsx("p-2.5 rounded-lg", cfg.bg)}>
 {(() => { const Icon = cfg.icon; return <Icon className={clsx("w-5 h-5", cfg.color)} />; })()}
 </div>
 <div>
 <h3 className="text-base font-bold text-foreground">Detalhes do Evento</h3>
 <p className="text-xs font-medium text-muted-foreground">{detailApt.displayId || (detailApt.id && detailApt.id.length > 8 ? detailApt.id.substring(0,8) : detailApt.id)}</p>
 </div>
 </div>
 <div className="flex items-center gap-2">
 {expandButton}
 {closeButton}
 </div>
 </div>
 )
 }}
 >
 {detailApt && <DetailContent apt={detailApt} agents={agents} onEdit={() => openEdit(detailApt)} onDelete={() => setConfirmDelete(detailApt.id)} onStatusChange={(s) => handleStatusChange(detailApt, s)} />}
 </ExpandableSidePanel>

 {/* === CREATE/EDIT PANEL === */}
 <ExpandableSidePanel
 open={showCreatePanel}
 onClose={() => setShowCreatePanel(false)}
 defaultSize="xl"
 expandedSize="full"
 bgClass="bg-muted"
 renderHeader={({ expandButton, closeButton }) => (
 <div className="bg-card px-6 py-4 border-b border-border flex items-center justify-between flex-shrink-0">
 <div className="flex items-center gap-3">
 <div className="p-2 bg-primary-50 text-primary-700 rounded-lg">
 {editMode ? <Edit3 className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
 </div>
 <div>
 <h2 className="text-lg font-bold text-foreground">{editMode ? "Editar Evento" : "Novo Evento"}</h2>
 <p className="text-sm text-muted-foreground">{form.date ? format(parseISO(form.date), "d 'de' MMMM, yyyy", { locale: ptBR }) : "Selecione uma data"}</p>
 </div>
 </div>
 <div className="flex items-center gap-2">
 {expandButton}
 {closeButton}
 </div>
 </div>
 )}
 >
 <EventForm form={form} updateField={updateField} agents={agents} properties={properties} leads={leads} />
 {/* Footer */}
 <div className="bg-card px-6 py-4 border-t border-border flex items-center justify-end gap-3 flex-shrink-0">
 <button onClick={() => setShowCreatePanel(false)} className="px-5 py-2.5 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors">
 Cancelar
 </button>
 <button onClick={handleSave} className="px-6 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm flex items-center gap-2">
 {editMode ? <Edit3 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
 {editMode ? "Salvar Alteracoes" : "Criar Evento"}
 </button>
 </div>
 </ExpandableSidePanel>

 {/* === CONFIRM DELETE === */}
 {confirmDelete && (
 <ConfirmDialog
 open={!!confirmDelete}
 onCancel={() => setConfirmDelete(null)}
 onConfirm={handleDeleteConfirm}
 title="Excluir Evento"
 description="Tem certeza que deseja excluir este evento? Esta acao nao pode ser desfeita."
 confirmLabel="Excluir"
 variant="danger"
 />
 )}
 </div>
 );
}

