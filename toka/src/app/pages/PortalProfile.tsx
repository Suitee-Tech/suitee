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

const profileSchema = z.object({
  firstname: z.string().min(2, "Nome é obrigatório"),
  lastname: z.string().min(2, "Sobrenome é obrigatório"),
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
      <h1 className="text-[22px] font-bold text-slate-800 tracking-tight mb-6">Dados pessoais</h1>
      
      {isEditing ? (
        <form onSubmit={form.handleSubmit(onSubmit)} className="bg-white border border-slate-100 rounded-3xl p-6 shadow-sm mb-6 flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-bold text-slate-700">Nome</label>
              <input className="w-full border p-2 rounded" {...form.register("firstname")} />
              {form.formState.errors.firstname && <p className="text-xs text-red-500 mt-1">{form.formState.errors.firstname.message}</p>}
            </div>
            <div>
              <label className="text-sm font-bold text-slate-700">Sobrenome</label>
              <input className="w-full border p-2 rounded" {...form.register("lastname")} />
              {form.formState.errors.lastname && <p className="text-xs text-red-500 mt-1">{form.formState.errors.lastname.message}</p>}
            </div>
          </div>
          <div>
            <label className="text-sm font-bold text-slate-700">Telefone</label>
            <input
              className="w-full border p-2 rounded"
              {...phoneField}
              type="tel"
              value={formatPhoneBR(phoneValue || "")}
              onChange={(e) => form.setValue("phone", parsePhoneBR(e.target.value), { shouldDirty: true })}
            />
          </div>

          <div className="border-t pt-4 mt-2">
            <h3 className="text-sm font-bold text-slate-800 mb-3">Endereço</h3>
            <div className="grid grid-cols-3 gap-3 mb-3">
              <div className="col-span-2">
                <label className="text-xs font-bold text-slate-700">Rua</label>
                <input className="w-full border p-2 rounded" {...form.register("address.street")} />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700">Número</label>
                <input className="w-full border p-2 rounded" {...form.register("address.number")} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <div>
                <label className="text-xs font-bold text-slate-700">Complemento</label>
                <input className="w-full border p-2 rounded" {...form.register("address.complement")} />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700">Bairro</label>
                <input className="w-full border p-2 rounded" {...form.register("address.district")} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="text-xs font-bold text-slate-700">Cidade</label>
                <input className="w-full border p-2 rounded" {...form.register("address.city")} />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700">UF</label>
                <input className="w-full border p-2 rounded" {...form.register("address.state")} />
              </div>
            </div>
            <div className="mt-3">
              <label className="text-xs font-bold text-slate-700">CEP</label>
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
            <h3 className="text-sm font-bold text-slate-800 mb-3">Notificações</h3>
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" {...form.register("notifications.email")} />
                Receber por E-mail
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" {...form.register("notifications.sms")} />
                Receber por SMS
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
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
          <div className="bg-white border border-slate-100 rounded-3xl p-6 shadow-sm mb-6">
            <div className="flex flex-col gap-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600">
                  <User className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-slate-500 font-medium">Nome completo</p>
                  <p className="text-base font-bold text-slate-800">{user?.name || "Não informado"}</p>
                </div>
              </div>
              
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
                  <Mail className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-slate-500 font-medium">E-mail</p>
                  <p className="text-base font-bold text-slate-800">{user?.email || "Não informado"}</p>
                </div>
              </div>
              
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
                  <Phone className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-slate-500 font-medium">Telefone</p>
                  <p className="text-base font-bold text-slate-800">{user?.phone ? formatPhoneBR(user.phone) : "Não informado"}</p>
                </div>
              </div>
              
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
                  <Shield className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-slate-500 font-medium">Perfil</p>
                  <p className="text-base font-bold text-slate-800 capitalize">{user?.role || "Cliente"}</p>
                </div>
              </div>

              {user?.address?.street && (
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
                    <MapPin className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-sm text-slate-500 font-medium">Endereço</p>
                    <p className="text-base font-bold text-slate-800">
                      {user.address.street}, {user.address.number}
                    </p>
                    <p className="text-sm text-slate-500">
                      {user.address.district}, {user.address.city} - {user.address.state}
                    </p>
                    {user.address.zip_code && (
                      <p className="text-sm text-slate-500">CEP {formatCep(user.address.zip_code)}</p>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
                  <Bell className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm text-slate-500 font-medium">Notificações ativas</p>
                  <p className="text-sm font-medium text-slate-800 mt-1 flex gap-2">
                    {user?.notifications?.email && <span className="bg-slate-100 px-2 py-1 rounded text-xs">E-mail</span>}
                    {user?.notifications?.sms && <span className="bg-slate-100 px-2 py-1 rounded text-xs">SMS</span>}
                    {user?.notifications?.push && <span className="bg-slate-100 px-2 py-1 rounded text-xs">Push</span>}
                    {!user?.notifications?.email && !user?.notifications?.sms && !user?.notifications?.push && <span className="text-slate-400">Nenhuma</span>}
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
