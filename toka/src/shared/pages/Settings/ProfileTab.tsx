import React, { useState, useEffect, useRef, forwardRef, useImperativeHandle, useId } from "react";
import { Upload, Phone, Key } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../../context/AuthContext";
import { useAgentsContext } from "../../context/AgentsContext";
import { usePermissionsContext } from "../../context/PermissionsContext";
import { Button } from "../../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../ui/dialog";
import { UserAvatar } from "../../components/UserAvatar";
import { WeeklyHoursGrid, type BusinessHoursValue } from "../../components/WeeklyHoursGrid";
import { MultiSelectTagPicker } from "../../components/MultiSelectTagPicker";
import { DEFAULT_QUAL_FIELDS, extractCapabilityOptions } from "../../components/QualificationFormBuilder";
import { settingsService } from "../../services/settings.service";
import { unwrapApiData } from "../../services/api";
import { leadService, type QualField, type QualRoutingConfig } from "../../services/lead.service";
import { brokerService, type BrokerDTO, type BusinessHoursDTO } from "../../services/broker.service";
import { formatPhoneBR, parsePhoneBR } from "../../utils/masks";
import { SectionCard, SettingsInput, type TabRef } from "./_shared";
import { TwoFactorSettingsCard } from "../../components/security/TwoFactorSettingsCard";
import { PasswordRequirementsList } from "../../components/security/PasswordRequirementsList";
import { PasswordInput } from "../../components/security/PasswordInput";
import { passwordSchema } from "../../lib/passwordPolicy";
import { notifyApiError } from "../../services/errorToast";

export const ProfileTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const { user, refreshUserData } = useAuth();
  const { refreshBrokers } = useAgentsContext();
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
    creci: string;
    specialties: string[];
    regions: string[];
    businessHours: BusinessHoursValue;
  }>({ creci: "", specialties: [], regions: [], businessHours: null });
  const [brokerQualOptions, setBrokerQualOptions] = useState<{ specialties: string[]; regions: string[] }>({
    specialties: [],
    regions: [],
  });

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordData, setPasswordData] = useState({ current: "", new: "", confirm: "" });
  const [passwordError, setPasswordError] = useState("");
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const bioId = useId();
  const nameId = useId();
  const emailId = useId();
  const phoneId = useId();
  const creciId = useId();
  const hoursLabelId = useId();
  const passwordCurrentId = useId();
  const passwordNewId = useId();
  const passwordConfirmId = useId();
  const passwordErrorId = useId();

  const closePasswordModal = () => {
    if (isSavingPassword) return;
    setShowPasswordModal(false);
    setPasswordData({ current: "", new: "", confirm: "" });
    setPasswordError("");
  };

  const handleChangePassword = async () => {
    if (isSavingPassword) return;
    const pwdCheck = passwordSchema.safeParse(passwordData.new);
    if (!pwdCheck.success) {
      setPasswordError(pwdCheck.error.issues[0]?.message || "A senha não atende aos requisitos mínimos.");
      return;
    }
    if (!passwordData.new || passwordData.new !== passwordData.confirm) {
      setPasswordError("As novas senhas não coincidem.");
      return;
    }
    setIsSavingPassword(true);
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
      setPasswordError(e?.response?.data?.message || e?.message || "Erro ao alterar a senha.");
    } finally {
      setIsSavingPassword(false);
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const loadedBrokerPhoneRef = useRef<string | null>(null);
  const hasBrokerRecordRef = useRef(false);
  // true depois que o usuário edita qualquer campo: o formulário passa a ser
  // a fonte da verdade até desmontar (a aba remonta ao navegar e re-semeia).
  const profileEditedRef = useRef(false);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const result = await settingsService.uploadAvatar(file);
      setProfile((prev) => ({ ...prev, avatarPreview: result.avatar_url }));
      toast.success("Foto de perfil atualizada!");
      if (refreshUserData) await refreshUserData();
      onChange();
    } catch (error: any) {
      notifyApiError(error, { context: "Enviar foto de perfil" });
    }
  };

  const snapshotBrokerQual = (v: { creci?: string; specialties: string[]; regions: string[]; businessHours: BusinessHoursValue }) => {
    const cr = String(v.creci || "").trim();
    const sp = Array.from(new Set((v.specialties ?? []).map((s) => String(s || "").trim()).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b),
    );
    const rg = Array.from(new Set((v.regions ?? []).map((s) => String(s || "").trim()).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b),
    );
    const bh = v.businessHours ?? null;
    return JSON.stringify({ creci: cr, specialties: sp, regions: rg, businessHours: bh });
  };

  const persistBrokerQualification = async (options?: { qualDirty?: boolean }) => {
    if (!user?.id) return;
    const normalizedPhone = parsePhoneBR(profile.phone);
    const qualDirty =
      options?.qualDirty ?? Boolean(brokerQualSnapshot && brokerQualSnapshot !== snapshotBrokerQual(brokerQual));
    if (!hasBrokerRecordRef.current && !qualDirty) return;
    const currentBrokerPhone = loadedBrokerPhoneRef.current !== null ? parsePhoneBR(loadedBrokerPhoneRef.current) : "";
    const phoneNeedsSync = hasBrokerRecordRef.current
      ? currentBrokerPhone !== normalizedPhone
      : qualDirty && normalizedPhone !== "";

    if (!qualDirty && !phoneNeedsSync) return;

    const qualFields = {
      creci: brokerQual.creci.trim(),
      specialties: brokerQual.specialties,
      regions: brokerQual.regions,
      business_hours: (brokerQual.businessHours as BusinessHoursDTO) ?? undefined,
    };
    const payload = qualDirty
      ? { ...qualFields, ...(phoneNeedsSync ? { phone: normalizedPhone } : {}) }
      : { phone: normalizedPhone };

    const writeSelf = async () => {
      if (!canWriteBrokers) {
        await brokerService.updateMyQualification(payload);
        return;
      }
      try {
        await brokerService.update(user.id, payload);
      } catch (err: any) {
        if (err?.response?.status !== 404) throw err;
        await brokerService.create({
          id: user.id,
          name: profile.name.trim() || user.fullname || user.email || "Corretor",
          role: (user as any).functional_role || user.role || "corretor",
          email: user.email || "",
          active: true,
          ...(qualDirty ? qualFields : {}),
          ...(normalizedPhone ? { phone: normalizedPhone } : {}),
        });
      }
    };

    try {
      await writeSelf();
    } catch (err) {
      if (qualDirty) throw err;
      return;
    }

    if (qualDirty) setBrokerQualSnapshot(snapshotBrokerQual(brokerQual));
    hasBrokerRecordRef.current = true;
    if (phoneNeedsSync) loadedBrokerPhoneRef.current = normalizedPhone;
    refreshBrokers().catch(() => {});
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

      const qualDirty = !!(user?.id && brokerQualSnapshot && brokerQualSnapshot !== snapshotBrokerQual(brokerQual));
      await persistBrokerQualification({ qualDirty });
    },
  }));

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!user?.id) return;
      setBrokerQualLoading(true);
      try {
        const loadOwnBroker = async (): Promise<BrokerDTO | null> => {
          try {
            const res = await brokerService.getMyBroker({ optional: true });
            return unwrapApiData<BrokerDTO | null>(res) ?? null;
          } catch (err: any) {
            const status = err?.response?.status;
            if (status !== 405 && status !== 501) return null;
          }
          try {
            const fallbackRes = await brokerService.getById(user.id);
            return unwrapApiData<BrokerDTO | null>(fallbackRes) ?? null;
          } catch {
            return null;
          }
        };

        const [cfgResult, brokerResult] = await Promise.allSettled([
          leadService.getRouletteConfig(),
          loadOwnBroker(),
        ]);
        if (!active) return;

        const cfg = cfgResult.status === "fulfilled" ? cfgResult.value : null;
        const broker = brokerResult.status === "fulfilled" ? brokerResult.value : null;
        const fields: QualField[] =
          Array.isArray((cfg as any)?.qualFields) && (cfg as any).qualFields.length > 0
            ? ((cfg as any).qualFields as QualField[])
            : (DEFAULT_QUAL_FIELDS as QualField[]);
        const routing = ((cfg as any)?.qualRouting as QualRoutingConfig | undefined) ?? null;

        const next = {
          creci: typeof broker?.creci === "string" ? broker.creci : "",
          specialties: Array.isArray(broker?.specialties) ? broker!.specialties : [],
          regions: Array.isArray(broker?.regions) ? broker!.regions : [],
          businessHours: ((broker?.business_hours as BusinessHoursDTO) ?? null) as BusinessHoursValue,
        };
        hasBrokerRecordRef.current = Boolean(broker);
        loadedBrokerPhoneRef.current = broker ? (typeof broker.phone === "string" ? broker.phone : "") : null;
        setBrokerQual(next);
        setBrokerQualSnapshot(snapshotBrokerQual(next));

        setBrokerQualOptions(extractCapabilityOptions(fields, routing, [next]));
      } finally {
        if (active) setBrokerQualLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [user?.id]);

  const seedUserId = user?.id ?? "";
  const seedUserName = user?.fullname || (user as any)?.name || "";
  const seedUserEmail = user?.email || "";
  const seedUserPhone = (user as any)?.phone || "";
  const seedUserBio = (user as any)?.bio || "";
  const seedUserAvatarUrl = (user as any)?.avatar_url || "";

  useEffect(() => {
    // Semeia o formulário a partir do contexto de auth APENAS até o primeiro
    // toque de edição. Depois disso o objeto `user` fica stale (ele só muda no
    // refresh pós-save) e qualquer re-sync sobrescreveria o que o usuário
    // digitou — era isso que impedia editar o nome completo.
    if (!seedUserId || profileEditedRef.current) return;
    setProfile((prev) => ({
      ...prev,
      name: seedUserName || prev.name,
      email: seedUserEmail || prev.email,
      phone: seedUserPhone || prev.phone,
      bio: seedUserBio || prev.bio,
      avatarPreview: seedUserAvatarUrl || prev.avatarPreview,
    }));
  }, [seedUserId, seedUserName, seedUserEmail, seedUserPhone, seedUserBio, seedUserAvatarUrl]);

  const update = <K extends keyof typeof profile>(key: K, value: (typeof profile)[K]) => {
    profileEditedRef.current = true;
    setProfile((prev) => ({ ...prev, [key]: value }));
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
              <Button variant="outline" onClick={() => fileInputRef.current?.click()}>
                <Upload className="w-4 h-4" />
                Trocar Foto
              </Button>
              <p className="text-caption text-muted-foreground">JPG ou PNG, max. 2MB.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label htmlFor={nameId} className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Nome Completo <span aria-hidden="true" className="text-status-critical">*</span></label>
              <SettingsInput id={nameId} ariaLabel="Nome Completo" required value={profile.name} onChange={(v) => update("name", v)} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={emailId} className="text-xs font-bold text-muted-foreground uppercase tracking-wider">E-mail (Login) <span aria-hidden="true" className="text-status-critical">*</span></label>
              <SettingsInput id={emailId} ariaLabel="E-mail (Login)" required value={profile.email} onChange={(v) => update("email", v)} type="email" disabled />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={phoneId} className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Telefone <span aria-hidden="true" className="text-status-critical">*</span></label>
              <SettingsInput id={phoneId} ariaLabel="Telefone" required value={formatPhoneBR(profile.phone)} onChange={(v) => update("phone", parsePhoneBR(v))} icon={<Phone className="w-4 h-4" />} />
            </div>
            <div className="space-y-1.5">
              <span className="block text-xs font-bold text-muted-foreground uppercase tracking-wider">Cargo / Papel</span>
              <div className="px-3 py-2.5 bg-muted border border-border rounded-xl text-sm text-muted-foreground font-medium capitalize">
                {user?.permission === "admin" || user?.permission === "owner" ? "Administrador" : user?.permission || user?.role || "Usuário"}
              </div>
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor={bioId} className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Bio / Descrição Breve</label>
              <textarea
                id={bioId}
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
              <div className="space-y-1.5 max-w-sm">
                <label htmlFor={creciId} className="text-xs font-bold text-muted-foreground uppercase tracking-wider">CRECI</label>
                <SettingsInput
                  id={creciId}
                  ariaLabel="CRECI"
                  value={brokerQual.creci}
                  onChange={(v) => {
                    setBrokerQual((prev) => ({ ...prev, creci: v }));
                    onChange();
                  }}
                  placeholder="Ex: CRECI-SP 123456-F"
                />
              </div>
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
              <span id={hoursLabelId} className="block text-xs font-bold text-muted-foreground uppercase tracking-wider">Horário para receber leads</span>
              <div role="group" aria-labelledby={hoursLabelId} className="rounded-2xl border border-border bg-card p-4">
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
                <Button
                  type="button"
                  variant="warning"
                  size="sm"
                  loading={brokerQualSaving}
                  loadingText="Salvando…"
                  onClick={async () => {
                    if (!user?.id) return;
                    if (brokerQualSaving) return;
                    setBrokerQualSaving(true);
                    try {
                      await persistBrokerQualification({ qualDirty: true });
                      toast.success("Qualificação atualizada");
                    } catch {
                      toast.error("Erro ao atualizar qualificação");
                    } finally {
                      setBrokerQualSaving(false);
                    }
                  }}
                >
                  Salvar
                </Button>
              </div>
            )}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Segurança da Conta" subtitle="Gerencie sua senha e métodos de acesso">
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-2">
            <div>
              <p className="text-sm font-bold text-foreground">Senha de Acesso</p>
              <p className="text-xs text-muted-foreground mt-0.5">Gerencie sua senha e revise os acessos da sua conta</p>
            </div>
            <Button variant="outline" onClick={() => setShowPasswordModal(true)} className="w-full sm:w-auto">
              <Key className="w-4 h-4" /> Alterar Senha
            </Button>
          </div>
          <TwoFactorSettingsCard />
        </div>
      </SectionCard>

      <Dialog
        open={showPasswordModal}
        onOpenChange={(next) => {
          if (!next) closePasswordModal();
        }}
      >
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
          <div className="p-6 border-b border-border pr-12">
            <DialogTitle className="text-lg font-bold text-foreground">Alterar Senha</DialogTitle>
            <DialogDescription className="text-sm mt-1">Insira sua senha atual e a nova senha</DialogDescription>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleChangePassword();
            }}
          >
            <div className="p-6 space-y-4">
              {passwordError && (
                <div id={passwordErrorId} role="alert" className="p-3 bg-status-critical-soft text-status-critical text-sm font-medium rounded-xl border border-status-critical/20">
                  {passwordError}
                </div>
              )}
              <div>
                <label htmlFor={passwordCurrentId} className="block text-sm font-bold text-foreground mb-1.5">Senha Atual</label>
                <PasswordInput
                  id={passwordCurrentId}
                  autoComplete="current-password"
                  required
                  aria-required="true"
                  aria-invalid={passwordError ? true : undefined}
                  aria-describedby={passwordError ? passwordErrorId : undefined}
                  value={passwordData.current}
                  onChange={(e) => setPasswordData((prev) => ({ ...prev, current: e.target.value }))}
                  className="py-2"
                />
              </div>
              <div>
                <label htmlFor={passwordNewId} className="block text-sm font-bold text-foreground mb-1.5">Nova Senha</label>
                <PasswordInput
                  id={passwordNewId}
                  autoComplete="new-password"
                  required
                  aria-required="true"
                  aria-invalid={passwordError ? true : undefined}
                  aria-describedby={passwordError ? passwordErrorId : undefined}
                  value={passwordData.new}
                  onChange={(e) => setPasswordData((prev) => ({ ...prev, new: e.target.value }))}
                  className="py-2"
                />
                <PasswordRequirementsList password={passwordData.new} />
              </div>
              <div>
                <label htmlFor={passwordConfirmId} className="block text-sm font-bold text-foreground mb-1.5">Confirmar Nova Senha</label>
                <PasswordInput
                  id={passwordConfirmId}
                  autoComplete="new-password"
                  required
                  aria-required="true"
                  aria-invalid={passwordError ? true : undefined}
                  aria-describedby={passwordError ? passwordErrorId : undefined}
                  value={passwordData.confirm}
                  onChange={(e) => setPasswordData((prev) => ({ ...prev, confirm: e.target.value }))}
                  className="py-2"
                />
              </div>
            </div>

            <div className="p-6 bg-muted border-t border-border flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
              <Button
                type="button"
                variant="ghost"
                disabled={isSavingPassword}
                onClick={closePasswordModal}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                loading={isSavingPassword}
                loadingText="Salvando..."
                disabled={isSavingPassword || !passwordData.current || !passwordData.new || !passwordData.confirm}
              >
                Salvar Nova Senha
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
});
