/**
 * usePortalMenu — lógica de estado e estrutura de seções do PortalMenu.
 *
 * Extrai:
 *  - Contagem de chamados/manutenção em aberto (useState + useEffect)
 *  - Iniciais do usuário para o avatar
 *  - Badge de chamados/manutenção (useMemo)
 *  - Seções brutas de menu (useMemo)
 *  - Seções filtradas (sem itens vazios) (useMemo)
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import {
  User,
  Settings,
  Bell,
  Lock,
  FileText,
  Wrench,
  RefreshCw,
  FileSpreadsheet,
  FileBarChart,
  MessageSquare,
  HelpCircle,
  Heart,
  Star,
  Home,
  Wallet,
  Building2,
  LifeBuoy,
} from "lucide-react";
import { Badge } from "../../../shared/ui/badge";
import { portalService } from "../services/portal.service";
import { usePortalAuth } from "../context/PortalAuthContext";
import { usePortalDeals } from "../context/PortalDealsContext";
import { usePortalPersona } from "./usePortalPersona";
import { usePortalMFAStatus } from "./usePortalMFAStatus";

export interface MenuItem {
  label: string;
  icon: typeof User;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  badge?: ReactNode;
}

export interface MenuSection {
  title: string;
  items: MenuItem[];
}

export interface UsePortalMenuReturn {
  /** Iniciais do usuário (máx. 2 chars) para o avatar */
  initials: string;
  /** Seções montadas e filtradas (sem itens vazios) */
  sections: MenuSection[];
}

export function usePortalMenu(): UsePortalMenuReturn {
  const { user } = usePortalAuth();
  const navigate = useNavigate();
  const { activeDeal } = usePortalDeals();
  const { persona, copy } = usePortalPersona();
  const { status: mfaStatus } = usePortalMFAStatus();

  const [openMaintenanceCount, setOpenMaintenanceCount] = useState<number>(0);
  const [openTicketsCount, setOpenTicketsCount] = useState<number>(0);

  // ── Busca as contagens de chamados/manutenção em aberto ──────────────────
  useEffect(() => {
    if (!activeDeal?.id) return;
    (async () => {
      try {
        const [tickets, maintenance] = await Promise.all([
          portalService.getDealTickets(activeDeal.id),
          portalService.getDealMaintenance(activeDeal.id),
        ]);
        const ticketList = Array.isArray(tickets) ? tickets : [];
        const maintenanceList = Array.isArray(maintenance) ? maintenance : [];
        const openTicketStatuses = new Set(["open", "assigned", "in_progress", "awaiting_client"]);
        const openTickets = ticketList.filter((t) =>
          openTicketStatuses.has((t.status || "").toLowerCase()),
        ).length;
        const openMaintenance = maintenanceList.filter((t) => {
          const st = (t.status || "").toLowerCase();
          return st !== "concluído" && st !== "concluido" && st !== "cancelado" && st !== "fechado" && st !== "resolvido";
        }).length;
        setOpenTicketsCount(openTickets);
        setOpenMaintenanceCount(openMaintenance);
      } catch {
        setOpenTicketsCount(0);
        setOpenMaintenanceCount(0);
      }
    })();
  }, [activeDeal?.id]);

  // ── Iniciais do avatar ───────────────────────────────────────────────────
  const initials = user?.name
    ? user.name
        .split(" ")
        .filter(Boolean)
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : (user?.email?.[0] ?? "?").toUpperCase();

  // ── Badges separados para manutenção e chamados em aberto ────────────────
  const maintenanceBadge = useMemo<ReactNode>(() => {
    if (!openMaintenanceCount) return null;
    return (
      <Badge variant="secondary" className="ml-2 bg-muted text-muted-foreground font-semibold text-micro py-0 px-2 h-5">
        {openMaintenanceCount}
      </Badge>
    );
  }, [openMaintenanceCount]);

  const ticketsBadge = useMemo<ReactNode>(() => {
    if (!openTicketsCount) return null;
    return (
      <Badge variant="secondary" className="ml-2 bg-muted text-muted-foreground font-semibold text-micro py-0 px-2 h-5">
        {openTicketsCount}
      </Badge>
    );
  }, [openTicketsCount]);

  const securityBadge = useMemo<ReactNode>(() => {
    if (!mfaStatus) return null;
    if (mfaStatus.enabled) {
      return (
        <Badge variant="secondary" className="ml-2 bg-status-ok-soft text-status-ok font-semibold text-micro py-0 px-2 h-5">
          2FA ativo
        </Badge>
      );
    }
    return (
      <Badge variant="secondary" className="ml-2 bg-status-warning-soft text-status-warning font-semibold text-micro py-0 px-2 h-5">
        Ativar 2FA
      </Badge>
    );
  }, [mfaStatus]);

  // ── Flags de persona ─────────────────────────────────────────────────────
  const isRentJourney = persona.isRent || persona.actor === "tenant" || persona.actor === "landlord";
  const isSeeker = persona.isSeeker;
  const showFinanceSection = persona.actor !== "witness" && persona.actor !== "party";
  const showRentalsLink =
    persona.actor === "tenant" || persona.actor === "landlord" || persona.actor === "owner";
  const hasActiveDeal = Boolean(activeDeal);
  const statementLabel = persona.isOwnerSide
    ? copy.financeEntryLabel.toLowerCase() === "financeiro"
      ? "Extrato financeiro"
      : "Extrato de " + copy.financeEntryLabel.toLowerCase().replace("meus ", "")
    : "Extrato de pagamentos";

  /**
   * Seções reorganizadas sem duplicatas:
   *  1. MEU NEGÓCIO  — dados do contrato + (manutenção para locação)
   *  2. IMÓVEIS      — imóveis do atendimento + busca (se for seeker)
   *  3. FINANCEIRO   — entrada financeira + extrato + IR
   *  4. SUPORTE      — apenas 1 opção de falar com corretor + chamados + ajuda
   *  5. MINHA CONTA  — dados pessoais + atendimentos + notificações + segurança
   */
  const rawSections = useMemo<MenuSection[]>(() => {
    const dealPath = activeDeal ? "/portal/deals/" + activeDeal.id : "/portal";
    return [
      // ── 1. MEU NEGÓCIO / MEU IMÓVEL ─────────────────────────────────────
      {
        title: isRentJourney || persona.isOwnerSide ? "MEU IMÓVEL" : "MEU NEGÓCIO",
        items: [
          {
            label: "Dados do contrato",
            icon: FileText,
            onClick: () => navigate(dealPath),
            disabled: !hasActiveDeal,
          },
          ...(isRentJourney
            ? [
                ...(activeDeal?.status === "CONVERTED"
                  ? [
                      {
                        label: "Manutenção",
                        icon: Wrench,
                        onClick: () => navigate("/portal/chamados?tab=maintenance"),
                        badge: maintenanceBadge,
                      },
                      { label: "Reajuste e renovação", icon: RefreshCw, disabled: true },
                    ]
                  : []),
              ]
            : []),
        ],
      },

      // ── 2. IMÓVEIS ───────────────────────────────────────────────────────
      {
        title: "IMÓVEIS",
        items: [
          ...(isSeeker
            ? [{ label: "Buscar imóveis", icon: Home, onClick: () => navigate("/portal/buscar") }]
            : []),
          {
            label: persona.isOwnerSide ? "Meus imóveis" : "Imóveis do atendimento",
            icon: Building2,
            onClick: () => navigate("/portal/imoveis"),
          },
          ...(showRentalsLink
            ? [
                {
                  label: "Minhas locações",
                  icon: FileText,
                  onClick: () => navigate("/portal/locacao"),
                },
              ]
            : []),
          {
            label: "Meus atendimentos",
            icon: Heart,
            onClick: () => navigate("/portal/leads"),
          },
        ],
      },

      // ── 3. FINANCEIRO ────────────────────────────────────────────────────
      ...(showFinanceSection
        ? [
            {
              title: "FINANCEIRO",
              items: [
                { label: copy.financeEntryLabel, icon: Wallet, onClick: () => navigate("/portal/finance") },
                {
                  label: statementLabel,
                  icon: FileSpreadsheet,
                  onClick: () => navigate("/portal/finance?tab=pagos"),
                },
                ...(persona.isOwnerSide
                  ? [
                      {
                        label: "Declaração para IR",
                        icon: FileBarChart,
                        onClick: () => navigate("/portal/informe-rendimentos"),
                      },
                    ]
                  : []),
              ],
            },
          ]
        : []),

      // ── 4. SUPORTE ───────────────────────────────────────────────────────
      {
        title: "SUPORTE",
        items: [
          {
            label: "Mensagens com meu corretor",
            icon: MessageSquare,
            onClick: () => navigate("/portal/mensagens"),
          },
          {
            label: "Chamados",
            icon: LifeBuoy,
            onClick: () => navigate("/portal/chamados"),
            badge: ticketsBadge,
          },
          { label: "Central de ajuda", icon: HelpCircle, onClick: () => navigate("/portal/suporte") },
          { label: "Avaliar o app", icon: Star, disabled: true },
        ],
      },

      // ── 5. MINHA CONTA ───────────────────────────────────────────────────
      {
        title: "MINHA CONTA",
        items: [
          { label: "Dados pessoais", icon: User, onClick: () => navigate("/portal/perfil") },
          ...(isSeeker
            ? [{ label: "Preferências de busca", icon: Settings, onClick: () => navigate("/portal/buscar") }]
            : []),
          { label: "Notificações", icon: Bell, onClick: () => navigate("/portal/notificacoes") },
          { label: "Segurança e 2FA", icon: Lock, onClick: () => navigate("/portal/perfil?tab=seguranca"), badge: securityBadge },
        ],
      },
    ];
  }, [
    navigate,
    activeDeal,
    persona,
    copy,
    maintenanceBadge,
    securityBadge,
    isRentJourney,
    isSeeker,
    hasActiveDeal,
    showFinanceSection,
    showRentalsLink,
    statementLabel,
    ticketsBadge,
  ]);

  // Filtra seções sem itens após a montagem condicional
  const sections = useMemo<MenuSection[]>(
    () => rawSections.filter((s) => s.items.length > 0),
    [rawSections],
  );

  return { initials, sections };
}
