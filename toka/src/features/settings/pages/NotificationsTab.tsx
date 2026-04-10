import React, { useState, useEffect, useRef, useImperativeHandle, forwardRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Save, User, Building, Key, Bell, CreditCard, 
  Palette, Shield, Webhook, Link2, Upload, Trash2, 
  Plus, ExternalLink, Mail, MessageSquare, AlertCircle, 
  CheckCircle2, Copy, RefreshCw, Eye, EyeOff, X, Code, Check
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../../../app/context/AuthContext";
import { useTheme } from "../../../app/context/ThemeContext";
import { settingsService, NotificationChannel, GeneralSettings, AppearanceSettings, Integration, WebhookEndpoint, CustomRole } from "../../../app/services/settings.service";
import { SectionCard } from "../components/SectionCard";
import { PortalIntegration, PORTAL_INFO } from "../../../app/services/portal.service";

export interface TabRef {
  save: () => Promise<void>;
}

export const NotificationsTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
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
                                        : "bg-muted text-slate-300 hover:bg-muted"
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

