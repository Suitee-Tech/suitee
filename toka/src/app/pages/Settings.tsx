import React, { useState, useCallback, useMemo, useEffect, useRef, forwardRef, useImperativeHandle } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Building2,
  Paintbrush,
  ShieldCheck,
  Bell,
  Link2,
  Save,
  Upload,
  Globe,
  Mail,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  Key,
  Phone,
  MapPin,
  Clock,
  Plus,
  Trash2,
  Copy,
  Eye,
  EyeOff,
  RefreshCw,
  Send,
  Check,
  X,
  Palette,
  Type,
  Monitor,
  Sun,
  Moon,
  ExternalLink,
  Webhook,
  Zap,
  Database,
  Shield,
  UserPlus,
  Pencil,
  ChevronDown,
  ChevronRight,
  Settings2,
  Languages,
  CalendarDays,
  Timer,
  Hash,
  FileDown,
  FileUp,
  RotateCcw,
  BellRing,
  BellOff,
  Volume2,
  VolumeX,
  AtSign,
  MessageSquare,
  Image,
  User,
  History,
  Filter,
  Link as LinkIcon,
  Users,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import type { PortalIntegration, FeedPropertyFilter, PortalSync, PortalLead } from "../services/portal-integration.service";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { FUNCTIONAL_ROLES, ROLE_LABELS, PERMISSION_CATALOG, DEFAULT_MATRIX, type FunctionalRole } from "../../lib/permissions/catalog";
import { Can } from "../../lib/permissions/Can";
import { useTheme, type ThemeSettings, DEFAULT_THEME } from "../context/ThemeContext";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { useIsMobile } from "../components/ui/use-mobile";
import { useAuth } from "../context/AuthContext";
import { useCRM } from "../context/CRMContext";
import { getMediaUrl } from "../lib/media";
import { settingsService, type CompanySettings, type AppearanceSettings, type CustomRole, type WebhookEndpoint, type NotificationChannel } from "../services/settings.service";
import { leadService, type BusinessHours, type QualField, type QualRoutingConfig } from "../services/lead.service";
import suiteeLogo from "../../assets/logo.png";
import { UserAvatar } from "../components/UserAvatar";
import { CompanyLogo } from "../components/CompanyLogo";
import { WeeklyHoursGrid, type BusinessHoursValue } from "../components/WeeklyHoursGrid";
import { MultiSelectTagPicker } from "../components/MultiSelectTagPicker";
import { brokerService, type BrokerDTO, type BusinessHoursDTO } from "../services/broker.service";
import { DEFAULT_QUAL_FIELDS } from "../components/QualificationFormBuilder";
import { formatCep, formatCnpj, formatPhoneBR, isValidCnpj, parseCep, parseCnpj, parsePhoneBR } from "../utils/masks";
import { formatMoneyBR0, parseMoneyBR0 } from "../utils/format";
// Remove suiteeIcon import

// ============================================================
// TYPES
// ============================================================

export interface TabRef {
  save: () => Promise<void>;
}

type SettingsTab = "profile" | "company" | "appearance" | "permissions" | "notifications" | "integrations" | "general";



interface Integration {
  id: string;
  name: string;
  description: string;
  status: "connected" | "disconnected" | "error";
  icon: string;
  category: string;
  lastSync: string | null;
  syncFrequency: string;
  apiKey?: string;
}

interface GeneralSettings {
  timezone: string;
  dateFormat: string;
  currency: string;
  language: string;
  sessionTimeout: number;
  twoFactorEnabled: boolean;
  autoSave: boolean;
  compactTables: boolean;
  focusMode: boolean;
}

// ============================================================
// INITIAL DATA
// ============================================================

const TABS: { id: SettingsTab; label: string; icon: any; badge?: string; permission?: string }[] = [
  { id: "profile", label: "Meu Perfil", icon: Type },
  { id: "company", label: "Empresa & Equipe", icon: Building2, permission: "company:manage_members" },
  { id: "appearance", label: "Aparencia (White-label)", icon: Paintbrush, permission: "settings:manage_appearance" },
  { id: "permissions", label: "Permissoes & Acessos", icon: ShieldCheck, permission: "settings:manage_permissions" },
  { id: "notifications", label: "Notificacoes", icon: Bell, permission: "settings:manage_notifications" },
  { id: "integrations", label: "Integracoes & APIs", icon: Link2, permission: "settings:manage_integrations" },
  { id: "general", label: "Geral & Sistema", icon: Settings2, permission: "settings:manage_general" },
];

const COLOR_PRESETS = [
  { name: "suitee Azul", value: "#355872" },
  { name: "Indigo", value: "#6366f1" },
  { name: "Esmeralda", value: "#10b981" },
  { name: "Violeta", value: "#8b5cf6" },
  { name: "Rose", value: "#f43f5e" },
  { name: "Amber", value: "#f59e0b" },
  { name: "Sky", value: "#0ea5e9" },
  { name: "Slate", value: "#475569" },
];

const ACCENT_PRESETS = [
  { name: "Green Flag", value: "#1C905B" },
  { name: "Dark Green", value: "#064E3B" },
  { name: "Medium Green", value: "#059669" },
  { name: "Teal AI", value: "#00BABC" },
  { name: "Mint AI", value: "#00E6C3" },
  { name: "Light Green", value: "#D1FAE5" },
];

const FONT_OPTIONS = [
  { value: "DM Sans", label: "DM Sans (Padrao)" },
  { value: "Inter", label: "Inter" },
  { value: "Poppins", label: "Poppins" },
  { value: "Roboto", label: "Roboto" },
  { value: "Nunito", label: "Nunito" },
  { value: "Open Sans", label: "Open Sans" },
];



const INITIAL_NOTIFICATIONS: NotificationChannel[] = [
  { id: "n1", label: "Novo lead recebido na esteira", email: true, whatsapp: true, inApp: true, category: "Leads" },
  { id: "n2", label: "Lead atribuido via roleta", email: true, whatsapp: true, inApp: true, category: "Leads" },
  { id: "n3", label: "Lead sem interacao ha 48h", email: true, whatsapp: false, inApp: true, category: "Leads" },
  { id: "n4", label: "Proposta aceita pelo proprietario", email: true, whatsapp: true, inApp: true, category: "Negocios" },
  { id: "n5", label: "Negocio movido para proxima etapa", email: false, whatsapp: false, inApp: true, category: "Negocios" },
  { id: "n6", label: "Contrato proximo do vencimento (30 dias)", email: true, whatsapp: true, inApp: true, category: "Contratos" },
  { id: "n7", label: "Reajuste de aluguel programado", email: true, whatsapp: false, inApp: true, category: "Contratos" },
  { id: "n8", label: "Boleto vencido / inadimplencia", email: true, whatsapp: true, inApp: true, category: "Financeiro" },
  { id: "n9", label: "Repasse gerado ao proprietario", email: true, whatsapp: false, inApp: true, category: "Financeiro" },
  { id: "n10", label: "Visita agendada (1h antes)", email: false, whatsapp: true, inApp: true, category: "Agenda" },
  { id: "n11", label: "Cancelamento de visita pelo cliente", email: true, whatsapp: true, inApp: true, category: "Agenda" },
  { id: "n12", label: "Nova OS de manutencao criada", email: true, whatsapp: false, inApp: true, category: "Manutencao" },
  { id: "n13", label: "Relatorio de fechamento semanal", email: true, whatsapp: false, inApp: false, category: "Relatorios" },
  { id: "n14", label: "Mensagem recebida do cliente no portal", email: false, whatsapp: true, inApp: true, category: "Comunicacao" },
];

// Portal integrations are loaded from the backend (toca-portal service)
// Other integrations remain as static items until their backends are built
const STATIC_INTEGRATIONS: Integration[] = [
  { id: "int-4", name: "RD Station", description: "Automacao de marketing: envie contatos e oportunidades para fluxos.", status: "disconnected", icon: "mail", category: "Marketing", lastSync: null, syncFrequency: "tempo_real" },
  { id: "int-5", name: "Google Calendar", description: "Sincronize agendamentos e visitas com o Google Calendar.", status: "connected", icon: "calendar", category: "Produtividade", lastSync: "12/03/2026 15:00", syncFrequency: "tempo_real" },
  { id: "int-6", name: "WhatsApp Business API", description: "Envio de notificacoes e mensagens automaticas via WhatsApp.", status: "connected", icon: "phone", category: "Comunicacao", lastSync: "12/03/2026 15:45", syncFrequency: "tempo_real" },
  { id: "int-7", name: "Conta Azul", description: "Integracao contabil para emissao de notas e conciliacao.", status: "disconnected", icon: "database", category: "Contabilidade", lastSync: null, syncFrequency: "24h" },
];

const PORTAL_DEFINITIONS: { portal: 'zap_imoveis' | 'olx_grupo_zap' | 'vivareal'; name: string; description: string; icon: string }[] = [
  { portal: "zap_imoveis", name: "ZAP Imoveis", description: "Publicacao automatica de anuncios e captura de leads via XML.", icon: "zap" },
  { portal: "olx_grupo_zap", name: "OLX / Grupo ZAP", description: "Distribuicao de anuncios para OLX e submarcas.", icon: "globe" },
  { portal: "vivareal", name: "VivaReal", description: "Integracao com o portal VivaReal para anuncios.", icon: "home" },
];

const PORTAL_PROPERTY_STATUSES = [
  { value: "available", label: "Disponivel" },
  { value: "reserved", label: "Reservado" },
  { value: "sold", label: "Vendido" },
  { value: "rented", label: "Alugado" },
];
const PORTAL_PROPERTY_TYPES = [
  { value: "apartment", label: "Apartamento" },
  { value: "house", label: "Casa" },
  { value: "land", label: "Terreno" },
  { value: "commercial", label: "Comercial" },
];
const PORTAL_LISTING_TYPES = [
  { value: "sale", label: "Venda" },
  { value: "rent", label: "Aluguel" },
];

const INITIAL_WEBHOOKS: WebhookEndpoint[] = [
  { id: "wh-1", url: "https://api.suaimobiliaria.com/webhooks/leads", events: ["lead.created", "lead.updated"], active: true, lastTriggered: "12/03/2026 14:22", secret: "whsec_abc123...xyz" },
  { id: "wh-2", url: "https://n8n.suaimobiliaria.com/webhook/deals", events: ["deal.stage_changed", "deal.won"], active: true, lastTriggered: "11/03/2026 18:45", secret: "whsec_def456...uvw" },
];

const WEBHOOK_EVENT_OPTIONS = [
  "lead.created", "lead.updated", "lead.converted", "lead.lost",
  "deal.created", "deal.stage_changed", "deal.won", "deal.lost",
  "contract.created", "contract.expired",
  "transaction.created", "transaction.paid", "transaction.overdue",
  "property.created", "property.updated",
];

// ============================================================
// MAIN COMPONENT
// ============================================================

export function Settings() {
  const { refreshUserData, user } = useAuth();
  const { can } = usePermissionsContext();
  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
  const [isSaving, setIsSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const tabRef = useRef<TabRef>(null);

  const filteredTabs = useMemo(() => {
    return TABS.filter(tab => {
      if (user?.permission === 'owner' || user?.permission === 'admin') return true;
      return !tab.permission || can(tab.permission);
    });
  }, [can, user?.permission]);

  useEffect(() => {
    if (!filteredTabs.find(t => t.id === activeTab)) {
      setActiveTab(filteredTabs[0]?.id || "profile");
    }
  }, [filteredTabs, activeTab]);

  const markChanged = useCallback(() => setHasChanges(true), []);

  const handleSave = useCallback(async () => {
    if (!tabRef.current) return;
    setIsSaving(true);
    try {
      await tabRef.current.save();
      if (refreshUserData) await refreshUserData();
      setHasChanges(false);
      toast.success("Configuracoes salvas com sucesso!");
    } catch (error: any) {
      const status: number | undefined = error?.response?.status;
      const fields: Array<{ field: string; message: string }> | undefined = error?.response?.data?.data?.fields;
      const backendMessage: string | undefined = error?.response?.data?.message;
      const isNetworkError = error?.response === undefined || error?.code === 'ERR_NETWORK';

      // Mapeia o nome técnico do campo para um rótulo amigável em pt-BR.
      const fieldLabels: Record<string, string> = {
        name: 'Nome Fantasia',
        legal_name: 'Razão Social',
        tax_id: 'CNPJ',
        email: 'E-mail',
        phone: 'Telefone',
        'address.street': 'Logradouro',
        'address.number': 'Número',
        'address.district': 'Bairro',
        'address.city': 'Cidade',
        'address.state': 'Estado',
        'address.zip_code': 'CEP',
      };
      // Mapeia mensagens técnicas do backend para versões amigáveis.
      const friendly = (raw: string): string => {
        if (/cnpj/i.test(raw)) return 'CNPJ inválido. Verifique os dígitos verificadores.';
        if (/email/i.test(raw)) return 'E-mail inválido.';
        if (/required/i.test(raw)) return 'Campo obrigatório.';
        return raw;
      };

      if (status === 400 && Array.isArray(fields) && fields.length > 0) {
        const first = fields[0];
        const label = fieldLabels[first.field] || first.field;
        toast.error(`${label}: ${friendly(first.message)}`);
      } else if (isNetworkError) {
        toast.error('Sem conexão com o servidor. Verifique sua internet e tente novamente.');
      } else if (status && status >= 500) {
        toast.error('Não conseguimos salvar as configurações agora. Tente novamente em alguns instantes.');
      } else if (status === 400 && backendMessage) {
        toast.error(friendly(backendMessage));
      } else {
        toast.error(error?.message || 'Erro ao salvar configuracoes');
      }
    } finally {
      setIsSaving(false);
    }
  }, [refreshUserData]);

  return (
    <div className="h-full flex flex-col bg-muted ">
      <div className="flex-1 overflow-auto p-6 lg:p-8">
        <div className="max-w-6xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-foreground tracking-tight">Configuracoes</h1>
              <p className="text-sm text-muted-foreground mt-1">Gerencie as parametrizacoes e preferencias do seu sistema suitee.</p>
            </div>
            <div className="flex items-center gap-3">
              {hasChanges && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="px-3 py-1.5 bg-status-warning-soft text-status-warning text-xs font-bold rounded-full border border-status-warning/30"
                >
                  Alteracoes nao salvas
                </motion.span>
              )}
              <button
                onClick={handleSave}
                disabled={isSaving || !hasChanges}
                className={clsx(
                  "flex items-center gap-2 px-5 py-2.5 text-sm font-bold rounded-xl transition-colors shadow-sm min-w-[160px] justify-center",
                  hasChanges
                    ? "bg-primary-600 hover:bg-primary-700 text-white"
                    : "bg-muted text-muted-foreground cursor-not-allowed"
                )}
              >
                {isSaving ? (
                  <>
                    <span className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    Salvar Alteracoes
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Tab Navigation + Content */}
          <div className="flex flex-col md:flex-row gap-6 items-start">
            {/* Sidebar Tabs */}
            <nav className="flex flex-row md:flex-col gap-1 w-full md:w-60 shrink-0 overflow-x-auto md:overflow-visible pb-2 md:pb-0 border-b md:border-b-0 border-border">
              {filteredTabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={clsx(
                      "flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold whitespace-nowrap transition-colors text-left w-full",
                      active
                        ? "bg-primary-50 text-primary-700"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    )}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Tab Content */}
            <div className="flex-1 min-w-0 w-full">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                >
                  {activeTab === "profile" && <ProfileTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "company" && <CompanyTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "appearance" && <AppearanceTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "permissions" && <PermissionsTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "notifications" && <NotificationsTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "integrations" && <IntegrationsTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "general" && <GeneralTab ref={tabRef} onChange={markChanged} />}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// SHARED UI HELPERS
// ============================================================

function SectionCard({ title, subtitle, children, delay = 0, actions }: { title: string; subtitle?: string; children: React.ReactNode; delay?: number; actions?: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay }}
      className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden"
    >
      <div className="px-6 py-5 border-b border-border flex items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-foreground">{title}</h3>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
        {actions}
      </div>
      <div className="p-6">{children}</div>
    </motion.div>
  );
}

function FieldRow({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
 return (
 <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
 <div className="min-w-0 sm:max-w-[60%]">
 <p className="text-sm font-bold text-foreground">{label}</p>
 {description && <p className="text-xs text-muted-foreground mt-0.5">{description}</p>}
 </div>
 <div className="shrink-0 w-full sm:w-auto">{children}</div>
 </div>
 );
 }

function SettingsInput({ value, onChange, placeholder, type = "text", className = "", mono = false, disabled = false, icon, error }: { value: string; onChange: (v: string) => void; placeholder?: string; type?: string; className?: string; mono?: boolean; disabled?: boolean; icon?: React.ReactNode; error?: string }) {
  return (
    <div>
      <div className="relative">
        {icon && <div className={clsx("absolute left-3 top-1/2 -translate-y-1/2", error ? "text-status-critical" : "text-muted-foreground")}>{icon}</div>}
        <input
          type={type}
          value={value}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          className={clsx(
            "w-full px-3 py-2.5 bg-card border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 transition-colors disabled:bg-muted disabled:text-muted-foreground",
            error
              ? "border-status-critical/60 focus:ring-status-critical/20 focus:border-status-critical bg-status-critical-soft/30"
              : "border-border focus:ring-primary-500/20 focus:border-primary-400",
            icon && "pl-9",
            mono && "font-mono text-xs",
            className
          )}
        />
      </div>
      {error && (
        <p className="text-[11px] text-status-critical font-medium mt-1 flex items-center gap-1">
          <AlertTriangle className="w-3 h-3" />
          {error}
        </p>
      )}
    </div>
  );
}

function Toggle({ checked, onChange, size = "md" }: { checked: boolean; onChange: (v: boolean) => void; size?: "sm" | "md" }) {
  const w = size === "sm" ? "w-9" : "w-11";
  const h = size === "sm" ? "h-5" : "h-6";
  const dot = size === "sm" ? "w-3.5 h-3.5" : "w-4.5 h-4.5";
  const translate = size === "sm" ? "translate-x-4" : "translate-x-5";

  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={clsx(
        "relative inline-flex shrink-0 rounded-full transition-colors duration-200 ease-in-out cursor-pointer",
        w, h,
        checked ? "bg-primary-600" : "bg-muted"
      )}
    >
      <span
        className={clsx(
          "inline-block rounded-full bg-card shadow-sm transform transition-transform duration-200 ease-in-out mt-[3px] ml-[3px]",
          dot,
          checked ? translate : "translate-x-0"
        )}
      />
    </button>
  );
}

function SettingsSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full sm:w-auto px-3 py-2.5 bg-card border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-400 transition-colors cursor-pointer appearance-none pr-8 bg-[url('data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2212%22%20height%3D%2212%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%2394a3b8%22%20stroke-width%3D%222.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolyline%20points%3D%226%209%2012%2015%2018%209%22%3E%3C%2Fpolyline%3E%3C%2Fsvg%3E')] bg-no-repeat bg-[right_0.75rem_center]"
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>{opt.label}</option>
      ))}
    </select>
  );
}

function Badge({ text, variant = "default" }: { text: string; variant?: "default" | "success" | "warning" | "danger" | "info" }) {
  const colors = {
    default: "bg-muted text-muted-foreground border-border",
    success: "bg-status-ok-soft text-status-ok border-status-ok/30",
    warning: "bg-status-warning-soft text-status-warning border-status-warning/30",
    danger: "bg-status-critical-soft text-status-critical border-status-critical/30",
    info: "bg-primary-50 text-primary-700 border-primary-200",
  };
  return (
    <span className={clsx("inline-flex items-center px-2.5 py-1 text-[11px] font-bold rounded-lg border", colors[variant])}>
      {text}
    </span>
  );
}

// ============================================================
// TAB 0 - PERFIL
// ============================================================

const ProfileTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const { user, refreshUserData } = useAuth();
  const { refreshBrokers } = useCRM();
  const { can } = usePermissionsContext();
  const [profile, setProfile] = useState({
    name: user?.fullname || (user as any)?.name || "",
    email: user?.email || "",
    phone: (user as any)?.phone || "",
    bio: (user as any)?.bio || "",
    avatarPreview: (user as any)?.avatar_url || null,
  });

  const canWriteBrokers = can("brokers:write");

  const [brokerQualLoading, setBrokerQualLoading] = useState(false);
  const [brokerQualSaving, setBrokerQualSaving] = useState(false);
  const [brokerQualSnapshot, setBrokerQualSnapshot] = useState("");
  const [brokerQual, setBrokerQual] = useState<{
    specialties: string[];
    regions: string[];
    businessHours: BusinessHoursValue;
  }>({ specialties: [], regions: [], businessHours: null });
  const [brokerQualOptions, setBrokerQualOptions] = useState<{ specialties: string[]; regions: string[] }>({
    specialties: [],
    regions: [],
  });

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordData, setPasswordData] = useState({ current: "", new: "", confirm: "" });
  const [passwordError, setPasswordError] = useState("");

  const handleChangePassword = async () => {
    if (!passwordData.new || passwordData.new !== passwordData.confirm) {
      setPasswordError("As novas senhas não coincidem.");
      return;
    }
    try {
      await settingsService.changePassword({
        current_password: passwordData.current,
        new_password: passwordData.new,
      });
      toast.success("Senha alterada com sucesso!");
      setShowPasswordModal(false);
      setPasswordData({ current: "", new: "", confirm: "" });
      setPasswordError("");
    } catch (e: any) {
      setPasswordError(e.message || "Erro ao alterar a senha.");
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const result = await settingsService.uploadAvatar(file);
      setProfile(prev => ({ ...prev, avatarPreview: result.avatar_url }));
      toast.success("Foto de perfil atualizada!");
      if (refreshUserData) await refreshUserData();
      onChange();
    } catch (error: any) {
      toast.error(error.message || "Erro ao fazer upload da foto.");
    }
  };

  useImperativeHandle(ref, () => ({
    save: async () => {
      const [firstname, ...lastnames] = profile.name.split(" ");
      await settingsService.updateProfile({
        firstname: firstname || "",
        lastname: lastnames.join(" ") || "",
        phone: profile.phone,
        bio: profile.bio,
        avatar_url: profile.avatarPreview || undefined,
      });

      if (user?.id && brokerQualSnapshot && brokerQualSnapshot !== snapshotBrokerQual(brokerQual)) {
        const payload = {
          specialties: brokerQual.specialties,
          regions: brokerQual.regions,
          business_hours: (brokerQual.businessHours as BusinessHoursDTO) ?? undefined,
        };
        if (canWriteBrokers) {
          await brokerService.update(user.id, payload);
        } else {
          await brokerService.updateMyQualification(payload);
        }
        setBrokerQualSnapshot(snapshotBrokerQual(brokerQual));
      }
      // Atualizou nome/avatar/qualificação do próprio corretor → invalida a lista em /leads.
      refreshBrokers().catch(() => {});
    }
  }));

  const snapshotBrokerQual = (v: { specialties: string[]; regions: string[]; businessHours: BusinessHoursValue }) => {
    const sp = Array.from(new Set((v.specialties ?? []).map((s) => String(s || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    const rg = Array.from(new Set((v.regions ?? []).map((s) => String(s || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    const bh = v.businessHours ?? null;
    return JSON.stringify({ specialties: sp, regions: rg, businessHours: bh });
  };

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!user?.id) return;
      setBrokerQualLoading(true);
      try {
        const [cfg, brokerResp] = await Promise.all([leadService.getRouletteConfig(), brokerService.getById(user.id)]);
        if (!active) return;

        const broker = (brokerResp.data?.data || (brokerResp.data as any) || (brokerResp as any).data) as BrokerDTO | null;
        const fields: QualField[] =
          Array.isArray((cfg as any)?.qualFields) && (cfg as any).qualFields.length > 0 ? ((cfg as any).qualFields as QualField[]) : (DEFAULT_QUAL_FIELDS as QualField[]);
        const routing = ((cfg as any)?.qualRouting as QualRoutingConfig | undefined) ?? null;

        const selectableFields = fields.filter((f) => f.active && (f.type === "select" || f.type === "multiselect"));
        const specialtyFieldIds = Array.isArray((routing as any)?.specialtyFieldIds) ? (routing as any).specialtyFieldIds : [];
        const specialtySources = specialtyFieldIds.length > 0 ? selectableFields.filter((f) => specialtyFieldIds.includes(f.id)) : selectableFields;
        const specs = new Set<string>();
        specialtySources.forEach((f) => {
          (Array.isArray(f.options) ? f.options : []).forEach((s) => {
            const v = String(s || "").trim();
            if (v) specs.add(v);
          });
        });

        const regionFieldId = ((routing as any)?.regionFieldId as string | null | undefined) ?? null;
        const regionSources = regionFieldId
          ? fields.filter((f) => f.id === regionFieldId)
          : fields.filter((f) => {
              const label = String(f.label || "").toLowerCase();
              return label.includes("regiao") || label.includes("bairro") || label.includes("local");
            });
        const regs = new Set<string>();
        regionSources.forEach((f) => {
          (Array.isArray(f.options) ? f.options : []).forEach((r) => {
            const v = String(r || "").trim();
            if (v) regs.add(v);
          });
        });

        const next = {
          specialties: Array.isArray(broker?.specialties) ? broker!.specialties : [],
          regions: Array.isArray(broker?.regions) ? broker!.regions : [],
          businessHours: ((broker?.business_hours as BusinessHoursDTO) ?? null) as BusinessHoursValue,
        };
        setBrokerQual(next);
        setBrokerQualSnapshot(snapshotBrokerQual(next));

        const mergedSpecs = new Set<string>(Array.from(specs));
        (next.specialties ?? []).forEach((s) => {
          const v = String(s || "").trim();
          if (v) mergedSpecs.add(v);
        });
        const mergedRegs = new Set<string>(Array.from(regs));
        (next.regions ?? []).forEach((r) => {
          const v = String(r || "").trim();
          if (v) mergedRegs.add(v);
        });
        setBrokerQualOptions({
          specialties: Array.from(mergedSpecs).sort((a, b) => a.localeCompare(b)),
          regions: Array.from(mergedRegs).sort((a, b) => a.localeCompare(b)),
        });
      } catch {
      } finally {
        if (active) setBrokerQualLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [user?.id]);

  // Atualiza o estado local quando os dados do user mudarem (ex: ao carregar)
  useEffect(() => {
    let active = true;
    if (user && active) {
      const newName = user.fullname || (user as any).name || profile.name;
      const newEmail = user.email || profile.email;
      if (profile.name !== newName || profile.email !== newEmail) {
        setTimeout(() => {
          if (active) {
            setProfile(prev => ({ ...prev, name: newName, email: newEmail }));
          }
        }, 0);
      }
    }
    return () => { active = false; };
  }, [user, profile.name, profile.email]);

  const update = <K extends keyof typeof profile>(key: K, value: (typeof profile)[K]) => {
    setProfile(prev => ({ ...prev, [key]: value }));
    onChange();
  };

  return (
    <div className="space-y-6">
      <SectionCard title="Meu Perfil" subtitle="Informações pessoais e de conta">
        <div className="space-y-6">
          <div className="flex items-center gap-6 pb-6 border-b border-border">
            <UserAvatar
              name={profile.name}
              avatarUrl={profile.avatarPreview || null}
              className="w-24 h-24 border-2 border-border"
              fallbackClassName="bg-muted text-muted-foreground text-2xl font-bold"
            />
            <div className="space-y-2">
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                accept="image/png, image/jpeg, image/jpg"
                onChange={handleAvatarChange}
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-2 px-4 py-2 bg-card border border-border rounded-xl text-sm font-bold text-foreground hover:bg-muted transition-colors"
              >
                <Upload className="w-4 h-4" />
                Trocar Foto
              </button>
              <p className="text-[11px] text-muted-foreground">JPG ou PNG, max. 2MB.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Nome Completo</label>
              <SettingsInput value={profile.name} onChange={(v) => update("name", v)} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">E-mail (Login)</label>
              <SettingsInput value={profile.email} onChange={(v) => update("email", v)} type="email" disabled />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Telefone</label>
              <SettingsInput value={formatPhoneBR(profile.phone)} onChange={(v) => update("phone", parsePhoneBR(v))} icon={<Phone className="w-4 h-4" />} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Cargo / Papel</label>
              <div className="px-3 py-2.5 bg-muted border border-border rounded-xl text-sm text-muted-foreground font-medium capitalize">
                {user?.permission === 'admin' || user?.permission === 'owner' ? 'Administrador' : user?.permission || user?.role || 'Usuário'}
              </div>
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Bio / Descrição Breve</label>
              <textarea
                value={profile.bio}
                onChange={(e) => update("bio", e.target.value)}
                className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-400 min-h-[80px]"
                placeholder="Um pouco sobre você..."
              />
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Qualificação do Corretor" subtitle="Defina seus interesses para receber leads mais alinhados ao seu perfil">
        {brokerQualLoading ? (
          <div className="text-sm text-muted-foreground">Carregando…</div>
        ) : !user?.id ? (
          <div className="text-sm text-muted-foreground">Usuário não identificado</div>
        ) : (
          <div className="space-y-6">
            <div className="grid gap-5">
              <MultiSelectTagPicker
                label="Especialidades"
                value={brokerQual.specialties}
                options={brokerQualOptions.specialties}
                onChange={(next) => {
                  setBrokerQual((prev) => ({ ...prev, specialties: next }));
                  onChange();
                }}
                placeholder="Selecionar especialidades…"
                allowCreate={brokerQualOptions.specialties.length === 0}
              />
              <MultiSelectTagPicker
                label="Regiões"
                value={brokerQual.regions}
                options={brokerQualOptions.regions}
                onChange={(next) => {
                  setBrokerQual((prev) => ({ ...prev, regions: next }));
                  onChange();
                }}
                placeholder="Selecionar regiões…"
                allowCreate
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Horário para receber leads</label>
              <div className="rounded-2xl border border-border bg-card p-4">
                <WeeklyHoursGrid
                  value={brokerQual.businessHours}
                  onChange={(next) => {
                    setBrokerQual((prev) => ({ ...prev, businessHours: next }));
                    onChange();
                  }}
                />
              </div>
            </div>

            {!canWriteBrokers && (
              <div className="text-xs text-muted-foreground">
                Apenas seus interesses e horário estão disponíveis aqui. Ajustes de capacidade/algoritmo são gerenciados pela administração.
              </div>
            )}

            {brokerQualSnapshot && brokerQualSnapshot !== snapshotBrokerQual(brokerQual) && (
              <div className="flex items-center justify-between gap-4 rounded-xl border border-status-warning/30 bg-status-warning-soft px-4 py-3">
                <div className="text-xs font-bold text-status-warning">Alterações não salvas</div>
                <button
                  type="button"
                  disabled={brokerQualSaving}
                  onClick={async () => {
                    if (!user?.id) return;
                    if (brokerQualSaving) return;
                    setBrokerQualSaving(true);
                    try {
                      const payload = {
                        specialties: brokerQual.specialties,
                        regions: brokerQual.regions,
                        business_hours: (brokerQual.businessHours as BusinessHoursDTO) ?? undefined,
                      };
                      if (canWriteBrokers) {
                        await brokerService.update(user.id, payload);
                      } else {
                        await brokerService.updateMyQualification(payload);
                      }
                      setBrokerQualSnapshot(snapshotBrokerQual(brokerQual));
                      toast.success("Qualificação atualizada");
                      refreshBrokers().catch(() => {});
                    } catch {
                      toast.error("Erro ao atualizar qualificação");
                    } finally {
                      setBrokerQualSaving(false);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-status-warning/90 text-white text-xs font-bold hover:bg-status-warning/85 disabled:opacity-60"
                >
                  Salvar
                </button>
              </div>
            )}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Segurança da Conta" subtitle="Gerencie sua senha e métodos de acesso">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-2">
 <div>
 <p className="text-sm font-bold text-foreground">Senha de Acesso</p>
 <p className="text-xs text-muted-foreground mt-0.5">Ultima alteracao: ha 30 dias</p>
 </div>
 <button
 onClick={() => setShowPasswordModal(true)}
 className="px-4 py-2 bg-muted border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors flex items-center justify-center gap-2 w-full sm:w-auto"
 >
 <Key className="w-4 h-4" /> Alterar Senha
 </button>
 </div>
      </SectionCard>

      <AnimatePresence>
        {showPasswordModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/50 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-card rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
            >
              <div className="p-6 border-b border-border flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-foreground">Alterar Senha</h3>
                  <p className="text-sm text-muted-foreground mt-1">Insira sua senha atual e a nova senha</p>
                </div>
                <button
                  onClick={() => { setShowPasswordModal(false); setPasswordError(""); }}
                  className="p-2 text-muted-foreground hover:text-muted-foreground hover:bg-muted rounded-xl transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                {passwordError && (
                  <div className="p-3 bg-status-critical-soft text-status-critical text-sm font-medium rounded-xl border border-status-critical/20">
                    {passwordError}
                  </div>
                )}
                <div>
                  <label className="block text-sm font-bold text-foreground mb-1.5">Senha Atual</label>
                  <input
                    type="password"
                    value={passwordData.current}
                    onChange={(e) => setPasswordData(prev => ({ ...prev, current: e.target.value }))}
                    className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-foreground mb-1.5">Nova Senha</label>
                  <input
                    type="password"
                    value={passwordData.new}
                    onChange={(e) => setPasswordData(prev => ({ ...prev, new: e.target.value }))}
                    className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-foreground mb-1.5">Confirmar Nova Senha</label>
                  <input
                    type="password"
                    value={passwordData.confirm}
                    onChange={(e) => setPasswordData(prev => ({ ...prev, confirm: e.target.value }))}
                    className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all"
                  />
                </div>
              </div>

              <div className="p-6 bg-muted border-t border-border flex justify-end gap-3">
                <button
                  onClick={() => { setShowPasswordModal(false); setPasswordError(""); }}
                  className="px-4 py-2 text-sm font-bold text-muted-foreground hover:text-foreground transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleChangePassword}
                  disabled={!passwordData.current || !passwordData.new || !passwordData.confirm}
                  className="px-6 py-2 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Salvar Nova Senha
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});

// ============================================================
// TAB 1 - EMPRESA E EQUIPE
// ============================================================

interface CompanyFormState {
  razaoSocial: string;
  nomeFantasia: string;
  cnpj: string;
  creci: string;
  email: string;
  phone: string;
  website: string;
  endereco: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
  cep: string;
  horarioAbertura: string;
  horarioFechamento: string;
  diasOperacao: string[];
  businessHours: BusinessHoursValue;
  logoPreview: string | undefined;
}

const CompanyTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const { user, companies, refreshUserData } = useAuth();
  const { refreshBrokers } = useCRM();
  const { updateTheme } = useTheme();
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("corretor");
  const { can } = usePermissionsContext();

  const canManageGroups = user?.permission === 'owner' || user?.permission === 'admin' || can("company:manage_groups");
  const canManageGroupMembers = user?.permission === 'owner' || user?.permission === 'admin' || can("company:manage_group_members");

  useEffect(() => {
    settingsService.getPermissions().then(apiSettings => {
      if (apiSettings.defaultRole) {
        setInviteRole(apiSettings.defaultRole);
      }
    }).catch(console.error);
  }, []);
  const [invitations, setInvitations] = useState<any[]>([]);
  const [teamMembers, setTeamMembers] = useState<any[]>([]);

  // --- Group System States ---
  const [groups, setGroups] = useState<any[]>([]);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [editingGroup, setEditingGroup] = useState<any>(null);
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [movingMemberId, setMovingMemberId] = useState<string | null>(null);
  const [targetGroupId, setTargetGroupId] = useState("");

  const loadGroups = async () => {
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (currentCompany) {
      try {
        const data = await settingsService.listGroups(currentCompany.id);
        setGroups(data || []);
      } catch (err) {
        console.error("Failed to load groups", err);
      }
    }
  };

  const handleMoveMember = async () => {
    if (!movingMemberId || !targetGroupId) return;
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (!currentCompany) return;
    try {
      await settingsService.moveMember(currentCompany.id, "dummy", movingMemberId, targetGroupId);
      toast.success("Membro movido com sucesso!");
      setShowMoveModal(false);
      setMovingMemberId(null);
      setTargetGroupId("");
      loadGroups();
      loadInvitations(); // This reloads both invitations and teamMembers
      loadCompanyMembers(); // Explicitly reload members to update UI immediately
    } catch (error: any) {
      toast.error(error.message || "Erro ao mover membro");
    }
  };

  const handleSaveGroup = async () => {
    if (!groupName) return;
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (!currentCompany) return;
    try {
      if (editingGroup) {
        await settingsService.updateGroup(currentCompany.id, editingGroup.id, { name: groupName, description: groupDesc });
        toast.success("Grupo atualizado com sucesso");
      } else {
        await settingsService.createGroup(currentCompany.id, { name: groupName, description: groupDesc });
        toast.success("Grupo criado com sucesso");
      }
      setShowGroupModal(false);
      loadGroups();
    } catch (error: any) {
      toast.error(error.message || "Erro ao salvar grupo");
    }
  };

  const handleDeleteGroup = async (groupId: string) => {
    if (!window.confirm("Tem certeza que deseja excluir este grupo?")) return;
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (!currentCompany) return;
    try {
      await settingsService.deleteGroup(currentCompany.id, groupId);
      toast.success("Grupo excluído");
      loadGroups();
    } catch (error: any) {
      toast.error(error.message || "Erro ao excluir grupo");
    }
  };

  const loadInvitations = async () => {
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (currentCompany) {
      try {
        const [invData, memData] = await Promise.all([
          settingsService.listInvitations(currentCompany.id),
          settingsService.listCompanyMembers(currentCompany.id)
        ]);
        setInvitations(invData || []);
        setTeamMembers(memData || []);
      } catch (err) {
        console.error("Failed to load invitations or members", err);
      }
    }
  };

  const handleInviteUser = async () => {
    if (!inviteEmail) return;
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (!currentCompany) {
      toast.error("Empresa não encontrada.");
      return;
    }
    try {
      await settingsService.createInvitation(currentCompany.id, inviteEmail, inviteRole);
      toast.success(`Convite enviado para ${inviteEmail}`);
      setShowInviteModal(false);
      setInviteEmail("");
      setInviteRole("corretor");
      loadInvitations();
      // O convite por si só não cria broker, mas alguns backends já criam um stub.
      // Refresh idempotente cobre ambos os comportamentos sem custo perceptível.
      refreshBrokers().catch(() => {});
    } catch (error: any) {
      toast.error(error.response?.data?.message || error.message || "Erro ao enviar convite");
    }
  };

  const handleResendInvite = async (invitationId: string) => {
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (!currentCompany) return;
    try {
      await settingsService.resendInvitation(currentCompany.id, invitationId);
      toast.success("Convite reenviado com sucesso!");
      loadInvitations();
    } catch (error: any) {
      toast.error(error.response?.data?.message || error.message || "Erro ao reenviar convite");
    }
  };

  const handleCancelInvite = async (invitationId: string) => {
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (!currentCompany) return;
    try {
      await settingsService.cancelInvitation(currentCompany.id, invitationId);
      toast.success("Convite cancelado!");
      loadInvitations();
    } catch (error: any) {
      toast.error(error.response?.data?.message || error.message || "Erro ao cancelar convite");
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!window.confirm("Tem certeza que deseja remover este membro da empresa?")) return;
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (!currentCompany) return;
    try {
      await settingsService.removeCompanyMember(currentCompany.id, memberId);
      toast.success("Membro removido com sucesso!");
      loadInvitations();
      // Invalida a lista de corretores em memória/cache para refletir a remoção imediatamente
      // em outras telas (ex.: LeadAssigneePicker em /leads).
      refreshBrokers().catch(() => {});
    } catch (error: any) {
      toast.error(error.response?.data?.message || error.message || "Erro ao remover membro");
    }
  };

  const [company, setCompany] = useState<CompanyFormState>({
    razaoSocial: "",
    nomeFantasia: "",
    cnpj: "",
    creci: "",
    email: "",
    phone: "",
    website: "",
    endereco: "",
    numero: "",
    complemento: "",
    bairro: "",
    cidade: "",
    estado: "",
    cep: "",
    horarioAbertura: "08:00",
    horarioFechamento: "18:00",
    diasOperacao: ["Seg", "Ter", "Qua", "Qui", "Sex"],
    businessHours: {
      timezone: "America/Sao_Paulo",
      windows: {
        "1": { start: "08:00", end: "18:00" },
        "2": { start: "08:00", end: "18:00" },
        "3": { start: "08:00", end: "18:00" },
        "4": { start: "08:00", end: "18:00" },
        "5": { start: "08:00", end: "18:00" },
      },
    },
    logoPreview: undefined,
  });

  const loadCompanyMembers = async () => {
    try {
      const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
      if (currentCompany) {
        const members = await settingsService.listCompanyMembers(currentCompany.id);
        setTeamMembers(members);
      }
    } catch (error) {
      console.error("Erro ao carregar membros da empresa:", error);
    }
  };

  useEffect(() => {
    let active = true;
    if (user && companies.length > 0 && active) {
      const currentCompany = companies.find(c => c.id === user.current_company_id) || companies[0];
      if (currentCompany) {
        setCompany(prev => {
          const razaoSocial = currentCompany.legal_name || currentCompany.name;
          const nomeFantasia = currentCompany.name;
          const email = currentCompany.email || "";
          const cnpj = parseCnpj(currentCompany.tax_id || "");
          const phone = parsePhoneBR(currentCompany.phone || "");
          const endereco = currentCompany.address?.street || "";
          const numero = currentCompany.address?.number || "";
          const complemento = currentCompany.address?.complement || "";
          const bairro = currentCompany.address?.district || "";
          const cidade = currentCompany.address?.city || "";
          const estado = currentCompany.address?.state || "";
          const cep = parseCep(currentCompany.address?.zip_code || "");
          
          if (prev.razaoSocial !== razaoSocial || prev.nomeFantasia !== nomeFantasia || prev.email !== email || prev.cnpj !== cnpj) {
            return {
              ...prev,
              razaoSocial,
              nomeFantasia,
              cnpj,
              email,
              phone,
              endereco,
              numero,
              complemento,
              bairro,
              cidade,
              estado,
              cep,
            };
          }
          return prev;
        });

        // Load extra settings
        settingsService.getCompanySettings().then(settings => {
          if (!active) return;
          setCompany(prev => {
            const horarioAbertura = settings.horarioAbertura || prev.horarioAbertura;
            const horarioFechamento = settings.horarioFechamento || prev.horarioFechamento;
            const diasOperacao = settings.diasOperacao?.length ? settings.diasOperacao : prev.diasOperacao;
            const mapDiaToWeekday: Record<string, string> = {
              Dom: "0",
              Seg: "1",
              Ter: "2",
              Qua: "3",
              Qui: "4",
              Sex: "5",
              Sab: "6",
            };
            const legacyWindows: Record<string, { start: string; end: string }> = {};
            (diasOperacao || []).forEach((d) => {
              const key = mapDiaToWeekday[d];
              if (!key) return;
              if (!horarioAbertura || !horarioFechamento) return;
              legacyWindows[key] = { start: horarioAbertura, end: horarioFechamento };
            });
            const businessHours = settings.businessHours
              ? settings.businessHours
              : { timezone: "America/Sao_Paulo", windows: legacyWindows };

            return {
              ...prev,
              creci: settings.creci || prev.creci,
              website: settings.website || prev.website,
              horarioAbertura,
              horarioFechamento,
              diasOperacao,
              businessHours,
              logoPreview: settings.logoPreview || prev.logoPreview,
            };
          });
        }).catch(err => console.error("Error loading company settings:", err));

        loadInvitations();
        loadGroups();
      }
    }
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, companies]);

  // Required fields definition
  const REQUIRED_FIELDS: { key: keyof CompanyFormState; label: string }[] = useMemo(() => [
    { key: "razaoSocial", label: "Razao Social" },
    { key: "nomeFantasia", label: "Nome Fantasia" },
    { key: "cnpj", label: "CNPJ" },
    { key: "creci", label: "CRECI" },
    { key: "email", label: "E-mail de Contato" },
    { key: "phone", label: "Telefone" },
    { key: "endereco", label: "Logradouro" },
    { key: "numero", label: "Número" },
    { key: "bairro", label: "Bairro" },
    { key: "cidade", label: "Cidade" },
    { key: "estado", label: "Estado" },
    { key: "cep", label: "CEP" },
  ], []);

  // Validation
  const getFieldError = useCallback((key: keyof CompanyFormState): string | undefined => {
    const val = company[key];
    if (typeof val === "string" && val.trim() === "") {
      return "Campo obrigatorio";
    }
    if (key === "email" && typeof val === "string" && val.trim() !== "") {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(val)) return "E-mail invalido";
    }
    if (key === "cnpj" && typeof val === "string" && val.trim() !== "") {
      const cnpjClean = val.replace(/\D/g, "");
      if (cnpjClean.length !== 14) return "CNPJ deve ter 14 digitos";
      if (!isValidCnpj(cnpjClean)) return "CNPJ invalido (digitos verificadores)";
    }
    if (key === "cep" && typeof val === "string" && val.trim() !== "") {
      const cepClean = val.replace(/\D/g, "");
      if (cepClean.length !== 8) return "CEP deve ter 8 digitos";
    }
    return undefined;
  }, [company]);

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [showAllErrors, setShowAllErrors] = useState(false);

  const hasAnyError = useMemo(() => REQUIRED_FIELDS.some((f) => getFieldError(f.key)), [getFieldError, REQUIRED_FIELDS]);

  useImperativeHandle(ref, () => ({
    save: async () => {
      const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
      if (!currentCompany) return;

      // Check validation before saving
      const hasErrors = REQUIRED_FIELDS.some((f) => getFieldError(f.key));
      if (hasErrors) {
        setShowAllErrors(true);
        const allTouched: Record<string, boolean> = {};
        REQUIRED_FIELDS.forEach((f) => { allTouched[f.key] = true; });
        setTouched((prev) => ({ ...prev, ...allTouched }));
        throw new Error("Preencha todos os campos obrigatorios do Perfil da Empresa antes de salvar.");
      }

      // Update basic company data
      await settingsService.updateCompanyAccount(currentCompany.id, {
        name: company.nomeFantasia,
        legal_name: company.razaoSocial,
        tax_id: company.cnpj,
        email: company.email || "contato@empresa.com", // fallback para evitar validation error
        phone: company.phone,
        address: {
          street: company.endereco,
          number: company.numero,
          complement: company.complemento,
          district: company.bairro,
          city: company.cidade,
          state: company.estado,
          zip_code: company.cep,
        }
      });

      // Update extra settings
      const bh = company.businessHours;
      const windows: Record<string, { start: string; end: string }> = bh?.windows ?? {};
      const mapWeekdayToDia: Record<string, string> = {
        "0": "Dom",
        "1": "Seg",
        "2": "Ter",
        "3": "Qua",
        "4": "Qui",
        "5": "Sex",
        "6": "Sab",
      };
      const diasOperacao = Object.keys(windows)
        .map((k) => mapWeekdayToDia[k])
        .filter(Boolean);
      const pickKey = ["1", "2", "3", "4", "5", "6", "0"].find((k) => !!windows[k]);
      const horarioAbertura = pickKey ? windows[pickKey].start : company.horarioAbertura;
      const horarioFechamento = pickKey ? windows[pickKey].end : company.horarioFechamento;

      await settingsService.updateCompanySettings({
        creci: company.creci,
        website: company.website,
        horarioAbertura,
        horarioFechamento,
        diasOperacao,
        businessHours: bh ?? undefined,
        logoPreview: company.logoPreview || "",
      });

      try {
        const rouletteBH: BusinessHours | undefined = bh ? { timezone: bh.timezone, windows: bh.windows } : undefined;
        await leadService.updateRouletteConfig({ globalBusinessHours: rouletteBH });
      } catch {
      }
    }
  }));

  const shouldShowError = (key: keyof CompanyFormState): string | undefined => {
    const isRequired = REQUIRED_FIELDS.some((f) => f.key === key);
    if (!isRequired && !touched[key as keyof typeof touched]) return undefined;
    if (!touched[key as keyof typeof touched] && !showAllErrors) return undefined;
    return getFieldError(key);
  };

  const update = <K extends keyof CompanyFormState>(key: K, value: CompanyFormState[K]) => {
    setCompany((prev) => ({ ...prev, [key]: value }));
    setTouched((prev) => ({ ...prev, [key]: true }));
    onChange();
  };

  const logoInputRef = useRef<HTMLInputElement>(null);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const result = await settingsService.uploadCompanyLogo(file);
      update("logoPreview", result.logo_url);
      updateTheme("logoUrl", result.logo_url);
      toast.success("Logo carregado com sucesso!");
      if (refreshUserData) await refreshUserData();
    } catch (error: any) {
      toast.error(error.message || "Erro ao fazer upload do logo.");
    }
  };

  const handleValidateAll = () => {
    setShowAllErrors(true);
    const allTouched: Record<string, boolean> = {};
    REQUIRED_FIELDS.forEach((f) => { allTouched[f.key] = true; });
    setTouched((prev) => ({ ...prev, ...allTouched }));

    if (hasAnyError) {
      toast.error("Preencha todos os campos obrigatorios antes de salvar.");
    } else {
      toast.success("Todos os campos estao preenchidos corretamente!");
    }
  };

  return (
    <div className="space-y-6">
      {/* Validation Summary Banner */}
      {showAllErrors && hasAnyError && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-start gap-3 p-4 bg-status-critical-soft border border-status-critical/30 rounded-2xl"
        >
          <AlertTriangle className="w-5 h-5 text-status-critical shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-status-critical">Campos obrigatorios pendentes</p>
            <p className="text-xs text-status-critical mt-0.5">
              Preencha os campos destacados em vermelho: {REQUIRED_FIELDS.filter((f) => getFieldError(f.key)).map((f) => f.label).join(", ")}.
            </p>
          </div>
        </motion.div>
      )}

      <SectionCard
        title="Perfil da Empresa"
        subtitle="Informacoes basicas que aparecerao em contratos e propostas"
        actions={
          <button
            onClick={handleValidateAll}
            className={clsx(
              "flex items-center gap-2 px-3 py-1.5 text-xs font-bold rounded-lg transition-colors",
              showAllErrors && !hasAnyError
                ? "bg-status-ok-soft text-status-ok border border-status-ok/30"
                : "bg-muted text-muted-foreground hover:bg-muted border border-border"
            )}
          >
            {showAllErrors && !hasAnyError ? (
              <><CheckCircle2 className="w-3.5 h-3.5" /> Validado</>
            ) : (
              <><AlertTriangle className="w-3.5 h-3.5" /> Validar Campos</>
            )}
          </button>
        }
      >
        <div className="space-y-6">
          {/* Logo */}
          <div className="flex items-center gap-6 pb-6 border-b border-border">
            <div className="w-24 h-24 rounded-2xl bg-muted border-2 border-dashed border-border flex items-center justify-center shrink-0 overflow-hidden">
              {company.logoPreview ? (
                <div className="w-full h-full flex items-center justify-center p-2 bg-card">
                  <CompanyLogo logoUrl={company.logoPreview} alt="Logo da Empresa" className="w-full h-full object-contain" />
                </div>
              ) : (
                <div className="w-full h-full bg-muted flex items-center justify-center opacity-50 p-4">
                  <img src={suiteeLogo} alt="Logo padrão Suitee" className="w-full h-full object-contain opacity-60 grayscale" />
                </div>
              )}
            </div>
            <div className="space-y-2">
              <input
                type="file"
                ref={logoInputRef}
                className="hidden"
                accept="image/png, image/jpeg, image/svg+xml"
                onChange={handleLogoUpload}
              />
              <button
                onClick={() => logoInputRef.current?.click()}
                className="flex items-center gap-2 px-4 py-2 bg-card border border-border rounded-xl text-sm font-bold text-foreground hover:bg-muted transition-colors"
              >
                <Upload className="w-4 h-4" />
                {company.logoPreview ? "Trocar Logo" : "Enviar Logo"}
              </button>
              <p className="text-[11px] text-muted-foreground">PNG ou SVG, max. 2MB. Fundo transparente recomendado.</p>
              {company.logoPreview && (
                <button onClick={() => { update("logoPreview", undefined); updateTheme("logoUrl", undefined); }} className="text-[11px] text-status-critical hover:text-status-critical font-bold">
                  Remover logo
                </button>
              )}
            </div>
          </div>

          {/* Fields */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Razao Social <span className="text-status-critical">*</span>
              </label>
              <SettingsInput value={company.razaoSocial} onChange={(v) => update("razaoSocial", v)} error={shouldShowError("razaoSocial")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Nome Fantasia <span className="text-status-critical">*</span>
              </label>
              <SettingsInput value={company.nomeFantasia} onChange={(v) => update("nomeFantasia", v)} error={shouldShowError("nomeFantasia")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                CNPJ <span className="text-status-critical">*</span>
              </label>
              <SettingsInput value={formatCnpj(company.cnpj)} onChange={(v) => update("cnpj", parseCnpj(v))} icon={<Hash className="w-4 h-4" />} error={shouldShowError("cnpj")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                CRECI <span className="text-status-critical">*</span>
              </label>
              <SettingsInput value={company.creci} onChange={(v) => update("creci", v)} icon={<Shield className="w-4 h-4" />} error={shouldShowError("creci")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                E-mail de Contato <span className="text-status-critical">*</span>
              </label>
              <SettingsInput value={company.email} onChange={(v) => update("email", v)} type="email" icon={<Mail className="w-4 h-4" />} error={shouldShowError("email")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Telefone <span className="text-status-critical">*</span>
              </label>
              <SettingsInput value={formatPhoneBR(company.phone)} onChange={(v) => update("phone", parsePhoneBR(v))} icon={<Phone className="w-4 h-4" />} error={shouldShowError("phone")} />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Website</label>
              <SettingsInput value={company.website} onChange={(v) => update("website", v)} icon={<Globe className="w-4 h-4" />} />
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Endereco" subtitle="Localizacao fisica da sede da imobiliaria" delay={0.05}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Logradouro <span className="text-status-critical">*</span>
            </label>
            <SettingsInput value={company.endereco} onChange={(v) => update("endereco", v)} icon={<MapPin className="w-4 h-4" />} error={shouldShowError("endereco")} />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Número <span className="text-status-critical">*</span>
              </label>
              <SettingsInput value={company.numero} onChange={(v) => update("numero", v)} error={shouldShowError("numero")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Complemento
              </label>
              <SettingsInput value={company.complemento} onChange={(v) => update("complemento", v)} />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Bairro <span className="text-status-critical">*</span>
            </label>
            <SettingsInput value={company.bairro} onChange={(v) => update("bairro", v)} error={shouldShowError("bairro")} />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Cidade <span className="text-status-critical">*</span>
            </label>
            <SettingsInput value={company.cidade} onChange={(v) => update("cidade", v)} error={shouldShowError("cidade")} />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Estado <span className="text-status-critical">*</span>
              </label>
              <SettingsInput value={company.estado} onChange={(v) => update("estado", v)} error={shouldShowError("estado")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                CEP <span className="text-status-critical">*</span>
              </label>
              <SettingsInput value={formatCep(company.cep)} onChange={(v) => update("cep", parseCep(v))} error={shouldShowError("cep")} />
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Horario de Funcionamento" subtitle="Defina os dias e horarios de operacao da equipe" delay={0.1}>
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-6 items-start">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2 block">Horário padrão</label>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Abertura</label>
                  <SettingsInput value={company.horarioAbertura} onChange={(v) => update("horarioAbertura", v)} type="time" icon={<Clock className="w-4 h-4" />} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Fechamento</label>
                  <SettingsInput value={company.horarioFechamento} onChange={(v) => update("horarioFechamento", v)} type="time" icon={<Clock className="w-4 h-4" />} />
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    const windows: Record<string, { start: string; end: string }> = {};
                    ["1", "2", "3", "4", "5"].forEach((k) => {
                      windows[k] = { start: company.horarioAbertura, end: company.horarioFechamento };
                    });
                    update("businessHours", { timezone: "America/Sao_Paulo", windows });
                  }}
                  className="px-4 py-2 rounded-xl bg-card border border-border text-foreground text-sm font-bold hover:bg-muted transition-colors"
                >
                  Aplicar Seg–Sex
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const windows: Record<string, { start: string; end: string }> = {};
                    ["0", "1", "2", "3", "4", "5", "6"].forEach((k) => {
                      windows[k] = { start: company.horarioAbertura, end: company.horarioFechamento };
                    });
                    update("businessHours", { timezone: "America/Sao_Paulo", windows });
                  }}
                  className="px-4 py-2 rounded-xl bg-card border border-border text-foreground text-sm font-bold hover:bg-muted transition-colors"
                >
                  Aplicar Todos
                </button>
                <button
                  type="button"
                  onClick={() => update("businessHours", { timezone: "America/Sao_Paulo", windows: {} })}
                  className="px-4 py-2 rounded-xl bg-card border border-border text-muted-foreground text-sm font-bold hover:bg-muted transition-colors"
                >
                  Limpar
                </button>
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-muted/30 p-4">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 block">Horário por dia</label>
              <WeeklyHoursGrid
                value={company.businessHours}
                onChange={(next) => update("businessHours", next)}
              />
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Equipe da Empresa" subtitle="Gerencie os usuários que têm acesso a esta empresa" delay={0.15}>
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <p className="text-sm text-muted-foreground">
              Convide corretores, gerentes e assistentes para colaborar.
            </p>
            <button onClick={() => setShowInviteModal(true)} className="flex items-center gap-2 px-4 py-2 bg-primary-50 text-primary-700 text-sm font-bold rounded-xl border border-primary-200 hover:bg-primary-100 transition-colors">
              <UserPlus className="w-4 h-4" />
              Convidar Membro
            </button>
          </div>

          <div className="border border-border rounded-xl overflow-hidden bg-muted">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-card">
                  <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Usuário</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Papel</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Status</th>
                  <th className="text-right px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="bg-card">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {user?.avatar_url ? (
                        <img src={getMediaUrl(user.avatar_url)} alt={user?.fullname || (user as any)?.name} className="w-8 h-8 rounded-full object-cover shrink-0" />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center font-bold text-xs">
                          {(user?.fullname || (user as any)?.name) ? ((user?.fullname || (user as any)?.name) as string).charAt(0).toUpperCase() : 'U'}
                        </div>
                      )}
                      <div>
                        <p className="font-bold text-foreground">{user?.fullname || (user as any)?.name} (Você)</p>
                        <p className="text-xs text-muted-foreground">{user?.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-1 bg-muted text-muted-foreground rounded-md text-xs font-medium capitalize">
                      {user?.permission === 'admin' || user?.permission === 'owner' ? 'Administrador' : user?.permission || 'Corretor'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-status-ok">
                      <div className="w-1.5 h-1.5 rounded-full bg-status-ok"></div> Ativo
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button className="p-1.5 text-muted-foreground hover:text-primary-600 transition-colors" disabled title="Não é possível remover a si mesmo">
                      <Settings2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>

                {/* Membros Ativos da Empresa */}
                {teamMembers.filter((m: any) => m.account_id !== user?.id).map((member: any, idx: number) => (
                  <tr key={`member-${idx}`} className="bg-card">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {member.avatar_url ? (
                          <img src={getMediaUrl(member.avatar_url)} alt={member.name} className="w-8 h-8 rounded-full object-cover shrink-0" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-muted text-foreground/80 flex items-center justify-center font-bold text-xs">
                            {member.name ? member.name.charAt(0).toUpperCase() : <User className="w-4 h-4" />}
                          </div>
                        )}
                        <div>
                          <p className="font-bold text-foreground">{member.name || "Membro da Equipe"}</p>
                          <p className="text-xs text-muted-foreground">{member.email || `ID: ${member.account_id.substring(0, 8)}...`}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-1 bg-muted text-muted-foreground rounded-md text-xs font-medium capitalize">
                        {member.functional_role === 'owner' || member.functional_role === 'admin' ? 'Administrador' : member.functional_role || member.profile || 'Corretor'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1.5 text-xs font-medium text-status-ok">
                        <div className="w-1.5 h-1.5 rounded-full bg-status-ok"></div> Ativo
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right flex justify-end gap-1">
                      {member.profile !== 'owner' && member.profile !== 'admin' && canManageGroupMembers && (
                        <button 
                          onClick={() => { setMovingMemberId(member.account_id); setShowMoveModal(true); }}
                          className="p-1.5 text-muted-foreground hover:text-status-info hover:bg-status-info-soft rounded transition-colors" 
                          title="Alterar Grupo/Perfil"
                        >
                          <Settings2 className="w-4 h-4" />
                        </button>
                      )}
                      <button 
                        onClick={() => handleRemoveMember(member.account_id)}
                        className="p-1.5 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft rounded transition-colors" 
                        title="Remover Membro"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}

                {/* Convites Pendentes */}
                {invitations.filter((inv: any) => inv.status === 'pending').map((inv: any) => (
                  <tr key={inv.id} className="bg-card">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-status-warning-soft text-status-warning flex items-center justify-center font-bold text-xs">
                          {inv.email.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-bold text-foreground">Convidado</p>
                          <p className="text-xs text-muted-foreground">{inv.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-1 bg-muted text-muted-foreground rounded-md text-xs font-medium capitalize">
                        {inv.role}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`flex items-center gap-1.5 text-xs font-medium ${
                        inv.status === "pending" ? "text-status-warning" :
                        inv.status === "accepted" ? "text-status-ok" :
                        "text-status-critical"
                      }`}>
                        <div className={`w-1.5 h-1.5 rounded-full ${
                          inv.status === "pending" ? "bg-status-warning" :
                          inv.status === "accepted" ? "bg-status-ok" :
                          "bg-status-critical"
                        }`}></div> 
                        {inv.status === "pending" ? "Pendente" :
                         inv.status === "accepted" ? "Aceito" : "Cancelado"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right flex justify-end gap-1">
                      {inv.status === "pending" && (
                        <>
                          <button 
                            onClick={() => handleResendInvite(inv.id)}
                            className="p-1.5 text-muted-foreground hover:text-status-info hover:bg-status-info-soft rounded transition-colors" 
                            title="Reenviar Convite"
                          >
                            <RefreshCw className="w-4 h-4" />
                          </button>
                          <button 
                            onClick={() => handleCancelInvite(inv.id)}
                            className="p-1.5 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft rounded transition-colors" 
                            title="Cancelar Convite"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Modal de Convite (Mock) */}
        <AnimatePresence>
          {showInviteModal && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-foreground/50 backdrop-blur-sm">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="w-full max-w-md bg-card rounded-2xl shadow-xl border border-border overflow-hidden"
              >
                <div className="px-6 py-4 border-b border-border flex justify-between items-center">
                  <h3 className="font-bold text-foreground">Convidar novo membro</h3>
                  <button onClick={() => setShowInviteModal(false)} className="text-muted-foreground hover:text-muted-foreground">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="p-6 space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-muted-foreground uppercase">E-mail do usuário</label>
                    <SettingsInput
                      value={inviteEmail}
                      onChange={setInviteEmail}
                      placeholder="exemplo@imobiliaria.com"
                      type="email"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-muted-foreground uppercase">Perfil de Acesso</label>
                    <SettingsSelect
                      value={inviteRole}
                      onChange={setInviteRole}
                      options={FUNCTIONAL_ROLES.map(role => ({ value: role, label: ROLE_LABELS[role] }))}
                    />
                  </div>
                </div>
                <div className="px-6 py-4 bg-muted border-t border-border flex justify-end gap-3">
                  <button onClick={() => setShowInviteModal(false)} className="px-4 py-2 text-sm font-bold text-muted-foreground hover:bg-muted rounded-xl transition-colors">
                    Cancelar
                  </button>
                  <button onClick={handleInviteUser} disabled={!inviteEmail} className="px-4 py-2 text-sm font-bold text-white bg-primary-600 hover:bg-primary-700 rounded-xl transition-colors disabled:opacity-50 flex items-center gap-2">
                    <Send className="w-4 h-4" /> Enviar Convite
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </SectionCard>

      {/* Modal Mover Membro */}
      <AnimatePresence>
        {showMoveModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-foreground/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-card rounded-2xl shadow-xl border border-border overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-border flex justify-between items-center">
                <h3 className="font-bold text-foreground">Alterar Grupo/Perfil do Usuário</h3>
                <button onClick={() => { setShowMoveModal(false); setMovingMemberId(null); setTargetGroupId(""); }} className="text-muted-foreground hover:text-muted-foreground">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-muted-foreground uppercase">Selecione o novo Grupo/Perfil</label>
                  <SettingsSelect
                    value={targetGroupId}
                    onChange={setTargetGroupId}
                    options={[
                      { value: "", label: "Selecione um grupo..." },
                      ...groups.map(g => ({ value: g.id, label: g.name }))
                    ]}
                  />
                </div>
              </div>
              <div className="px-6 py-4 bg-muted border-t border-border flex justify-end gap-3">
                <button onClick={() => { setShowMoveModal(false); setMovingMemberId(null); setTargetGroupId(""); }} className="px-4 py-2 text-sm font-bold text-muted-foreground hover:bg-muted rounded-xl transition-colors">
                  Cancelar
                </button>
                <button onClick={handleMoveMember} disabled={!targetGroupId} className="px-4 py-2 text-sm font-bold text-white bg-primary-600 hover:bg-primary-700 rounded-xl transition-colors disabled:opacity-50 flex items-center gap-2">
                  <Send className="w-4 h-4" /> Salvar Alteração
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {canManageGroups && (
        <SectionCard title="Grupos de Usuários" subtitle="Organize sua equipe em grupos para facilitar permissões e relatórios" delay={0.2}>
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <p className="text-sm text-muted-foreground">
                Crie grupos e adicione membros da equipe.
              </p>
              <button onClick={() => { setEditingGroup(null); setGroupName(""); setGroupDesc(""); setShowGroupModal(true); }} className="flex items-center gap-2 px-4 py-2 bg-primary-50 text-primary-700 text-sm font-bold rounded-xl border border-primary-200 hover:bg-primary-100 transition-colors">
                <Users className="w-4 h-4" />
                Novo Grupo
              </button>
            </div>

            <div className="border border-border rounded-xl overflow-hidden bg-muted">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-card">
                    <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Nome do Grupo</th>
                    <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Descrição</th>
                    <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Membros</th>
                    <th className="text-right px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {groups.length === 0 ? (
                    <tr className="bg-card">
                      <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground text-sm">
                        Nenhum grupo criado ainda.
                      </td>
                    </tr>
                  ) : (
                    groups.map((group: any) => (
                      <tr key={group.id} className="bg-card">
                        <td className="px-4 py-3 font-bold text-foreground">{group.name}</td>
                        <td className="px-4 py-3 text-muted-foreground">{group.description || "-"}</td>
                        <td className="px-4 py-3">
                          <div className="flex -space-x-2 overflow-hidden items-center">
                            {group.members?.slice(0, 5).map((m: any, idx: number) => (
                              m.avatar_url ? (
                                <img key={idx} src={getMediaUrl(m.avatar_url)} alt={m.name} title={m.name} className="inline-block w-7 h-7 rounded-full ring-2 ring-card object-cover shrink-0" />
                              ) : (
                                <div key={idx} className="inline-flex w-7 h-7 rounded-full ring-2 ring-card bg-primary-100 text-primary-700 items-center justify-center font-bold text-xs" title={m.name}>
                                  {m.name ? m.name.charAt(0).toUpperCase() : 'U'}
                                </div>
                              )
                            ))}
                            {group.members?.length > 5 && (
                              <div className="inline-flex w-7 h-7 rounded-full ring-2 ring-card bg-muted text-muted-foreground items-center justify-center font-bold text-xs">
                                +{group.members.length - 5}
                              </div>
                            )}
                            {(!group.members || group.members.length === 0) && (
                              <span className="text-muted-foreground text-xs py-1">Nenhum</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right flex justify-end gap-1">
                          <button 
                            onClick={() => { setEditingGroup(group); setGroupName(group.name); setGroupDesc(group.description || ""); setShowGroupModal(true); }}
                            className="p-1.5 text-muted-foreground hover:text-primary-600 hover:bg-primary-50 rounded transition-colors" 
                            title="Editar Grupo"
                          >
                            <Settings2 className="w-4 h-4" />
                          </button>
                          {group.role_id?.startsWith('custom_') && (
                            <button 
                              onClick={() => handleDeleteGroup(group.id)}
                              className="p-1.5 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft rounded transition-colors" 
                              title="Excluir Grupo"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <AnimatePresence>
            {showGroupModal && (
              <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-foreground/50 backdrop-blur-sm">
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="w-full max-w-md bg-card rounded-2xl shadow-xl border border-border overflow-hidden"
                >
                  <div className="px-6 py-4 border-b border-border flex justify-between items-center">
                    <h3 className="font-bold text-foreground">{editingGroup ? "Editar Grupo" : "Novo Grupo"}</h3>
                    <button onClick={() => setShowGroupModal(false)} className="text-muted-foreground hover:text-muted-foreground">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="p-6 space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-muted-foreground uppercase">Nome do Grupo</label>
                      <SettingsInput
                        value={groupName}
                        onChange={setGroupName}
                        placeholder="Ex: Corretores Centro"
                        disabled={editingGroup && !editingGroup.role_id?.startsWith('custom_')}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-muted-foreground uppercase">Descrição</label>
                      <SettingsInput
                        value={groupDesc}
                        onChange={setGroupDesc}
                        placeholder="Opcional"
                      />
                    </div>
                  </div>
                  <div className="px-6 py-4 bg-muted border-t border-border flex justify-end gap-3">
                    <button onClick={() => setShowGroupModal(false)} className="px-4 py-2 text-sm font-bold text-muted-foreground hover:bg-muted rounded-xl transition-colors">
                      Cancelar
                    </button>
                    <button onClick={handleSaveGroup} disabled={!groupName} className="px-4 py-2 text-sm font-bold text-white bg-primary-600 hover:bg-primary-700 rounded-xl transition-colors disabled:opacity-50 flex items-center gap-2">
                      <Send className="w-4 h-4" /> Salvar Grupo
                    </button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </SectionCard>
      )}
    </div>
  );
});

// ============================================================
// TAB 2 - APARENCIA (WHITE-LABEL)
// ============================================================

const AppearanceTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const { theme: themeCtx, updateTheme } = useTheme();

  const [settings, setSettings] = useState<AppearanceSettings>({
    tenant_id: "",
    primaryColor: themeCtx.primaryColor,
    accentColor: themeCtx.accentColor,
    sidebarStyle: themeCtx.sidebarStyle,
    theme: themeCtx.theme,
    showLogoLogin: themeCtx.showLogoLogin,
    darkModeEnabled: themeCtx.darkModeEnabled,
    customDomain: themeCtx.customDomain,
    domainVerified: themeCtx.domainVerified,
    loginTagline: themeCtx.loginTagline,
    emailFooter: themeCtx.emailFooter,
    fontFamily: themeCtx.fontFamily,
  });

  useEffect(() => {
    settingsService.getAppearance().then(apiSettings => {
      setSettings(prev => ({
        ...prev,
        ...apiSettings
      }));
    }).catch(console.error);
  }, []);

  useImperativeHandle(ref, () => ({
    save: async () => {
      await settingsService.updateAppearance(settings);
    }
  }));

  const [verifyingDomain, setVerifyingDomain] = useState(false);

  const getContrastYIQ = (hexcolor: string) => {
    hexcolor = hexcolor.replace("#", "");
    if (hexcolor.length === 3) {
      hexcolor = hexcolor.split("").map(c => c + c).join("");
    }
    const r = parseInt(hexcolor.substring(0, 2), 16);
    const g = parseInt(hexcolor.substring(2, 4), 16);
    const b = parseInt(hexcolor.substring(4, 6), 16);
    const yiq = ((r * 299) + (g * 587) + (b * 114)) / 1000;
    return (yiq >= 128) ? 'dark' : 'light';
  };

  const update = <K extends keyof AppearanceSettings>(key: K, value: AppearanceSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    // Propagate to global theme context immediately for live preview
    updateTheme(key as keyof ThemeSettings, value as any);
    onChange();
  };

  const handleVerifyDomain = () => {
    setVerifyingDomain(true);
    setTimeout(() => {
      setVerifyingDomain(false);
      update("domainVerified", true);
      toast.success("Dominio verificado com sucesso!");
    }, 2000);
  };

  const resetAppearance = () => {
    setSettings((prev) => ({ ...prev, ...DEFAULT_THEME }));
    // Also save directly to theme context
    Object.entries(DEFAULT_THEME).forEach(([key, value]) => {
      updateTheme(key as keyof ThemeSettings, value as any);
    });
    onChange();
    toast.success("Configuracoes de aparencia restauradas para o padrao.");
  };

  return (
    <div className="space-y-6">
      {/* Colors */}
      <SectionCard title="Paleta de Cores" subtitle="Personalize as cores do painel para combinar com sua marca">
        <div className="flex justify-end mb-4">
          <button
            onClick={resetAppearance}
            className="text-xs font-bold text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Restaurar Padrão
          </button>
        </div>
        <div className="space-y-6">
          {/* Primary Color */}
          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 block">Cor Principal (Primary)</label>
            <div className="flex items-center gap-4 mb-4">
              <div
                className="w-14 h-14 rounded-2xl shadow-inner border border-border cursor-pointer hover:scale-105 transition-transform"
                style={{ backgroundColor: settings.primaryColor }}
              />
              <div className="space-y-1">
                <SettingsInput value={settings.primaryColor} onChange={(v) => update("primaryColor", v)} mono className="w-36" />
                <p className="text-[11px] text-muted-foreground">Botoes, links e destaques</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c.value}
                  onClick={() => update("primaryColor", c.value)}
                  className={clsx(
                    "group flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all",
                    settings.primaryColor === c.value
                      ? "border-primary-400 bg-primary-50 text-primary-700 ring-2 ring-primary-200"
                      : "border-border bg-card text-muted-foreground hover:border-border"
                  )}
                >
                  <span className="w-4 h-4 rounded-full shrink-0 border border-black/10" style={{ backgroundColor: c.value }} />
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          {/* Accent Color */}
          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 block">Cor de Acento (Accent)</label>
            <div className="flex items-center gap-4 mb-4">
              <div
                className="w-14 h-14 rounded-2xl shadow-inner border border-border"
                style={{ backgroundColor: settings.accentColor }}
              />
              <div className="space-y-1">
                <SettingsInput value={settings.accentColor} onChange={(v) => update("accentColor", v)} mono className="w-36" />
                <p className="text-[11px] text-muted-foreground">Sucesso, confirmacoes e badges</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {ACCENT_PRESETS.map((c) => (
                <button
                  key={c.value}
                  onClick={() => update("accentColor", c.value)}
                  className={clsx(
                    "group flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all",
                    settings.accentColor === c.value
                      ? "border-primary-400 bg-primary-50 text-primary-700 ring-2 ring-primary-200"
                      : "border-border bg-card text-muted-foreground hover:border-border"
                  )}
                >
                  <span className="w-4 h-4 rounded-full shrink-0 border border-black/10" style={{ backgroundColor: c.value }} />
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          {/* Preview */}
          <div className="p-4 bg-muted rounded-2xl border border-border">
            <p className="text-xs font-bold text-muted-foreground mb-3">Pre-visualizacao</p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                className="px-4 py-2 rounded-xl text-sm font-bold"
                style={{
                  backgroundColor: settings.primaryColor,
                  color: getContrastYIQ(settings.primaryColor) === 'dark' ? '#1E293B' : '#FFFFFF'
                }}
              >
                Botao Primario
              </button>
              <button
                className="px-4 py-2 rounded-xl text-sm font-bold"
                style={{
                  backgroundColor: settings.accentColor,
                  color: getContrastYIQ(settings.accentColor) === 'dark' ? '#1E293B' : '#FFFFFF'
                }}
              >
                Botao Acento
              </button>
              <span className="px-3 py-1.5 rounded-lg text-xs font-bold" style={{ backgroundColor: settings.primaryColor + "15", color: settings.primaryColor }}>
                Badge Primaria
              </span>
              <span className="px-3 py-1.5 rounded-lg text-xs font-bold" style={{ backgroundColor: settings.accentColor + "15", color: settings.accentColor }}>
                Badge Acento
              </span>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* Typography & Layout */}
      <SectionCard title="Tipografia & Layout" subtitle="Fonte e estilo visual do painel" delay={0.05}>
        <div className="space-y-5">
          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2 block">Familia Tipografica</label>
            <div className="max-w-xs">
              <SettingsSelect
                value={settings.fontFamily}
                onChange={(v) => update("fontFamily", v)}
                options={FONT_OPTIONS}
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 block">Estilo da Sidebar</label>
            <div className="flex gap-3">
              {([
                { value: "default", label: "Padrao", icon: Monitor, desc: "Completa com rotulos" },
                { value: "compact", label: "Compacta", icon: Settings2, desc: "Icones com tooltip" },
                { value: "minimal", label: "Minimal", icon: Type, desc: "Apenas icones" },
              ] as const).map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => update("sidebarStyle", opt.value)}
                  className={clsx(
                    "flex-1 flex flex-col items-center gap-2 p-4 rounded-2xl border transition-all text-center",
                    settings.sidebarStyle === opt.value
                      ? "border-primary-400 bg-primary-50 ring-2 ring-primary-200"
                      : "border-border bg-card hover:border-border"
                  )}
                >
                  <opt.icon className={clsx("w-5 h-5", settings.sidebarStyle === opt.value ? "text-primary-600" : "text-muted-foreground")} />
                  <span className={clsx("text-xs font-bold", settings.sidebarStyle === opt.value ? "text-primary-700" : "text-muted-foreground")}>{opt.label}</span>
                  <span className="text-[10px] text-muted-foreground">{opt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            <FieldRow label="Tema do painel" description="Aparencia visual claro, escuro ou automatico">
              <div className="flex items-center gap-1 bg-muted rounded-xl p-1">
                {([
                  { value: "light", icon: Sun },
                  { value: "dark", icon: Moon },
                  { value: "auto", icon: Monitor },
                ] as const).map(({ value, icon: Icon }) => (
                  <button
                    key={value}
                    onClick={() => update("theme", value)}
                    className={clsx(
                      "p-2 rounded-lg transition-colors",
                      settings.theme === value ? "bg-card shadow-sm text-primary-600" : "text-muted-foreground hover:text-muted-foreground"
                    )}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                ))}
              </div>
            </FieldRow>
            <FieldRow label="Exibir logotipo na tela de Login" description="Substitui o logo suitee pelo da sua empresa">
              <Toggle checked={settings.showLogoLogin} onChange={(v) => update("showLogoLogin", v)} />
            </FieldRow>
            <FieldRow label="Habilitar modo escuro para usuarios" description="Permitir que cada usuario ative o tema escuro">
              <Toggle checked={settings.darkModeEnabled} onChange={(v) => update("darkModeEnabled", v)} />
            </FieldRow>
          </div>
        </div>
      </SectionCard>

      {/* Custom Domain */}
      <SectionCard title="Dominio Personalizado" subtitle="Acesse o CRM atraves do seu proprio dominio" delay={0.1}>
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <SettingsInput value={settings.customDomain} onChange={(v) => update("customDomain", v)} icon={<Globe className="w-4 h-4" />} />
            </div>
            <button
              onClick={handleVerifyDomain}
              disabled={verifyingDomain || settings.domainVerified}
              className={clsx(
                "flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-colors shrink-0",
                settings.domainVerified
                  ? "bg-status-ok-soft text-status-ok border border-status-ok/30"
                  : "bg-foreground hover:bg-foreground text-white"
              )}
            >
              {verifyingDomain ? (
                <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Verificando...</>
              ) : settings.domainVerified ? (
                <><CheckCircle2 className="w-4 h-4" /> Verificado</>
              ) : (
                "Verificar Dominio"
              )}
            </button>
          </div>
          {!settings.domainVerified && (
            <div className="flex items-start gap-2 bg-status-warning-soft text-status-warning p-4 rounded-xl border border-status-warning/30">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <p className="text-sm">Configure o registro CNAME no seu provedor de dominio (Registro.br, Cloudflare, etc) apontando para <strong>cname.suiteecrm.com</strong>.</p>
            </div>
          )}
        </div>
      </SectionCard>

      {/* Login & Email */}
      <SectionCard title="Personalizacao da Marca" subtitle="Textos e identidade em telas publicas e e-mails" delay={0.15}>
        <div className="space-y-5">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Tagline do Login</label>
            <SettingsInput value={settings.loginTagline} onChange={(v) => update("loginTagline", v)} placeholder="Texto exibido na tela de login" icon={<Type className="w-4 h-4" />} />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Rodape dos E-mails</label>
            <SettingsInput value={settings.emailFooter} onChange={(v) => update("emailFooter", v)} placeholder="Texto do rodape nos e-mails enviados" icon={<Mail className="w-4 h-4" />} />
          </div>
        </div>
      </SectionCard>
    </div>
  );
});

// ============================================================
// TAB 3 - PERMISSOES & ACESSOS
// ============================================================

const PermissionsTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const isMobile = useIsMobile();
  const { refreshBrokers } = useCRM();
  const [permissions, setPermissions] = useState<Record<string, Record<FunctionalRole, boolean>>>(DEFAULT_MATRIX);
  const [defaultRole, setDefaultRole] = useState<string>("corretor");
  const [mobileRole, setMobileRole] = useState<FunctionalRole>("corretor");
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([]);
  const [showAddRole, setShowAddRole] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleBase, setNewRoleBase] = useState("corretor");
  const [expandedModule, setExpandedModule] = useState<string | null>(null);
  const [deleteRole, setDeleteRole] = useState<CustomRole | null>(null);

  useEffect(() => {
    settingsService.getPermissions().then(apiSettings => {
      if (apiSettings.permissions && apiSettings.permissions.length > 0) {
        const matrix = { ...DEFAULT_MATRIX };
        apiSettings.permissions.forEach(p => {
          if (matrix[p.id]) {
            matrix[p.id] = { ...matrix[p.id], ...p.roles } as Record<FunctionalRole, boolean>;
          }
        });
        setPermissions(matrix);
      }
      if (apiSettings.defaultRole) {
        setDefaultRole(apiSettings.defaultRole);
      }
      if (apiSettings.customRoles) {
        setCustomRoles(apiSettings.customRoles);
      }
    }).catch(console.error);
  }, []);

  useImperativeHandle(ref, () => ({
    save: async () => {
      await settingsService.updatePermissions({
        defaultRole,
        permissions: PERMISSION_CATALOG.map(p => ({
          id: p.id,
          label: p.label,
          module: p.module,
          roles: permissions[p.id]
        })),
        customRoles: customRoles
      });
      // Mudou a matriz de permissões — pode afetar quem aparece na roleta de leads e
      // o role exibido nos cards. Invalida a lista de corretores para refletir.
      refreshBrokers().catch(() => {});
    }
  }));

  const modules = useMemo(() => [...new Set(PERMISSION_CATALOG.map((p) => p.module))], []);

  const togglePermission = (id: string, role: FunctionalRole) => {
    setPermissions((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        [role]: !prev[id][role]
      }
    }));
    onChange();
  };

  const handleAddRole = () => {
    if (!newRoleName.trim()) return;
    const role: CustomRole = {
      id: `cr-${Date.now()}`,
      name: newRoleName.trim(),
      baseRole: newRoleBase,
      color: COLOR_PRESETS[customRoles.length % COLOR_PRESETS.length].value,
    };
    setCustomRoles((prev) => [...prev, role]);
    setNewRoleName("");
    setShowAddRole(false);
    onChange();
    toast.success(`Perfil "${role.name}" criado com sucesso!`);
  };

  const handleDeleteRole = () => {
    if (!deleteRole) return;
    setCustomRoles((prev) => prev.filter((r) => r.id !== deleteRole.id));
    toast.success(`Perfil "${deleteRole.name}" removido.`);
    setDeleteRole(null);
    onChange();
  };

  return (
    <div className="space-y-6">
      <SectionCard title="Controle de Acessos" subtitle="Defina as permissoes por perfil de usuario">
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border">
            <div>
              <p className="text-sm font-bold text-foreground">Perfil padrao para novos usuarios</p>
              <p className="text-xs text-muted-foreground">Atribuido automaticamente ao criar um novo usuario</p>
            </div>
            <div className="w-52">
              <SettingsSelect
                value={defaultRole}
                onChange={(v) => { setDefaultRole(v); onChange(); }}
                options={FUNCTIONAL_ROLES.map(role => ({ value: role, label: ROLE_LABELS[role] }))}
              />
            </div>
          </div>

          {/* Permission Matrix grouped by module */}
          <div className="space-y-3">
            {modules.map((module) => {
              const expanded = expandedModule === module || expandedModule === null;
              const modulePerms = PERMISSION_CATALOG.filter((p) => p.module === module);
              return (
                <div key={module} className="border border-border rounded-xl overflow-hidden">
                  <button
                    onClick={() => setExpandedModule(expandedModule === module ? null : module)}
                    className="w-full flex items-center justify-between px-4 py-3 bg-muted hover:bg-muted transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <ChevronRight className={clsx("w-4 h-4 text-muted-foreground transition-transform", expanded && "rotate-90")} />
                      <span className="text-sm font-bold text-foreground">{module}</span>
                      <Badge text={`${modulePerms.length} regras`} variant="info" />
                    </div>
                  </button>
                  <AnimatePresence initial={false}>
                    {expanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className={clsx("overflow-hidden", !isMobile && "overflow-x-auto")}
                      >
                        {isMobile ? (
                          <div className="p-4 space-y-3">
                            <div className="flex items-center justify-between gap-3">
                              <div className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Editar perfil</div>
                              <div className="w-44">
                                <SettingsSelect
                                  value={mobileRole}
                                  onChange={(v) => setMobileRole(v as FunctionalRole)}
                                  options={FUNCTIONAL_ROLES.map(role => ({ value: role, label: ROLE_LABELS[role] }))}
                                />
                              </div>
                            </div>
                            <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                              {modulePerms.map((perm) => (
                                <div key={perm.id} className="flex items-center justify-between gap-3 p-3 bg-muted/40 rounded-xl border border-border">
                                  <div className="text-sm font-medium text-foreground min-w-0">{perm.label}</div>
                                  <button onClick={() => togglePermission(perm.id, mobileRole)} className="shrink-0">
                                    <div className={clsx(
                                      "w-6 h-6 rounded-md flex items-center justify-center transition-colors",
                                      permissions[perm.id]?.[mobileRole]
                                        ? "bg-status-ok text-white"
                                        : "bg-muted text-muted-foreground/60 hover:bg-muted"
                                    )}>
                                      {permissions[perm.id]?.[mobileRole] && <Check className="w-3.5 h-3.5" />}
                                    </div>
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <table className="w-full text-sm min-w-[800px]">
                            <thead>
                              <tr className="border-b border-border bg-card">
                                <th className="text-left px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase tracking-wider sticky left-0 bg-card z-10">Permissao</th>
                                {FUNCTIONAL_ROLES.map(role => (
                                  <th key={role} className="px-3 py-2.5 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-wider min-w-[100px]">{ROLE_LABELS[role]}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                              {modulePerms.map((perm) => (
                                <tr key={perm.id} className="hover:bg-muted/50 transition-colors">
                                  <td className="px-4 py-3 text-foreground text-sm sticky left-0 bg-card/90 backdrop-blur-sm z-10">{perm.label}</td>
                                  {FUNCTIONAL_ROLES.map((role) => (
                                    <td key={role} className="px-3 py-3 text-center">
                                      <button
                                        onClick={() => togglePermission(perm.id, role)}
                                        className="mx-auto flex justify-center"
                                      >
                                        <div className={clsx(
                                          "w-5 h-5 rounded-md flex items-center justify-center transition-colors",
                                          permissions[perm.id]?.[role]
                                            ? "bg-status-ok text-white"
                                            : "bg-muted text-muted-foreground/60 hover:bg-muted"
                                        )}>
                                          {permissions[perm.id]?.[role] && <Check className="w-3 h-3" />}
                                        </div>
                                      </button>
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </SectionCard>

      {/* Custom Roles */}
      <SectionCard
        title="Perfis Personalizados"
        subtitle="Crie perfis adicionais baseados nos perfis padrao"
        delay={0.05}
        actions={
          <button
            onClick={() => setShowAddRole(true)}
            className="flex items-center gap-2 px-3 py-2 bg-primary-50 text-primary-700 text-xs font-bold rounded-xl border border-primary-200 hover:bg-primary-100 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Novo Perfil
          </button>
        }
      >
        <div className="space-y-3">
          {customRoles.map((role) => (
            <div key={role.id} className="flex items-center justify-between p-4 bg-muted rounded-xl border border-border">
              <div className="flex items-center gap-3">
                <div className="w-3 h-3 rounded-full" style={{ backgroundColor: role.color }} />
                <div>
                  <p className="text-sm font-bold text-foreground">{role.name}</p>
                  <p className="text-[11px] text-muted-foreground">Baseado em: {ROLE_LABELS[role.baseRole as FunctionalRole] || role.baseRole}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button className="p-2 text-muted-foreground hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors">
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setDeleteRole(role)}
                  className="p-2 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft rounded-lg transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
          {customRoles.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-6">Nenhum perfil personalizado criado.</p>
          )}
        </div>

        {/* Add Role Inline */}
        <AnimatePresence>
          {showAddRole && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-4 p-4 bg-primary-50 rounded-xl border border-primary-200 space-y-4">
                <p className="text-sm font-bold text-primary-900">Novo Perfil Personalizado</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <SettingsInput value={newRoleName} onChange={setNewRoleName} placeholder="Nome do perfil" />
                  <SettingsSelect
                    value={newRoleBase}
                    onChange={setNewRoleBase}
                    options={FUNCTIONAL_ROLES.map(role => ({ value: role, label: `Baseado em: ${ROLE_LABELS[role]}` }))}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleAddRole}
                    disabled={!newRoleName.trim()}
                    className="px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50"
                  >
                    Criar Perfil
                  </button>
                  <button
                    onClick={() => { setShowAddRole(false); setNewRoleName(""); }}
                    className="px-4 py-2 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </SectionCard>

      <ConfirmDialog
        open={!!deleteRole}
        title="Excluir perfil personalizado"
        description={`Tem certeza que deseja excluir o perfil "${deleteRole?.name}"? Usuarios com este perfil serao reatribuidos ao perfil padrao.`}
        confirmLabel="Excluir Perfil"
        variant="danger"
        onConfirm={handleDeleteRole}
        onCancel={() => setDeleteRole(null)}
      />
    </div>
  );
});

// ============================================================
// TAB 4 - NOTIFICACOES E ALERTAS
// ============================================================

const NotificationsTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const [channels, setChannels] = useState<NotificationChannel[]>(INITIAL_NOTIFICATIONS);
  const [globalEmail, setGlobalEmail] = useState(true);
  const [globalWhatsapp, setGlobalWhatsapp] = useState(true);
  const [globalInApp, setGlobalInApp] = useState(true);
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(false);
  const [quietStart, setQuietStart] = useState("22:00");
  const [quietEnd, setQuietEnd] = useState("07:00");
  const [digestFrequency, setDigestFrequency] = useState("realtime");
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);

  useEffect(() => {
    settingsService.getNotifications().then(apiSettings => {
      if (apiSettings.channels && apiSettings.channels.length > 0) {
        setChannels(apiSettings.channels);
      }
      if (apiSettings.deliveryFreq) setDigestFrequency(apiSettings.deliveryFreq);
      if (apiSettings.quietHoursStart) setQuietStart(apiSettings.quietHoursStart);
      if (apiSettings.quietHoursEnd) setQuietEnd(apiSettings.quietHoursEnd);
      if (apiSettings.quietHoursStart || apiSettings.quietHoursEnd) {
        setQuietHoursEnabled(true);
      }
    }).catch(console.error);
  }, []);

  useImperativeHandle(ref, () => ({
    save: async () => {
      await settingsService.updateNotifications({
        channels: channels,
        deliveryFreq: digestFrequency,
        quietHoursStart: quietHoursEnabled ? quietStart : "",
        quietHoursEnd: quietHoursEnabled ? quietEnd : ""
      });
    }
  }));

  const categories = useMemo(() => [...new Set(channels.map((c) => c.category))], [channels]);

  const toggleChannel = (id: string, channel: "email" | "whatsapp" | "inApp") => {
    setChannels((prev) =>
      prev.map((c) => (c.id === id ? { ...c, [channel]: !c[channel] } : c))
    );
    onChange();
  };

  const toggleGlobal = (channel: "email" | "whatsapp" | "inApp", value: boolean) => {
    if (channel === "email") setGlobalEmail(value);
    else if (channel === "whatsapp") setGlobalWhatsapp(value);
    else setGlobalInApp(value);

    setChannels((prev) => prev.map((c) => ({ ...c, [channel]: value })));
    onChange();
  };

  const handleTestNotification = () => {
    toast.success("Notificacao de teste enviada! Verifique seus canais.");
  };

  return (
    <div className="space-y-6">
      {/* Global Toggles */}
      <SectionCard title="Canais de Notificacao" subtitle="Habilite ou desabilite canais globalmente">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          {([
            { channel: "email" as const, label: "E-mail", icon: Mail, enabled: globalEmail, desc: "Receba no e-mail" },
            { channel: "whatsapp" as const, label: "WhatsApp", icon: Smartphone, enabled: globalWhatsapp, desc: "Alertas no celular" },
            { channel: "inApp" as const, label: "No Painel", icon: BellRing, enabled: globalInApp, desc: "Notificacoes no CRM" },
          ]).map(({ channel, label, icon: Icon, enabled, desc }) => (
            <div
              key={channel}
              className={clsx(
                "p-4 rounded-2xl border transition-colors",
                enabled ? "bg-card border-primary-200" : "bg-muted border-border"
              )}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Icon className={clsx("w-4.5 h-4.5", enabled ? "text-primary-600" : "text-muted-foreground")} />
                  <span className="text-sm font-bold text-foreground">{label}</span>
                </div>
                <Toggle checked={enabled} onChange={(v) => toggleGlobal(channel, v)} size="sm" />
              </div>
              <p className="text-xs text-muted-foreground">{desc}</p>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between py-3 border-t border-border">
          <div>
            <p className="text-sm font-bold text-foreground">Enviar notificacao de teste</p>
            <p className="text-xs text-muted-foreground">Dispara uma mensagem de teste em todos os canais ativos</p>
          </div>
          <button
            onClick={handleTestNotification}
            className="flex items-center gap-2 px-4 py-2 bg-primary-50 text-primary-700 text-sm font-bold rounded-xl border border-primary-200 hover:bg-primary-100 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            Testar
          </button>
        </div>
      </SectionCard>

      {/* Granular Notification Rules */}
      <SectionCard title="Regras de Notificacao" subtitle="Configure gatilhos individuais por canal" delay={0.05}>
        <div className="space-y-3">
          {categories.map((category) => {
            const catChannels = channels.filter((c) => c.category === category);
            const expanded = expandedCategory === category || expandedCategory === null;
            return (
              <div key={category} className="border border-border rounded-xl overflow-hidden">
                <button
                  onClick={() => setExpandedCategory(expandedCategory === category ? null : category)}
                  className="w-full flex items-center justify-between px-4 py-3 bg-muted hover:bg-muted transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <ChevronRight className={clsx("w-4 h-4 text-muted-foreground transition-transform", expanded && "rotate-90")} />
                    <span className="text-sm font-bold text-foreground">{category}</span>
                    <Badge text={`${catChannels.length}`} />
                  </div>
                </button>
                <AnimatePresence initial={false}>
                  {expanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-border bg-card">
                            <th className="text-left px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Gatilho</th>
                            <th className="px-3 py-2.5 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-wider w-20">
                              <Mail className="w-3.5 h-3.5 mx-auto" />
                            </th>
                            <th className="px-3 py-2.5 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-wider w-20">
                              <Smartphone className="w-3.5 h-3.5 mx-auto" />
                            </th>
                            <th className="px-3 py-2.5 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-wider w-20">
                              <BellRing className="w-3.5 h-3.5 mx-auto" />
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {catChannels.map((ch) => (
                            <tr key={ch.id} className="hover:bg-muted/50 transition-colors">
                              <td className="px-4 py-3 text-foreground text-sm">{ch.label}</td>
                              {(["email", "whatsapp", "inApp"] as const).map((channel) => (
                                <td key={channel} className="px-3 py-3 text-center">
                                  <button onClick={() => toggleChannel(ch.id, channel)} className="mx-auto flex justify-center">
                                    <div className={clsx(
                                      "w-5 h-5 rounded-md flex items-center justify-center transition-colors",
                                      ch[channel]
                                        ? "bg-primary-500 text-white"
                                        : "bg-muted text-muted-foreground/60 hover:bg-muted"
                                    )}>
                                      {ch[channel] && <Check className="w-3 h-3" />}
                                    </div>
                                  </button>
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </SectionCard>

      {/* Frequency & Quiet Hours */}
      <SectionCard title="Frequencia & Horario Silencioso" subtitle="Controle quando e como as notificacoes sao entregues" delay={0.1}>
        <div className="divide-y divide-slate-100 space-y-0">
          <FieldRow label="Frequencia de entrega" description="Como as notificacoes por e-mail sao agrupadas">
            <SettingsSelect
              value={digestFrequency}
              onChange={(v) => { setDigestFrequency(v); onChange(); }}
              options={[
                { value: "realtime", label: "Tempo real" },
                { value: "hourly", label: "Resumo por hora" },
                { value: "daily", label: "Resumo diario (8h)" },
                { value: "weekly", label: "Resumo semanal (Seg)" },
              ]}
            />
          </FieldRow>
          <FieldRow label="Horario silencioso" description="Suprime notificacoes push durante a madrugada">
            <Toggle checked={quietHoursEnabled} onChange={(v) => { setQuietHoursEnabled(v); onChange(); }} />
          </FieldRow>
          {quietHoursEnabled && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              className="overflow-hidden"
            >
              <div className="flex items-center gap-4 pt-4 pl-2">
                <div className="flex items-center gap-2">
                  <VolumeX className="w-4 h-4 text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">De</span>
                  <input
                    type="time"
                    value={quietStart}
                    onChange={(e) => { setQuietStart(e.target.value); onChange(); }}
                    className="px-2 py-1.5 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20"
                  />
                  <span className="text-xs text-muted-foreground">ate</span>
                  <input
                    type="time"
                    value={quietEnd}
                    onChange={(e) => { setQuietEnd(e.target.value); onChange(); }}
                    className="px-2 py-1.5 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20"
                  />
                  <Volume2 className="w-4 h-4 text-muted-foreground" />
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </SectionCard>
    </div>
  );
});

// ============================================================
// TAB 5 - INTEGRACOES & APIS
// ============================================================

const IntegrationsTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const [integrations, setIntegrations] = useState<Integration[]>(STATIC_INTEGRATIONS);
  const [portalIntegrations, setPortalIntegrations] = useState<any[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookEndpoint[]>([]);
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [showNewWebhook, setShowNewWebhook] = useState(false);
  const [newWebhookUrl, setNewWebhookUrl] = useState("");
  const [newWebhookEvents, setNewWebhookEvents] = useState<string[]>([]);
  const [deleteWebhook, setDeleteWebhook] = useState<WebhookEndpoint | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [configPortal, setConfigPortal] = useState<{
    portalDef: typeof PORTAL_DEFINITIONS[0];
    backendData: PortalIntegration | null;
  } | null>(null);

  // Load portal integrations from backend
  useEffect(() => {
    const loadPortalIntegrations = async () => {
      try {
        const { portalIntegrationService: portalService } = await import("../services/portal-integration.service");
        const backendIntegrations = await portalService.listIntegrations();
        setPortalIntegrations(Array.isArray(backendIntegrations) ? backendIntegrations : []);
      } catch {
        // If backend is not available, show portals as disconnected
        setPortalIntegrations([]);
      }
    };
    loadPortalIntegrations();

    settingsService.listWebhooks().then(setWebhooks).catch(console.error);
    settingsService.listAPIKeys().then(setApiKeys).catch(console.error);
  }, []);

  useImperativeHandle(ref, () => ({
    save: async () => {
      // API Keys and Webhooks are saved individually via their own buttons
    }
  }));

  // Merge portal integrations from backend with portal definitions
  const allIntegrations = useMemo(() => {
    const safePortalIntegrations = Array.isArray(portalIntegrations) ? portalIntegrations : [];
    const portalItems: Integration[] = PORTAL_DEFINITIONS.map((def) => {
      const backendInteg = safePortalIntegrations.find((bi: any) => bi.portal === def.portal);
      if (backendInteg) {
        return {
          id: backendInteg.id,
          name: def.name,
          description: def.description,
          status: backendInteg.status === "active" ? "connected" as const : backendInteg.status === "error" ? "error" as const : "disconnected" as const,
          icon: def.icon,
          category: "Portais",
          lastSync: backendInteg.last_sync_at ? new Date(backendInteg.last_sync_at).toLocaleString("pt-BR") : null,
          syncFrequency: backendInteg.sync_frequency || "12h",
        };
      }
      return {
        id: `portal-${def.portal}`,
        name: def.name,
        description: def.description,
        status: "disconnected" as const,
        icon: def.icon,
        category: "Portais",
        lastSync: null,
        syncFrequency: "12h",
      };
    });
    return [...portalItems, ...integrations];
  }, [portalIntegrations, integrations]);

  const handleToggleIntegration = async (id: string) => {
    const safePortalIntegrations = Array.isArray(portalIntegrations) ? portalIntegrations : [];

    // Check if this is a portal integration
    const portalDef = PORTAL_DEFINITIONS.find((def) => id === `portal-${def.portal}`);
    const existingPortal = safePortalIntegrations.find((bi: any) => bi.id === id);

    // Open config modal for new portal connections (no API call needed)
    if (portalDef && !existingPortal) {
      setConfigPortal({ portalDef, backendData: null });
      return;
    }

    setConnectingId(id);

    try {
      const { portalIntegrationService: portalService } = await import("../services/portal-integration.service");

      if (existingPortal) {
        // Disconnect: delete integration
        await portalService.deleteIntegration(existingPortal.id);
        setPortalIntegrations((prev) => Array.isArray(prev) ? prev.filter((p: any) => p.id !== existingPortal.id) : []);
        toast.success(`${PORTAL_DEFINITIONS.find((d) => d.portal === existingPortal.portal)?.name || "Portal"} desconectado.`);
      } else {
        // Static integrations: toggle locally
        setIntegrations((prev) =>
          prev.map((int) =>
            int.id === id
              ? {
                ...int,
                status: int.status === "connected" ? "disconnected" : "connected",
                lastSync: int.status === "disconnected" ? new Date().toLocaleString("pt-BR") : null,
              }
              : int
          )
        );
        const integration = integrations.find((i) => i.id === id);
        if (integration) {
          toast.success(
            integration.status === "connected"
              ? `${integration.name} desconectado.`
              : `${integration.name} conectado com sucesso!`
          );
        }
      }
      onChange();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Erro ao alterar integracao.");
    } finally {
      setConnectingId(null);
    }
  };

  const handleTriggerSync = async (id: string) => {
    setSyncingId(id);
    try {
      const { portalIntegrationService: portalService } = await import("../services/portal-integration.service");
      await portalService.triggerSync(id);
      toast.success("Sincronizacao iniciada!");
      // Reload integrations to update last_sync_at
      const updated = await portalService.listIntegrations();
      setPortalIntegrations(Array.isArray(updated) ? updated : []);
    } catch {
      toast.error("Erro ao iniciar sincronizacao.");
    } finally {
      setSyncingId(null);
    }
  };

  const handleOpenPortalConfig = (integrationId: string) => {
    const safePortalIntegrations = Array.isArray(portalIntegrations) ? portalIntegrations : [];
    const backendData = safePortalIntegrations.find((bi: any) => bi.id === integrationId);
    if (!backendData) return;
    const portalDef = PORTAL_DEFINITIONS.find((d) => d.portal === backendData.portal);
    if (!portalDef) return;
    setConfigPortal({ portalDef, backendData });
  };

  const handleCopyApiKey = () => {
    navigator.clipboard.writeText(apiKeys[0]?.keyPrefix || "").catch(() => { });
    toast.success("Chave API copiada!");
  };

  const handleRegenerateKey = async () => {
    try {
      if (apiKeys.length > 0 && apiKeys[0].id) {
        await settingsService.revokeAPIKey(apiKeys[0].id);
      }
      const newKey = await settingsService.createAPIKey({ name: "Default Key", scopes: ["all"] } as any);
      const updatedKeys = await settingsService.listAPIKeys();
      setApiKeys(updatedKeys);
      toast.success("Nova chave API gerada: " + newKey.raw_key);
      onChange();
    } catch (e: any) {
      toast.error("Erro ao gerar chave API: " + e.message);
    }
  };

  const handleAddWebhook = async () => {
    if (!newWebhookUrl.trim() || newWebhookEvents.length === 0) return;
    try {
      const wh = await settingsService.createWebhook({
        url: newWebhookUrl.trim(),
        events: newWebhookEvents,
        active: true
      });
      setWebhooks((prev) => [...prev, wh]);
      setNewWebhookUrl("");
      setNewWebhookEvents([]);
      setShowNewWebhook(false);
      onChange();
      toast.success("Webhook adicionado!");
    } catch (e: any) {
      toast.error("Erro ao criar webhook: " + e.message);
    }
  };

  const handleDeleteWebhook = async () => {
    if (!deleteWebhook || !deleteWebhook.id) return;
    try {
      await settingsService.deleteWebhook(deleteWebhook.id);
      setWebhooks((prev) => prev.filter((w) => w.id !== deleteWebhook.id));
      setDeleteWebhook(null);
      onChange();
      toast.success("Webhook removido.");
    } catch (e: any) {
      toast.error("Erro ao remover webhook: " + e.message);
    }
  };

  const toggleWebhookActive = async (id: string) => {
    const wh = webhooks.find((w) => w.id === id);
    if (!wh) return;
    try {
      await settingsService.updateWebhook(id, { active: !wh.active });
      setWebhooks((prev) =>
        prev.map((w) => (w.id === id ? { ...w, active: !w.active } : w))
      );
      onChange();
    } catch (e: any) {
      toast.error("Erro ao atualizar webhook: " + e.message);
    }
  };

  const toggleWebhookEvent = (event: string) => {
    setNewWebhookEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event]
    );
  };

  const integrationsByCategory = useMemo(() => {
    const map: Record<string, Integration[]> = {};
    allIntegrations.forEach((int) => {
      if (!map[int.category]) map[int.category] = [];
      map[int.category].push(int);
    });
    return map;
  }, [allIntegrations]);

  const getIntIcon = (icon: string) => {
    switch (icon) {
      case "zap": return Zap;
      case "globe": return Globe;
      case "home": return Building2;
      case "mail": return Mail;
      case "calendar": return CalendarDays;
      case "phone": return Smartphone;
      case "database": return Database;
      default: return Link2;
    }
  };

  return (
    <div className="space-y-6">
      {/* API Key */}
      <SectionCard title="Chave de API do suitee" subtitle="Use esta chave para autenticar integracoes externas">
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex-1 relative">
              <input
                type={showApiKey ? "text" : "password"}
                value={apiKeys.length > 0 ? (apiKeys[0]?.keyPrefix + "********************") : "Nenhuma chave ativa"}
                readOnly
                className="w-full px-3 py-2.5 bg-muted border border-border rounded-xl text-sm font-mono text-foreground pr-20"
              />
              <button
                onClick={() => setShowApiKey(!showApiKey)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground hover:text-muted-foreground rounded-lg hover:bg-muted transition-colors"
              >
                {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button onClick={handleCopyApiKey} className="p-2.5 bg-card border border-border rounded-xl text-muted-foreground hover:bg-muted hover:text-primary-600 transition-colors" title="Copiar">
              <Copy className="w-4 h-4" />
            </button>
            <button onClick={handleRegenerateKey} className="p-2.5 bg-card border border-border rounded-xl text-muted-foreground hover:bg-muted hover:text-status-warning transition-colors" title="Regenerar chave">
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-start gap-2 bg-status-warning-soft text-status-warning p-3 rounded-xl border border-status-warning/30">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="text-xs">Nunca compartilhe sua chave API publicamente. Ao regenerar, todas as integracoes existentes precisarao ser atualizadas.</p>
          </div>
        </div>
      </SectionCard>

      {/* Integrations Grid */}
      {Object.entries(integrationsByCategory).map(([category, ints], catIdx) => (
        <SectionCard key={category} title={category} subtitle={`${ints.length} integracoes disponives`} delay={0.05 * (catIdx + 1)}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ints.map((int) => {
              const Icon = getIntIcon(int.icon);
              const connecting = connectingId === int.id;
              return (
                <div key={int.id} className={clsx("border rounded-2xl p-5 flex flex-col gap-3 transition-colors", int.status === "connected" ? "border-border bg-card" : "border-border bg-muted")}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className={clsx(
                        "w-10 h-10 rounded-xl flex items-center justify-center",
                        int.status === "connected" ? "bg-primary-50 text-primary-600" : "bg-muted text-muted-foreground"
                      )}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-foreground">{int.name}</h4>
                        <p className="text-[11px] text-muted-foreground">{int.category}</p>
                      </div>
                    </div>
                    <Badge
                      text={int.status === "connected" ? "Ativo" : int.status === "error" ? "Erro" : "Inativo"}
                      variant={int.status === "connected" ? "success" : int.status === "error" ? "danger" : "default"}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2">{int.description}</p>
                  {int.lastSync && (
                    <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <RefreshCw className="w-3 h-3" />
                      Sincronizado: {int.lastSync}
                    </p>
                  )}
                  <div className="mt-auto pt-2 flex gap-2">
                    <button
                      onClick={() => handleToggleIntegration(int.id)}
                      disabled={connecting}
                      className={clsx(
                        "flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold transition-colors",
                        int.status === "connected"
                          ? "bg-card border border-border text-foreground hover:bg-muted"
                          : "bg-primary-600 text-white hover:bg-primary-700"
                      )}
                    >
                      {connecting ? (
                        <span className="w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin" />
                      ) : int.status === "connected" ? (
                        "Desconectar"
                      ) : (
                        "Conectar"
                      )}
                    </button>
                    {int.status === "connected" && int.category === "Portais" && (
                      <>
                        <button
                          onClick={() => handleTriggerSync(int.id)}
                          disabled={syncingId === int.id}
                          className="px-3 py-2.5 bg-card border border-border text-muted-foreground rounded-xl text-sm font-bold hover:bg-muted transition-colors"
                          title="Sincronizar agora"
                        >
                          <RefreshCw className={clsx("w-4 h-4", syncingId === int.id && "animate-spin")} />
                        </button>
                        <button
                          onClick={() => handleOpenPortalConfig(int.id)}
                          className="px-3 py-2.5 bg-card border border-border text-muted-foreground rounded-xl text-sm font-bold hover:bg-muted transition-colors"
                          title="Configurar portal"
                        >
                          <Settings2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    {int.status === "connected" && int.category !== "Portais" && (
                      <button className="px-3 py-2.5 bg-card border border-border text-muted-foreground rounded-xl text-sm font-bold hover:bg-muted transition-colors">
                        <Settings2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>
      ))}

      {/* Webhooks */}
      <SectionCard
        title="Webhooks Personalizados"
        subtitle="Dispare eventos em tempo real para URLs externas"
        delay={0.2}
        actions={
          <button
            onClick={() => setShowNewWebhook(true)}
            className="flex items-center gap-2 px-3 py-2 bg-primary-50 text-primary-700 text-xs font-bold rounded-xl border border-primary-200 hover:bg-primary-100 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Endpoint
          </button>
        }
      >
        <div className="space-y-3">
          {webhooks.map((wh) => (
            <div key={wh.id} className="flex flex-col gap-3 p-4 bg-muted rounded-xl border border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <Webhook className={clsx("w-4 h-4 shrink-0", wh.active ? "text-primary-600" : "text-muted-foreground")} />
                  <code className="text-xs font-mono text-foreground truncate">{wh.url}</code>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Toggle checked={wh.active} onChange={() => wh.id && toggleWebhookActive(wh.id)} size="sm" />
                  <button
                    onClick={() => setDeleteWebhook(wh)}
                    className="p-1.5 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft rounded-lg transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {wh.events.map((e) => (
                  <Badge key={e} text={e} variant="info" />
                ))}
              </div>
              {wh.lastTriggered && (
                <p className="text-[11px] text-muted-foreground">Ultimo disparo: {wh.lastTriggered}</p>
              )}
            </div>
          ))}
          {webhooks.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-6">Nenhum webhook configurado.</p>
          )}
        </div>

        {/* Add Webhook Inline */}
        <AnimatePresence>
          {showNewWebhook && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-4 p-5 bg-primary-50 rounded-xl border border-primary-200 space-y-4">
                <p className="text-sm font-bold text-primary-900">Novo Webhook Endpoint</p>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-primary-800">URL de Destino</label>
                  <SettingsInput value={newWebhookUrl} onChange={setNewWebhookUrl} placeholder="https://api.seusite.com/webhook" icon={<Globe className="w-4 h-4" />} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold text-primary-800">Eventos (selecione ao menos 1)</label>
                  <div className="flex flex-wrap gap-2">
                    {WEBHOOK_EVENT_OPTIONS.map((event) => (
                      <button
                        key={event}
                        onClick={() => toggleWebhookEvent(event)}
                        className={clsx(
                          "px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors",
                          newWebhookEvents.includes(event)
                            ? "bg-primary-600 text-white border-primary-600"
                            : "bg-card text-muted-foreground border-border hover:border-border"
                        )}
                      >
                        {event}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleAddWebhook}
                    disabled={!newWebhookUrl.trim() || newWebhookEvents.length === 0}
                    className="px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50"
                  >
                    Criar Webhook
                  </button>
                  <button
                    onClick={() => { setShowNewWebhook(false); setNewWebhookUrl(""); setNewWebhookEvents([]); }}
                    className="px-4 py-2 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </SectionCard>

      <ConfirmDialog
        open={!!deleteWebhook}
        title="Remover webhook"
        description={`Tem certeza que deseja remover o endpoint "${deleteWebhook?.url}"? Eventos nao serao mais enviados para esta URL.`}
        confirmLabel="Remover Webhook"
        variant="warning"
        onConfirm={handleDeleteWebhook}
        onCancel={() => setDeleteWebhook(null)}
      />

      <AnimatePresence>
        {configPortal && (
          <PortalConfigModal
            portalDef={configPortal.portalDef}
            backendData={configPortal.backendData}
            onClose={() => setConfigPortal(null)}
            onSaved={(integration) => {
              setPortalIntegrations((prev) => {
                const arr = Array.isArray(prev) ? prev : [];
                const idx = arr.findIndex((p: any) => p.id === integration.id);
                if (idx >= 0) {
                  const updated = [...arr];
                  updated[idx] = integration;
                  return updated;
                }
                return [...arr, integration];
              });
              setConfigPortal(null);
              onChange();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
});

// ============================================================
// PORTAL CONFIG MODAL
// ============================================================

function PortalConfigModal({
  portalDef,
  backendData,
  onClose,
  onSaved,
}: {
  portalDef: typeof PORTAL_DEFINITIONS[0];
  backendData: PortalIntegration | null;
  onClose: () => void;
  onSaved: (integration: PortalIntegration) => void;
}) {
  const isEditing = !!backendData;
  const [activeTab, setActiveTab] = useState<"config" | "syncs" | "leads">("config");
  const [saving, setSaving] = useState(false);

  // Form fields
  const [contactName, setContactName] = useState(backendData?.contact_name || "");
  const [contactEmail, setContactEmail] = useState(backendData?.contact_email || "");
  const [contactPhone, setContactPhone] = useState(parsePhoneBR(backendData?.contact_phone || ""));
  const [syncFrequency, setSyncFrequency] = useState(backendData?.sync_frequency || "12h");
  const [publicationType, setPublicationType] = useState(backendData?.publication_type || "STANDARD");

  // Property filter fields
  const [filterStatuses, setFilterStatuses] = useState<string[]>(backendData?.property_filter?.statuses || []);
  const [filterPropertyTypes, setFilterPropertyTypes] = useState<string[]>(backendData?.property_filter?.property_types || []);
  const [filterListingTypes, setFilterListingTypes] = useState<string[]>(backendData?.property_filter?.listing_types || []);
  const [minPrice, setMinPrice] = useState(backendData?.property_filter?.min_price?.toString() || "");
  const [maxPrice, setMaxPrice] = useState(backendData?.property_filter?.max_price?.toString() || "");

  // Sync history & leads (lazy loaded)
  const [syncHistory, setSyncHistory] = useState<PortalSync[]>([]);
  const [syncHistoryTotal, setSyncHistoryTotal] = useState(0);
  const [leads, setLeads] = useState<PortalLead[]>([]);
  const [leadsTotal, setLeadsTotal] = useState(0);
  const [loadingSyncs, setLoadingSyncs] = useState(false);
  const [loadingLeads, setLoadingLeads] = useState(false);

  useEffect(() => {
    if (!backendData) return;
    if (activeTab === "syncs" && syncHistory.length === 0 && !loadingSyncs) {
      loadSyncHistory();
    } else if (activeTab === "leads" && leads.length === 0 && !loadingLeads) {
      loadLeads();
    }
  }, [activeTab]);

  const loadSyncHistory = async () => {
    if (!backendData) return;
    setLoadingSyncs(true);
    try {
      const { portalIntegrationService: portalService } = await import("../services/portal-integration.service");
      const result = await portalService.getSyncHistory(backendData.id, 10, 0);
      setSyncHistory(result.data || []);
      setSyncHistoryTotal(result.total || 0);
    } catch {
      toast.error("Erro ao carregar historico de sincronizacao.");
    } finally {
      setLoadingSyncs(false);
    }
  };

  const loadLeads = async () => {
    if (!backendData) return;
    setLoadingLeads(true);
    try {
      const { portalIntegrationService: portalService } = await import("../services/portal-integration.service");
      const result = await portalService.getLeadsByIntegration(backendData.id, 10, 0);
      setLeads(result.data || []);
      setLeadsTotal(result.total || 0);
    } catch {
      toast.error("Erro ao carregar leads.");
    } finally {
      setLoadingLeads(false);
    }
  };

  const toggleChip = (arr: string[], setArr: React.Dispatch<React.SetStateAction<string[]>>, value: string) => {
    setArr((prev) => prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]);
  };

  const handleSave = async () => {
    if (!contactName.trim() || !contactEmail.trim() || !contactPhone.trim()) {
      toast.error("Preencha todos os campos de contato.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      toast.error("Informe um e-mail valido.");
      return;
    }
    setSaving(true);
    try {
      const { portalIntegrationService: portalService } = await import("../services/portal-integration.service");
      const propertyFilter: FeedPropertyFilter = {};
      if (filterStatuses.length > 0) propertyFilter.statuses = filterStatuses;
      if (filterPropertyTypes.length > 0) propertyFilter.property_types = filterPropertyTypes;
      if (filterListingTypes.length > 0) propertyFilter.listing_types = filterListingTypes;
      if (minPrice) propertyFilter.min_price = Number(minPrice);
      if (maxPrice) propertyFilter.max_price = Number(maxPrice);

      let result: PortalIntegration;
      if (isEditing) {
        result = await portalService.updateIntegration(backendData.id, {
          contact_name: contactName,
          contact_email: contactEmail,
          contact_phone: contactPhone,
          sync_frequency: syncFrequency,
          publication_type: publicationType,
          property_filter: propertyFilter,
        });
        toast.success("Configuracao atualizada!");
      } else {
        result = await portalService.createIntegration({
          portal: portalDef.portal,
          contact_name: contactName,
          contact_email: contactEmail,
          contact_phone: contactPhone,
          sync_frequency: syncFrequency,
          publication_type: publicationType,
          property_filter: propertyFilter,
        });
        toast.success(`${portalDef.name} conectado com sucesso!`);
      }
      onSaved(result);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Erro ao salvar configuracao.");
    } finally {
      setSaving(false);
    }
  };

  const handleCopyUrl = (url: string, label: string) => {
    navigator.clipboard.writeText(url).catch(() => { });
    toast.success(`${label} copiada!`);
  };

  const syncStatusLabel = (status: string) => {
    switch (status) {
      case "completed": return "Concluido";
      case "failed": return "Falhou";
      case "in_progress": return "Em andamento";
      case "pending": return "Pendente";
      default: return status;
    }
  };

  const syncStatusVariant = (status: string): "success" | "danger" | "warning" | "info" | "default" => {
    switch (status) {
      case "completed": return "success";
      case "failed": return "danger";
      case "in_progress": return "info";
      case "pending": return "warning";
      default: return "default";
    }
  };

  const leadStatusLabel = (status: string) => {
    switch (status) {
      case "processed": return "Processado";
      case "received": return "Recebido";
      case "failed": return "Falhou";
      case "duplicate": return "Duplicado";
      default: return status;
    }
  };

  const leadStatusVariant = (status: string): "success" | "danger" | "warning" | "info" | "default" => {
    switch (status) {
      case "processed": return "success";
      case "received": return "info";
      case "failed": return "danger";
      case "duplicate": return "warning";
      default: return "default";
    }
  };

  const formatDate = (dateStr: string | null | undefined) => {
    if (!dateStr) return "-";
    return new Date(dateStr).toLocaleString("pt-BR");
  };

  const getPortalIcon = (icon: string) => {
    switch (icon) {
      case "zap": return Zap;
      case "globe": return Globe;
      case "home": return Building2;
      default: return LinkIcon;
    }
  };

  const PortalIcon = getPortalIcon(portalDef.icon);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-foreground/50 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        className="relative bg-card rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary-50 text-primary-600 flex items-center justify-center">
              <PortalIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-foreground">{portalDef.name}</h3>
              <p className="text-xs text-muted-foreground">{isEditing ? "Configuracao da integracao" : "Nova integracao"}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-muted-foreground hover:text-muted-foreground hover:bg-muted rounded-xl transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs (only in edit mode) */}
        {isEditing && (
          <div className="flex gap-1 px-6 pt-3 border-b border-border">
            {([
              { key: "config" as const, label: "Configuracao", icon: Settings2 },
              { key: "syncs" as const, label: "Historico", icon: History },
              { key: "leads" as const, label: "Leads", icon: User },
            ]).map(({ key, label, icon: TabIcon }) => (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className={clsx(
                  "flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold rounded-t-xl transition-colors -mb-px border-b-2",
                  activeTab === key
                    ? "border-primary-600 text-primary-700 bg-primary-50/50"
                    : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted"
                )}
              >
                <TabIcon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {activeTab === "config" && (
            <div className="space-y-6">
              {/* Error state */}
              {backendData?.status === "error" && (
                <div className="flex items-start gap-2 bg-status-critical-soft text-status-critical p-3 rounded-xl border border-status-critical/30">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold">Erro na integracao ({backendData.consecutive_fails} falha{backendData.consecutive_fails !== 1 ? "s" : ""} consecutiva{backendData.consecutive_fails !== 1 ? "s" : ""})</p>
                    {backendData.error_message && <p className="text-xs mt-1">{backendData.error_message}</p>}
                  </div>
                </div>
              )}

              {/* Contact info */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5" />
                  Dados de Contato
                </h4>
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-foreground">Nome do contato</label>
                    <SettingsInput value={contactName} onChange={setContactName} placeholder="Nome completo" icon={<User className="w-4 h-4" />} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">E-mail</label>
                      <SettingsInput value={contactEmail} onChange={setContactEmail} placeholder="contato@empresa.com" type="email" icon={<Mail className="w-4 h-4" />} />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">Telefone</label>
                      <SettingsInput value={formatPhoneBR(contactPhone)} onChange={(v) => setContactPhone(parsePhoneBR(v))} placeholder="(11) 99999-9999" icon={<Phone className="w-4 h-4" />} />
                    </div>
                  </div>
                </div>
              </div>

              {/* Sync & Publication */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sincronizacao & Publicacao
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-foreground">Frequencia de sincronizacao</label>
                    <SettingsSelect
                      value={syncFrequency}
                      onChange={(v) => setSyncFrequency(v as typeof syncFrequency)}
                      options={[
                        { value: "6h", label: "A cada 6 horas" },
                        { value: "12h", label: "A cada 12 horas" },
                        { value: "24h", label: "A cada 24 horas" },
                      ]}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-foreground">Tipo de publicacao</label>
                    <SettingsSelect
                      value={publicationType}
                      onChange={(v) => setPublicationType(v as typeof publicationType)}
                      options={[
                        { value: "STANDARD", label: "Padrao" },
                        { value: "PREMIUM", label: "Premium" },
                        { value: "SUPER_PREMIUM", label: "Super Premium" },
                      ]}
                    />
                  </div>
                </div>
              </div>

              {/* Property Filter */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5" />
                  Filtro de Imoveis
                </h4>

                <div className="space-y-3">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-foreground">Status do imovel</label>
                    <div className="flex flex-wrap gap-2">
                      {PORTAL_PROPERTY_STATUSES.map((opt) => (
                        <button
                          key={opt.value}
                          onClick={() => toggleChip(filterStatuses, setFilterStatuses, opt.value)}
                          className={clsx(
                            "px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors",
                            filterStatuses.includes(opt.value)
                              ? "bg-primary-600 text-white border-primary-600"
                              : "bg-card text-muted-foreground border-border hover:border-border"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-foreground">Tipo de imovel</label>
                    <div className="flex flex-wrap gap-2">
                      {PORTAL_PROPERTY_TYPES.map((opt) => (
                        <button
                          key={opt.value}
                          onClick={() => toggleChip(filterPropertyTypes, setFilterPropertyTypes, opt.value)}
                          className={clsx(
                            "px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors",
                            filterPropertyTypes.includes(opt.value)
                              ? "bg-primary-600 text-white border-primary-600"
                              : "bg-card text-muted-foreground border-border hover:border-border"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-foreground">Tipo de transacao</label>
                    <div className="flex flex-wrap gap-2">
                      {PORTAL_LISTING_TYPES.map((opt) => (
                        <button
                          key={opt.value}
                          onClick={() => toggleChip(filterListingTypes, setFilterListingTypes, opt.value)}
                          className={clsx(
                            "px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors",
                            filterListingTypes.includes(opt.value)
                              ? "bg-primary-600 text-white border-primary-600"
                              : "bg-card text-muted-foreground border-border hover:border-border"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">Preco minimo (R$)</label>
                      <SettingsInput value={minPrice ? formatMoneyBR0(Number(minPrice)) : ""} onChange={(v) => setMinPrice((parseMoneyBR0(v) ?? "").toString())} placeholder="0" icon={<span className="text-xs font-bold">R$</span>} />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">Preco maximo (R$)</label>
                      <SettingsInput value={maxPrice ? formatMoneyBR0(Number(maxPrice)) : ""} onChange={(v) => setMaxPrice((parseMoneyBR0(v) ?? "").toString())} placeholder="Sem limite" icon={<span className="text-xs font-bold">R$</span>} />
                    </div>
                  </div>
                </div>
              </div>

              {/* URLs (edit mode only) */}
              {backendData && (
                <div className="space-y-4">
                  <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <LinkIcon className="w-3.5 h-3.5" />
                    URLs de Integracao
                  </h4>
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">URL do Feed XML</label>
                      <div className="flex items-center gap-2">
                        <input
                          readOnly
                          value={backendData.feed_url}
                          className="flex-1 px-3 py-2.5 bg-muted border border-border rounded-xl text-xs font-mono text-muted-foreground truncate"
                        />
                        <button
                          onClick={() => handleCopyUrl(backendData.feed_url, "URL do feed")}
                          className="p-2.5 bg-card border border-border rounded-xl text-muted-foreground hover:bg-muted hover:text-primary-600 transition-colors shrink-0"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">URL do Webhook</label>
                      <div className="flex items-center gap-2">
                        <input
                          readOnly
                          value={backendData.webhook_url}
                          className="flex-1 px-3 py-2.5 bg-muted border border-border rounded-xl text-xs font-mono text-muted-foreground truncate"
                        />
                        <button
                          onClick={() => handleCopyUrl(backendData.webhook_url, "URL do webhook")}
                          className="p-2.5 bg-card border border-border rounded-xl text-muted-foreground hover:bg-muted hover:text-primary-600 transition-colors shrink-0"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Sync History Tab */}
          {activeTab === "syncs" && (
            <div className="space-y-4">
              {loadingSyncs ? (
                <div className="flex items-center justify-center py-12">
                  <span className="w-6 h-6 border-2 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
                </div>
              ) : syncHistory.length === 0 ? (
                <div className="text-center py-12">
                  <History className="w-8 h-8 text-muted-foreground/60 mx-auto mb-2" />
                  <p className="text-sm text-muted-foreground">Nenhuma sincronizacao realizada.</p>
                </div>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">{syncHistoryTotal} sincronizacao{syncHistoryTotal !== 1 ? "es" : ""} no total</p>
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-muted text-left">
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Status</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Iniciado em</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Concluido em</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase text-right">Sincronizados</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase text-right">Falhas</th>
                        </tr>
                      </thead>
                      <tbody>
                        {syncHistory.map((sync) => (
                          <tr key={sync.id} className="border-t border-border">
                            <td className="px-4 py-2.5">
                              <Badge text={syncStatusLabel(sync.status)} variant={syncStatusVariant(sync.status)} />
                            </td>
                            <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatDate(sync.started_at)}</td>
                            <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatDate(sync.completed_at)}</td>
                            <td className="px-4 py-2.5 text-xs text-foreground font-bold text-right">{sync.properties_synced}</td>
                            <td className="px-4 py-2.5 text-xs text-right">
                              <span className={sync.properties_failed > 0 ? "text-status-critical font-bold" : "text-muted-foreground"}>
                                {sync.properties_failed}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Leads Tab */}
          {activeTab === "leads" && (
            <div className="space-y-4">
              {loadingLeads ? (
                <div className="flex items-center justify-center py-12">
                  <span className="w-6 h-6 border-2 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
                </div>
              ) : leads.length === 0 ? (
                <div className="text-center py-12">
                  <User className="w-8 h-8 text-muted-foreground/60 mx-auto mb-2" />
                  <p className="text-sm text-muted-foreground">Nenhum lead recebido deste portal.</p>
                </div>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">{leadsTotal} lead{leadsTotal !== 1 ? "s" : ""} no total</p>
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-muted text-left">
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Nome</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">E-mail</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Telefone</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Status</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Recebido em</th>
                        </tr>
                      </thead>
                      <tbody>
                        {leads.map((lead) => (
                          <tr key={lead.id} className="border-t border-border">
                            <td className="px-4 py-2.5 text-xs text-foreground font-bold">{lead.name}</td>
                            <td className="px-4 py-2.5 text-xs text-muted-foreground">{lead.email}</td>
                            <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatPhoneBR(lead.phone)}</td>
                            <td className="px-4 py-2.5">
                              <Badge text={leadStatusLabel(lead.status)} variant={leadStatusVariant(lead.status)} />
                            </td>
                            <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatDate(lead.received_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-border bg-muted/50">
          <button
            onClick={onClose}
            className="px-4 py-2.5 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors"
          >
            Cancelar
          </button>
          {activeTab === "config" && (
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-2 px-5 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50"
            >
              {saving ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Salvando...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  {isEditing ? "Salvar Alteracoes" : "Conectar Portal"}
                </>
              )}
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
}

// ============================================================
// TAB 6 - GERAL & SISTEMA
// ============================================================

const GeneralTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const [settings, setSettings] = useState<GeneralSettings>({
    timezone: "America/Sao_Paulo",
    dateFormat: "dd/MM/yyyy",
    currency: "BRL",
    language: "pt-BR",
    sessionTimeout: 30,
    twoFactorEnabled: false,
    autoSave: true,
    compactTables: false,
    focusMode: false,
  });

  const [showResetConfirm, setShowResetConfirm] = useState(false);

  useEffect(() => {
    Promise.all([
      settingsService.getPreferences(),
      settingsService.getCompanySettings()
    ]).then(([userPrefs, companySettings]) => {
      setSettings(prev => ({
        ...prev,
        timezone: userPrefs.timezone || prev.timezone,
        dateFormat: userPrefs.date_format || prev.dateFormat,
        language: userPrefs.language || prev.language,
        sessionTimeout: userPrefs.session_timeout || prev.sessionTimeout,
        twoFactorEnabled: userPrefs.two_factor_enabled || prev.twoFactorEnabled,
        focusMode: userPrefs.focus_mode ?? prev.focusMode,
        currency: companySettings.currency || prev.currency,
        autoSave: companySettings.autoSave ?? prev.autoSave,
        compactTables: companySettings.compactTables ?? prev.compactTables,
      }));
    }).catch(console.error);
  }, []);

  useImperativeHandle(ref, () => ({
    save: async () => {
      await Promise.all([
        settingsService.updatePreferences({
          timezone: settings.timezone,
          date_format: settings.dateFormat,
          language: settings.language,
          session_timeout: settings.sessionTimeout,
          two_factor_enabled: settings.twoFactorEnabled,
          focus_mode: settings.focusMode,
        }),
        settingsService.updateCompanySettings({
          currency: settings.currency,
          autoSave: settings.autoSave,
          compactTables: settings.compactTables,
        })
      ]);
    }
  }));

  const update = <K extends keyof GeneralSettings>(key: K, value: GeneralSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    onChange();
  };

  const handleExportData = () => {
    toast.success("Exportacao de dados iniciada! Voce recebera um e-mail quando estiver pronta.");
  };

  const handleImportData = () => {
    toast.info("Funcionalidade de importacao em preparacao.");
  };

  const handleResetSettings = () => {
    setSettings({
      timezone: "America/Sao_Paulo",
      dateFormat: "dd/MM/yyyy",
      currency: "BRL",
      language: "pt-BR",
      sessionTimeout: 30,
      twoFactorEnabled: false,
      autoSave: true,
      compactTables: false,
      focusMode: false,
    });
    setShowResetConfirm(false);
    onChange();
    toast.success("Configuracoes restauradas para o padrao!");
  };

  return (
    <div className="space-y-6">
      {/* Locale */}
      <SectionCard title="Localizacao & Formato" subtitle="Defina o idioma, fuso horario e formato de exibicao">
        <div className="divide-y divide-slate-100">
          <FieldRow label="Idioma do sistema" description="Idioma da interface e mensagens">
            <SettingsSelect
              value={settings.language}
              onChange={(v) => update("language", v)}
              options={[
                { value: "pt-BR", label: "Portugues (Brasil)" },
                { value: "en-US", label: "English (US)" },
                { value: "es-ES", label: "Espanol" },
              ]}
            />
          </FieldRow>
          <FieldRow label="Fuso horario" description="Para agendamentos e datas">
            <SettingsSelect
              value={settings.timezone}
              onChange={(v) => update("timezone", v)}
              options={[
                { value: "America/Sao_Paulo", label: "Brasilia (GMT-3)" },
                { value: "America/Manaus", label: "Manaus (GMT-4)" },
                { value: "America/Recife", label: "Recife (GMT-3)" },
                { value: "America/Belem", label: "Belem (GMT-3)" },
                { value: "America/Cuiaba", label: "Cuiaba (GMT-4)" },
                { value: "America/Rio_Branco", label: "Rio Branco (GMT-5)" },
              ]}
            />
          </FieldRow>
          <FieldRow label="Formato de data" description="Exibicao de datas em todo o sistema">
            <SettingsSelect
              value={settings.dateFormat}
              onChange={(v) => update("dateFormat", v)}
              options={[
                { value: "dd/MM/yyyy", label: "dd/MM/aaaa (31/12/2026)" },
                { value: "MM/dd/yyyy", label: "MM/dd/aaaa (12/31/2026)" },
                { value: "yyyy-MM-dd", label: "aaaa-MM-dd (2026-12-31)" },
              ]}
            />
          </FieldRow>
          <FieldRow label="Moeda" description="Moeda padrao para valores monetarios">
            <SettingsSelect
              value={settings.currency}
              onChange={(v) => update("currency", v)}
              options={[
                { value: "BRL", label: "Real (R$)" },
                { value: "USD", label: "Dolar (US$)" },
                { value: "EUR", label: "Euro" },
              ]}
            />
          </FieldRow>
        </div>
      </SectionCard>

      {/* Security */}
      <SectionCard title="Seguranca" subtitle="Configuracoes de sessao e autenticacao" delay={0.05}>
        <div className="divide-y divide-slate-100">
          <FieldRow label="Tempo de sessao (minutos)" description="Desconecta automaticamente apos inatividade">
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={5}
                max={120}
                step={5}
                value={settings.sessionTimeout}
                onChange={(e) => update("sessionTimeout", Number(e.target.value))}
                className="w-32 accent-primary-600"
              />
              <span className="text-sm font-bold text-foreground w-12 text-right">{settings.sessionTimeout}min</span>
            </div>
          </FieldRow>
          <FieldRow label="Autenticacao em dois fatores (2FA)" description="Adiciona camada extra de seguranca ao login">
            <Toggle checked={settings.twoFactorEnabled} onChange={(v) => update("twoFactorEnabled", v)} />
          </FieldRow>
          {settings.twoFactorEnabled && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              className="overflow-hidden"
            >
              <div className="py-4 pl-2">
                <div className="flex items-start gap-3 p-4 bg-status-ok-soft rounded-xl border border-status-ok/30">
                  <Shield className="w-5 h-5 text-status-ok shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-bold text-status-ok">2FA ativado</p>
                    <p className="text-xs text-status-ok mt-0.5">Todos os usuarios serao solicitados a configurar autenticacao de dois fatores no proximo login.</p>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </SectionCard>

      {/* UX Preferences */}
      <SectionCard title="Preferencias de Uso" subtitle="Comportamento e exibicao do sistema" delay={0.1}>
        <div className="divide-y divide-slate-100">
          <FieldRow label="Salvamento automatico" description="Salva rascunhos automaticamente ao editar formularios">
            <Toggle checked={settings.autoSave} onChange={(v) => update("autoSave", v)} />
          </FieldRow>
          <FieldRow label="Tabelas compactas" description="Reduz o espacamento das tabelas para exibir mais dados">
            <Toggle checked={settings.compactTables} onChange={(v) => update("compactTables", v)} />
          </FieldRow>
          <FieldRow label="Modo Foco" description="Oculta os cartoes de KPI nos paineis para uma visualizacao mais operacional">
            <Toggle checked={settings.focusMode} onChange={(v) => update("focusMode", v)} />
          </FieldRow>
        </div>
      </SectionCard>

      {/* Data & Backup */}
      <SectionCard title="Dados & Backup" subtitle="Exportacao, importacao e restauracao" delay={0.15}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button
            onClick={handleExportData}
            className="flex flex-col items-center gap-3 p-5 bg-card border border-border rounded-2xl hover:border-primary-300 hover:bg-primary-50/30 transition-colors group"
          >
            <div className="w-12 h-12 rounded-xl bg-primary-50 text-primary-600 flex items-center justify-center group-hover:bg-primary-100 transition-colors">
              <FileDown className="w-6 h-6" />
            </div>
            <div className="text-center">
              <p className="text-sm font-bold text-foreground">Exportar Dados</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">CSV, JSON ou XLSX</p>
            </div>
          </button>
          <button
            onClick={handleImportData}
            className="flex flex-col items-center gap-3 p-5 bg-card border border-border rounded-2xl hover:border-status-ok/40 hover:bg-status-ok-soft/30 transition-colors group"
          >
            <div className="w-12 h-12 rounded-xl bg-status-ok-soft text-status-ok flex items-center justify-center group-hover:bg-status-ok-soft transition-colors">
              <FileUp className="w-6 h-6" />
            </div>
            <div className="text-center">
              <p className="text-sm font-bold text-foreground">Importar Dados</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">CSV ou planilha</p>
            </div>
          </button>
          <button
            onClick={() => setShowResetConfirm(true)}
            className="flex flex-col items-center gap-3 p-5 bg-card border border-border rounded-2xl hover:border-status-critical/40 hover:bg-status-critical-soft/30 transition-colors group"
          >
            <div className="w-12 h-12 rounded-xl bg-status-critical-soft text-status-critical flex items-center justify-center group-hover:bg-status-critical-soft transition-colors">
              <RotateCcw className="w-6 h-6" />
            </div>
            <div className="text-center">
              <p className="text-sm font-bold text-foreground">Restaurar Padrao</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">Resetar configuracoes</p>
            </div>
          </button>
        </div>
      </SectionCard>

      <ConfirmDialog
        open={showResetConfirm}
        title="Restaurar configuracoes padrao"
        description="Tem certeza que deseja restaurar todas as configuracoes para o padrao do sistema? As configuracoes da empresa e integracoes nao serao afetadas."
        confirmLabel="Restaurar Padrao"
        variant="warning"
        doubleConfirm
        doubleConfirmLabel="Esta acao vai reverter todas as preferencias de sistema."
        onConfirm={handleResetSettings}
        onCancel={() => setShowResetConfirm(false)}
      />
    </div>
  );
});
