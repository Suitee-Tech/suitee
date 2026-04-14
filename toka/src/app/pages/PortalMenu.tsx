import { usePortalAuth } from "../context/PortalAuthContext";
import {
  User,
  SlidersHorizontal,
  Bell,
  Lock,
  FileText,
  Receipt,
  Wrench,
  RefreshCw,
  CreditCard,
  ClipboardList,
  FileBarChart,
  MessageSquare,
  Phone,
  HelpCircle,
  Star,
  LogOut,
  ChevronRight,
} from "lucide-react";
import { clsx } from "clsx";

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

  const initials = user?.name
    ? user.name
        .split(" ")
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : "?";

  const sections: MenuSection[] = [
    {
      title: "Minha conta",
      items: [
        { label: "Dados pessoais", icon: User },
        { label: "Preferências de busca", icon: SlidersHorizontal },
        { label: "Notificações", icon: Bell },
        { label: "Segurança e senha", icon: Lock },
      ],
    },
    {
      title: "Meu imóvel",
      items: [
        { label: "Dados do contrato", icon: FileText },
        { label: "Histórico de pagamentos", icon: Receipt },
        { label: "Chamados abertos", icon: Wrench },
        { label: "Reajuste e renovação", icon: RefreshCw },
      ],
    },
    {
      title: "Financeiro",
      items: [
        { label: "Boletos e 2ª via", icon: CreditCard },
        { label: "Extrato de pagamentos", icon: ClipboardList },
        { label: "Declaração para IR", icon: FileBarChart },
      ],
    },
    {
      title: "Suporte",
      items: [
        { label: "Chat com a IA Suitee", icon: MessageSquare },
        { label: "Falar com o corretor", icon: Phone },
        { label: "Central de ajuda", icon: HelpCircle },
        { label: "Avaliar o app", icon: Star },
      ],
    },
  ];

  return (
    <div className="max-w-lg mx-auto px-5 pt-8 pb-4">
      {/* Profile header */}
      <div className="flex items-center gap-4 mb-8">
        <div className="w-12 h-12 rounded-full bg-muted border border-border flex items-center justify-center">
          <span className="text-sm font-bold text-muted-foreground">{initials}</span>
        </div>
        <div>
          <p className="text-base font-bold text-foreground">{user?.name || "Cliente"}</p>
          <p className="text-xs text-muted-foreground capitalize">{user?.role || "Locatário"}</p>
        </div>
      </div>

      {/* Sections */}
      <div className="space-y-6">
        {sections.map((section) => (
          <div key={section.title}>
            <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider mb-2 px-1">
              {section.title}
            </p>
            <div className="bg-card border border-border rounded-xl divide-y divide-border overflow-hidden">
              {section.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    onClick={item.onClick}
                    className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <Icon className="w-[18px] h-[18px] text-muted-foreground" />
                      <span className="text-sm text-foreground">{item.label}</span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-muted-foreground/50" />
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div className="text-center mt-8 mb-4 space-y-3">
        <p className="text-xs text-muted-foreground">Suitee v1.0.0</p>
        <button
          onClick={logout}
          className="inline-flex items-center gap-2 text-sm font-medium text-destructive hover:text-destructive/80 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          Sair da conta
        </button>
      </div>
    </div>
  );
}
