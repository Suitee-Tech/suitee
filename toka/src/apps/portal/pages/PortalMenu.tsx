/**
 * PortalMenu — Menu do portal do cliente.
 *
 * Seções: MEU NEGÓCIO | IMÓVEIS | FINANCEIRO | SUPORTE | CONTA
 *
 * Correções aplicadas:
 *  - Removida duplicata de "Falar com corretor" (mantida só em SUPORTE)
 *  - Removida duplicata de "Financeiro" (mantida só na seção FINANCEIRO)
 *  - Reorganizadas seções em ordem lógica: negócio → imóveis → financeiro → suporte → conta
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { usePortalAuth } from "../context/PortalAuthContext";
import { useNavigate } from "react-router";
import { portalService } from "../services/portal.service";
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
  LogOut,
  ChevronRight,
  LifeBuoy,
  Home,
  Wallet,
  Building2,
} from "lucide-react";
import { clsx } from "clsx";
import { Badge } from "../../../shared/ui/badge";
import { Button } from "../../../shared/ui/button";
import { usePortalDeals } from "../context/PortalDealsContext";
import { PortalPage } from "../shell/PortalPage";
import { PortalPageHeader } from "../shell/PortalPageHeader";
import { usePortalPersona } from "../hooks/usePortalPersona";

interface MenuItem {
  label: string;
  icon: typeof User;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  badge?: ReactNode;
}

interface MenuSection {
  title: string;
  items: MenuItem[];
}

export function PortalMenu() {
  const { user, logout } = usePortalAuth();
  const navigate = useNavigate();
  const { activeDeal } = usePortalDeals();
  const [openMaintenanceCount, setOpenMaintenanceCount] = useState<number>(0);
  const [openTicketsCount, setOpenTicketsCount] = useState<number>(0);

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
        const openTickets = ticketList.filter((t) => openTicketStatuses.has((t.status || "").toLowerCase())).length;
        const openMaintenance = maintenanceList.filter(
          (t) => (t.status || "").toLowerCase() !== "concluído" && (t.status || "").toLowerCase() !== "concluido",
        ).length;
        setOpenTicketsCount(openTickets);
        setOpenMaintenanceCount(openMaintenance);
      } catch {
        setOpenTicketsCount(0);
        setOpenMaintenanceCount(0);
      }
    })();
  }, [activeDeal?.id]);

  // Inicial do nome ou, quando ausente, inicial do e-mail como fallback
  const initials = user?.name
    ? user.name
        .split(" ")
        .filter(Boolean)
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : (user?.email?.[0] ?? "?").toUpperCase();

  /** Badge de chamados/manutenção em aberto */
  const maintenanceBadge = useMemo(() => {
    const total = openMaintenanceCount + openTicketsCount;
    if (!total) return null;
    return (
      <Badge variant="secondary" className="ml-2 bg-muted text-muted-foreground font-semibold text-micro py-0 px-2 h-5">
        {total}
      </Badge>
    );
  }, [openMaintenanceCount, openTicketsCount]);

  const { persona, copy } = usePortalPersona();
  const isRentJourney = persona.isRent || persona.actor === "tenant" || persona.actor === "landlord";
  const isSeeker = persona.isSeeker || persona.isUnidentified;
  const hasActiveDeal = Boolean(activeDeal);

  /**
   * Seções reorganizadas sem duplicatas:
   *  1. MEU NEGÓCIO  — dados do contrato + (manutenção para locação)
   *  2. IMÓVEIS      — imóveis do atendimento + busca (se for seeker)
   *  3. FINANCEIRO   — entrada financeira + extrato + IR (sem duplicar em MEU NEGÓCIO)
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
          {
            label: "Meus atendimentos",
            icon: Heart,
            onClick: () => navigate("/portal/leads"),
          },
        ],
      },

      // ── 3. FINANCEIRO ────────────────────────────────────────────────────
      {
        title: "FINANCEIRO",
        items: [
          { label: copy.financeEntryLabel, icon: Wallet, onClick: () => navigate("/portal/finance") },
          {
            label: persona.isOwnerSide
              ? "Extrato de " + copy.financeEntryLabel.toLowerCase().replace("meus ", "")
              : "Extrato de pagamentos",
            icon: FileSpreadsheet,
            onClick: () => navigate("/portal/finance?tab=pagos"),
          },
          { label: "Declaração para IR", icon: FileBarChart, onClick: () => navigate("/portal/informe-rendimentos") },
        ],
      },

      // ── 4. SUPORTE ───────────────────────────────────────────────────────
      // Apenas 1 opção de contato com corretor (removida duplicata Phone/Chat)
      {
        title: "SUPORTE",
        items: [
          { label: "Mensagens com meu corretor", icon: MessageSquare, onClick: () => navigate("/portal/mensagens") },
          { label: "Chamados", icon: LifeBuoy, onClick: () => navigate("/portal/chamados"), badge: maintenanceBadge },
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
          { label: "Segurança e senha", icon: Lock, onClick: () => navigate("/portal/perfil?tab=seguranca") },
        ],
      },
    ];
  }, [navigate, activeDeal, persona, copy, maintenanceBadge, isRentJourney, isSeeker, hasActiveDeal]);

  // Filtra seções sem itens após a montagem condicional
  const sections = useMemo(() => rawSections.filter((s) => s.items.length > 0), [rawSections]);

  return (
    <PortalPage>
      <PortalPageHeader title="Menu" />

      <div className="px-5 pb-10">
        {/* ── Perfil do usuário ── */}
        <div className="flex items-center gap-4 py-6 border-b border-border mb-6">
          <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center shrink-0">
            <span className="text-xl font-bold text-foreground">{initials}</span>
          </div>
          <div className="min-w-0">
            <p className="text-lg font-bold text-foreground truncate">{user?.name || user?.email || "—"}</p>
            <p className="text-sm text-muted-foreground">{user?.role || "Cliente"}</p>
          </div>
        </div>

        {/* ── Seções do menu ── */}
        <div className="space-y-6">
          {sections.map((section) => (
            <div key={section.title}>
              {/* Rótulo da seção */}
              <p className="text-caption font-semibold text-muted-foreground uppercase tracking-[0.06em] mb-2 px-1">
                {section.title}
              </p>

              {/* Card da seção */}
              <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
                {section.items.map((item, index) => {
                  const Icon = item.icon;
                  const isLast = index === section.items.length - 1;
                  return (
                    <button
                      key={item.label}
                      onClick={item.onClick}
                      disabled={item.disabled}
                      aria-disabled={item.disabled}
                      className={clsx(
                        "w-full flex items-center justify-between px-4 py-3.5 transition-colors",
                        !item.disabled && "hover:bg-muted/50 active:bg-muted/70",
                        item.disabled && "opacity-50 cursor-not-allowed",
                        !isLast && "border-b border-border",
                      )}
                    >
                      <div className="flex items-center gap-3">
                        {/* Ícone com fundo sutil */}
                        <span className="w-8 h-8 rounded-xl bg-muted flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4 text-muted-foreground" />
                        </span>
                        <span className="text-sm font-medium text-foreground">{item.label}</span>
                        {!item.disabled && item.badge}
                        {item.disabled && (
                          <Badge
                            variant="secondary"
                            className="ml-1 bg-muted text-muted-foreground font-medium text-micro py-0 px-2 h-5"
                          >
                            Em breve
                          </Badge>
                        )}
                      </div>
                      {!item.disabled && <ChevronRight className="w-4 h-4 text-muted-foreground/50 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* ── Rodapé: versão + sair ── */}
        <div className="text-center mt-10 mb-2 space-y-3">
          <p className="text-caption font-medium text-muted-foreground/60">Suitee v1.0.0</p>
          <Button
            variant="ghost"
            onClick={logout}
            className="text-sm font-semibold text-status-critical hover:text-status-critical hover:bg-status-critical-soft"
          >
            <LogOut className="w-4 h-4" />
            Sair da conta
          </Button>
        </div>
      </div>
    </PortalPage>
  );
}
