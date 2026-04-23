import { NavLink, Outlet, useNavigate } from "react-router";
import {
 LayoutDashboard,
 Users,
 Building2,
 CalendarDays,
 Settings,
 Search,
 Bell,
 Menu,
 MessageSquare,
 FileCheck,
 FileText,
 Wallet,
 Key,
 Handshake,
 LogOut,
 AlertCircle,
 FileBarChart,
 Wrench,
 Shuffle,
 PanelLeftClose,
 PanelLeft,
 Crown,
 History,
 Receipt,
 Eye,
 EyeOff,
 Focus,
 Slash,
 Sparkles,
 Plus
} from "lucide-react";
import { useState, useEffect } from "react";
import { clsx } from "clsx";
import suiteeLogo from "../../assets/logo.png";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { useFocusMode } from "../context/FocusModeContext";
import { CompanyLogo } from "./CompanyLogo";
import { UserAvatar } from "./UserAvatar";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "./ui/tooltip";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { AIChat } from "./ai/AIChat";
import { NotificationBell } from "./NotificationBell";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { getEnv } from "../../lib/runtime-env";

export const getMediaUrl = (url: string | null | undefined) => {
 if (!url) return "";
 if (url.startsWith('http://') || url.startsWith('https://')) {
   if (url.startsWith('http://localhost')) {
     const mediaUrl = getEnv('VITE_MEDIA_URL') || 'https://api.suitee.com.br';
     return url.replace(/^http:\/\/localhost(:\d+)?/, mediaUrl);
   }
   return url;
 }
 if (url.startsWith('/uploads')) {
   const mediaUrl = getEnv('VITE_MEDIA_URL') || 'https://api.suitee.com.br';
   return `${mediaUrl}${url}`;
 }
 return url;
};

const navGroups: { title: string; permission?: string; items: { icon: any; label: string; to: string; permission?: string }[] }[] = [
 {
 title: "",
 items: [
 { icon: LayoutDashboard, label: "Painel", to: "/" },
 ]
 },
 {
 title: "CRM & Relacionamento",
 permission: "module:crm",
 items: [
 { icon: Users, label: "Leads (CRM)", to: "/leads", permission: "leads:read" },
 { icon: Shuffle, label: "Roleta de Leads", to: "/roleta", permission: "leads:configure_roulette" },
 { icon: MessageSquare, label: "Mensagens", to: "/mensagens" },
 { icon: CalendarDays, label: "Agenda", to: "/agenda" },
 ]
 },
 {
 title: "Portfólio & Negócios",
 permission: "module:portfolio",
 items: [
 { icon: Building2, label: "Imóveis", to: "/imoveis", permission: "properties:read" },
 { icon: FileCheck, label: "Esteira Digital", to: "/esteira", permission: "deals:read" },
 { icon: FileText, label: "Modelos de Contrato", to: "/modelos-contrato", permission: "templates:read" },
 { icon: FileText, label: "Documentos", to: "/documentos", permission: "documents:read" },
 ]
 },
 {
 title: "Gestão de Locação",
 permission: "module:rentals",
 items: [
 { icon: Key, label: "Locação", to: "/locacao", permission: "rentals:read" },
 { icon: Wrench, label: "Manutenção", to: "/manutencao", permission: "rentals:inspect" },
 { icon: MessageSquare, label: "Chamados (Portal)", to: "/chamados", permission: "tickets:read" },
 ]
 },
 {
 title: "Financeiro",
 permission: "module:finance",
 items: [
 { icon: Wallet, label: "Financeiro", to: "/financeiro", permission: "finance:read" },
 { icon: Receipt, label: "Fiscal", to: "/fiscal", permission: "fiscal:read" },
 { icon: AlertCircle, label: "Recuperação", to: "/inadimplencia", permission: "charges:read" },
 ]
 },
 {
 title: "Inteligência & Expansão",
 permission: "module:intelligence",
 items: [
 { icon: FileBarChart, label: "Relatórios", to: "/relatorios", permission: "reports:read" },
 { icon: Handshake, label: "Parceiros & Franquias", to: "/parceiros" },
 ]
 },
 {
    title: "Administração",
    items: [
      { icon: Building2, label: "Empresas", to: "/empresas", permission: "company:read_members" },
      { icon: Crown, label: "Assinatura & Consumo", to: "/assinatura", permission: "module:admin" },
      { icon: History, label: "Audit Trail", to: "/audit-trail", permission: "system:view_audit_trail" },
      { icon: Settings, label: "Configurações", to: "/configuracoes" },
    ]
  }
];

export function Layout() {
 const [sidebarOpen, setSidebarOpen] = useState(false);
 const [isAIPanelOpen, setIsAIPanelOpen] = useState(false);
 const [isScanning, setIsScanning] = useState(false);
 const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
 const { theme, resolvedMode } = useTheme();
 const { user, logout } = useAuth();
 const { focusMode, toggleFocusMode } = useFocusMode();
 const { can } = usePermissionsContext();

 // Sidebar expansion is driven by theme sidebarStyle
 const [isExpanded, setIsExpanded] = useState(() => theme.sidebarStyle === "default");

 useEffect(() => {
 setIsExpanded(theme.sidebarStyle === "default");
 }, [theme.sidebarStyle]);

 const navigate = useNavigate();

 const isMinimal = theme.sidebarStyle === "minimal";

 const handleAIToggle = () => {
    if (!isAIPanelOpen && !isScanning) {
      setIsScanning(true);
      setTimeout(() => {
        setIsScanning(false);
        // Pequeno atraso para a luz sumir antes do painel começar a deslizar
        setTimeout(() => setIsAIPanelOpen(true), 300);
      }, 2500);
    } else if (isAIPanelOpen) {
      setIsAIPanelOpen(false);
    }
  };

 const filteredNavGroups = navGroups.map(group => {
   // Se o usuário for owner/admin, ele vê tudo.
   if (user?.permission === 'owner' || user?.permission === 'admin' || (user as any)?.functional_role === 'admin') {
     return group;
   }

   // Se o usuário NÃO for admin, checar a permissão de grupo (module:*).
   // Se ele não tiver permissão para o grupo E NÃO tiver nenhuma permissão filha, retorna vazio
   let hasModulePermission = false;
   if (group.permission) {
     hasModulePermission = can(group.permission);
   } else {
     hasModulePermission = true; // Se o grupo não tiver permissão definida, é liberado
   }

   if (!hasModulePermission) {
      return { ...group, items: [] };
   }

   return {
     ...group,
     items: group.items.filter(item => {
       // Itens sem permissão específica (ex: Mensagens, Agenda) aparecem se o módulo estiver liberado
       if (!item.permission) return true;
       return can(item.permission);
     })
   };
 }).filter(group => group.items.length > 0);

 return (
 <div className={clsx(
 "flex h-screen w-full overflow-hidden",
 resolvedMode === "dark" ? "bg-slate-900 text-slate-100" : "bg-muted text-foreground"
 )}>
 {/* Sidebar Mobile Overlay */}
 {sidebarOpen && (
 <div
 className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden"
 onClick={() => setSidebarOpen(false)}
 />
 )}

 {/* Sidebar */}
 <aside className={clsx(
 "fixed inset-y-0 left-0 z-50 border-r transform transition-all duration-300 ease-in-out flex flex-col",
 resolvedMode === "dark" ? "bg-slate-800 border-slate-700" : "bg-card border-border",
 // Mobile classes
 sidebarOpen ? "translate-x-0 w-64" : "-translate-x-full w-64",
 // Desktop classes
 "lg:relative lg:translate-x-0",
 isExpanded ? "lg:w-64" : isMinimal ? "lg:w-16" : "lg:w-20"
 )}>
 <div className={clsx(
 "flex items-center h-16 border-b transition-all duration-300",
 resolvedMode === "dark" ? "border-slate-700" : "border-border",
 isExpanded ? "px-6 justify-between" : "px-6 justify-between lg:px-0 lg:justify-center"
 )}>
 <div className={clsx(
 "flex items-center overflow-hidden transition-all duration-300 whitespace-nowrap",
 isExpanded ? "w-auto opacity-100" : "lg:w-0 lg:opacity-0"
 )}>
 <CompanyLogo
 logoUrl={theme.logoUrl || null}
 alt="Logo da empresa"
 className="h-8 w-auto object-contain shrink-0"
 />
 </div>

 <button
 onClick={() => setIsExpanded(!isExpanded)}
 className={clsx(
 "hidden lg:flex p-2 rounded-lg transition-colors shrink-0",
 resolvedMode === "dark"
 ? "text-muted-foreground hover:text-primary-400 hover:bg-slate-700"
 : "text-muted-foreground hover:text-primary-600 hover:bg-primary-50"
 )}
 title={isExpanded ? "Recolher menu" : "Expandir menu"}
 >
 {isExpanded ? <PanelLeftClose className="w-5 h-5" /> : <PanelLeft className="w-5 h-5" />}
 </button>
 </div>

 <nav className={clsx(
 "flex-1 py-6 space-y-6 overflow-y-auto overflow-x-hidden scrollbar-none",
 isMinimal ? "px-2" : "px-3"
 )}>
 {filteredNavGroups.map((group, index) => (
 <div key={index} className="flex flex-col space-y-1">
 {group.title && (
 <div className={clsx(
 "px-3 text-xs font-semibold mb-1 transition-all duration-300",
 resolvedMode === "dark" ? "text-muted-foreground" : "text-muted-foreground",
 isExpanded ? "opacity-100" : "lg:opacity-0 lg:h-0 lg:overflow-hidden"
 )}>
 {group.title}
 </div>
 )}
 {group.items.map((item) => {
   return (
  <NavLink
    key={item.to}
    to={item.to}
    onClick={() => setSidebarOpen(false)}
    className={({ isActive }) => clsx(
      "flex items-center rounded-lg text-sm font-medium transition-colors relative group",
      isExpanded ? "px-3 py-2.5 gap-3" : isMinimal ? "lg:justify-center lg:px-0 lg:py-3 px-3 py-2.5 gap-3" : "lg:justify-center lg:px-0 lg:py-3 px-3 py-2.5 gap-3",
      isActive
        ? resolvedMode === "dark"
          ? "bg-primary-900/50 text-primary-300"
          : "bg-primary-50 text-primary-700"
        : resolvedMode === "dark"
          ? "text-muted-foreground hover:bg-slate-700 hover:text-slate-200"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
    )}
    title={!isExpanded ? item.label : undefined}
  >
 <item.icon className="w-5 h-5 shrink-0" />
 <span className={clsx(
 "transition-all duration-300 whitespace-nowrap",
 isExpanded ? "opacity-100 w-auto" : "lg:w-0 lg:opacity-0 opacity-100 w-auto"
 )}>
 {item.label}
 </span>
 </NavLink>
 )})}
 </div>
 ))}
 </nav>

 {/* User Profile */}
 <div className={clsx(
 "p-4 border-t overflow-hidden",
 resolvedMode === "dark" ? "border-slate-700" : "border-border"
 )}>
 <div className={clsx(
 "flex items-center transition-all duration-300",
 isExpanded ? "gap-3" : "lg:flex-col lg:gap-3 lg:justify-center gap-3"
 )}>
 <UserAvatar
 name={user?.fullname || user?.firstname || "Usuário"}
 avatarUrl={user?.avatar_url || null}
 className={clsx(
 "bg-primary-100 text-primary-700 font-bold shrink-0 transition-all duration-300 overflow-hidden",
 isExpanded ? "w-10 h-10 text-sm" : "lg:w-8 lg:h-8 w-10 h-10 text-xs"
 )}
 fallbackClassName="bg-primary-100 text-primary-700 font-bold"
 />
 <div className={clsx(
 "flex-1 min-w-0 transition-all duration-300",
 isExpanded ? "opacity-100 w-auto block" : "lg:hidden opacity-100 w-auto block"
 )}>
 <p className={clsx("text-sm font-medium truncate", resolvedMode === "dark" ? "text-slate-200" : "text-foreground")}>
 {user?.fullname || user?.firstname || "Usuário"}
 </p>
 <p className={clsx("text-xs truncate", resolvedMode === "dark" ? "text-muted-foreground" : "text-muted-foreground")}>
 {user?.email || "usuario@suitee.com"}
 </p>
 </div>
 <button
 onClick={() => logout()}
 className={clsx(
 "p-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg transition-colors shrink-0 flex items-center justify-center",
 !isExpanded && "lg:w-full"
 )}
 title="Sair"
 >
 <LogOut className="w-4 h-4" />
 </button>
 </div>
 </div>
 </aside>

 {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        {/* Header */}
        <header className={clsx(
          "flex items-center justify-between h-16 px-4 sm:px-6 lg:px-8 border-b z-40 shrink-0",
          resolvedMode === "dark" ? "bg-slate-800 border-slate-700" : "bg-card border-border"
        )}>
 <div className="flex items-center gap-2 sm:gap-4 flex-1 min-w-0">
 <button
 className={clsx(
 "lg:hidden p-2 -ml-2 rounded-lg",
 resolvedMode === "dark" ? "text-muted-foreground hover:bg-slate-700" : "text-muted-foreground hover:bg-muted"
 )}
 onClick={() => setSidebarOpen(true)}
 >
 <Menu className="w-5 h-5" />
 </button>

 <button
 className={clsx(
 "sm:hidden p-2 rounded-lg",
 resolvedMode === "dark" ? "text-muted-foreground hover:bg-slate-700" : "text-muted-foreground hover:bg-muted"
 )}
 onClick={() => setMobileSearchOpen(true)}
 >
 <Search className="w-5 h-5" />
 </button>

 <div className="hidden sm:flex items-center max-w-md w-full relative">
 <Search className="w-4 h-4 text-muted-foreground absolute left-3" />
 <input
 type="text"
 placeholder="Buscar leads, imoveis, contatos..."
 className={clsx(
 "w-full pl-10 pr-4 py-2 border-transparent rounded-lg text-sm outline-none transition-all",
 resolvedMode === "dark"
 ? "bg-slate-700 text-slate-200 placeholder:text-muted-foreground focus:bg-slate-600 focus:ring-2 focus:ring-primary-500/30"
 : "bg-muted focus:bg-card focus:border-primary-500 focus:ring-2 focus:ring-primary-200"
 )}
 />
 </div>
 </div>

 <div className="flex items-center gap-2 sm:gap-4">
 <TooltipProvider delayDuration={200}>
 <Tooltip>
 <TooltipTrigger asChild>
 <button
 onClick={handleAIToggle}
 disabled={isScanning}
 className={clsx(
 "relative p-2.5 rounded-full transition-all duration-500 flex items-center justify-center overflow-visible group",
 isAIPanelOpen || isScanning
 ? "text-primary scale-105"
 : "text-muted-foreground hover:text-primary",
 (!isAIPanelOpen && !isScanning) && "hover:animate-living-glow",
 isScanning && "animate-ai-pulse"
 )}
 >
 {/* Outer Glow Ring */}
 <div className={clsx(
 "absolute inset-0 rounded-full border border-primary/30 transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]",
 (isAIPanelOpen || isScanning) ? "scale-100 opacity-100" : "scale-50 opacity-0 group-hover:scale-100 group-hover:opacity-100"
 )} />
 
 {/* Core Gradient Sphere */}
 <div className={clsx(
 "absolute inset-1 rounded-full transition-all duration-500",
 isScanning ? "bg-gradient-to-tr from-primary via-accent to-secondary animate-ai-core blur-[2px]" : 
 isAIPanelOpen ? "bg-primary/20 blur-sm" : 
 "bg-primary/0 group-hover:bg-primary/10 blur-sm"
 )} />

 <Sparkles className={clsx(
                "w-5 h-5 relative z-10 transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]",
                isScanning ? "text-primary drop-shadow-[0_0_8px_rgba(var(--primary),0.5)] scale-95" : 
                isAIPanelOpen ? "text-primary scale-105" : ""
              )} />
 </button>
 </TooltipTrigger>
 <TooltipContent side="bottom" sideOffset={8}>
 {isScanning ? 'Analisando tela...' : 'Suitee Intelligence'}
 </TooltipContent>
 </Tooltip>
 </TooltipProvider>

 <TooltipProvider delayDuration={200}>
 <Tooltip>
 <TooltipTrigger asChild>
 <button
 onClick={toggleFocusMode}
 className={clsx(
 "relative p-2 rounded-full transition-colors",
 focusMode
 ? "bg-primary-100 text-primary-600 dark:bg-primary-900/40 dark:text-primary-400"
 : resolvedMode === "dark" ? "text-muted-foreground hover:bg-slate-700" : "text-muted-foreground hover:bg-muted"
 )}
 >
 {focusMode
 ? <Focus className="w-5 h-5" />
 : <Focus className="w-5 h-5 opacity-40" />
 }
 </button>
 </TooltipTrigger>
 <TooltipContent side="bottom" sideOffset={8}>
 {focusMode ? 'Desativar Modo Foco' : 'Ativar Modo Foco'}
 </TooltipContent>
 </Tooltip>
 </TooltipProvider>
 <NotificationBell />
 <Button onClick={() => navigate('/leads')} className="hidden sm:flex" variant="default">
 <Plus className="w-4 h-4" />
 Novo Lead
 </Button>
 </div>
 </header>

      <Dialog open={mobileSearchOpen} onOpenChange={setMobileSearchOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Buscar</DialogTitle>
          </DialogHeader>
          <div className="relative">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              placeholder="Buscar leads, imóveis, contatos..."
              className={clsx(
                "w-full pl-10 pr-4 py-2 rounded-lg text-sm outline-none transition-all",
                resolvedMode === "dark"
                  ? "bg-slate-700 text-slate-200 placeholder:text-muted-foreground focus:bg-slate-600 focus:ring-2 focus:ring-primary-500/30"
                  : "bg-muted focus:bg-card focus:border-primary-500 focus:ring-2 focus:ring-primary-200"
              )}
            />
          </div>
        </DialogContent>
      </Dialog>

 {/* Page Content & AI Chat Wrapper */}
        <div className="flex-1 flex overflow-hidden relative">
          <main className="flex-1 overflow-auto relative">
            <Outlet />
            
            {/* AI Scanning Overlay - Sophisticated Aurora/Apple Intelligence Style */}
            <div className={clsx(
              "absolute inset-0 z-50 pointer-events-none overflow-hidden transition-opacity duration-1000 ease-in-out",
              isScanning ? "opacity-100" : "opacity-0"
            )}>
              {/* Extremely subtle backdrop blur, giving a frosted glass feel without darkening the screen too much */}
              <div className="absolute inset-0 bg-background/5 dark:bg-background/2 backdrop-blur-[2px]" />
              
              {/* Full screen edge glow */}
              <div className="absolute inset-0 shadow-[inset_0_0_100px_hsl(var(--primary)_/_0.2)] dark:shadow-[inset_0_0_120px_hsl(var(--primary)_/_0.15)] animate-pulse" style={{ animationDuration: '3s' }} />
              
              {/* Organic Gradient Orbs - Apple Intelligence / Gemini Style but using Design System Colors */}
              <div className="absolute inset-0 opacity-80 dark:opacity-60 mix-blend-screen dark:mix-blend-lighten">
                {/* Top Right Aura */}
                <div className="absolute -top-[20%] -right-[10%] w-[60%] h-[60%] bg-gradient-to-b from-primary/80 via-accent/80 to-primary/40 rounded-full blur-[100px] animate-aurora-1" />
                {/* Top Left Aura */}
                <div className="absolute -top-[10%] -left-[10%] w-[50%] h-[50%] bg-gradient-to-br from-accent/80 via-primary/80 to-accent/40 rounded-full blur-[120px] animate-aurora-2" />
                {/* Bottom Left Aura */}
                <div className="absolute -bottom-[20%] -left-[10%] w-[60%] h-[60%] bg-gradient-to-tr from-primary/80 via-secondary/80 to-accent/80 rounded-full blur-[100px] animate-aurora-3" />
                {/* Bottom Right Aura */}
                <div className="absolute -bottom-[10%] -right-[10%] w-[50%] h-[50%] bg-gradient-to-tl from-accent/80 via-primary/80 to-primary/40 rounded-full blur-[120px] animate-aurora-4" />
              </div>
              
              {/* Inner border glass frame effect */}
              <div className="absolute inset-2 rounded-[2rem] border border-primary/20 dark:border-primary/10 shadow-[inset_0_0_60px_hsl(var(--primary)_/_0.1)] dark:shadow-[inset_0_0_60px_hsl(var(--primary)_/_0.05)]" />

              {/* Elegant Floating Pill Indicator (Dynamic Island style) */}
              <div className={clsx(
                "absolute top-10 left-1/2 -translate-x-1/2 transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]",
                isScanning ? "opacity-100 translate-y-0 scale-100 blur-none" : "opacity-0 -translate-y-4 scale-95 blur-sm"
              )}>
                <div className="flex items-center gap-3.5 px-6 py-3 bg-background/80 dark:bg-card/80 backdrop-blur-2xl border border-border/50 rounded-full shadow-[0_16px_40px_-12px_hsl(var(--primary)_/_0.2)] dark:shadow-[0_16px_40px_-12px_hsl(var(--primary)_/_0.3)]">
                  <div className="relative flex items-center justify-center">
                    <Sparkles className="w-4 h-4 text-primary relative z-10" />
                    <div className="absolute inset-[-4px] rounded-full border border-primary/30 animate-ai-pulse" />
                    <div className="absolute inset-0 bg-primary/20 blur-md rounded-full animate-ai-core" />
                  </div>
                  <span className="text-sm font-medium tracking-tight bg-gradient-to-r from-primary to-primary/70 bg-clip-text text-transparent">
                    Analisando o contexto da tela...
                  </span>
                </div>
              </div>
            </div>
          </main>
          
          {/* AI Assistant Side Panel */}
          <AIChat isOpen={isAIPanelOpen} onClose={() => setIsAIPanelOpen(false)} />
        </div>
      </div>
      
    </div>
  );
}
