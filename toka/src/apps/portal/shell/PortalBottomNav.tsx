import { useLocation, Link } from "react-router";
import { clsx } from "clsx";
import { isPortalNavigationItemActive, portalNavItems } from "../navigation";
import { usePortalPersona } from "../hooks/usePortalPersona";

export function PortalBottomNav() {
  const { pathname } = useLocation();
  // Cada persona vai para onde tem imóvel de verdade (busca × meus imóveis).
  const navItems = portalNavItems(usePortalPersona().persona);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background via-background/85 to-transparent"
      />
      <div className="relative mx-auto max-w-md px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <nav
          aria-label="Navegação principal do portal"
          className="pointer-events-auto flex items-center justify-around rounded-full border border-border/80 bg-card/95 p-1.5 shadow-[0_10px_30px_-8px_rgba(15,23,42,0.16)] backdrop-blur-lg"
        >
          {navItems.map((item) => {
            const isActive = isPortalNavigationItemActive(pathname, item);
            const Icon = item.icon;
            return (
              <Link
                key={item.path}
                to={item.path}
                aria-current={isActive ? "page" : undefined}
                className={clsx(
                  "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-2 py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                  isActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
                <span className="max-w-full truncate text-micro font-semibold leading-tight">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
