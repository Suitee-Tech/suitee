import { useCallback, useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { parseCep, parsePhoneBR } from "../../../shared/utils/masks";
import { usePortalAuth } from "../context/PortalAuthContext";
import portalApi from "../services/portal-api";
import { portalService } from "../services/portal.service";
import { extractPortalErrorMessage } from "../lib/portalErrors";
import { passwordSchema } from "../../../shared/lib/passwordPolicy";
import { requestStepUpSecurityCode, type MFAStatus } from "../../../shared/services/auth.service";
import { usePortalMFAStatus } from "./usePortalMFAStatus";

const PIX_KEY_TYPES = [
  { value: "cpf", label: "CPF" },
  { value: "cnpj", label: "CNPJ" },
  { value: "email", label: "E-mail" },
  { value: "phone", label: "Telefone" },
  { value: "evp", label: "Chave aleatória" },
];

const ACCOUNT_TYPES = [
  { value: "checking", label: "Corrente" },
  { value: "savings", label: "Poupança" },
];

const personNameRule = z
  .string()
  .min(2, "Mínimo 2 caracteres")
  .refine((v) => !/\d/.test(v), { message: "Não pode conter números" });

const bankingSchema = z
  .object({
    bank_code: z.string().optional(),
    bank_name: z.string().optional(),
    agency: z.string().optional(),
    agency_digit: z.string().optional(),
    account: z.string().optional(),
    account_digit: z.string().optional(),
    account_type: z.enum(["checking", "savings"]).optional().or(z.literal("")),
    pix_key_type: z.enum(["cpf", "cnpj", "email", "phone", "evp"]).optional().or(z.literal("")),
    pix_key: z.string().optional(),
    holder_name: z.string().optional(),
    holder_document: z.string().optional(),
  })
  .optional();

const profileSchema = z.object({
  firstname: personNameRule,
  lastname: personNameRule,
  phone: z.string().optional(),
  address: z
    .object({
      street: z.string().optional(),
      number: z.string().optional(),
      complement: z.string().optional(),
      district: z.string().optional(),
      city: z.string().optional(),
      state: z.string().optional(),
      zip_code: z.string().optional(),
    })
    .optional(),
  notifications: z
    .object({
      email: z.boolean().optional(),
      sms: z.boolean().optional(),
      push: z.boolean().optional(),
    })
    .optional(),
  banking: bankingSchema,
});

export type ProfileFormValues = z.infer<typeof profileSchema>;

export { PIX_KEY_TYPES, ACCOUNT_TYPES, profileSchema };

export function usePortalProfile() {
  const { user, refreshUserData } = usePortalAuth();
  const [isEditing, setIsEditing] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { status: mfaStatus, refresh: refreshMFAStatus, setStatus: setMFAStatus } = usePortalMFAStatus();

  const isSecurityTab = useMemo(() => {
    try {
      return new URLSearchParams(location.search).get("tab") === "seguranca";
    } catch {
      return false;
    }
  }, [location.search]);

  const setSecurityTab = (nextSecurity: boolean) => {
    setIsEditing(false);
    navigate(nextSecurity ? "/portal/perfil?tab=seguranca" : "/portal/perfil", { replace: true });
  };

  const hasPassword = useMemo<boolean | null>(() => {
    if (typeof mfaStatus?.has_password === "boolean") return mfaStatus.has_password;
    if (typeof user?.has_password === "boolean") return user.has_password;
    return null;
  }, [mfaStatus?.has_password, user?.has_password]);

  const [passwordForm, setPasswordForm] = useState({ current: "", next: "", confirm: "", securityCode: "" });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [sendingSecurityCode, setSendingSecurityCode] = useState(false);
  const [securityCodeCooldown, setSecurityCodeCooldown] = useState(0);
  const [bankingSecurityCode, setBankingSecurityCode] = useState("");
  const [sendingBankingCode, setSendingBankingCode] = useState(false);
  const [bankingCodeCooldown, setBankingCodeCooldown] = useState(0);
  const [sendingResetLink, setSendingResetLink] = useState(false);
  const [resetLinkCooldown, setResetLinkCooldown] = useState(0);

  useEffect(() => {
    if (securityCodeCooldown <= 0) return;
    const id = window.setTimeout(() => setSecurityCodeCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [securityCodeCooldown]);

  useEffect(() => {
    if (resetLinkCooldown <= 0) return;
    const id = window.setTimeout(() => setResetLinkCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [resetLinkCooldown]);

  const handleSendPasswordResetLink = async () => {
    const targetEmail = user?.email?.trim();
    if (!targetEmail || sendingResetLink || resetLinkCooldown > 0) return;
    setSendingResetLink(true);
    try {
      await portalService.forgotPassword(targetEmail);
      setResetLinkCooldown(60);
      toast.success("Enviamos um link para o seu e-mail para cadastrar ou redefinir sua senha.");
    } catch (error: unknown) {
      toast.error(extractPortalErrorMessage(error, "Não foi possível enviar o link de redefinição."));
    } finally {
      setSendingResetLink(false);
    }
  };

  useEffect(() => {
    if (bankingCodeCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setBankingCodeCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [bankingCodeCooldown]);

  const handleSendBankingSecurityCode = async () => {
    if (sendingBankingCode || bankingCodeCooldown > 0) return;
    setSendingBankingCode(true);
    try {
      await portalApi.post("/auth/security-code/request", {});
      setBankingCodeCooldown(60);
      toast.success("Código de segurança enviado para seu e-mail.");
    } catch (error: unknown) {
      toast.error(extractPortalErrorMessage(error, "Não foi possível enviar o código de segurança."));
    } finally {
      setSendingBankingCode(false);
    }
  };

  const handleSendPasswordSecurityCode = async () => {
    if (sendingSecurityCode || securityCodeCooldown > 0) return;
    setSendingSecurityCode(true);
    try {
      await requestStepUpSecurityCode(portalApi);
      setSecurityCodeCooldown(60);
      toast.success("Código de segurança enviado para seu e-mail.");
    } catch (error: unknown) {
      toast.error(extractPortalErrorMessage(error, "Não foi possível enviar o código de segurança."));
    } finally {
      setSendingSecurityCode(false);
    }
  };

  const handleChangePassword = async () => {
    if (hasPassword === null) return;
    if (hasPassword && !passwordForm.current) {
      toast.error("Preencha a senha atual e a nova senha.");
      return;
    }
    if (!hasPassword && !passwordForm.securityCode.trim()) {
      toast.error("Informe o código do aplicativo autenticador ou solicite um código por e-mail.");
      return;
    }
    if (!passwordForm.next) {
      toast.error("Preencha a nova senha.");
      return;
    }
    const pwdCheck = passwordSchema.safeParse(passwordForm.next);
    if (!pwdCheck.success) {
      toast.error(pwdCheck.error.issues[0]?.message || "A nova senha não atende aos requisitos mínimos.");
      return;
    }
    if (passwordForm.next !== passwordForm.confirm) {
      toast.error("A confirmação não confere com a nova senha.");
      return;
    }
    setPasswordSaving(true);
    try {
      await portalApi.post("/settings/change-password", hasPassword
        ? {
            current_password: passwordForm.current,
            new_password: passwordForm.next,
          }
        : {
            new_password: passwordForm.next,
            security_code: passwordForm.securityCode.trim(),
          });
      toast.success(hasPassword ? "Senha alterada com sucesso!" : "Senha definida com sucesso!");
      setPasswordForm({ current: "", next: "", confirm: "", securityCode: "" });
      if (!hasPassword) {
        if (mfaStatus) {
          setMFAStatus({ ...mfaStatus, has_password: true });
        }
        void refreshMFAStatus();
        void refreshUserData?.().catch(() => {});
      }
    } catch (error: unknown) {
      const msg = extractPortalErrorMessage(error, "");
      if (/credential not found/i.test(msg)) {
        toast.error("Use o código enviado por e-mail para definir sua senha inicial.");
      } else {
        toast.error(
          msg || (hasPassword ? "Não foi possível alterar a senha. Confira a senha atual." : "Não foi possível definir a senha."),
        );
      }
    } finally {
      setPasswordSaving(false);
    }
  };

  const handleMFAStatusChange = useCallback(
    (nextStatus: MFAStatus) => {
      setMFAStatus(nextStatus);
    },
    [setMFAStatus],
  );

  const defaultValues: ProfileFormValues = {
    firstname: user?.firstname || "",
    lastname: user?.lastname || "",
    phone: parsePhoneBR(user?.phone || ""),
    address: {
      street: user?.address?.street || "",
      number: user?.address?.number || "",
      complement: user?.address?.complement || "",
      district: user?.address?.district || "",
      city: user?.address?.city || "",
      state: user?.address?.state || "",
      zip_code: parseCep(user?.address?.zip_code || ""),
    },
    notifications: {
      email: user?.notifications?.email ?? true,
      sms: user?.notifications?.sms ?? false,
      push: user?.notifications?.push ?? false,
    },
    banking: {
      bank_code: user?.banking?.bank_code || "",
      bank_name: user?.banking?.bank_name || "",
      agency: user?.banking?.agency || "",
      agency_digit: user?.banking?.agency_digit || "",
      account: user?.banking?.account || "",
      account_digit: user?.banking?.account_digit || "",
      account_type: user?.banking?.account_type || "",
      pix_key_type: user?.banking?.pix_key_type || "",
      pix_key: user?.banking?.pix_key || "",
      holder_name: user?.banking?.holder_name || "",
      holder_document: user?.banking?.holder_document || "",
    },
  };

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues,
  });

  const pixKeyType = form.watch("banking.pix_key_type");
  const watchedBanking = form.watch("banking");
  const normalizeBanking = (b?: ProfileFormValues["banking"]) =>
    Object.fromEntries(
      Object.entries(b ?? {})
        .map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])
        .filter(([, v]) => v !== "" && v !== undefined && v !== null),
    );
  const bankingChanged =
    JSON.stringify(normalizeBanking(watchedBanking)) !==
    JSON.stringify(normalizeBanking(defaultValues.banking));
  const pixPlaceholder =
    pixKeyType === "email"
      ? "voce@email.com"
      : pixKeyType === "phone"
        ? "+5511999998888"
        : pixKeyType === "evp"
          ? "UUID gerado pelo banco"
          : "";

  const onSubmit = async (data: ProfileFormValues) => {
    try {
      const cleanedBanking = normalizeBanking(data.banking);
      const changed =
        JSON.stringify(cleanedBanking) !==
        JSON.stringify(normalizeBanking(defaultValues.banking));
      const payload: Record<string, unknown> = { ...data };
      if (!changed) {
        delete payload.banking;
      } else {
        if (!bankingSecurityCode.trim()) {
          toast.error("Informe o código de segurança para alterar os dados bancários.");
          return;
        }
        payload.banking = cleanedBanking;
        payload.security_code = bankingSecurityCode.trim();
      }
      await portalApi.patch("/auth/me", payload);
      setBankingSecurityCode("");
      toast.success("Perfil atualizado!");
      await refreshUserData();
      setIsEditing(false);
    } catch (error: unknown) {
      const msg = extractPortalErrorMessage(error, "Não foi possível atualizar o perfil.");
      toast.error(msg);
    }
  };

  return {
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
  };
}
