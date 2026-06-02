export { PortalProfile } from "../../apps/portal/pages/PortalProfile";
import { usePortalAuth } from "../context/PortalAuthContext";
import { User, Mail, Phone, Shield, MapPin, Bell, Landmark } from "lucide-react";
import { Button } from "../components/ui/button";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import portalApi from "../services/portal-api";
import { toast } from "sonner";
import { formatCep, formatCnpj, formatCpf, formatPhoneBR, parseCep, parseCnpj, parseCpf, parsePhoneBR } from "../utils/masks";
import { MarketingConsentCard } from "../components/portal/MarketingConsentCard";
import { LGPDDataExportCard } from "../components/portal/LGPDDataExportCard";
import { DeleteAccountCard } from "../components/portal/DeleteAccountCard";

// Same rules the backend (toca-auth UpdateProfile) and Clicksign v3 API
// enforce: min 2 chars, no digits. Catch it client-side so the user sees
// the error in the field, not as a toast after a round-trip.
const personNameRule = z
  .string()
  .min(2, "Mínimo 2 caracteres")
  .refine((v) => !/\d/.test(v), { message: "Não pode conter números" });

// Banking — espelha BankingInfo do backend (#463). Validação leve no
// frontend pra não dobrar a regra (BE também valida + devolve erro
// estruturado). Aqui só capturamos formatos óbvios — CPF/CNPJ tem
// digit-check no BE pra economizar regex aqui.
const bankingSchema = z.object({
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
}).optional();

const profileSchema = z.object({
  firstname: personNameRule,
  lastname: personNameRule,
  phone: z.string().optional(),
  address: z.object({
    street: z.string().optional(),
    number: z.string().optional(),
    complement: z.string().optional(),
    district: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    zip_code: z.string().optional(),
  }).optional(),
  notifications: z.object({
    email: z.boolean().optional(),
    sms: z.boolean().optional(),
    push: z.boolean().optional(),
  }).optional(),
  banking: bankingSchema,
});

type ProfileFormValues = z.infer<typeof profileSchema>;

function PortalProfileApp() {
  const { user, refreshUserData } = usePortalAuth();
  const [isEditing, setIsEditing] = useState(false);

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      firstname: user?.firstname || user?.name?.split(' ')[0] || "",
      lastname: user?.lastname || user?.name?.split(' ').slice(1).join(' ') || "",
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
    },
  });
  const phoneValue = form.watch("phone");
  const zipValue = form.watch("address.zip_code");
  const pixKeyType = form.watch("banking.pix_key_type");
  const pixKeyValue = form.watch("banking.pix_key");
  const holderDocValue = form.watch("banking.holder_document");
  const phoneField = form.register("phone");
  const zipField = form.register("address.zip_code");

  // Mask aplicada à chave PIX depende do tipo escolhido. Para CPF/CNPJ
  // aplicamos a mesma máscara que já é usada em outros pontos do
  // sistema; email/phone/evp ficam em texto livre (phone tem máscara
  // se DDI ausente, mas como o backend aceita +5511... permitimos
  // qualquer formato e o BE valida).
  const formatPixKey = (raw: string): string => {
    switch (pixKeyType) {
      case "cpf":
        return formatCpf(raw);
      case "cnpj":
        return formatCnpj(raw);
      default:
        return raw;
    }
  };
  const parsePixKey = (raw: string): string => {
    switch (pixKeyType) {
      case "cpf":
        return parseCpf(raw);
      case "cnpj":
        return parseCnpj(raw);
      default:
        return raw;
    }
  };

  // Holder document — aceita CPF ou CNPJ. Detectamos qual aplicar
  // pelo tamanho atual dos dígitos: até 11 dígitos = CPF, acima = CNPJ.
  const formatHolderDoc = (raw: string): string => {
    const digits = raw.replace(/\D/g, "");
    return digits.length > 11 ? formatCnpj(raw) : formatCpf(raw);
  };
  const parseHolderDoc = (raw: string): string => {
    const digits = raw.replace(/\D/g, "");
    return digits.length > 11 ? parseCnpj(raw) : parseCpf(raw);
  };

  const onSubmit = async (data: ProfileFormValues) => {
    try {
      // Limpa campos vazios do banking antes de enviar para que o
      // backend não receba account_type="" (que falha no enum check).
      const cleanedBanking = data.banking
        ? Object.fromEntries(
            Object.entries(data.banking).filter(([, v]) => v !== "" && v !== undefined && v !== null),
          )
        : undefined;
      // Backend trata banking ausente (undefined) como "não mexer" e
      // banking={} como "limpar". Se o usuário não preencheu NADA,
      // não enviamos a chave para preservar dados existentes.
      const payload: Record<string, unknown> = { ...data };
      if (cleanedBanking && Object.keys(cleanedBanking).length === 0) {
        delete payload.banking;
      } else {
        payload.banking = cleanedBanking;
      }
      await portalApi.patch('/auth/me', payload);
      toast.success("Perfil atualizado!");
      await refreshUserData();
      setIsEditing(false);
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg || "Não foi possível atualizar o perfil.");
    }
  };

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
      <h1 className="text-section font-bold text-foreground tracking-tight mb-6">Dados pessoais</h1>
      
      {isEditing ? (
        <form onSubmit={form.handleSubmit(onSubmit)} className="bg-card border border-border rounded-3xl p-6 shadow-sm mb-6 flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-bold text-foreground/80">Nome</label>
              <input className="w-full border p-2 rounded" {...form.register("firstname")} />
              {form.formState.errors.firstname && <p className="text-xs text-status-critical mt-1">{form.formState.errors.firstname.message}</p>}
            </div>
            <div>
              <label className="text-sm font-bold text-foreground/80">Sobrenome</label>
              <input className="w-full border p-2 rounded" {...form.register("lastname")} />
              {form.formState.errors.lastname && <p className="text-xs text-status-critical mt-1">{form.formState.errors.lastname.message}</p>}
            </div>
          </div>
          <div>
            <label className="text-sm font-bold text-foreground/80">Telefone</label>
            <input
              className="w-full border p-2 rounded"
              {...phoneField}
              type="tel"
              value={formatPhoneBR(phoneValue || "")}
              onChange={(e) => form.setValue("phone", parsePhoneBR(e.target.value), { shouldDirty: true })}
            />
          </div>

          <div className="border-t pt-4 mt-2">
            <h3 className="text-sm font-bold text-foreground mb-3">Endereço</h3>
            <div className="grid grid-cols-3 gap-3 mb-3">
              <div className="col-span-2">
                <label className="text-xs font-bold text-foreground/80">Rua</label>
                <input className="w-full border p-2 rounded" {...form.register("address.street")} />
              </div>
              <div>
                <label className="text-xs font-bold text-foreground/80">Número</label>
                <input className="w-full border p-2 rounded" {...form.register("address.number")} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <div>
                <label className="text-xs font-bold text-foreground/80">Complemento</label>
                <input className="w-full border p-2 rounded" {...form.register("address.complement")} />
              </div>
              <div>
                <label className="text-xs font-bold text-foreground/80">Bairro</label>
                <input className="w-full border p-2 rounded" {...form.register("address.district")} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="text-xs font-bold text-foreground/80">Cidade</label>
                <input className="w-full border p-2 rounded" {...form.register("address.city")} />
              </div>
              <div>
                <label className="text-xs font-bold text-foreground/80">UF</label>
                <input className="w-full border p-2 rounded" {...form.register("address.state")} />
              </div>
            </div>
            <div className="mt-3">
              <label className="text-xs font-bold text-foreground/80">CEP</label>
              <input
                className="w-full border p-2 rounded"
                {...zipField}
                inputMode="numeric"
                value={formatCep(zipValue || "")}
                onChange={(e) => form.setValue("address.zip_code", parseCep(e.target.value), { shouldDirty: true })}
              />
            </div>
          </div>

          <div className="border-t pt-4 mt-2">
            <h3 className="text-sm font-bold text-foreground mb-3">Notificações</h3>
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-sm text-foreground/80">
                <input type="checkbox" {...form.register("notifications.email")} />
                Receber por E-mail
              </label>
              <label className="flex items-center gap-2 text-sm text-foreground/80">
                <input type="checkbox" {...form.register("notifications.sms")} />
                Receber por SMS
              </label>
              <label className="flex items-center gap-2 text-sm text-foreground/80">
                <input type="checkbox" {...form.register("notifications.push")} />
                Receber Notificações Push
              </label>
            </div>
          </div>

          <div className="border-t pt-4 mt-2">
            <h3 className="text-sm font-bold text-foreground mb-1">Dados bancários para repasses</h3>
            <p className="text-xs text-muted-foreground mb-3">
              Preencha PIX (mais rápido) ou conta bancária. Você pode informar os dois — usaremos PIX como preferência quando disponível.
            </p>

            <div className="mb-4">
              <h4 className="text-xs font-bold text-foreground/80 mb-2">Chave PIX</h4>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-foreground/80">Tipo</label>
                  <select className="w-full border p-2 rounded" {...form.register("banking.pix_key_type")}>
                    <option value="">Selecione...</option>
                    <option value="cpf">CPF</option>
                    <option value="cnpj">CNPJ</option>
                    <option value="email">E-mail</option>
                    <option value="phone">Telefone</option>
                    <option value="evp">Chave aleatória</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-foreground/80">Chave</label>
                  <input
                    className="w-full border p-2 rounded"
                    value={formatPixKey(pixKeyValue || "")}
                    onChange={(e) => form.setValue("banking.pix_key", parsePixKey(e.target.value), { shouldDirty: true })}
                    placeholder={
                      pixKeyType === "cpf" ? "000.000.000-00" :
                      pixKeyType === "cnpj" ? "00.000.000/0000-00" :
                      pixKeyType === "email" ? "voce@email.com" :
                      pixKeyType === "phone" ? "+5511999998888" :
                      pixKeyType === "evp" ? "UUID gerado pelo banco" : ""
                    }
                  />
                </div>
              </div>
            </div>

            <div className="mb-4">
              <h4 className="text-xs font-bold text-foreground/80 mb-2">Conta bancária</h4>
              <div className="grid grid-cols-3 gap-3 mb-3">
                <div>
                  <label className="text-xs font-bold text-foreground/80">Banco (código)</label>
                  <input className="w-full border p-2 rounded" placeholder="341" {...form.register("banking.bank_code")} />
                </div>
                <div className="col-span-2">
                  <label className="text-xs font-bold text-foreground/80">Banco (nome)</label>
                  <input className="w-full border p-2 rounded" placeholder="Itaú" {...form.register("banking.bank_name")} />
                </div>
              </div>
              <div className="grid grid-cols-4 gap-3 mb-3">
                <div className="col-span-2">
                  <label className="text-xs font-bold text-foreground/80">Agência</label>
                  <input className="w-full border p-2 rounded" inputMode="numeric" {...form.register("banking.agency")} />
                </div>
                <div>
                  <label className="text-xs font-bold text-foreground/80">Dígito</label>
                  <input className="w-full border p-2 rounded" maxLength={2} inputMode="numeric" {...form.register("banking.agency_digit")} />
                </div>
                <div>
                  <label className="text-xs font-bold text-foreground/80">Tipo</label>
                  <select className="w-full border p-2 rounded" {...form.register("banking.account_type")}>
                    <option value="">--</option>
                    <option value="checking">Corrente</option>
                    <option value="savings">Poupança</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-3">
                <div className="col-span-3">
                  <label className="text-xs font-bold text-foreground/80">Conta</label>
                  <input className="w-full border p-2 rounded" inputMode="numeric" {...form.register("banking.account")} />
                </div>
                <div>
                  <label className="text-xs font-bold text-foreground/80">Dígito</label>
                  <input className="w-full border p-2 rounded" maxLength={2} inputMode="numeric" {...form.register("banking.account_digit")} />
                </div>
              </div>
            </div>

            <div className="mb-2">
              <h4 className="text-xs font-bold text-foreground/80 mb-2">Titular da conta</h4>
              <p className="text-[11px] text-muted-foreground mb-2">
                Deixe em branco para usar seus dados de cadastro. Preencha apenas se a conta for de outra pessoa ou empresa.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-foreground/80">Nome do titular</label>
                  <input className="w-full border p-2 rounded" {...form.register("banking.holder_name")} />
                </div>
                <div>
                  <label className="text-xs font-bold text-foreground/80">CPF/CNPJ</label>
                  <input
                    className="w-full border p-2 rounded"
                    value={formatHolderDoc(holderDocValue || "")}
                    onChange={(e) => form.setValue("banking.holder_document", parseHolderDoc(e.target.value), { shouldDirty: true })}
                    inputMode="numeric"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex gap-2 mt-4">
            <Button type="button" variant="outline" onClick={() => setIsEditing(false)}>Cancelar</Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>Salvar</Button>
          </div>
        </form>
      ) : (
        <>
          <div className="bg-card border border-border rounded-3xl p-6 shadow-sm mb-6">
            <div className="flex flex-col gap-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-status-ok-soft flex items-center justify-center text-status-ok">
                  <User className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground font-medium">Nome completo</p>
                  <p className="text-base font-bold text-foreground">{user?.name || "Não informado"}</p>
                </div>
              </div>
              
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                  <Mail className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground font-medium">E-mail</p>
                  <p className="text-base font-bold text-foreground">{user?.email || "Não informado"}</p>
                </div>
              </div>
              
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                  <Phone className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground font-medium">Telefone</p>
                  <p className="text-base font-bold text-foreground">{user?.phone ? formatPhoneBR(user.phone) : "Não informado"}</p>
                </div>
              </div>
              
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                  <Shield className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground font-medium">Perfil</p>
                  <p className="text-base font-bold text-foreground capitalize">{user?.role || "Cliente"}</p>
                </div>
              </div>

              {user?.address?.street && (
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                    <MapPin className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground font-medium">Endereço</p>
                    <p className="text-base font-bold text-foreground">
                      {user.address.street}, {user.address.number}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {user.address.district}, {user.address.city} - {user.address.state}
                    </p>
                    {user.address.zip_code && (
                      <p className="text-sm text-muted-foreground">CEP {formatCep(user.address.zip_code)}</p>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                  <Bell className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground font-medium">Notificações ativas</p>
                  <p className="text-sm font-medium text-foreground mt-1 flex gap-2">
                    {user?.notifications?.email && <span className="bg-muted px-2 py-1 rounded text-xs">E-mail</span>}
                    {user?.notifications?.sms && <span className="bg-muted px-2 py-1 rounded text-xs">SMS</span>}
                    {user?.notifications?.push && <span className="bg-muted px-2 py-1 rounded text-xs">Push</span>}
                    {!user?.notifications?.email && !user?.notifications?.sms && !user?.notifications?.push && <span className="text-muted-foreground/70">Nenhuma</span>}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                  <Landmark className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground font-medium">Dados bancários</p>
                  {user?.banking && (user.banking.pix_key || user.banking.account) ? (
                    <div className="text-sm text-foreground mt-1">
                      {user.banking.pix_key && (
                        // Mascara a chave PIX no read-only view — só os
                        // últimos 4 chars + tipo. Evita expor PII na
                        // tela em situações comuns (screen share, print).
                        <p className="font-medium">
                          PIX {user.banking.pix_key_type?.toUpperCase()}:{" "}
                          <span className="font-mono">••••{user.banking.pix_key.slice(-4)}</span>
                        </p>
                      )}
                      {user.banking.account && (
                        <p className="text-xs text-muted-foreground">
                          {user.banking.bank_name || user.banking.bank_code} · Ag {user.banking.agency} · Cc{" "}
                          <span className="font-mono">••••{user.banking.account.slice(-4)}</span>
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground/70 mt-1">Não informados</p>
                  )}
                </div>
              </div>

            </div>
          </div>

          {/* LGPD consent card — Issue #478. Independente do form
              acima porque endpoint é outro (/settings/preferences) e
              cada toggle dispara patch granular para audit. */}
          <MarketingConsentCard />

          {/* LGPD data export — Issue #475 (Art. 9 direito de acesso). */}
          <LGPDDataExportCard />

          <Button onClick={() => setIsEditing(true)} className="w-full h-12 rounded-xl text-base font-bold">
            Editar dados
          </Button>

          {/* LGPD account deletion — Issue #476 (Art. 18 esquecimento).
              Última coisa na tela: ação destrutiva, fora do fluxo
              principal de edição. */}
          <div className="mt-8">
            <DeleteAccountCard />
          </div>
        </>
      )}
    </div>
  );
}

void PortalProfileApp;
