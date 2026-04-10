import { useState, useMemo, useRef } from "react";
import { format, addDays, isSameDay, isSameMonth, isToday, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { ChevronLeft, ChevronRight, Plus, Clock, MapPin, User, Phone, Video, Edit3, Trash2, Calendar as CalendarIcon, FileText, Search, Loader2, UserPlus, Check, X, ChevronsUpDown, CheckCircle2, RotateCcw } from "lucide-react";
import { Appointment, AppointmentStatus } from "../../../app/data";
import { TYPE_CONFIG, DEFAULT_TYPE_CONFIG, STATUS_CONFIG, PRIORITY_CONFIG, HOURS, EMPTY_FORM } from "../utils/constants";
import { Popover, PopoverContent, PopoverTrigger } from "../../../app/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../../../app/components/ui/command";
import { leadService, ApiLead } from "../../../app/services/lead.service";
import { useCRM } from "../../../app/context/CRMContext";

// ============================================================
// MONTH VIEW
// ============================================================
export function MonthView({ days, currentDate, selectedDate, onSelectDate, getAppointments, onClickEvent, onClickEmpty }: {
 days: Date[]; currentDate: Date; selectedDate: Date;
 onSelectDate: (d: Date) => void; getAppointments: (d: Date) => Appointment[];
 onClickEvent: (a: Appointment) => void; onClickEmpty: (d: Date) => void;
}) {
 return (
 <div className="h-full flex flex-col">
 {/* Day headers */}
 <div className="grid grid-cols-7 border-b border-border bg-card">
 {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sab"].map(d => (
 <div key={d} className="px-3 py-2 text-xs font-bold text-muted-foreground uppercase tracking-wider text-center">{d}</div>
 ))}
 </div>
 {/* Grid */}
 <div className="flex-1 grid grid-cols-7 auto-rows-fr">
 {days.map((day, i) => {
 const apts = getAppointments(day);
 const isCurrentMonth = isSameMonth(day, currentDate);
 const isSel = isSameDay(day, selectedDate);
 const _isToday = isToday(day);

 return (
 <div
 key={i}
 onClick={() => apts.length === 0 ? onClickEmpty(day) : onSelectDate(day)}
 className={clsx(
 "border-b border-r border-border p-1.5 cursor-pointer transition-colors min-h-[90px] group",
 !isCurrentMonth && "bg-muted/50",
 isSel && "bg-primary-50/60",
 "hover:bg-muted"
 )}
 >
 <div className="flex items-center justify-between mb-1">
 <span className={clsx(
 "w-7 h-7 flex items-center justify-center rounded-full text-xs font-bold transition-colors",
 _isToday ? "bg-primary-600 text-white" :
 isSel ? "bg-primary-100 text-primary-700" :
 isCurrentMonth ? "text-foreground" : "text-muted-foreground"
 )}>
 {format(day, "d")}
 </span>
 {apts.length > 0 && (
 <span className="text-[10px] font-bold text-muted-foreground">{apts.length}</span>
 )}
 </div>
 <div className="space-y-0.5">
 {apts.slice(0, 3).map(a => {
 const cfg = TYPE_CONFIG[a.type] || DEFAULT_TYPE_CONFIG;
 return (
 <button
 key={a.id}
 onClick={(e) => { e.stopPropagation(); onClickEvent(a); }}
 className={clsx("w-full text-left px-1.5 py-0.5 rounded text-[10px] font-medium truncate border transition-all hover:shadow-sm", cfg.bg, cfg.color, cfg.border)}
 >
 <span className="opacity-70">{a.time}</span> {a.title}
 </button>
 );
 })}
 {apts.length > 3 && (
 <div className="text-[10px] text-muted-foreground font-medium pl-1.5">+{apts.length - 3} mais</div>
 )}
 </div>
 </div>
 );
 })}
 </div>
 </div>
 );
}

// ============================================================
// WEEK VIEW
// ============================================================
export function WeekView({ days, getAppointments, onClickEvent, onClickEmpty, selectedDate, onSelectDate }: {
 days: Date[]; getAppointments: (d: Date) => Appointment[];
 onClickEvent: (a: Appointment) => void; onClickEmpty: (d: Date) => void;
 selectedDate: Date; onSelectDate: (d: Date) => void;
}) {
 const scrollRef = useRef<HTMLDivElement>(null);
 const [currentHour, setCurrentHour] = useState(new Date().getHours());
 const [currentMin, setCurrentMin] = useState(new Date().getMinutes());

 useEffect(() => {
 const t = setInterval(() => { setCurrentHour(new Date().getHours()); setCurrentMin(new Date().getMinutes()); }, 60000);
 return () => clearInterval(t);
 }, []);

 // Scroll to current time on mount
 useEffect(() => {
 if (scrollRef.current) {
 const hour = Math.max(new Date().getHours() - 1, 7);
 scrollRef.current.scrollTop = (hour - 7) * 64;
 }
 }, []);

 const timeToMinutes = (t?: string) => {
 if (!t) return 0;
 const parts = t.split(":");
 if (parts.length < 2) return 0;
 const [h, m] = parts.map(Number);
 return h * 60 + m;
 };

 return (
 <div className="h-full flex flex-col">
 {/* Day headers */}
 <div className="grid grid-cols-[60px_repeat(7,1fr)] border-b border-border bg-card sticky top-0 z-10">
 <div className="border-r border-border" />
 {days.map((day, i) => {
 const _isToday = isToday(day);
 const isSel = isSameDay(day, selectedDate);
 const apts = getAppointments(day);
 return (
 <button
 key={i}
 onClick={() => onSelectDate(day)}
 className={clsx(
 "px-2 py-3 text-center border-r border-border transition-colors",
 _isToday && "bg-primary-50/50",
 isSel && "bg-primary-50"
 )}
 >
 <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
 {format(day, "EEE", { locale: ptBR })}
 </div>
 <div className={clsx(
 "mt-1 w-8 h-8 mx-auto flex items-center justify-center rounded-full text-sm font-bold",
 _isToday ? "bg-primary-600 text-white" : isSel ? "bg-primary-100 text-primary-700" : "text-foreground"
 )}>
 {format(day, "d")}
 </div>
 {apts.length > 0 && (
 <div className="mt-1 text-[10px] font-medium text-muted-foreground">{apts.length} evento{apts.length > 1 ? "s" : ""}</div>
 )}
 </button>
 );
 })}
 </div>

 {/* Time grid */}
 <div ref={scrollRef} className="flex-1 overflow-y-auto">
 <div className="grid grid-cols-[60px_repeat(7,1fr)] relative">
 {/* Time gutter */}
 <div className="border-r border-border">
 {HOURS.map(h => (
 <div key={h} className="h-16 flex items-start justify-end pr-2 pt-0 border-b border-border">
 <span className="text-[10px] font-medium text-muted-foreground -mt-1.5">{String(h).padStart(2, "0")}:00</span>
 </div>
 ))}
 </div>

 {/* Day columns */}
 {days.map((day, di) => {
 const apts = getAppointments(day);
 const _isToday = isToday(day);

 return (
 <div key={di} className={clsx("relative border-r border-border", _isToday && "bg-primary-50/20")}>
 {/* Hour lines */}
 {HOURS.map(h => (
 <div
 key={h}
 className="h-16 border-b border-border hover:bg-muted/50 transition-colors cursor-pointer"
 onClick={() => onClickEmpty(day)}
 />
 ))}

 {/* Current time indicator */}
 {_isToday && currentHour >= 7 && currentHour <= 20 && (
 <div
 className="absolute left-0 right-0 z-10 pointer-events-none"
 style={{ top: `${((currentHour - 7) * 64) + (currentMin / 60) * 64}px` }}
 >
 <div className="flex items-center">
 <div className="w-2.5 h-2.5 rounded-full bg-red-500 -ml-1.5 shadow-sm" />
 <div className="flex-1 h-0.5 bg-red-500/60" />
 </div>
 </div>
 )}

 {/* Events */}
 {apts.map(a => {
 if (a.isAllDay) return null;
 const startMin = timeToMinutes(a.time);
 let endMin = timeToMinutes(a.endTime);
 if (endMin <= startMin) endMin = startMin + 60; // Default 1h
 const top = ((startMin - 420) / 60) * 64; // 420 = 7*60
 const height = Math.max(((endMin - startMin) / 60) * 64, 24);
 const cfg = TYPE_CONFIG[a.type] || DEFAULT_TYPE_CONFIG;

 return (
 <button
 key={a.id}
 onClick={(e) => { e.stopPropagation(); onClickEvent(a); }}
 className={clsx(
 "absolute left-0.5 right-0.5 rounded-lg border px-2 py-1 text-left overflow-hidden transition-all hover:shadow-md hover:z-20 group/evt",
 cfg.bg, cfg.border, cfg.color,
 a.status === "Cancelado" && "opacity-50 line-through"
 )}
 style={{ top: `${top}px`, height: `${height}px` }}
 >
 <div className="text-[10px] font-bold truncate">{a.title}</div>
 {height > 36 && <div className="text-[9px] opacity-70 truncate">{a.time} - {a.endTime || `${String(Number(a.time?.split(":")?.[0] || "9") + 1).padStart(2, "0")}:${String(a.time?.split(":")?.[1] || "00").padStart(2, "0")}`}</div>}
 {height > 52 && <div className="text-[9px] opacity-60 truncate">{a.client}</div>}
 </button>
 );
 })}

 {/* All-day events */}
 {apts.filter(a => a.isAllDay).map(a => {
 const cfg = TYPE_CONFIG[a.type] || DEFAULT_TYPE_CONFIG;
 return (
 <button
 key={a.id}
 onClick={(e) => { e.stopPropagation(); onClickEvent(a); }}
 className={clsx("absolute top-0 left-0.5 right-0.5 rounded-lg border px-2 py-0.5 text-[10px] font-bold truncate z-5", cfg.bg, cfg.border, cfg.color)}
 >
 {a.title}
 </button>
 );
 })}
 </div>
 );
 })}
 </div>
 </div>
 </div>
 );
}

// ============================================================
// DAY VIEW
// ============================================================
export function DayView({ date, appointments, onClickEvent, onClickEmpty }: {
 date: Date; appointments: Appointment[];
 onClickEvent: (a: Appointment) => void; onClickEmpty: () => void;
}) {
 const _isToday = isToday(date);
 const [currentHour, setCurrentHour] = useState(new Date().getHours());
 const [currentMin, setCurrentMin] = useState(new Date().getMinutes());
 const scrollRef = useRef<HTMLDivElement>(null);

 useEffect(() => {
 const t = setInterval(() => { setCurrentHour(new Date().getHours()); setCurrentMin(new Date().getMinutes()); }, 60000);
 return () => clearInterval(t);
 }, []);

 useEffect(() => {
 if (scrollRef.current) {
 const hour = Math.max(new Date().getHours() - 1, 7);
 scrollRef.current.scrollTop = (hour - 7) * 80;
 }
 }, []);

 const timeToMinutes = (t?: string) => {
 if (!t) return 0;
 const parts = t.split(":");
 if (parts.length < 2) return 0;
 const [h, m] = parts.map(Number);
 return h * 60 + m;
 };

 const allDayApts = appointments.filter(a => a.isAllDay);
 const timedApts = appointments.filter(a => !a.isAllDay);

 return (
 <div className="h-full flex flex-col">
 {/* All-day section */}
 {allDayApts.length > 0 && (
 <div className="flex-none px-6 py-2 bg-card border-b border-border">
 <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Dia inteiro</span>
 <div className="flex flex-wrap gap-2 mt-1">
 {allDayApts.map(a => {
 const cfg = TYPE_CONFIG[a.type] || DEFAULT_TYPE_CONFIG;
 return (
 <button key={a.id} onClick={() => onClickEvent(a)} className={clsx("px-3 py-1.5 rounded-lg border text-xs font-bold", cfg.bg, cfg.color, cfg.border)}>
 {a.title}
 </button>
 );
 })}
 </div>
 </div>
 )}

 {/* Time grid */}
 <div ref={scrollRef} className="flex-1 overflow-y-auto">
 <div className="grid grid-cols-[80px_1fr] relative max-w-5xl mx-auto">
 {/* Time gutter */}
 <div className="border-r border-border">
 {HOURS.map(h => (
 <div key={h} className="h-20 flex items-start justify-end pr-3 pt-0 border-b border-border">
 <span className="text-xs font-medium text-muted-foreground -mt-2">{String(h).padStart(2, "0")}:00</span>
 </div>
 ))}
 </div>

 {/* Content area */}
 <div className={clsx("relative", _isToday && "bg-primary-50/10")}>
 {HOURS.map(h => (
 <div key={h} className="h-20 border-b border-border hover:bg-muted/50 transition-colors cursor-pointer" onClick={onClickEmpty} />
 ))}

 {/* Current time */}
 {_isToday && currentHour >= 7 && currentHour <= 20 && (
 <div className="absolute left-0 right-0 z-10 pointer-events-none" style={{ top: `${((currentHour - 7) * 80) + (currentMin / 60) * 80}px` }}>
 <div className="flex items-center">
 <div className="w-3 h-3 rounded-full bg-red-500 -ml-1.5 shadow-sm" />
 <div className="flex-1 h-0.5 bg-red-500/60" />
 </div>
 </div>
 )}

 {/* Events */}
 {timedApts.map(a => {
 const startMin = timeToMinutes(a.time);
 let endMin = timeToMinutes(a.endTime);
 if (endMin <= startMin) endMin = startMin + 60; // Default 1h
 const top = ((startMin - 420) / 60) * 80;
 const height = Math.max(((endMin - startMin) / 60) * 80, 32);
 const cfg = TYPE_CONFIG[a.type] || DEFAULT_TYPE_CONFIG;
 const Icon = cfg.icon;

 return (
 <button
 key={a.id}
 onClick={(e) => { e.stopPropagation(); onClickEvent(a); }}
 className={clsx(
 "absolute left-2 right-2 rounded-xl border-2 px-4 py-2.5 text-left overflow-hidden transition-all hover:shadow-lg hover:z-20",
 cfg.bg, cfg.border, cfg.color,
 a.status === "Cancelado" && "opacity-50"
 )}
 style={{ top: `${top}px`, height: `${height}px` }}
 >
 <div className="flex items-start gap-3">
 <Icon className="w-4 h-4 mt-0.5 flex-shrink-0" />
 <div className="min-w-0 flex-1">
 <div className="text-sm font-bold truncate">{a.title}</div>
 {height > 45 && <div className="text-xs opacity-70 mt-0.5">{a.time} - {a.endTime || `${String(Number(a.time?.split(":")?.[0] || "9") + 1).padStart(2, "0")}:${String(a.time?.split(":")?.[1] || "00").padStart(2, "0")}`} | {a.client}</div>}
 {height > 70 && a.location && <div className="text-xs opacity-60 mt-0.5 flex items-center gap-1"><MapPin className="w-3 h-3" />{a.location}</div>}
 </div>
 <div className={clsx("px-1.5 py-0.5 rounded text-[9px] font-bold flex-shrink-0", STATUS_CONFIG[a.status].bg, STATUS_CONFIG[a.status].color)}>
 {STATUS_CONFIG[a.status].label}
 </div>
 </div>
 </button>
 );
 })}
 </div>
 </div>
 </div>
 </div>
 );
}

// ============================================================
// LIST VIEW
// ============================================================
export function ListView({ appointments, onClickEvent }: { appointments: Appointment[]; onClickEvent: (a: Appointment) => void }) {
 const grouped = useMemo(() => {
 const sorted = [...appointments].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
 const groups: Record<string, Appointment[]> = {};
 sorted.forEach(a => {
 if (!groups[a.date]) groups[a.date] = [];
 groups[a.date].push(a);
 });
 return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b));
 }, [appointments]);

 if (grouped.length === 0) {
 return (
 <div className="h-full flex items-center justify-center py-20">
 <EmptyState
 icon={CalendarIcon}
 title="Nenhum evento encontrado"
 message="Ajuste os filtros ou crie um novo evento."
 className="border-none shadow-none bg-transparent"
 />
 </div>
 );
 }

 return (
 <div className="max-w-4xl mx-auto px-6 lg:px-8 py-6 space-y-6">
 {grouped.map(([dateStr, apts]) => {
 const date = parseISO(dateStr);
 const _isToday = isToday(date);
 const isPast = date < new Date() && !_isToday;

 return (
 <div key={dateStr}>
 <div className="flex items-center gap-3 mb-3">
 <div className={clsx(
 "px-3 py-1 rounded-lg text-xs font-bold",
 _isToday ? "bg-primary-600 text-white" : isPast ? "bg-muted text-muted-foreground" : "bg-muted text-foreground"
 )}>
 {_isToday ? "Hoje" : format(date, "EEE, d MMM", { locale: ptBR })}
 </div>
 <div className="flex-1 h-px bg-muted" />
 <span className="text-xs text-muted-foreground">{apts.length} evento{apts.length > 1 ? "s" : ""}</span>
 </div>
 <div className="space-y-2">
 {apts.map(a => {
 const cfg = TYPE_CONFIG[a.type] || DEFAULT_TYPE_CONFIG;
 const Icon = cfg.icon;
 return (
 <button
 key={a.id}
 onClick={() => onClickEvent(a)}
 className={clsx(
 "w-full flex items-center gap-4 p-4 bg-card rounded-xl border shadow-sm transition-all hover:shadow-md text-left group",
 cfg.border,
 a.status === "Cancelado" && "opacity-60"
 )}
 >
 <div className={clsx("p-2.5 rounded-lg flex-shrink-0", cfg.bg)}>
 <Icon className={clsx("w-5 h-5", cfg.color)} />
 </div>
 <div className="min-w-0 flex-1">
 <div className="flex items-center gap-2 mb-1">
 <span className={clsx("text-xs font-bold px-1.5 py-0.5 rounded bg-muted text-muted-foreground", a.status === "Cancelado" && "opacity-60")}>
 {a.displayId || 'APT-XXXX'}
 </span>
 <span className={clsx("text-sm font-bold", a.status === "Cancelado" ? "text-muted-foreground line-through" : "text-foreground")}>
 {a.title}
 </span>
 <div className={clsx("w-2 h-2 rounded-full flex-shrink-0", PRIORITY_CONFIG[a.priority].dot)} />
 </div>
 <div className="flex items-center gap-3 text-xs text-muted-foreground">
 <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{a.isAllDay ? "Dia inteiro" : `${a.time} - ${a.endTime || (parseInt(a.time.split(':')[0]) + 1).toString().padStart(2, '0') + ':' + a.time.split(':')[1]}`}</span>
 <span className="flex items-center gap-1"><User className="w-3 h-3" />{a.client}</span>
 {a.location && <span className="hidden sm:flex items-center gap-1"><MapPin className="w-3 h-3" /><span className="truncate max-w-[160px]">{a.location}</span></span>}
 </div>
 </div>
 <div className="flex items-center gap-2 flex-shrink-0">
 <span className={clsx("px-2 py-1 rounded-md text-[10px] font-bold", STATUS_CONFIG[a.status].bg, STATUS_CONFIG[a.status].color)}>
 {STATUS_CONFIG[a.status].label}
 </span>
 <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-muted-foreground transition-colors" />
 </div>
 </button>
 );
 })}
 </div>
 </div>
 );
 })}
 </div>
 );
}

// ============================================================
// DETAIL CONTENT
// ============================================================
export function DetailContent({ apt, agents, onEdit, onDelete, onStatusChange }: {
 apt: Appointment; agents: any[]; onEdit: () => void; onDelete: () => void;
 onStatusChange: (s: AppointmentStatus) => void;
}) {
 const { deals, properties, leads } = useCRM();
 const cfg = TYPE_CONFIG[apt.type] || DEFAULT_TYPE_CONFIG;
 const Icon = cfg.icon;
 const agent = agents.find(a => a.id === apt.agentId);

 return (
 <>
 <div className="flex-1 overflow-y-auto p-6 space-y-6">
 {/* Title & badges */}
 <div>
 <h3 className="text-xl font-bold text-foreground mb-3">{apt.title}</h3>
 <div className="flex flex-wrap gap-2">
 <span className={clsx("px-2.5 py-1 rounded-lg text-[11px] font-bold border", cfg.bg, cfg.color, cfg.border)}>
 <Icon className="w-3 h-3 inline mr-1" />{cfg.label}
 </span>
 <span className={clsx("px-2.5 py-1 rounded-lg text-[11px] font-bold border border-current/20", STATUS_CONFIG[apt.status].bg, STATUS_CONFIG[apt.status].color)}>
 {STATUS_CONFIG[apt.status].label}
 </span>
 <span className={clsx("px-2.5 py-1 rounded-lg text-[11px] font-bold border border-current/20", PRIORITY_CONFIG[apt.priority].bg, PRIORITY_CONFIG[apt.priority].color)}>
 <span className={clsx("w-2 h-2 rounded-full inline-block mr-1", PRIORITY_CONFIG[apt.priority].dot)} />
 {apt.priority}
 </span>
 </div>
 </div>

 {/* Info grid */}
 <div className="bg-muted rounded-xl p-4 space-y-3 border border-border">
 <div className="grid grid-cols-2 gap-4">
 <div>
 <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Data</p>
 <p className="text-sm font-bold text-foreground capitalize">{format(parseISO(apt.date), "EEEE, d 'de' MMMM", { locale: ptBR })}</p>
 </div>
 <div>
 <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Horario</p>
 <p className="text-sm font-bold text-foreground">
 {apt.isAllDay ? "Dia inteiro" : `${apt.time} - ${apt.endTime || (parseInt(apt.time.split(':')[0]) + 1).toString().padStart(2, '0') + ':' + apt.time.split(':')[1]}`}
 </p>
 </div>
 <div>
 <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Cliente / Participante</p>
 <p className="text-sm font-bold text-foreground">{apt.client}</p>
 </div>
 {agent && (
 <div>
 <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Responsavel</p>
 <p className="text-sm font-bold text-foreground">{agent.name}</p>
 </div>
 )}
 </div>
 {apt.location && (
 <div>
 <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Local</p>
 <p className="text-sm text-foreground flex items-center gap-1.5"><MapPin className="w-4 h-4 text-muted-foreground" />{apt.location}</p>
 </div>
 )}
 {apt.reminder !== undefined && apt.reminder > 0 && (
 <div>
 <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Lembrete</p>
 <p className="text-sm text-foreground flex items-center gap-1.5"><Bell className="w-4 h-4 text-muted-foreground" />{apt.reminder >= 60 ? `${apt.reminder / 60}h antes` : `${apt.reminder}min antes`}</p>
 </div>
 )}
 </div>

 {/* Description */}
 {apt.description && (
 <div>
 <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">Descricao</p>
 <p className="text-sm text-foreground bg-card p-4 rounded-xl border border-border whitespace-pre-wrap">{apt.description}</p>
 </div>
 )}

 {/* Notes */}
 {apt.notes && (
 <div>
 <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">Notas Internas</p>
 <p className="text-sm text-muted-foreground bg-amber-50 p-4 rounded-xl border border-amber-100 whitespace-pre-wrap">{apt.notes}</p>
 </div>
 )}

 {/* Links */}
 {(apt.contractId || apt.propertyId || apt.leadId) && (
 <div>
 <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">Vinculos</p>
 <div className="flex flex-wrap gap-2">
 {apt.contractId && (
 <span className="px-3 py-1.5 bg-card border border-border rounded-lg text-xs font-medium text-foreground">
 Contrato: {deals?.find(d => d.id === apt.contractId)?.client || apt.contractId.substring(0,8)}
 </span>
 )}
 {apt.propertyId && (
 <span className="px-3 py-1.5 bg-card border border-border rounded-lg text-xs font-medium text-foreground">
 Imóvel: {properties?.find(p => p.id === apt.propertyId)?.title || apt.propertyId.substring(0,8)}
 </span>
 )}
 {apt.leadId && (
 <span className="px-3 py-1.5 bg-card border border-border rounded-lg text-xs font-medium text-foreground">
 Lead: {leads?.find(l => l.id === apt.leadId)?.name || apt.leadId.substring(0,8)}
 </span>
 )}
 </div>
 </div>
 )}

 {/* Quick Status Actions */}
 <div>
 <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">Acoes Rapidas</p>
 <div className="flex flex-wrap gap-2">
 {apt.status !== "Confirmado" && apt.status !== "Concluido" && apt.status !== "Cancelado" && (
 <button onClick={() => onStatusChange("Confirmado")} className="flex items-center gap-1.5 px-3 py-2 bg-emerald-50 text-emerald-700 text-xs font-bold rounded-lg border border-emerald-200 hover:bg-emerald-100 transition-colors">
 <CheckCircle2 className="w-3.5 h-3.5" /> Confirmar
 </button>
 )}
 {apt.status !== "Concluido" && apt.status !== "Cancelado" && (
 <button onClick={() => onStatusChange("Concluido")} className="flex items-center gap-1.5 px-3 py-2 bg-blue-50 text-blue-700 text-xs font-bold rounded-lg border border-blue-200 hover:bg-blue-100 transition-colors">
 <CheckCircle2 className="w-3.5 h-3.5" /> Concluir
 </button>
 )}
 {apt.status !== "Cancelado" && apt.status !== "Concluido" && (
 <button onClick={() => onStatusChange("Cancelado")} className="flex items-center gap-1.5 px-3 py-2 bg-red-50 text-red-700 text-xs font-bold rounded-lg border border-red-200 hover:bg-red-100 transition-colors">
 <XCircle className="w-3.5 h-3.5" /> Cancelar
 </button>
 )}
 {apt.status !== "Reagendado" && apt.status !== "Concluido" && (
 <button onClick={() => onStatusChange("Reagendado")} className="flex items-center gap-1.5 px-3 py-2 bg-orange-50 text-orange-700 text-xs font-bold rounded-lg border border-orange-200 hover:bg-orange-100 transition-colors">
 <RotateCcw className="w-3.5 h-3.5" /> Reagendar
 </button>
 )}
 </div>
 </div>

 {/* Meta */}
 <div className="text-[10px] text-muted-foreground pt-2 border-t border-border">
 Criado em {apt.createdAt ? format(new Date(apt.createdAt), "dd/MM/yyyy 'as' HH:mm", { locale: ptBR }) : "-"}
 </div>
 </div>

 {/* Footer */}
 <div className="px-6 py-4 border-t border-border flex items-center justify-end gap-2 flex-shrink-0">
 <button onClick={onDelete} className="flex items-center gap-1.5 px-4 py-2.5 bg-card border border-red-200 text-red-600 text-sm font-bold rounded-xl hover:bg-red-50 transition-colors">
 <Trash2 className="w-4 h-4" />
 </button>
 <button onClick={onEdit} className="flex items-center gap-2 px-5 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm">
 <Edit3 className="w-4 h-4" /> Editar
 </button>
 </div>
 </>
 );
}

// ============================================================
// EVENT FORM
// ============================================================
export function EventForm({ form, updateField, agents, properties, leads }: { form: typeof EMPTY_FORM; updateField: (f: string, v: any) => void; agents: any[]; properties: any[]; leads: any[] }) {
 const [searchLeadTerm, setSearchLeadTerm] = useState('');
 const [suggestedLeads, setSuggestedLeads] = useState<ApiLead[]>([]);
 const [searchingLeads, setSearchingLeads] = useState(false);
 const [manualEntryMode, setManualEntryMode] = useState(false);
 const [selectedLead, setSelectedLead] = useState<ApiLead | any | null>(null);
 const [leadComboOpen, setLeadComboOpen] = useState(false);

 const [searchPropertyTerm, setSearchPropertyTerm] = useState('');
 const [suggestedProperties, setSuggestedProperties] = useState<PropertyDTO[]>([]);
 const [searchingProperties, setSearchingProperties] = useState(false);
 const [propertyComboOpen, setPropertyComboOpen] = useState(false);
 const [selectedProperty, setSelectedProperty] = useState<PropertyDTO | null>(null);

 const [searchDealTerm, setSearchDealTerm] = useState('');
 const [suggestedDeals, setSuggestedDeals] = useState<DealDTO[]>([]);
 const [searchingDeals, setSearchingDeals] = useState(false);
 const [dealComboOpen, setDealComboOpen] = useState(false);
 const [selectedDeal, setSelectedDeal] = useState<DealDTO | null>(null);

 // Load initial references based on IDs
 useEffect(() => {
 if (form.propertyId && !selectedProperty) {
 propertyService.getById(form.propertyId).then(p => {
 if (p.data) setSelectedProperty(p.data as any);
 }).catch(err => console.error("Error loading property:", err));
 }
 if (form.contractId && !selectedDeal) { // Assuming contractId refers to Deal in Esteira
 dealService.getById(form.contractId).then(d => {
 if (d.data) setSelectedDeal(d.data as any);
 }).catch(err => console.error("Error loading deal:", err));
 }
 }, []);

 // Initialize selected lead if form.client is present and matches a lead name, or just set manual mode if we don't have a lead selected but have text.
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
 leadService.getAll({ limit: 10 })
 .then(data => setSuggestedLeads(data.data || []))
 .catch(err => console.error("Error loading leads:", err))
 .finally(() => setSearchingLeads(false));
 }
 return;
 }

 const timer = setTimeout(() => {
 setSearchingLeads(true);
 leadService.getAll({ search: searchLeadTerm, limit: 10 })
 .then(data => setSuggestedLeads(data.data || []))
 .catch(err => console.error("Error searching leads:", err))
 .finally(() => setSearchingLeads(false));
 }, 300);

 return () => clearTimeout(timer);
 }, [searchLeadTerm, leadComboOpen]);

 // Property search effect
 useEffect(() => {
 if (!propertyComboOpen) return;

 if (!searchPropertyTerm || searchPropertyTerm.length < 2) {
 if (suggestedProperties.length === 0) {
 setSearchingProperties(true);
 propertyService.getAll()
 .then(data => setSuggestedProperties(data.data.data || []))
 .catch(err => console.error("Error loading properties:", err))
 .finally(() => setSearchingProperties(false));
 }
 return;
 }

 const timer = setTimeout(() => {
 setSearchingProperties(true);
 propertyService.getAll() // Note: No search filter in property service yet
 .then(data => {
 const props = data.data.data || [];
 const term = searchPropertyTerm.toLowerCase();
 const filtered = props.filter(p => p.title.toLowerCase().includes(term) || p.display_id?.toLowerCase().includes(term));
 setSuggestedProperties(filtered);
 })
 .catch(err => console.error("Error searching properties:", err))
 .finally(() => setSearchingProperties(false));
 }, 300);

 return () => clearTimeout(timer);
 }, [searchPropertyTerm, propertyComboOpen]);

 // Deal search effect
 useEffect(() => {
 if (!dealComboOpen) return;

 if (!searchDealTerm || searchDealTerm.length < 2) {
 if (suggestedDeals.length === 0) {
 setSearchingDeals(true);
 dealService.getAll()
 .then(data => setSuggestedDeals(data.data.data || []))
 .catch(err => console.error("Error loading deals:", err))
 .finally(() => setSearchingDeals(false));
 }
 return;
 }

 const timer = setTimeout(() => {
 setSearchingDeals(true);
 dealService.getAll()
 .then(data => {
 const deals = data.data.data || [];
 const term = searchDealTerm.toLowerCase();
 const filtered = deals.filter(d => d.display_id?.toLowerCase().includes(term) || d.type.toLowerCase().includes(term));
 setSuggestedDeals(filtered);
 })
 .catch(err => console.error("Error searching deals:", err))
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

 const handleSelectProperty = (property: PropertyDTO) => {
 setSelectedProperty(property);
 updateField("propertyId", property.id);
 updateField("propertyTitle", property.title || property.display_id);
 setPropertyComboOpen(false);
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
 case 'owner': return 'bg-blue-100 text-blue-700';
 case 'buyer': return 'bg-purple-100 text-purple-700';
 case 'tenant': return 'bg-amber-100 text-amber-700';
 case 'guarantor': return 'bg-rose-100 text-rose-700';
 default: return 'bg-muted text-muted-foreground';
 }
 };

 const translateLeadRole = (role?: string): string => {
 switch (role) {
 case 'owner': return 'Proprietário';
 case 'buyer': return 'Comprador';
 case 'tenant': return 'Inquilino';
 case 'guarantor': return 'Fiador';
 default: return 'Lead';
 }
 };

 return (
 <div className="flex-1 overflow-y-auto p-6 space-y-6">
 {/* Type selector */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-2">Tipo de Evento *</label>
 <div className="grid grid-cols-3 gap-2">
 {ALL_TYPES.map(t => {
 const cfg = TYPE_CONFIG[t];
 const Icon = cfg.icon;
 return (
 <button
 key={t}
 type="button"
 onClick={() => updateField("type", t)}
 className={clsx(
 "flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-medium transition-all",
 form.type === t
 ? `${cfg.bg} ${cfg.border} ${cfg.color} ring-2 ring-current/20`
 : "bg-card border-border text-muted-foreground hover:border-border"
 )}
 >
 <Icon className="w-4 h-4" /> {cfg.label}
 </button>
 );
 })}
 </div>
 </div>

 {/* Title */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Titulo *</label>
 <input
 type="text" value={form.title}
 onChange={e => updateField("title", e.target.value)}
 placeholder="Ex: Visita ao imovel, Reuniao de proposta..."
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 />
 </div>

 {/* Client */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Cliente / Participante *</label>
 {!manualEntryMode && !selectedLead ? (
 <div className="flex gap-2">
 <Popover open={leadComboOpen} onOpenChange={(open) => {
 setLeadComboOpen(open);
 if (open) {
 setSearchLeadTerm('');
 setSuggestedLeads([]);
 }
 }}>
 <PopoverTrigger asChild>
 <button
 role="combobox"
 aria-expanded={leadComboOpen}
 className="flex-1 flex items-center justify-between px-4 py-2.5 bg-card border border-border rounded-xl text-sm hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 min-h-[42px] transition-all"
 >
 <span className="text-muted-foreground">Buscar lead ou cliente...</span>
 <ChevronsUpDown className="w-4 h-4 text-muted-foreground shrink-0 ml-2" />
 </button>
 </PopoverTrigger>
 <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
 <Command shouldFilter={false}>
 <CommandInput
 placeholder="Buscar por nome ou email..."
 onValueChange={setSearchLeadTerm}
 />
 <CommandList>
 {searchingLeads && (
 <div className="flex items-center justify-center py-4">
 <Loader2 className="w-4 h-4 text-primary-500 animate-spin" />
 </div>
 )}
 {!searchingLeads && suggestedLeads.length === 0 && searchLeadTerm.length > 1 && (
 <CommandEmpty>Nenhum contato encontrado.</CommandEmpty>
 )}
 {!searchingLeads && suggestedLeads.length === 0 && searchLeadTerm.length <= 1 && (
 <CommandEmpty>Digite para buscar...</CommandEmpty>
 )}
 {suggestedLeads.length > 0 && (
 <CommandGroup heading="Leads / Clientes">
 {suggestedLeads.map((lead: any) => (
 <CommandItem
 key={lead.id}
 value={lead.id}
 onSelect={() => handleSelectLead(lead as any)}
 className="flex items-center justify-between cursor-pointer"
 >
 <div className="flex items-center gap-2 truncate">
 <Check className={clsx("w-4 h-4 shrink-0", selectedLead && (selectedLead as any).id === lead.id ? "opacity-100 text-primary-600" : "opacity-0")} />
 <div className="truncate">
 <p className="font-medium text-foreground truncate text-sm">{lead.name}</p>
 <p className="text-xs text-muted-foreground truncate">{lead.email}{lead.phone ? ` · ${lead.phone}` : ''}</p>
 </div>
 </div>
 <div className="flex items-center gap-1.5 shrink-0 ml-2">
 <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${leadRoleToBadgeColor(lead.role)}`}>
 {translateLeadRole(lead.role)}
 </span>
 {lead.is_client && (
 <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded font-bold">
 Cliente
 </span>
 )}
 </div>
 </CommandItem>
 ))}
 </CommandGroup>
 )}
 <CommandSeparator />
 <CommandGroup>
 <CommandItem
 onSelect={handleEnterManualMode}
 className="cursor-pointer text-primary-600"
 >
 <UserPlus className="w-4 h-4 mr-2" />
 <span className="font-medium">Participante não cadastrado</span>
 </CommandItem>
 </CommandGroup>
 </CommandList>
 </Command>
 </PopoverContent>
 </Popover>
 </div>
 ) : (
 <div className="space-y-3">
 {!selectedLead && manualEntryMode && (
 <div className="flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700">
 <UserPlus className="w-4 h-4 shrink-0" />
 <span>Preenchimento manual — participante não cadastrado no sistema.</span>
 <button
 onClick={() => setManualEntryMode(false)}
 className="ml-auto text-amber-600 hover:text-amber-800 font-bold underline whitespace-nowrap"
 >
 Buscar existente
 </button>
 </div>
 )}

 {selectedLead && !manualEntryMode && (
 <div className="flex items-center justify-between px-3 py-2.5 bg-primary-50 border border-primary-200 rounded-lg text-sm text-foreground">
 <div className="flex items-center gap-3 truncate">
 <div className="w-8 h-8 bg-primary-100 rounded-full flex items-center justify-center shrink-0">
 <User className="w-4 h-4 text-primary-600" />
 </div>
 <div className="truncate">
 <p className="font-medium text-foreground truncate">{selectedLead.name}</p>
 <p className="text-xs text-muted-foreground truncate">{selectedLead.email}{selectedLead.phone ? ` · ${selectedLead.phone}` : ''}</p>
 </div>
 <div className="flex items-center gap-1.5 shrink-0 ml-2">
 <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${leadRoleToBadgeColor(selectedLead.role)}`}>
 {translateLeadRole(selectedLead.role)}
 </span>
 </div>
 </div>
 <button
 onClick={handleClearSelection}
 className="px-2 py-2 text-muted-foreground hover:text-muted-foreground hover:bg-muted rounded-lg transition-colors shrink-0 ml-2"
 title="Limpar seleção"
 >
 <X className="w-4 h-4" />
 </button>
 </div>
 )}

 {manualEntryMode && (
 <input
 type="text" value={form.client}
 onChange={e => updateField("client", e.target.value)}
 placeholder="Nome do cliente ou participante"
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 />
 )}
 </div>
 )}
 </div>

 {/* Date & Time */}
 <div className="grid grid-cols-3 gap-3">
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Data *</label>
 <input
 type="date" value={form.date}
 onChange={e => updateField("date", e.target.value)}
 className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 />
 </div>
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Inicio</label>
 <input
 type="time" value={form.time}
 onChange={e => updateField("time", e.target.value)}
 disabled={form.isAllDay}
 className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all disabled:opacity-50"
 />
 </div>
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Fim</label>
 <input
 type="time" value={form.endTime}
 onChange={e => updateField("endTime", e.target.value)}
 disabled={form.isAllDay}
 className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all disabled:opacity-50"
 />
 </div>
 </div>

 {/* All day toggle */}
 <label className="flex items-center gap-3 cursor-pointer">
 <button
 type="button"
 onClick={() => updateField("isAllDay", !form.isAllDay)}
 className={clsx(
 "w-10 h-6 rounded-full relative transition-colors",
 form.isAllDay ? "bg-primary-600" : "bg-muted"
 )}
 >
 <div className={clsx(
 "absolute top-1 w-4 h-4 rounded-full bg-card shadow transition-transform",
 form.isAllDay ? "translate-x-5" : "translate-x-1"
 )} />
 </button>
 <span className="text-sm text-foreground">Dia inteiro</span>
 </label>

 {/* Location */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Local</label>
 <div className="relative">
 <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text" value={form.location}
 onChange={e => updateField("location", e.target.value)}
 placeholder="Endereco ou link da reuniao"
 className="w-full pl-10 pr-4 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 />
 </div>
 </div>

 {/* Priority & Status */}
 <div className="grid grid-cols-2 gap-3">
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Prioridade</label>
 <div className="flex gap-2">
 {(["Baixa", "Media", "Alta"] as AppointmentPriority[]).map(p => (
 <button
 key={p}
 type="button"
 onClick={() => updateField("priority", p)}
 className={clsx(
 "flex-1 py-2 rounded-xl border text-xs font-bold transition-all",
 form.priority === p
 ? `${PRIORITY_CONFIG[p].bg} ${PRIORITY_CONFIG[p].color} border-current/30 ring-2 ring-current/10`
 : "bg-card border-border text-muted-foreground hover:border-border"
 )}
 >
 {p}
 </button>
 ))}
 </div>
 </div>
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Status</label>
 <div className="relative">
 <select
 value={form.status}
 onChange={e => updateField("status", e.target.value)}
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm outline-none appearance-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 >
 <option value="Agendado">Agendado</option>
 <option value="Pendente">Pendente</option>
 <option value="Confirmado">Confirmado</option>
 <option value="Concluido">Concluido</option>
 <option value="Cancelado">Cancelado</option>
 <option value="Reagendado">Reagendado</option>
 </select>
 <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>
 </div>

 {/* Agent */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Responsavel</label>
 <div className="relative">
 <select
 value={form.agentId}
 onChange={e => updateField("agentId", e.target.value)}
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm outline-none appearance-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 >
 <option value="">Nenhum</option>
 {agents.map(a => <option key={a.id} value={a.id}>{a.name} - {a.role}</option>)}
 </select>
 <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>

 {/* Reminder */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Lembrete</label>
 <div className="relative">
 <Bell className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <select
 value={form.reminder}
 onChange={e => updateField("reminder", Number(e.target.value))}
 className="w-full pl-10 pr-4 py-2.5 bg-card border border-border rounded-xl text-sm outline-none appearance-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 >
 <option value={0}>Sem lembrete</option>
 <option value={10}>10 minutos antes</option>
 <option value={15}>15 minutos antes</option>
 <option value={30}>30 minutos antes</option>
 <option value={60}>1 hora antes</option>
 <option value={120}>2 horas antes</option>
 <option value={1440}>1 dia antes</option>
 </select>
 <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>

 {/* Description */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Descricao</label>
 <textarea
 value={form.description}
 onChange={e => updateField("description", e.target.value)}
 rows={3}
 placeholder="Detalhes do evento..."
 className="w-full px-4 py-3 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 resize-none transition-all"
 />
 </div>

 {/* Notes */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">
 Notas Internas <span className="text-muted-foreground font-normal">(opcional)</span>
 </label>
 <textarea
 value={form.notes}
 onChange={e => updateField("notes", e.target.value)}
 rows={2}
 placeholder="Observacoes internas que nao serao compartilhadas..."
 className="w-full px-4 py-3 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 resize-none transition-all"
 />
 </div>

 {/* Links */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-2">Vinculos <span className="text-muted-foreground font-normal">(opcional)</span></label>
 <div className="grid grid-cols-2 gap-3">
 <div>
 <label className="block text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Negócio / Esteira</label>
 {!selectedDeal ? (
 <Popover open={dealComboOpen} onOpenChange={(open) => {
 setDealComboOpen(open);
 if (open) { setSearchDealTerm(''); setSuggestedDeals([]); }
 }}>
 <PopoverTrigger asChild>
 <button
 role="combobox"
 aria-expanded={dealComboOpen}
 className="w-full flex items-center justify-between px-3 py-2 bg-card border border-border rounded-lg text-xs hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 >
 <span className="text-muted-foreground truncate">Vincular negócio...</span>
 <ChevronsUpDown className="w-3.5 h-3.5 text-muted-foreground shrink-0 ml-1" />
 </button>
 </PopoverTrigger>
 <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
 <Command shouldFilter={false}>
 <CommandInput placeholder="Buscar negócio..." onValueChange={setSearchDealTerm} className="text-xs" />
 <CommandList>
 {searchingDeals && (
 <div className="flex items-center justify-center py-4"><Loader2 className="w-4 h-4 text-primary-500 animate-spin" /></div>
 )}
 {!searchingDeals && suggestedDeals.length === 0 && searchDealTerm.length > 1 && (
 <CommandEmpty className="text-xs">Nenhum negócio encontrado.</CommandEmpty>
 )}
 {!searchingDeals && suggestedDeals.length === 0 && searchDealTerm.length <= 1 && (
 <CommandEmpty className="text-xs">Digite para buscar...</CommandEmpty>
 )}
 {suggestedDeals.length > 0 && (
 <CommandGroup heading="Negócios na Esteira">
 {suggestedDeals.map(deal => (
 <CommandItem
 key={deal.id}
 value={deal.id}
 onSelect={() => handleSelectDeal(deal)}
 className="flex items-center gap-2 cursor-pointer py-1.5"
 >
 <div className="flex-1 truncate">
 <p className="font-medium text-foreground truncate text-xs">{deal.display_id || 'DL-XXXX'} - {deal.type}</p>
 <p className="text-[10px] text-muted-foreground truncate">{deal.customer_id}</p>
 </div>
 </CommandItem>
 ))}
 </CommandGroup>
 )}
 </CommandList>
 </Command>
 </PopoverContent>
 </Popover>
 ) : (
 <div className="flex items-center justify-between px-3 py-2 bg-primary-50 border border-primary-200 rounded-lg text-xs text-foreground">
 <div className="truncate">
 <span className="font-bold text-primary-700 mr-1">{selectedDeal.display_id || 'DL-XXXX'}</span>
 <span className="truncate">{selectedDeal.type}</span>
 </div>
 <button onClick={handleClearDeal} className="text-muted-foreground hover:text-muted-foreground shrink-0 ml-2" title="Limpar"><X className="w-3.5 h-3.5" /></button>
 </div>
 )}
 </div>
 <div>
 <label className="block text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Imovel</label>
 {!selectedProperty ? (
 <Popover open={propertyComboOpen} onOpenChange={(open) => {
 setPropertyComboOpen(open);
 if (open) { setSearchPropertyTerm(''); setSuggestedProperties([]); }
 }}>
 <PopoverTrigger asChild>
 <button
 role="combobox"
 aria-expanded={propertyComboOpen}
 className="w-full flex items-center justify-between px-3 py-2 bg-card border border-border rounded-lg text-xs hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 >
 <span className="text-muted-foreground truncate">Vincular imóvel...</span>
 <ChevronsUpDown className="w-3.5 h-3.5 text-muted-foreground shrink-0 ml-1" />
 </button>
 </PopoverTrigger>
 <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
 <Command shouldFilter={false}>
 <CommandInput placeholder="Buscar imóvel..." onValueChange={setSearchPropertyTerm} className="text-xs" />
 <CommandList>
 {searchingProperties && (
 <div className="flex items-center justify-center py-4"><Loader2 className="w-4 h-4 text-primary-500 animate-spin" /></div>
 )}
 {!searchingProperties && suggestedProperties.length === 0 && searchPropertyTerm.length > 1 && (
 <CommandEmpty className="text-xs">Nenhum imóvel encontrado.</CommandEmpty>
 )}
 {!searchingProperties && suggestedProperties.length === 0 && searchPropertyTerm.length <= 1 && (
 <CommandEmpty className="text-xs">Digite para buscar...</CommandEmpty>
 )}
 {suggestedProperties.length > 0 && (
 <CommandGroup heading="Imóveis">
 {suggestedProperties.map(property => (
 <CommandItem
 key={property.id}
 value={property.id}
 onSelect={() => handleSelectProperty(property)}
 className="flex items-center gap-2 cursor-pointer py-1.5"
 >
 <div className="flex-1 truncate">
 <p className="font-medium text-foreground truncate text-xs">{property.display_id || 'PR-XXXX'} - {property.title}</p>
 <p className="text-[10px] text-muted-foreground truncate">{property.address?.street}, {property.address?.neighborhood}</p>
 </div>
 </CommandItem>
 ))}
 </CommandGroup>
 )}
 </CommandList>
 </Command>
 </PopoverContent>
 </Popover>
 ) : (
 <div className="flex items-center justify-between px-3 py-2 bg-primary-50 border border-primary-200 rounded-lg text-xs text-foreground">
 <div className="truncate">
 <span className="font-bold text-primary-700 mr-1">{selectedProperty.display_id || 'PR-XXXX'}</span>
 <span className="truncate">{selectedProperty.title}</span>
 </div>
 <button onClick={handleClearProperty} className="text-muted-foreground hover:text-muted-foreground shrink-0 ml-2" title="Limpar"><X className="w-3.5 h-3.5" /></button>
 </div>
 )}
 </div>
 </div>
 </div>
 </div>
 );
}
