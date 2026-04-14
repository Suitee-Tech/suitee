import { useEffect, useState } from "react";
import { usePortalAuth } from "../context/PortalAuthContext";
import { useNavigate } from "react-router";
import { portalService } from "../services/portal.service";
import { DealDTO } from "../services/deal.service";
import {
  User,
  Settings,
  Bell,
  Lock,
  FileText,
  CreditCard,
  Wrench,
  RefreshCw,
  Wallet,
  FileSpreadsheet,
  FileBarChart,
  MessageSquare,
  Phone,
  HelpCircle,
  Star,
  LogOut,
  ChevronRight,
} from "lucide-react";
import { clsx } from "clsx";
import { Toaster, toast } from "sonner";

interface MenuItem {
  label: string;
  icon: typeof User;
  href?: string;
  onClick?: () => void;
}

interface MenuSection {
  title: string;
  items: MenuItem[];
}

export function PortalMenu() {
  const { user, logout } = usePortalAuth();
  const navigate = useNavigate();
  const [activeDeal, setActiveDeal] = useState<DealDTO | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const d = await portalService.getDeals();
        const list = Array.isArray(d) ? d : [];
        const open = list.find((x) => x.status !== "CONVERTED" && x.status !== "CANCELLED") || list[0] || null;
        setActiveDeal(open);
      } catch {}
    })();
  }, []);

  const initials = user?.name
    ? user.name
        .split(" ")
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : "LF";

  const notReady = () => toast.info("Em breve.");

  const sections: MenuSection[] = [
    {
      title: "MINHA CONTA",
      items: [
        { label: "Dados pessoais", icon: User },
        { label: "Preferências de busca", icon: Settings, onClick: () => navigate("/portal/buscar") },
        { label: "Notificações", icon: Bell, onClick: notReady },
        { label: "Segurança e senha", icon: Lock, onClick: notReady },
      ],
    },
    {
      title: "MEU IMÓVEL",
      items: [
        { 
          label: "Dados do contrato", 
          icon: FileText, 
          onClick: () => activeDeal ? navigate(`/portal/deals/${activeDeal.id}`) : navigate("/portal") 
        },
        { label: "Histórico de pagamentos", icon: CreditCard, onClick: () => navigate("/portal/finance") },
        { label: "Chamados abertos", icon: Wrench, onClick: () => navigate("/portal/chamados") },
        { label: "Reajuste e renovação", icon: RefreshCw, onClick: notReady },
      ],
    },
    {
      title: "FINANCEIRO",
      items: [
        { label: "Boletos e 2ª via", icon: Wallet, onClick: () => navigate("/portal/finance") },
        { label: "Extrato de pagamentos", icon: FileSpreadsheet, onClick: notReady },
        { label: "Declaração para IR", icon: FileBarChart, onClick: notReady },
      ],
    },
    {
      title: "SUPORTE",
      items: [
        { label: "Chat com a IA Suitee", icon: MessageSquare, onClick: () => navigate("/portal/mensagens") },
        { label: "Falar com o corretor", icon: Phone, onClick: notReady },
        { label: "Central de ajuda", icon: HelpCircle, onClick: notReady },
        { label: "Avaliar o app", icon: Star, onClick: notReady },
      ],
    },
  ];

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
      <Toaster position="top-center" richColors />
      <div className="px-5 pt-8 pb-4">
        {/* Profile header */}
        <div className="flex items-center gap-4 mb-10">
          <div className="w-[52px] h-[52px] rounded-full bg-slate-100 flex items-center justify-center">
            <span className="text-[17px] font-bold text-slate-800">{initials}</span>
          </div>
          <div>
            <p className="text-[17px] font-bold text-slate-800">{user?.name || "Cliente"}</p>
            <p className="text-[13px] text-slate-500 capitalize">{user?.role || "Usuário"}</p>
          </div>
        </div>

        {/* Sections */}
        <div className="space-y-8">
          {sections.map((section) => (
            <div key={section.title}>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-[0.05em] mb-3 px-1">
                {section.title}
              </p>
              <div className="bg-white border border-slate-100 rounded-[20px] shadow-sm overflow-hidden">
                {section.items.map((item, index) => {
                  const Icon = item.icon;
                  const isLast = index === section.items.length - 1;
                  return (
                    <button
                      key={item.label}
                      onClick={item.onClick}
                      className={clsx(
                        "w-full flex items-center justify-between px-5 py-4 hover:bg-slate-50 transition-colors",
                        !isLast && "border-b border-slate-100"
                      )}
                    >
                      <div className="flex items-center gap-3.5">
                        <Icon className="w-[18px] h-[18px] text-slate-400" />
                        <span className="text-[15px] font-medium text-slate-800">{item.label}</span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-300" />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="text-center mt-12 mb-4 space-y-4">
          <p className="text-[11px] font-medium text-slate-400">Suitee v1.0.0</p>
          <button
            onClick={logout}
            className="inline-flex items-center gap-2 text-[15px] font-semibold text-red-500 hover:text-red-600 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sair da conta
          </button>
        </div>
      </div>
    </div>
  );
}
