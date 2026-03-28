import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Clock,
  RefreshCw,
  Filter,
  Zap,
  AlertCircle,
  CheckCircle2,
  MessageSquare,
  Smartphone,
  Mail,
  Bell,
  Plus,
  Trash2,
  Save,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Shield,
  TrendingUp,
  Timer,
  ArrowRightLeft,
  Pause,
  UserMinus,
  AlertTriangle,
  Settings,
  X,
  Pencil,
  Copy,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { leadService, SLATier, EscalationStep, NotifChannel } from "../services/lead.service";

// ─── Types ──────────────────────────────────────────────────────
type DistMethod = "sequential" | "load_balance" | "weighted" | "priority";

// ─── Defaults ──────────────────────────────────────────────────
const DEFAULT_SLA_TIERS: SLATier[] = [
  {
    id: "sla-standard",
    name: "Padrao",
    color: "primary",
    timeLimitMin: 5,
    maxRetries: 2,
    actions: {
      redirectNext: true,
      autoPauseBroker: true,
      notifyManager: false,
      escalateToSupervisor: false,
      markAsUrgent: false,
    },
    appliesTo: ["Locacao", "Medio Padrao"],
  },
  {
    id: "sla-priority",
    name: "Prioritario",
    color: "amber",
    timeLimitMin: 3,
    maxRetries: 1,
    actions: {
      redirectNext: true,
      autoPauseBroker: true,
      notifyManager: true,
      escalateToSupervisor: false,
      markAsUrgent: true,
    },
    appliesTo: ["Alto Padrao", "Investimento"],
  },
  {
    id: "sla-vip",
    name: "VIP / Urgente",
    color: "rose",
    timeLimitMin: 1,
    maxRetries: 1,
    actions: {
      redirectNext: true,
      autoPauseBroker: true,
      notifyManager: true,
      escalateToSupervisor: true,
      markAsUrgent: true,
    },
    appliesTo: ["VIP", "Indicacao Diretoria"],
  },
];

const DEFAULT_ESCALATION: EscalationStep[] = [
  { id: "esc-1", afterMinutes: 5, action: "notify_manager", label: "Notificar gerente via push" },
  { id: "esc-2", afterMinutes: 10, action: "redirect_team", label: "Redirecionar para equipe de plantao" },
  { id: "esc-3", afterMinutes: 15, action: "notify_whatsapp", label: "Alerta WhatsApp para supervisao" },
  { id: "esc-4", afterMinutes: 30, action: "auto_assign_supervisor", label: "Atribuir automaticamente ao supervisor" },
];

const DEFAULT_NOTIF: NotifChannel[] = [
  { id: "ch-1", name: "WhatsApp", icon: "whatsapp", enabled: true, description: "Notificacao imediata via WhatsApp Business API" },
  { id: "ch-2", name: "Push App", icon: "push", enabled: true, description: "Notificacao push no aplicativo mobile do corretor" },
  { id: "ch-3", name: "E-mail", icon: "email", enabled: false, description: "E-mail de notificacao (pode ter atraso de 1-2 min)" },
  { id: "ch-4", name: "SMS", icon: "sms", enabled: false, description: "SMS direto para o celular do corretor" },
];

const DIST_METHODS: { value: DistMethod; label: string; desc: string }[] = [
  {
    value: "sequential",
    label: "Distribuicao Sequencial (Roleta)",
    desc: "Distribui 1 a 1 de forma justa para o proximo corretor da fila. Pula corretores offline/em pausa.",
  },
  {
    value: "load_balance",
    label: "Balanceamento de Carga",
    desc: "Prioriza corretores com menos leads ativos no momento. Evita sobrecarga.",
  },
  {
    value: "weighted",
    label: "Peso Ponderado",
    desc: "Distribui proporcionalmente ao peso/performance configurado por corretor. Corretores com maior taxa de conversao recebem mais leads.",
  },
  {
    value: "priority",
    label: "Prioridade por Especialidade",
    desc: "Leads sao enviados primeiro para especialistas na categoria. Se nao houver disponivel, vai para a roleta geral.",
  },
];

const COLOR_MAP: Record<string, { bg: string; text: string; border: string; badge: string }> = {
  primary: { bg: "bg-primary-50", text: "text-primary-700", border: "border-primary-200", badge: "bg-primary-100" },
  amber: { bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200", badge: "bg-amber-100" },
  rose: { bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200", badge: "bg-rose-100" },
  emerald: { bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200", badge: "bg-emerald-100" },
  sky: { bg: "bg-sky-50", text: "text-sky-700", border: "border-sky-200", badge: "bg-sky-100" },
};

const NOTIF_ICONS: Record<string, React.ComponentType<any>> = {
  whatsapp: MessageSquare,
  push: Smartphone,
  email: Mail,
  sms: Bell,
};

let tierCounter = 4;
const genTierId = () => `sla-custom-${tierCounter++}`;
let escCounter = 5;
const genEscId = () => `esc-${escCounter++}`;

// ─── Component ──────────────────────────────────────────────────
export function SLARulesConfig() {
  const [distMethod, setDistMethod] = useState<DistMethod>("sequential");
  const [respectSpecialty, setRespectSpecialty] = useState(true);
  const [respectRegion, setRespectRegion] = useState(true);
  const [respectSchedule, setRespectSchedule] = useState(false);
  const [autoCapLimit, setAutoCapLimit] = useState(true);

  const [slaTiers, setSlaTiers] = useState<SLATier[]>(DEFAULT_SLA_TIERS);
  const [expandedTier, setExpandedTier] = useState<string | null>(null);

  const [escalation, setEscalation] = useState<EscalationStep[]>(DEFAULT_ESCALATION);
  const [showEscalation, setShowEscalation] = useState(true);

  const [notifChannels, setNotifChannels] = useState<NotifChannel[]>(DEFAULT_NOTIF);

  const [dirty, setDirty] = useState(false);
  const [showAddTier, setShowAddTier] = useState(false);
  const [newTierName, setNewTierName] = useState("");
  const [newTierColor, setNewTierColor] = useState("emerald");

  const markDirty = () => setDirty(true);

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async () => {
    try {
      const config = await leadService.getRouletteConfig();
      if (config) {
        if (config.distMethod) setDistMethod(config.distMethod as DistMethod);
        if (config.respectSpecialty !== undefined) setRespectSpecialty(config.respectSpecialty);
        if (config.respectRegion !== undefined) setRespectRegion(config.respectRegion);
        if (config.respectSchedule !== undefined) setRespectSchedule(config.respectSchedule);
        if (config.autoCapLimit !== undefined) setAutoCapLimit(config.autoCapLimit);
        
        if (config.slaTiers && config.slaTiers.length > 0) setSlaTiers(config.slaTiers);
        if (config.escalation && config.escalation.length > 0) setEscalation(config.escalation);
        if (config.notifChannels && config.notifChannels.length > 0) setNotifChannels(config.notifChannels);
      }
    } catch (error) {
      console.error("Error loading SLA config:", error);
      toast.error("Erro ao carregar configuracoes");
    }
  };

  // ── SLA Tier CRUD ──
  const addTier = () => {
    if (!newTierName.trim()) {
      toast.error("Informe o nome do nivel SLA");
      return;
    }
    const tier: SLATier = {
      id: genTierId(),
      name: newTierName.trim(),
      color: newTierColor,
      timeLimitMin: 5,
      maxRetries: 2,
      actions: {
        redirectNext: true,
        autoPauseBroker: false,
        notifyManager: false,
        escalateToSupervisor: false,
        markAsUrgent: false,
      },
      appliesTo: [],
    };
    setSlaTiers((prev) => [...prev, tier]);
    setNewTierName("");
    setShowAddTier(false);
    setExpandedTier(tier.id);
    markDirty();
    toast.success(`Nivel SLA "${tier.name}" criado`);
  };

  const removeTier = (id: string) => {
    const removed = slaTiers.find((t) => t.id === id);
    setSlaTiers((prev) => prev.filter((t) => t.id !== id));
    markDirty();
    if (removed) toast.success(`Nivel "${removed.name}" removido`);
  };

  const updateTier = (id: string, patch: Partial<SLATier>) => {
    setSlaTiers((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    markDirty();
  };

  const updateTierAction = (id: string, actionKey: keyof SLATier["actions"], val: boolean) => {
    setSlaTiers((prev) =>
      prev.map((t) => (t.id === id ? { ...t, actions: { ...t.actions, [actionKey]: val } } : t))
    );
    markDirty();
  };

  // ── Escalation CRUD ──
  const addEscalationStep = () => {
    const lastMin = escalation.length > 0 ? escalation[escalation.length - 1].afterMinutes : 0;
    setEscalation((prev) => [
      ...prev,
      {
        id: genEscId(),
        afterMinutes: lastMin + 10,
        action: "notify_manager",
        label: "Nova acao de escalacao",
      },
    ]);
    markDirty();
  };

  const removeEscalationStep = (id: string) => {
    setEscalation((prev) => prev.filter((e) => e.id !== id));
    markDirty();
  };

  const updateEscalation = (id: string, patch: Partial<EscalationStep>) => {
    setEscalation((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
    markDirty();
  };

  // ── Notif toggles ──
  const toggleNotif = (id: string) => {
    setNotifChannels((prev) =>
      prev.map((n) => (n.id === id ? { ...n, enabled: !n.enabled } : n))
    );
    markDirty();
  };

  // ── Tags for SLA tiers ──
  const [tagInput, setTagInput] = useState<Record<string, string>>({});
  const addTag = (tierId: string) => {
    const val = (tagInput[tierId] || "").trim();
    if (!val) return;
    setSlaTiers((prev) =>
      prev.map((t) =>
        t.id === tierId && !t.appliesTo.includes(val)
          ? { ...t, appliesTo: [...t.appliesTo, val] }
          : t
      )
    );
    setTagInput((prev) => ({ ...prev, [tierId]: "" }));
    markDirty();
  };

  const removeTag = (tierId: string, tag: string) => {
    setSlaTiers((prev) =>
      prev.map((t) =>
        t.id === tierId ? { ...t, appliesTo: t.appliesTo.filter((a) => a !== tag) } : t
      )
    );
    markDirty();
  };

  const handleSave = async () => {
    try {
      await leadService.updateRouletteConfig({
        distMethod,
        respectSpecialty,
        respectRegion,
        respectSchedule,
        autoCapLimit,
        slaTiers,
        escalation,
        notifChannels
      });
      setDirty(false);
      toast.success("Configuracoes de regras e SLA salvas", {
        description: `${slaTiers.length} niveis SLA, ${escalation.length} passos de escalacao`,
      });
    } catch (error) {
      console.error("Error saving SLA config:", error);
      toast.error("Erro ao salvar configuracoes");
    }
  };

  const handleReset = () => {
    setDistMethod("sequential");
    setRespectSpecialty(true);
    setRespectRegion(true);
    setRespectSchedule(false);
    setAutoCapLimit(true);
    setSlaTiers(DEFAULT_SLA_TIERS);
    setEscalation(DEFAULT_ESCALATION);
    setNotifChannels(DEFAULT_NOTIF);
    setExpandedTier(null);
    setDirty(true);
    toast.info("Configuracoes restauradas para o padrao (nao salvo)");
  };

  // ─── Render ──
  return (
    <div className="space-y-6 max-w-5xl">
      {/* ─── Section 1: Distribution Method ─── */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h3 className="text-lg font-bold text-slate-900 mb-1 flex items-center gap-2">
          <RefreshCw className="w-5 h-5 text-primary-600" /> Metodo de Distribuicao
        </h3>
        <p className="text-sm text-slate-500 mb-5">
          Escolha como os leads serao distribuidos entre os corretores da roleta.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {DIST_METHODS.map((dm) => (
            <label
              key={dm.value}
              className={clsx(
                "flex items-start gap-4 p-4 border rounded-xl cursor-pointer transition-colors",
                distMethod === dm.value
                  ? "border-primary-600 bg-primary-50/50 ring-1 ring-primary-600/20"
                  : "border-slate-200 hover:border-primary-300"
              )}
              onClick={() => { setDistMethod(dm.value); markDirty(); }}
            >
              <input
                type="radio"
                name="dist_method"
                checked={distMethod === dm.value}
                onChange={() => { setDistMethod(dm.value); markDirty(); }}
                className="mt-1 text-primary-600 focus:ring-primary-600 border-slate-300"
              />
              <div>
                <span className="block text-sm font-bold text-slate-900">{dm.label}</span>
                <span className="block text-xs text-slate-600 mt-1">{dm.desc}</span>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* ─── Section 2: Filters & Specialty ─── */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h3 className="text-lg font-bold text-slate-900 mb-1 flex items-center gap-2">
          <Filter className="w-5 h-5 text-primary-600" /> Filtros e Especialidades
        </h3>
        <p className="text-sm text-slate-500 mb-5">
          Configure como os filtros de especialidade e regiao afetam a distribuicao.
        </p>
        <div className="space-y-3">
          {[
            {
              checked: respectSpecialty,
              onChange: (v: boolean) => { setRespectSpecialty(v); markDirty(); },
              label: "Respeitar especialidade do corretor",
              desc: 'Lead de "Locacao" vai apenas para corretores marcados com "Locacao"',
            },
            {
              checked: respectRegion,
              onChange: (v: boolean) => { setRespectRegion(v); markDirty(); },
              label: "Respeitar regiao de atuacao",
              desc: "Cruza a regiao de interesse do lead com a regiao do corretor",
            },
            {
              checked: respectSchedule,
              onChange: (v: boolean) => { setRespectSchedule(v); markDirty(); },
              label: "Respeitar horario de expediente do corretor",
              desc: "Nao distribui leads fora do horario configurado de cada corretor",
            },
            {
              checked: autoCapLimit,
              onChange: (v: boolean) => { setAutoCapLimit(v); markDirty(); },
              label: "Limite automatico de carga diaria",
              desc: "Pausa automaticamente corretores que atingirem o limite maximo de leads/dia",
            },
          ].map((item, i) => (
            <label
              key={i}
              className={clsx(
                "flex items-start gap-3 p-4 border rounded-xl cursor-pointer transition-colors",
                item.checked ? "bg-primary-50/30 border-primary-200" : "bg-slate-50 border-slate-200"
              )}
            >
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => item.onChange(e.target.checked)}
                className="mt-0.5 text-primary-600 rounded border-slate-300 focus:ring-primary-600"
              />
              <div>
                <span className="block text-sm font-bold text-slate-700">{item.label}</span>
                <span className="block text-xs text-slate-500 mt-0.5">{item.desc}</span>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* ─── Section 3: SLA Tiers ─── */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Clock className="w-5 h-5 text-primary-600" /> Niveis de SLA
          </h3>
          <button
            onClick={() => setShowAddTier(true)}
            className="flex items-center gap-1.5 text-sm font-bold text-primary-600 hover:text-primary-700 transition-colors"
          >
            <Plus className="w-4 h-4" /> Novo Nivel
          </button>
        </div>
        <p className="text-sm text-slate-500 mb-5">
          Configure tempos limite, acoes pos-expiracaoao e criterios de aplicacao para cada nivel de urgencia.
        </p>

        <div className="space-y-4">
          {slaTiers.map((tier) => {
            const colors = COLOR_MAP[tier.color] || COLOR_MAP.primary;
            const isExpanded = expandedTier === tier.id;

            return (
              <motion.div
                key={tier.id}
                layout
                className={clsx(
                  "border rounded-2xl overflow-hidden transition-colors",
                  isExpanded ? `${colors.border} ring-1 ring-${tier.color}-600/10` : "border-slate-200"
                )}
              >
                {/* Tier Header */}
                <div
                  className={clsx(
                    "flex items-center gap-4 px-5 py-4 cursor-pointer transition-colors",
                    isExpanded ? colors.bg : "bg-white hover:bg-slate-50"
                  )}
                  onClick={() => setExpandedTier(isExpanded ? null : tier.id)}
                >
                  <div className={clsx("w-10 h-10 rounded-xl flex items-center justify-center", colors.badge)}>
                    <Timer className={clsx("w-5 h-5", colors.text)} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{tier.name}</span>
                      <span className={clsx("px-2 py-0.5 text-[10px] font-bold rounded-full", colors.badge, colors.text)}>
                        {tier.timeLimitMin}min
                      </span>
                      {tier.actions.markAsUrgent && (
                        <span className="px-1.5 py-0.5 text-[9px] font-bold text-rose-600 bg-rose-50 rounded border border-rose-200">
                          URGENTE
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {tier.appliesTo.map((tag) => (
                        <span key={tag} className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-medium">
                          {tag}
                        </span>
                      ))}
                      {tier.appliesTo.length === 0 && (
                        <span className="text-[10px] text-slate-400 italic">Nenhum criterio definido</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                      onClick={(e) => { e.stopPropagation(); removeTier(tier.id); }}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </div>
                </div>

                {/* Tier Expanded Config */}
                <AnimatePresence>
                  {isExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div className="px-5 pb-5 pt-3 border-t border-slate-100 bg-slate-50/40 space-y-5">
                        {/* Time & Retries */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1.5">Tempo Limite (min)</label>
                            <input
                              type="number"
                              min={1}
                              max={60}
                              value={tier.timeLimitMin}
                              onChange={(e) => updateTier(tier.id, { timeLimitMin: Math.max(1, parseInt(e.target.value) || 1) })}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                            />
                            <p className="text-[10px] text-slate-400 mt-1">
                              Corretor tem {tier.timeLimitMin} min para aceitar o lead
                            </p>
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1.5">Tentativas Max</label>
                            <input
                              type="number"
                              min={1}
                              max={10}
                              value={tier.maxRetries}
                              onChange={(e) => updateTier(tier.id, { maxRetries: Math.max(1, parseInt(e.target.value) || 1) })}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                            />
                            <p className="text-[10px] text-slate-400 mt-1">
                              Quantos corretores tentar antes de escalar
                            </p>
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1.5">Nome do Nivel</label>
                            <input
                              type="text"
                              value={tier.name}
                              onChange={(e) => updateTier(tier.id, { name: e.target.value })}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                            />
                          </div>
                        </div>

                        {/* Actions on SLA Expire */}
                        <div>
                          <label className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Acoes Pos-SLA Expirado
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {[
                              { key: "redirectNext" as const, label: "Redirecionar para proximo da fila", icon: ArrowRightLeft },
                              { key: "autoPauseBroker" as const, label: "Pausar corretor automaticamente", icon: Pause },
                              { key: "notifyManager" as const, label: "Notificar gerente/supervisor", icon: Bell },
                              { key: "escalateToSupervisor" as const, label: "Escalar para supervisor", icon: TrendingUp },
                              { key: "markAsUrgent" as const, label: "Marcar lead como urgente", icon: AlertCircle },
                            ].map((act) => {
                              const ActIcon = act.icon;
                              return (
                                <label
                                  key={act.key}
                                  className={clsx(
                                    "flex items-center gap-2.5 p-3 border rounded-xl cursor-pointer transition-colors",
                                    tier.actions[act.key]
                                      ? "bg-amber-50/50 border-amber-200"
                                      : "bg-white border-slate-200 hover:border-slate-300"
                                  )}
                                >
                                  <input
                                    type="checkbox"
                                    checked={tier.actions[act.key]}
                                    onChange={(e) => updateTierAction(tier.id, act.key, e.target.checked)}
                                    className="rounded border-slate-300 text-amber-600 focus:ring-amber-600"
                                  />
                                  <ActIcon className={clsx("w-3.5 h-3.5 flex-shrink-0", tier.actions[act.key] ? "text-amber-600" : "text-slate-400")} />
                                  <span className="text-xs font-bold text-slate-700">{act.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>

                        {/* Applies To (Tags) */}
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-2">
                            Criterios de Aplicacao (tags)
                          </label>
                          <p className="text-[10px] text-slate-400 mb-2">
                            Adicione tags que definem quando este nivel SLA se aplica (Ex: "Alto Padrao", "VIP", "Locacao").
                          </p>
                          <div className="flex flex-wrap gap-2 mb-2">
                            {tier.appliesTo.map((tag) => (
                              <span
                                key={tag}
                                className={clsx(
                                  "flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg",
                                  colors.badge,
                                  colors.text
                                )}
                              >
                                {tag}
                                <button onClick={() => removeTag(tier.id, tag)} className="hover:opacity-70">
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={tagInput[tier.id] || ""}
                              onChange={(e) => setTagInput((prev) => ({ ...prev, [tier.id]: e.target.value }))}
                              onKeyDown={(e) => e.key === "Enter" && addTag(tier.id)}
                              placeholder="Adicionar tag..."
                              className="flex-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                            />
                            <button
                              onClick={() => addTag(tier.id)}
                              className="p-1.5 text-primary-600 hover:bg-primary-50 rounded-lg transition-colors"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}

          {/* Add Tier Inline */}
          <AnimatePresence>
            {showAddTier ? (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="border-2 border-dashed border-primary-200 rounded-2xl p-5 bg-primary-50/30"
              >
                <h4 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
                  <Plus className="w-4 h-4 text-primary-600" /> Novo Nivel SLA
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Nome</label>
                    <input
                      type="text"
                      value={newTierName}
                      onChange={(e) => setNewTierName(e.target.value)}
                      placeholder="Ex: Corporativo"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                      autoFocus
                      onKeyDown={(e) => e.key === "Enter" && addTier()}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Cor</label>
                    <div className="flex items-center gap-2">
                      {Object.keys(COLOR_MAP).map((c) => (
                        <button
                          key={c}
                          onClick={() => setNewTierColor(c)}
                          className={clsx(
                            "w-8 h-8 rounded-lg border-2 transition-all",
                            COLOR_MAP[c].badge,
                            newTierColor === c ? `${COLOR_MAP[c].border} ring-2 ring-offset-1 ring-${c}-400` : "border-transparent"
                          )}
                        />
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    onClick={() => { setShowAddTier(false); setNewTierName(""); }}
                    className="px-4 py-2 text-sm font-bold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={addTier}
                    className="flex items-center gap-2 px-5 py-2 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm"
                  >
                    <Plus className="w-4 h-4" /> Criar Nivel
                  </button>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </div>

      {/* ─── Section 4: Escalation Chain ─── */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div
          className="flex items-center justify-between cursor-pointer"
          onClick={() => setShowEscalation(!showEscalation)}
        >
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-primary-600" /> Cadeia de Escalacao
          </h3>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-medium">{escalation.length} passos</span>
            {showEscalation ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
          </div>
        </div>
        <p className="text-sm text-slate-500 mt-1 mb-4">
          Defina acoes automaticas em cadeia quando nenhum corretor aceitar o lead apos multiplas tentativas.
        </p>

        <AnimatePresence>
          {showEscalation && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="space-y-3">
                {escalation.map((step, index) => (
                  <div key={step.id} className="flex items-center gap-4">
                    {/* Timeline dot */}
                    <div className="flex flex-col items-center flex-shrink-0">
                      <div className={clsx(
                        "w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold border-2",
                        index === 0
                          ? "bg-primary-600 text-white border-primary-600"
                          : "bg-white text-slate-600 border-slate-300"
                      )}>
                        {index + 1}
                      </div>
                      {index < escalation.length - 1 && (
                        <div className="w-0.5 h-6 bg-slate-200 mt-1" />
                      )}
                    </div>

                    {/* Step Config */}
                    <div className="flex-1 flex items-center gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <label className="text-[10px] font-bold text-slate-500 uppercase">Apos</label>
                        <input
                          type="number"
                          min={1}
                          value={step.afterMinutes}
                          onChange={(e) => updateEscalation(step.id, { afterMinutes: parseInt(e.target.value) || 1 })}
                          className="w-16 px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs text-center focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                        />
                        <label className="text-[10px] font-bold text-slate-500">min</label>
                      </div>
                      <div className="flex-1">
                        <input
                          type="text"
                          value={step.label}
                          onChange={(e) => updateEscalation(step.id, { label: e.target.value })}
                          className="w-full px-3 py-1 bg-white border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                        />
                      </div>
                      <select
                        value={step.action}
                        onChange={(e) => updateEscalation(step.id, { action: e.target.value as any })}
                        className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-[10px] font-bold focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                      >
                        <option value="notify_manager">Notificar Gerente</option>
                        <option value="redirect_team">Redirecionar Equipe</option>
                        <option value="notify_whatsapp">Alerta WhatsApp</option>
                        <option value="auto_assign_supervisor">Atribuir Supervisor</option>
                      </select>
                      <button
                        onClick={() => removeEscalationStep(step.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                <button
                  onClick={addEscalationStep}
                  className="flex items-center gap-2 ml-12 text-xs font-bold text-primary-600 hover:text-primary-700 mt-2 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" /> Adicionar passo de escalacao
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ─── Section 5: Notification Channels ─── */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h3 className="text-lg font-bold text-slate-900 mb-1 flex items-center gap-2">
          <Zap className="w-5 h-5 text-primary-600" /> Canais de Notificacao Imediata
        </h3>
        <p className="text-sm text-slate-500 mb-5">
          Configure como os corretores serao notificados quando receberem um lead.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {notifChannels.map((ch) => {
            const NIcon = NOTIF_ICONS[ch.icon] || Bell;
            return (
              <div
                key={ch.id}
                onClick={() => toggleNotif(ch.id)}
                className={clsx(
                  "flex items-center gap-4 p-4 border rounded-xl cursor-pointer transition-all",
                  ch.enabled
                    ? "border-emerald-200 bg-emerald-50/40 ring-1 ring-emerald-600/10"
                    : "border-slate-200 bg-slate-50 opacity-70 hover:opacity-90"
                )}
              >
                <div
                  className={clsx(
                    "w-10 h-10 rounded-full flex items-center justify-center transition-colors",
                    ch.enabled ? "bg-emerald-100" : "bg-slate-200"
                  )}
                >
                  <NIcon className={clsx("w-5 h-5", ch.enabled ? "text-emerald-600" : "text-slate-500")} />
                </div>
                <div className="flex-1 min-w-0">
                  <span className="block text-sm font-bold text-slate-900">{ch.name}</span>
                  <span className="block text-xs text-slate-500 mt-0.5">{ch.description}</span>
                </div>
                <div
                  className={clsx(
                    "w-10 h-6 rounded-full flex items-center px-0.5 transition-colors",
                    ch.enabled ? "bg-emerald-500" : "bg-slate-300"
                  )}
                >
                  <motion.div
                    className="w-5 h-5 bg-white rounded-full shadow-sm"
                    animate={{ x: ch.enabled ? 16 : 0 }}
                    transition={{ type: "spring", stiffness: 500, damping: 30 }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ─── Footer Actions ─── */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={handleReset}
            className="flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors"
          >
            <RotateCcw className="w-4 h-4" /> Restaurar Padrao
          </button>
          {dirty && (
            <span className="flex items-center gap-1.5 text-xs font-bold text-amber-600 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200">
              <AlertCircle className="w-3 h-3" /> Alteracoes nao salvas
            </span>
          )}
        </div>
        <button
          onClick={handleSave}
          className={clsx(
            "flex items-center gap-2 px-6 py-2.5 text-sm font-bold rounded-xl transition-colors shadow-sm",
            dirty
              ? "bg-primary-600 text-white hover:bg-primary-700"
              : "bg-slate-100 text-slate-400 border border-slate-200"
          )}
        >
          <Save className="w-4 h-4" /> Salvar Configuracoes
        </button>
      </div>
    </div>
  );
}
