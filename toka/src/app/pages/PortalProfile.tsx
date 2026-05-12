import { usePortalAuth } from "../context/PortalAuthContext";
import { User, Mail, Phone, Shield, MapPin, Bell } from "lucide-react";
import { Button } from "../components/ui/button";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import portalApi from "../services/portal-api";
import { toast } from "sonner";
import { formatCep, formatPhoneBR, parseCep, parsePhoneBR } from "../utils/masks";

// Same rules the backend (toca-auth UpdateProfile) and Clicksign v3 API
// enforce: min 2 chars, no digits. Catch it client-side so the user sees
// the error in the field, not as a toast after a round-trip.
const personNameRule = z
  .string()
  .min(2, "Mínimo 2 caracteres")
  .refine((v) => !/\d/.test(v), { message: "Não pode conter números" });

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
});

type ProfileFormValues = z.infer<typeof profileSchema>;

export function PortalProfile() {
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
    },
  });
  const phoneValue = form.watch("phone");
  const zipValue = form.watch("address.zip_code");
  const phoneField = form.register("phone");
  const zipField = form.register("address.zip_code");

  const onSubmit = async (data: ProfileFormValues) => {
    try {
      await portalApi.patch('/auth/me', data);
      toast.success("Perfil atualizado!");
      await refreshUserData();
      setIsEditing(false);
    } catch (err) {
      toast.error("Não foi possível atualizar o perfil.");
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

            </div>
          </div>
          <Button onClick={() => setIsEditing(true)} className="w-full h-12 rounded-xl text-base font-bold">
            Editar dados
          </Button>
        </>
      )}
    </div>
  );
}
