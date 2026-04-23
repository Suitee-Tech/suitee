import { Home, Search, MessageSquare, Menu } from "lucide-react";
import { useLocation, Link } from "react-router";
import { clsx } from "clsx";

const NAV_ITEMS = [
  { path: "/portal", label: "Início", icon: Home, exact: true },
  { path: "/portal/buscar", label: "Buscar", icon: Search, exact: true },
  { path: "/portal/mensagens", label: "Mensagens", icon: MessageSquare, exact: true },
  { path: "/portal/menu", label: "Menu", icon: Menu, exact: true },
];

export function PortalBottomNav() {
  const { pathname } = useLocation();

  return (
    <nav className="fixed bottom-0 inset-x-0 bg-card border-t border-border z-30 pb-[env(safe-area-inset-bottom)]">
      <div className="flex items-center justify-around h-14 max-w-lg mx-auto">
        {NAV_ITEMS.map(item => {
          const isActive = item.exact
            ? pathname === item.path
            : pathname.startsWith(item.path);
          const Icon = item.icon;
          return (
            <Link
              key={item.path}
              to={item.path}
              className={clsx(
                "flex flex-col items-center gap-0.5 px-4 py-1.5 rounded-lg transition-colors",
                isActive ? "text-primary-600" : "text-muted-foreground"
              )}
            >
              <Icon className="w-5 h-5" strokeWidth={isActive ? 2.5 : 2} />
              <span className="text-[10px] font-medium">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
