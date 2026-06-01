import { Home, Search, MessageSquare, Menu } from "lucide-react";

export const PORTAL_BOTTOM_NAV_ITEMS = [
  { path: "/portal", label: "Início", icon: Home, exact: true },
  { path: "/portal/buscar", label: "Buscar", icon: Search, exact: true },
  { path: "/portal/mensagens", label: "Mensagens", icon: MessageSquare, exact: true },
  { path: "/portal/menu", label: "Menu", icon: Menu, exact: true },
];
