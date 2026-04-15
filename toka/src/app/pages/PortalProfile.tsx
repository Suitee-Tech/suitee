import { usePortalAuth } from "../context/PortalAuthContext";
import { User, Mail, Phone, Shield } from "lucide-react";
import { Button } from "../components/ui/button";
import { useState } from "react";
import portalApi from "../services/portal-api";

export function PortalProfile() {
  const { user } = usePortalAuth();
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({
    firstname: user?.name?.split(' ')[0] || "",
    lastname: user?.name?.split(' ').slice(1).join(' ') || "",
    phone: user?.phone || "",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await portalApi.patch('/auth/me', formData);
      alert('Perfil atualizado!');
      setIsEditing(false);
      window.location.reload();
    } catch (err) {
      alert('Erro ao atualizar perfil');
    }
  };

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
      <h1 className="text-[22px] font-bold text-slate-800 tracking-tight mb-6">Dados pessoais</h1>
      
      {isEditing ? (
        <form onSubmit={handleSubmit} className="bg-white border border-slate-100 rounded-3xl p-6 shadow-sm mb-6 flex flex-col gap-4">
          <div>
            <label className="text-sm font-bold text-slate-700">Nome</label>
            <input className="w-full border p-2 rounded" value={formData.firstname} onChange={e => setFormData({...formData, firstname: e.target.value})} required />
          </div>
          <div>
            <label className="text-sm font-bold text-slate-700">Sobrenome</label>
            <input className="w-full border p-2 rounded" value={formData.lastname} onChange={e => setFormData({...formData, lastname: e.target.value})} required />
          </div>
          <div>
            <label className="text-sm font-bold text-slate-700">Telefone</label>
            <input className="w-full border p-2 rounded" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} />
          </div>
          <div className="flex gap-2 mt-4">
            <Button type="button" variant="outline" onClick={() => setIsEditing(false)}>Cancelar</Button>
            <Button type="submit">Salvar</Button>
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
          <Button onClick={() => setIsEditing(true)} className="w-full h-12 rounded-xl text-base font-bold">
            Editar dados
          </Button>
        </>
      )}
    </div>
  );
}
