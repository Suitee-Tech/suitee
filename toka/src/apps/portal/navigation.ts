import { Home, Search, MessageSquare, Menu } from "lucide-react";

export interface PortalNavigationItem {
  path: string;
  label: string;
  icon: typeof Home;
  activePrefixes?: string[];
}

export const PORTAL_BOTTOM_NAV_ITEMS: PortalNavigationItem[] = [
  { path: "/portal", label: "Início", icon: Home, activePrefixes: ["/portal/deals/"] },
  {
    path: "/portal/buscar",
    label: "Imóveis",
    icon: Search,
    activePrefixes: ["/portal/buscar", "/portal/imoveis"],
  },
  { path: "/portal/mensagens", label: "Mensagens", icon: MessageSquare, activePrefixes: ["/portal/mensagens"] },
  {
    path: "/portal/menu",
    label: "Menu",
    icon: Menu,
    activePrefixes: [
      "/portal/menu",
      "/portal/perfil",
      "/portal/notificacoes",
      "/portal/leads",
      "/portal/locacao",
      "/portal/finance",
      "/portal/informe-rendimentos",
      "/portal/chamados",
      "/portal/suporte",
    ],
  },
];

export function isPortalNavigationItemActive(pathname: string, item: PortalNavigationItem): boolean {
  if (pathname === item.path) return true;
  return (item.activePrefixes ?? []).some((prefix) => pathname.startsWith(prefix));
}
