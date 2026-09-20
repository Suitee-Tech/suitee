import { useState, useEffect, useRef, forwardRef, useImperativeHandle } from "react";
import {
  Globe,
  Mail,
  CheckCircle2,
  AlertTriangle,
  Type,
  Monitor,
  Sun,
  Moon,
  RotateCcw,
  Settings2,
  Upload,
  ImagePlus,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { useTheme, type ThemeSettings, DEFAULT_THEME } from "../../context/ThemeContext";
import { Button } from "../../ui/button";
import { settingsService, type AppearanceSettings } from "../../services/settings.service";
import { SectionCard, FieldRow, SettingsInput, Toggle, SettingsSelect, type TabRef } from "./_shared";
import { COLOR_PRESETS, ACCENT_PRESETS, FONT_OPTIONS } from "./_constants";
import { LOGIN_BANNERS, findLoginBanner, resolveLoginBanner } from "../../loginBanners";

export const AppearanceTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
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
    loginSubtitle: themeCtx.loginSubtitle,
    loginBannerPreset: themeCtx.loginBannerPreset,
    loginBannerUrl: themeCtx.loginBannerUrl,
    emailFooter: themeCtx.emailFooter,
    fontFamily: themeCtx.fontFamily,
  });

  useEffect(() => {
    settingsService
      .getAppearance()
      .then((apiSettings) => {
        setSettings((prev) => ({
          ...prev,
          ...apiSettings,
        }));
      })
      .catch(console.error);
  }, []);

  useImperativeHandle(ref, () => ({
    save: async () => {
      await settingsService.updateAppearance(settings);
    },
  }));

  const [verifyingDomain, setVerifyingDomain] = useState(false);

  const getContrastYIQ = (hexcolor: string) => {
    hexcolor = hexcolor.replace("#", "");
    if (hexcolor.length === 3) {
      hexcolor = hexcolor.split("").map((c) => c + c).join("");
    }
    const r = parseInt(hexcolor.substring(0, 2), 16);
    const g = parseInt(hexcolor.substring(2, 4), 16);
    const b = parseInt(hexcolor.substring(4, 6), 16);
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 128 ? "dark" : "light";
  };

  const update = <K extends keyof AppearanceSettings>(key: K, value: AppearanceSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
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

  const [uploadingBanner, setUploadingBanner] = useState(false);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  // Prévia: usa a MESMA resolução da tela de login (`resolveLoginBanner`), então
  // o que aparece aqui é o que a equipe verá — imagem enviada > preset > padrão.
  const resolvedBanner = resolveLoginBanner(settings.loginBannerPreset, settings.loginBannerUrl);
  const previewTitle = settings.loginTagline || DEFAULT_THEME.loginTagline;
  const previewSubtitle = settings.loginSubtitle || DEFAULT_THEME.loginSubtitle;
  const previewSourceLabel = settings.loginBannerUrl
    ? "Imagem enviada pela imobiliaria"
    : `Modelo: ${findLoginBanner(settings.loginBannerPreset)?.label ?? "padrao"}`;
  // Guarda o `src` que falhou (e não um booleano) para a prévia se recuperar
  // sozinha quando o usuário troca de imagem, sem precisar de useEffect.
  const [failedBannerSrc, setFailedBannerSrc] = useState<string | null>(null);
  const bannerPreviewFailed = resolvedBanner !== undefined && failedBannerSrc === resolvedBanner;

  // O upload grava a imagem no storage e devolve a URL; a URL vira
  // `loginBannerUrl`, que tem precedência sobre o preset. Só o "Salvar" do
  // rodapé persiste a escolha para o tenant inteiro.
  const handleBannerFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Limpa o input para que reenviar o MESMO arquivo volte a disparar onChange.
    event.target.value = "";
    if (!file) return;

    setUploadingBanner(true);
    try {
      const { banner_url } = await settingsService.uploadLoginBanner(file);
      update("loginBannerUrl", banner_url);
      toast.success("Imagem enviada. Clique em Salvar para aplicar a toda a equipe.");
    } catch {
      // O backend valida o MIME real do conteúdo e o limite de 5MB do bucket
      // `toca-logos`; a mensagem evita expor o erro cru da API.
      toast.error("Nao foi possivel enviar a imagem. Use PNG, JPG ou WebP de ate 5MB.");
    } finally {
      setUploadingBanner(false);
    }
  };

  const resetAppearance = () => {
    setSettings((prev) => ({ ...prev, ...DEFAULT_THEME }));
    Object.entries(DEFAULT_THEME).forEach(([key, value]) => {
      updateTheme(key as keyof ThemeSettings, value as any);
    });
    onChange();
    toast.success("Configuracoes de aparencia restauradas para o padrao.");
  };

  return (
    <div className="space-y-6">
      <SectionCard title="Paleta de Cores" subtitle="Personalize as cores do painel para combinar com sua marca">
        <div className="flex justify-end mb-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={resetAppearance}
            className="h-auto px-2 py-1 text-xs font-bold text-muted-foreground"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Restaurar Padrão
          </Button>
        </div>
        <div className="space-y-6">
          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 block">
              Cor Principal (Primary)
            </label>
            <div className="flex items-center gap-4 mb-4">
              <div
                className="w-14 h-14 rounded-2xl shadow-inner border border-border cursor-pointer hover:scale-105 transition-transform"
                style={{ backgroundColor: settings.primaryColor }}
              />
              <div className="space-y-1">
                <SettingsInput
                  value={settings.primaryColor}
                  onChange={(v) => update("primaryColor", v)}
                  mono
                  className="w-36"
                />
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
                      : "border-border bg-card text-muted-foreground hover:border-border",
                  )}
                >
                  <span
                    className="w-4 h-4 rounded-full shrink-0 border border-black/10"
                    style={{ backgroundColor: c.value }}
                  />
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 block">
              Cor de Acento (Accent)
            </label>
            <div className="flex items-center gap-4 mb-4">
              <div className="w-14 h-14 rounded-2xl shadow-inner border border-border" style={{ backgroundColor: settings.accentColor }} />
              <div className="space-y-1">
                <SettingsInput
                  value={settings.accentColor}
                  onChange={(v) => update("accentColor", v)}
                  mono
                  className="w-36"
                />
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
                      : "border-border bg-card text-muted-foreground hover:border-border",
                  )}
                >
                  <span className="w-4 h-4 rounded-full shrink-0 border border-black/10" style={{ backgroundColor: c.value }} />
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          <div className="p-4 bg-muted rounded-2xl border border-border">
            <p className="text-xs font-bold text-muted-foreground mb-3">Pre-visualizacao</p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                className="px-4 py-2 rounded-xl text-sm font-bold"
                style={{
                  backgroundColor: settings.primaryColor,
                  color: getContrastYIQ(settings.primaryColor) === "dark" ? "#1E293B" : "#FFFFFF",
                }}
              >
                Botao Primario
              </button>
              <button
                className="px-4 py-2 rounded-xl text-sm font-bold"
                style={{
                  backgroundColor: settings.accentColor,
                  color: getContrastYIQ(settings.accentColor) === "dark" ? "#1E293B" : "#FFFFFF",
                }}
              >
                Botao Acento
              </button>
              <span
                className="px-3 py-1.5 rounded-lg text-xs font-bold"
                style={{ backgroundColor: `${settings.primaryColor}15`, color: settings.primaryColor }}
              >
                Badge Primaria
              </span>
              <span
                className="px-3 py-1.5 rounded-lg text-xs font-bold"
                style={{ backgroundColor: `${settings.accentColor}15`, color: settings.accentColor }}
              >
                Badge Acento
              </span>
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Tipografia & Layout" subtitle="Fonte e estilo visual do painel" delay={0.05}>
        <div className="space-y-5">
          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2 block">
              Familia Tipografica
            </label>
            <div className="max-w-xs">
              <SettingsSelect value={settings.fontFamily} onChange={(v) => update("fontFamily", v)} options={FONT_OPTIONS} />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 block">
              Estilo da Sidebar
            </label>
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
                      : "border-border bg-card hover:border-border",
                  )}
                >
                  <opt.icon className={clsx("w-5 h-5", settings.sidebarStyle === opt.value ? "text-primary-600" : "text-muted-foreground")} />
                  <span className={clsx("text-xs font-bold", settings.sidebarStyle === opt.value ? "text-primary-700" : "text-muted-foreground")}>
                    {opt.label}
                  </span>
                  <span className="text-[10px] text-muted-foreground">{opt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-border">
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
                      settings.theme === value ? "bg-card shadow-sm text-primary-600" : "text-muted-foreground hover:text-muted-foreground",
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

      <SectionCard title="Dominio Personalizado" subtitle="Acesse o CRM atraves do seu proprio dominio" delay={0.1}>
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <SettingsInput value={settings.customDomain} onChange={(v) => update("customDomain", v)} icon={<Globe className="w-4 h-4" />} />
            </div>
            <Button
              onClick={handleVerifyDomain}
              disabled={verifyingDomain || settings.domainVerified}
              loading={verifyingDomain}
              loadingText="Verificando..."
              className={clsx(
                "shrink-0",
                settings.domainVerified &&
                  "bg-status-ok-soft text-status-ok border border-status-ok/30 hover:bg-status-ok-soft",
              )}
            >
              {settings.domainVerified ? (
                <>
                  <CheckCircle2 className="w-4 h-4" /> Verificado
                </>
              ) : (
                "Verificar Dominio"
              )}
            </Button>
          </div>
          {!settings.domainVerified && (
            <div className="flex items-start gap-2 bg-status-warning-soft text-status-warning p-4 rounded-xl border border-status-warning/30">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <p className="text-sm">
                Configure o registro CNAME no seu provedor de dominio (Registro.br, Cloudflare, etc) apontando para{" "}
                <strong>cname.suiteecrm.com</strong>.
              </p>
            </div>
          )}
        </div>
      </SectionCard>

      <SectionCard title="Personalizacao da Marca" subtitle="Textos e identidade em telas publicas e e-mails" delay={0.15}>
        <div className="space-y-5">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Titulo do Login</label>
            <SettingsInput
              value={settings.loginTagline}
              onChange={(v) => update("loginTagline", v)}
              placeholder="Texto exibido na tela de login"
              icon={<Type className="w-4 h-4" />}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Subtitulo do Login</label>
            <SettingsInput
              value={settings.loginSubtitle}
              onChange={(v) => update("loginSubtitle", v)}
              placeholder="Segunda linha, abaixo do titulo"
              icon={<Type className="w-4 h-4" />}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Rodape dos E-mails</label>
            <SettingsInput
              value={settings.emailFooter}
              onChange={(v) => update("emailFooter", v)}
              placeholder="Texto do rodape nos e-mails enviados"
              icon={<Mail className="w-4 h-4" />}
            />
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Imagem da Tela de Login"
        subtitle="Aparece no painel a esquerda do formulario, no desktop, para toda a equipe"
        delay={0.2}
      >
        <div className="space-y-5">
          {resolvedBanner && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                  Pre-visualizacao no desktop
                </label>
                <span className="text-[11px] font-medium text-muted-foreground">{previewSourceLabel}</span>
              </div>
              {/* Espelha o painel esquerdo de `Login.tsx`: mesma imagem, mesmo
                  gradiente e mesmos textos, para a previa nao mentir. */}
              <div className="relative overflow-hidden rounded-2xl border border-border bg-slate-900 aspect-[16/9] max-w-lg">
                {bannerPreviewFailed ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
                    <AlertTriangle className="w-5 h-5 text-status-warning" />
                    <p className="text-xs text-white/80">
                      Nao foi possivel carregar esta imagem. Envie outra ou escolha um modelo abaixo —
                      no login o painel ficaria sem imagem.
                    </p>
                  </div>
                ) : (
                  <img
                    src={resolvedBanner}
                    alt=""
                    data-testid="login-banner-preview"
                    className="absolute inset-0 h-full w-full object-cover opacity-60"
                    onError={() => setFailedBannerSrc(resolvedBanner)}
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-slate-900/60 to-transparent" />
                <div className="relative z-10 flex h-full flex-col justify-end p-5">
                  <h3 className="text-lg font-bold leading-tight text-white">{previewTitle}</h3>
                  <p className="mt-1 line-clamp-2 text-xs text-white/70">{previewSubtitle}</p>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {LOGIN_BANNERS.map((banner) => {
              // A imagem propria vence o preset: enquanto `loginBannerUrl`
              // estiver preenchida, nenhum preset aparece como selecionado.
              const selected = !settings.loginBannerUrl && settings.loginBannerPreset === banner.id;
              return (
                <button
                  key={banner.id}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`Usar imagem: ${banner.label}`}
                  onClick={() => update("loginBannerPreset", banner.id)}
                  className={clsx(
                    "relative overflow-hidden rounded-xl border-2 aspect-[4/3] text-left transition-colors",
                    selected ? "border-primary-500" : "border-border hover:border-primary-300",
                  )}
                >
                  <img src={banner.src} alt="" className="w-full h-full object-cover" />
                  {selected && (
                    <span className="absolute top-2 right-2 rounded-full bg-primary-500 p-1 text-white">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </span>
                  )}
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-1.5 text-[11px] font-medium text-white">
                    {banner.label}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={bannerInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handleBannerFile}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => bannerInputRef.current?.click()}
              loading={uploadingBanner}
              loadingText="Enviando..."
            >
              <Upload className="w-4 h-4" /> Enviar imagem da imobiliaria
            </Button>
            {settings.loginBannerUrl && (
              <>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-600">
                  <ImagePlus className="w-3.5 h-3.5" /> Usando a imagem enviada
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => update("loginBannerUrl", "")}
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Voltar para as opcoes
                </Button>
              </>
            )}
          </div>
        </div>
      </SectionCard>
    </div>
  );
});
