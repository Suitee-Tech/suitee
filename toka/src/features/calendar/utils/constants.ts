import { Home, Video, Phone, FileText, ClipboardCheck, Bell, Calendar as CalendarIcon } from "lucide-react";
import { AppointmentType, AppointmentStatus, AppointmentPriority } from "../../../app/data";

// ====== CONFIG ======
export type ViewMode = "mes" | "semana" | "dia" | "lista";

export const TYPE_CONFIG: Record<AppointmentType, { color: string; bg: string; border: string; icon: any; label: string }> = {
 Visita: { color: "text-purple-700", bg: "bg-purple-100", border: "border-purple-200", icon: Home, label: "Visita" },
 Reuniao: { color: "text-primary-700", bg: "bg-primary-100", border: "border-primary-200", icon: Video, label: "Reuniao" },
 Reunião: { color: "text-primary-700", bg: "bg-primary-100", border: "border-primary-200", icon: Video, label: "Reunião" },
 Ligacao: { color: "text-amber-700", bg: "bg-amber-100", border: "border-amber-200", icon: Phone, label: "Ligacao" },
 Assinatura: { color: "text-emerald-700", bg: "bg-emerald-100", border: "border-emerald-200", icon: FileText, label: "Assinatura" },
 Vistoria: { color: "text-cyan-700", bg: "bg-cyan-100", border: "border-cyan-200", icon: ClipboardCheck, label: "Vistoria" },
 Lembrete: { color: "text-rose-700", bg: "bg-rose-100", border: "border-rose-200", icon: Bell, label: "Lembrete" },
 Outro: { color: "text-foreground", bg: "bg-muted", border: "border-border", icon: CalendarIcon, label: "Outro" },
};

export const DEFAULT_TYPE_CONFIG = { color: "text-foreground", bg: "bg-muted", border: "border-border", icon: CalendarIcon, label: "Outro" };

export const STATUS_CONFIG: Record<AppointmentStatus, { color: string; bg: string; label: string }> = {
 Pendente: { color: "text-muted-foreground", bg: "bg-muted", label: "Pendente" },
 Confirmado: { color: "text-emerald-700", bg: "bg-emerald-50", label: "Confirmado" },
 Concluido: { color: "text-blue-700", bg: "bg-blue-50", label: "Concluido" },
 Cancelado: { color: "text-red-700", bg: "bg-red-50", label: "Cancelado" },
 Reagendado: { color: "text-orange-700", bg: "bg-orange-50", label: "Reagendado" },
 Agendado: { color: "text-muted-foreground", bg: "bg-muted", label: "Agendado" },
};

export const PRIORITY_CONFIG: Record<AppointmentPriority, { color: string; bg: string; dot: string }> = {
 Alta: { color: "text-red-700", bg: "bg-red-50", dot: "bg-red-500" },
 Media: { color: "text-amber-700", bg: "bg-amber-50", dot: "bg-amber-500" },
 Baixa: { color: "text-muted-foreground", bg: "bg-muted", dot: "bg-slate-400" },
};

export const ALL_TYPES: AppointmentType[] = ["Visita", "Reuniao", "Reunião", "Ligacao", "Assinatura", "Vistoria", "Lembrete", "Outro"];
export const HOURS = Array.from({ length: 14 }, (_, i) => i + 7); // 07:00 - 20:00

export const EMPTY_FORM = {
 title: "", client: "", type: "Visita" as AppointmentType, date: "",
 time: "09:00", endTime: "10:00", location: "", status: "Pendente" as AppointmentStatus,
 priority: "Media" as AppointmentPriority, description: "", notes: "",
 agentId: "", propertyId: "", contractId: "", leadId: "", isAllDay: false, reminder: 30,
};

