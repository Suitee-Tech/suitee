/**
 * PortalMenu — Menu do portal do cliente.
 *
 * Seções: MEU NEGÓCIO | IMÓVEIS | FINANCEIRO | SUPORTE | CONTA
 *
 * Correções aplicadas:
 *  - Removida duplicata de "Falar com corretor" (mantida só em SUPORTE)
 *  - Removida duplicata de "Financeiro" (mantida só na seção FINANCEIRO)
 *  - Reorganizadas seções em ordem lógica: negócio → imóveis → financeiro → suporte → conta
 *
 * Wave XX: lógica extraída para usePortalMenu.ts
 */
import { usePortalAuth } from "../context/PortalAuthContext";
import { ChevronRight, LogOut } from "lucide-react";
import { clsx } from "clsx";
import { Badge } from "../../../shared/ui/badge";
import { Button } from "../../../shared/ui/button";
import { PortalPage } from "../shell/PortalPage";
import { PortalPageHeader } from "../shell/PortalPageHeader";
import { usePortalMenu } from "../hooks/usePortalMenu";

export function PortalMenu() {
  const { user, logout } = usePortalAuth();
  const { initials, sections } = usePortalMenu();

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
