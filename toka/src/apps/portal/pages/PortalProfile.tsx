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
    passwordForm,
    setPasswordForm,
    passwordSaving,
    handleChangePassword,
    defaultValues,
    form,
    pixKeyType,
    pixPlaceholder,
    onSubmit,
  } = usePortalProfile();

  return (
    <PortalPage width="xl" className="px-5">
      <PortalPageHeader title="Perfil" className="-mx-5" />
      <h1 className="text-section font-bold text-foreground tracking-tight mt-4 mb-6">Dados pessoais</h1>

      {isEditing ? (
        <ProfileEditForm
          form={form}
          pixKeyType={pixKeyType}
          pixPlaceholder={pixPlaceholder}
          onSubmit={onSubmit}
          onCancel={() => setIsEditing(false)}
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

          {isSecurityTab && (
            <ProfileSecuritySection
              passwordForm={passwordForm}
              setPasswordForm={setPasswordForm}
              passwordSaving={passwordSaving}
              onChangePassword={handleChangePassword}
            />
          )}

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
    </PortalPage>
  );
}
