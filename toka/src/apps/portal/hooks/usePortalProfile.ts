import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useLocation } from "react-router";
import { toast } from "sonner";
import { parseCep, parsePhoneBR } from "../../../shared/utils/masks";
import { usePortalAuth } from "../context/PortalAuthContext";
import portalApi from "../services/portal-api";
import { extractPortalErrorMessage } from "../lib/portalErrors";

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

  const isSecurityTab = useMemo(() => {
    try {
      return new URLSearchParams(location.search).get("tab") === "seguranca";
    } catch {
      return false;
    }
  }, [location.search]);

  const [passwordForm, setPasswordForm] = useState({ current: "", next: "", confirm: "" });
  const [passwordSaving, setPasswordSaving] = useState(false);

  const handleChangePassword = async () => {
    if (!passwordForm.current || !passwordForm.next) {
      toast.error("Preencha a senha atual e a nova senha.");
      return;
    }
    if (passwordForm.next.length < 8) {
      toast.error("A nova senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (passwordForm.next !== passwordForm.confirm) {
      toast.error("A confirmação não confere com a nova senha.");
      return;
    }
    setPasswordSaving(true);
    try {
      await portalApi.post("/settings/change-password", {
        current_password: passwordForm.current,
        new_password: passwordForm.next,
      });
      toast.success("Senha alterada com sucesso!");
      setPasswordForm({ current: "", next: "", confirm: "" });
    } catch (error: unknown) {
      const msg = extractPortalErrorMessage(error, "");
      if (/credential not found/i.test(msg)) {
        toast.error(
          "Sua conta entrou por código de verificação e ainda não tem senha. Use \"Esqueci minha senha\" no login para definir uma.",
        );
      } else {
        toast.error(msg || "Não foi possível alterar a senha. Confira a senha atual.");
      }
    } finally {
      setPasswordSaving(false);
    }
  };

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
      const cleanedBanking = data.banking
        ? Object.fromEntries(Object.entries(data.banking).filter(([, v]) => v !== "" && v !== undefined && v !== null))
        : undefined;
      const payload: Record<string, unknown> = { ...data };
      if (cleanedBanking && Object.keys(cleanedBanking).length === 0) {
        delete payload.banking;
      } else {
        payload.banking = cleanedBanking;
      }
      await portalApi.patch("/auth/me", payload);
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
    passwordForm,
    setPasswordForm,
    passwordSaving,
    handleChangePassword,
    defaultValues,
    form,
    pixKeyType,
    pixPlaceholder,
    onSubmit,
  };
}
