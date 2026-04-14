import { usePortalAuth } from "../context/PortalAuthContext";
import { User, Mail, Phone, Shield } from "lucide-react";
import { Button } from "../components/ui/button";

export function PortalProfile() {
  const { user } = usePortalAuth();

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
      <h1 className="text-[22px] font-bold text-slate-800 tracking-tight mb-6">Dados pessoais</h1>
      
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
              <p className="text-base font-bold text-slate-800">{user?.phone || "Não informado"}</p>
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
        </div>
      </div>
      
      <div className="relative group">
        <Button disabled className="w-full h-12 rounded-xl text-base font-bold pointer-events-none">
          Editar dados
        </Button>
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-white/80 rounded-xl backdrop-blur-sm z-10">
          <span className="bg-slate-800 text-white text-xs px-2 py-1 rounded">Em breve</span>
        </div>
      </div>
    </div>
  );
}
