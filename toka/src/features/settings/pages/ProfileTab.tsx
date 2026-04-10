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

export const ProfileTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const { user, refreshUserData } = useAuth();
  const [profile, setProfile] = useState({
    name: user?.fullname || (user as any)?.name || "",
    email: user?.email || "",
    phone: (user as any)?.phone || "",
    bio: (user as any)?.bio || "",
    avatarPreview: (user as any)?.avatar_url || null,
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
    }
  }));

  // Atualiza o estado local quando os dados do user mudarem (ex: ao carregar)
  useEffect(() => {
    if (user) {
      setProfile(prev => ({
        ...prev,
        name: user.fullname || (user as any).name || prev.name,
        email: user.email || prev.email,
        phone: (user as any).phone || prev.phone,
        bio: (user as any).bio || prev.bio,
        avatarPreview: (user as any).avatar_url || prev.avatarPreview,
      }));
    }
  }, [user]);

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
              <SettingsInput value={profile.phone} onChange={(v) => update("phone", v)} icon={<Phone className="w-4 h-4" />} />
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
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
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
                  <div className="p-3 bg-rose-50 text-rose-600 text-sm font-medium rounded-xl border border-rose-100">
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

