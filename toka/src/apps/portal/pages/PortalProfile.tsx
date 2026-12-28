import { clsx } from "clsx";
import { Badge } from "../../../shared/ui/badge";
import { Button } from "../../../shared/ui/button";
import { MarketingConsentCard } from "../components/MarketingConsentCard";
import { LGPDDataExportCard } from "../components/LGPDDataExportCard";
import { DeleteAccountCard } from "../components/DeleteAccountCard";
import { ProfileEditForm } from "../components/profile/ProfileEditForm";
import { ProfilePersonalSection } from "../components/profile/ProfilePersonalSection";
import { ProfileAddressSection } from "../components/profile/ProfileAddressSection";
import { ProfileNotificationsSection } from "../components/profile/ProfileNotificationsSection";
import { ProfileBankingSection } from "../components/profile/ProfileBankingSection";
import { ProfileSecuritySection } from "../components/profile/ProfileSecuritySection";
import { PortalPage } from "../shell/PortalPage";
import { PortalPageHeader } from "../shell/PortalPageHeader";
import { usePortalProfile } from "../hooks/usePortalProfile";

export function PortalProfile() {
  const {
    user,
    isEditing,
    setIsEditing,
    isSecurityTab,
    setSecurityTab,
    mfaStatus,
    handleMFAStatusChange,
    hasPassword,
    passwordForm,
    setPasswordForm,
    passwordSaving,
    sendingSecurityCode,
    securityCodeCooldown,
    bankingSecurityCode,
    setBankingSecurityCode,
    sendingBankingCode,
    bankingCodeCooldown,
    bankingChanged,
    handleSendBankingSecurityCode,
    sendingResetLink,
    resetLinkCooldown,
    handleSendPasswordSecurityCode,
    handleSendPasswordResetLink,
    handleChangePassword,
    defaultValues,
    form,
    pixKeyType,
    pixPlaceholder,
    onSubmit,
  } = usePortalProfile();

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const nextIsSecurity = !isSecurityTab;
    const siblingId =
      e.key === "ArrowRight" || e.key === "ArrowLeft"
        ? nextIsSecurity
          ? "portal-profile-tab-seguranca"
          : "portal-profile-tab-dados"
        : e.key === "Home"
          ? "portal-profile-tab-dados"
          : e.key === "End"
            ? "portal-profile-tab-seguranca"
            : null;
    if (!siblingId) return;
    e.preventDefault();
    setSecurityTab(siblingId === "portal-profile-tab-seguranca");
    document.getElementById(siblingId)?.focus();
  };

  return (
    <PortalPage width="xl" className="px-5">
      <PortalPageHeader title="Perfil" className="-mx-5" />

      <div
        role="tablist"
        aria-label="Seções do perfil"
        className="mt-4 mb-5 grid grid-cols-2 gap-1 rounded-2xl border border-border bg-muted/60 p-1"
      >
        <button
          id="portal-profile-tab-dados"
          type="button"
          role="tab"
          aria-selected={!isSecurityTab}
          aria-controls="portal-profile-panel-dados"
          tabIndex={!isSecurityTab ? 0 : -1}
          onKeyDown={handleTabKeyDown}
          onClick={() => setSecurityTab(false)}
          className={clsx(
            "rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition-colors",
            !isSecurityTab ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Dados pessoais
        </button>
        <button
          id="portal-profile-tab-seguranca"
          type="button"
          role="tab"
          aria-selected={isSecurityTab}
          aria-controls="portal-profile-panel-seguranca"
          tabIndex={isSecurityTab ? 0 : -1}
          onKeyDown={handleTabKeyDown}
          onClick={() => setSecurityTab(true)}
          className={clsx(
            "flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition-colors",
            isSecurityTab ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <span>Segurança e 2FA</span>
          {mfaStatus && (
            <Badge
              variant={mfaStatus.enabled ? "secondary" : "default"}
              className="text-caption px-1.5 py-0.5 font-semibold"
            >
              {mfaStatus.enabled ? "Ativo" : "Ativar"}
            </Badge>
          )}
        </button>
      </div>

      {isSecurityTab ? (
        <div
          id="portal-profile-panel-seguranca"
          role="tabpanel"
          aria-labelledby="portal-profile-tab-seguranca"
          className="space-y-4"
        >
          <h2 className="text-section font-bold text-foreground tracking-tight">Segurança e verificação</h2>
          <ProfileSecuritySection
            hasPassword={hasPassword}
            hasTotp={Boolean(mfaStatus?.has_totp)}
            passwordForm={passwordForm}
            setPasswordForm={setPasswordForm}
            passwordSaving={passwordSaving}
            sendingSecurityCode={sendingSecurityCode}
            securityCodeCooldown={securityCodeCooldown}
            sendingResetLink={sendingResetLink}
            resetLinkCooldown={resetLinkCooldown}
            onSendSecurityCode={() => void handleSendPasswordSecurityCode()}
            onSendResetLink={() => void handleSendPasswordResetLink()}
            onChangePassword={() => void handleChangePassword()}
            onMFAStatusChange={handleMFAStatusChange}
          />
        </div>
      ) : (
        <div id="portal-profile-panel-dados" role="tabpanel" aria-labelledby="portal-profile-tab-dados">
          <h2 className="text-section font-bold text-foreground tracking-tight mb-6">Dados pessoais</h2>

          {isEditing ? (
            <ProfileEditForm
              form={form}
              pixKeyType={pixKeyType}
              pixPlaceholder={pixPlaceholder}
              bankingChanged={bankingChanged}
              bankingSecurityCode={bankingSecurityCode}
              onBankingSecurityCodeChange={setBankingSecurityCode}
              sendingBankingCode={sendingBankingCode}
              bankingCodeCooldown={bankingCodeCooldown}
              onSendBankingCode={() => void handleSendBankingSecurityCode()}
              onSubmit={onSubmit}
              onCancel={() => {
                setBankingSecurityCode("");
                setIsEditing(false);
              }}
            />
          ) : (
            <>
              <div className="bg-card border border-border rounded-3xl p-6 shadow-sm mb-6">
                <div className="flex flex-col gap-6">
                  <ProfilePersonalSection user={user} />
                  <ProfileAddressSection address={user?.address} />
                  <ProfileNotificationsSection notifications={user?.notifications} />
                  <ProfileBankingSection banking={user?.banking} />
                </div>
              </div>

              <MarketingConsentCard />
              <LGPDDataExportCard />

              <Button
                onClick={() => {
                  form.reset(defaultValues);
                  setIsEditing(true);
                }}
                className="w-full h-12 rounded-xl text-base font-bold"
              >
                Editar dados
              </Button>

              <div className="mt-8">
                <DeleteAccountCard />
              </div>
            </>
          )}
        </div>
      )}
    </PortalPage>
  );
}
