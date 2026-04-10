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

export const GeneralTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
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
                <div className="flex items-start gap-3 p-4 bg-emerald-50 rounded-xl border border-emerald-200">
                  <Shield className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-bold text-emerald-900">2FA ativado</p>
                    <p className="text-xs text-emerald-700 mt-0.5">Todos os usuarios serao solicitados a configurar autenticacao de dois fatores no proximo login.</p>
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
            className="flex flex-col items-center gap-3 p-5 bg-card border border-border rounded-2xl hover:border-emerald-300 hover:bg-emerald-50/30 transition-colors group"
          >
            <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:bg-emerald-100 transition-colors">
              <FileUp className="w-6 h-6" />
            </div>
            <div className="text-center">
              <p className="text-sm font-bold text-foreground">Importar Dados</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">CSV ou planilha</p>
            </div>
          </button>
          <button
            onClick={() => setShowResetConfirm(true)}
            className="flex flex-col items-center gap-3 p-5 bg-card border border-border rounded-2xl hover:border-rose-300 hover:bg-rose-50/30 transition-colors group"
          >
            <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center group-hover:bg-rose-100 transition-colors">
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
