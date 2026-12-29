import type { ComponentType } from "react";
import {
  AlertCircle,
  ArrowLeftRight,
  BadgeDollarSign,
  Banknote,
  Building2,
  CalendarDays,
  CircleDollarSign,
  Crown,
  FileBarChart,
  FileCheck,
  FileSignature,
  FileText,
  Globe,
  HandCoins,
  Handshake,
  HelpCircle,
  History,
  Inbox,
  Key,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  MessageSquare,
  Receipt,
  Repeat,
  Settings,
  Shuffle,
  Stamp,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";

type UserLike = { permission?: string; functional_role?: string } | null | undefined;

export type SidebarIconMotion =
  | "dashboard"
  | "lift"
  | "tilt"
  | "spin"
  | "orbit"
  | "rewind"
  | "turn"
  | "swap"
  | "stamp"
  | "ring"
  | "check"
  | "chart"
  | "crown"
  | "trend"
  | "exit"
  | "nudge-left"
  | "nudge-right";

export type AdminNavItem = {
  icon: ComponentType<any>;
  iconMotion?: SidebarIconMotion;
  label: string;
  to: string;
  permission?: string | string[];
  planFeature?: string;
};

export type AdminNavGroup = {
  title: string;
  permission?: string;
  /** Identificador estável para grupos colapsáveis. */
  id?: string;
  icon?: ComponentType<any>;
  iconMotion?: SidebarIconMotion;
  collapsible?: boolean;
  defaultOpen?: boolean;
  items: AdminNavItem[];
};

export const adminNavGroups: AdminNavGroup[] = [
  {
    title: "",
    items: [{ icon: LayoutDashboard, iconMotion: "dashboard", label: "Painel", to: "/" }],
  },
  {
    title: "CRM & Relacionamento",
    permission: "module:crm",
    items: [
      { icon: Users, iconMotion: "tilt", label: "Leads (CRM)", to: "/leads", permission: "leads:read" },
      { icon: Shuffle, iconMotion: "swap", label: "Roleta de Leads", to: "/roleta", permission: "leads:configure_roulette" },
      { icon: MessageSquare, iconMotion: "tilt", label: "Mensagens", to: "/mensagens", permission: "messages:read" },
      { icon: CalendarDays, iconMotion: "lift", label: "Agenda", to: "/agenda", permission: "deals:read" },
    ],
  },
  {
    title: "Portfólio & Negócios",
    permission: "module:portfolio",
    items: [
      { icon: Building2, iconMotion: "lift", label: "Imóveis", to: "/imoveis", permission: "properties:read" },
      { icon: Globe, iconMotion: "orbit", label: "Site de imóveis", to: "/site", permission: "sites:read" },
      { icon: FileCheck, iconMotion: "check", label: "Esteira Digital", to: "/esteira", permission: "deals:read" },
      { icon: FileSignature, iconMotion: "tilt", label: "Contratos", to: "/contratos", permission: "contracts:read" },
      { icon: FileText, iconMotion: "lift", label: "Modelos de Contrato", to: "/modelos-contrato", permission: "templates:read" },
      { icon: FileText, iconMotion: "lift", label: "Documentos", to: "/documentos", permission: "documents:read" },
    ],
  },
  {
    title: "Gestão de Locação",
    permission: "module:rentals",
    items: [
      { icon: Key, iconMotion: "turn", label: "Contratos de locação", to: "/locacao", permission: "rentals:read" },
      { icon: Wrench, iconMotion: "turn", label: "Manutenção", to: "/manutencao", permission: "rentals:inspect" },
      { icon: LifeBuoy, iconMotion: "orbit", label: "Chamados (Portal)", to: "/chamados", permission: "tickets:read" },
    ],
  },
  {
    title: "Financeiro",
    id: "finance",
    icon: CircleDollarSign,
    iconMotion: "lift",
    permission: "module:finance",
    collapsible: true,
    items: [
      { icon: Wallet, iconMotion: "lift", label: "Painel financeiro", to: "/financeiro", permission: "finance:read" },
      { icon: Inbox, iconMotion: "lift", label: "Lançamentos", to: "/financeiro/lancamentos", permission: "finance:read" },
      { icon: Receipt, iconMotion: "tilt", label: "Recebimentos", to: "/financeiro/cobrancas", permission: "finance:read" },
      { icon: HandCoins, iconMotion: "tilt", label: "Comissões", to: "/financeiro/comissoes", permission: "finance:read" },
      { icon: Banknote, iconMotion: "lift", label: "Adiantamentos", to: "/financeiro/adiantamentos", permission: "finance:read" },
      { icon: Stamp, iconMotion: "stamp", label: "Impostos retidos", to: "/financeiro/impostos", permission: "finance:read" },
      { icon: ArrowLeftRight, iconMotion: "swap", label: "Repasses", to: "/financeiro/repasses", permission: "finance:read" },
      { icon: Landmark, iconMotion: "lift", label: "Contas & encargos", to: "/financeiro/contas", permission: "finance:read" },
      { icon: Repeat, iconMotion: "spin", label: "Conferência", to: "/financeiro/conciliacao", permission: "finance:read" },
      { icon: BadgeDollarSign, iconMotion: "check", label: "Ordens de pagamento", to: "/financeiro/payouts", permission: "finance:read" },
      { icon: FileBarChart, iconMotion: "chart", label: "Fiscal", to: "/fiscal", permission: "fiscal:read" },
      { icon: AlertCircle, iconMotion: "ring", label: "Inadimplência", to: "/inadimplencia", permission: ["collections:read", "charges:read"] },
    ],
  },
  {
    title: "Inteligência & Expansão",
    permission: "module:intelligence",
    items: [
      { icon: FileBarChart, iconMotion: "chart", label: "Relatórios", to: "/relatorios", permission: "reports:read", planFeature: "reports" },
      { icon: Handshake, iconMotion: "tilt", label: "Parceiros & Franquias", to: "/parceiros", permission: "partnerships:read" },
    ],
  },
  {
    title: "Administração",
    items: [
      { icon: Building2, iconMotion: "lift", label: "Empresas", to: "/empresas", permission: "company:read_members" },
      { icon: Crown, iconMotion: "crown", label: "Assinatura & Consumo", to: "/assinatura", permission: "module:admin" },
      { icon: History, iconMotion: "rewind", label: "Trilha de auditoria", to: "/audit-trail", permission: "system:view_audit_trail" },
      { icon: Settings, iconMotion: "spin", label: "Configurações", to: "/configuracoes" },
      { icon: HelpCircle, iconMotion: "ring", label: "Ajuda & Documentação", to: "/ajuda" },
    ],
  },
];

export function getVisibleAdminNavGroups(params: {
  user: UserLike;
  can: (permission: string) => boolean;
  hasFeature?: (feature: string) => boolean;
}) {
  const { user, can, hasFeature } = params;

  const isAdmin =
    user?.permission === "owner" || user?.permission === "admin" || user?.functional_role === "admin";

  const passesPlan = (item: AdminNavItem) =>
    !item.planFeature || !hasFeature || hasFeature(item.planFeature);

  if (isAdmin) {
    return adminNavGroups
      .map((group) => ({ ...group, items: group.items.filter(passesPlan) }))
      .filter((g) => g.items.length > 0);
  }

  return adminNavGroups
    .map((group) => {
      const hasModulePermission = group.permission ? can(group.permission) : true;
      if (!hasModulePermission) return { ...group, items: [] };
      const hasPermission = (perm?: string | string[]) =>
        !perm ? true : Array.isArray(perm) ? perm.some((p) => can(p)) : can(perm);
      return {
        ...group,
        items: group.items.filter((item) => hasPermission(item.permission) && passesPlan(item)),
      };
    })
    .filter((g) => g.items.length > 0);
}
