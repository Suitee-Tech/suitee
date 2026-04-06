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
 Sparkles
} from "lucide-react";
import { useState, useEffect } from "react";
import { clsx } from "clsx";
import { Toaster } from "sonner";
import suiteeLogo from "../../assets/logo.png";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { useFocusMode } from "../context/FocusModeContext";
import { CompanyLogo } from "./CompanyLogo";
import { UserAvatar } from "./UserAvatar";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "./ui/tooltip";
import { Button } from "./ui/button";
import { AIChat } from "./ai/AIChat";

export const getMediaUrl = (url: string | null | undefined) => {
 if (!url) return "";
 return url;
};

const navGroups = [
 {
 title: "",
 items: [
 { icon: LayoutDashboard, label: "Painel", to: "/" },
 ]
 },
 {
 title: "CRM & Relacionamento",
 items: [
 { icon: Users, label: "Leads (CRM)", to: "/leads" },
 { icon: Shuffle, label: "Roleta de Leads", to: "/roleta" },
 { icon: MessageSquare, label: "Mensagens", to: "/mensagens" },
 { icon: CalendarDays, label: "Agenda", to: "/agenda" },
 ]
 },
 {
 title: "Portfólio & Negócios",
 items: [
 { icon: Building2, label: "Imóveis", to: "/imoveis" },
 { icon: FileCheck, label: "Esteira Digital", to: "/esteira" },
 { icon: FileText, label: "Modelos de Contrato", to: "/modelos-contrato" },
 { icon: FileText, label: "Documentos", to: "/documentos" },
 ]
 },
 {
 title: "Gestão de Locação",
 items: [
 { icon: Key, label: "Locação", to: "/locacao" },
 { icon: Wrench, label: "Manutenção & Vistorias", to: "/manutencao" },
 ]
 },
 {
 title: "Financeiro",
 items: [
 { icon: Wallet, label: "Financeiro", to: "/financeiro" },
 { icon: Receipt, label: "Fiscal", to: "/fiscal" },
 { icon: AlertCircle, label: "Recuperação", to: "/inadimplencia" },
 ]
 },
 {
 title: "Inteligência & Expansão",
 items: [
 { icon: FileBarChart, label: "Relatórios", to: "/relatorios" },
 { icon: Handshake, label: "Parceiros & Franquias", to: "/parceiros" },
 ]
 },
 {
 title: "Administração",
 items: [
 { icon: Building2, label: "Empresas", to: "/empresas" },
 { icon: Crown, label: "Assinatura & Consumo", to: "/assinatura" },
 { icon: History, label: "Audit Trail", to: "/audit-trail" },
 { icon: Settings, label: "Configurações", to: "/configuracoes" },
 ]
 }
];

export function Layout() {
 const [sidebarOpen, setSidebarOpen] = useState(false);
 const [isAIPanelOpen, setIsAIPanelOpen] = useState(false);
 const [isScanning, setIsScanning] = useState(false);
 const { theme, resolvedMode } = useTheme();
 const { user, logout } = useAuth();
 const { focusMode, toggleFocusMode } = useFocusMode();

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
       setIsAIPanelOpen(true);
     }, 1500);
   } else if (isAIPanelOpen) {
     setIsAIPanelOpen(false);
   }
 };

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
 {navGroups.map((group, index) => (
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
 {group.items.map((item) => (
 <NavLink
 key={item.to}
 to={item.to}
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
 ))}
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
 "p-2 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors shrink-0 flex items-center justify-center",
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
 <div className="flex items-center gap-4 flex-1">
 <button
 className={clsx(
 "lg:hidden p-2 -ml-2 rounded-lg",
 resolvedMode === "dark" ? "text-muted-foreground hover:bg-slate-700" : "text-muted-foreground hover:bg-muted"
 )}
 onClick={() => setSidebarOpen(true)}
 >
 <Menu className="w-5 h-5" />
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

 <div className="flex items-center gap-4">
 <TooltipProvider delayDuration={200}>
 <Tooltip>
 <TooltipTrigger asChild>
 <button
 onClick={handleAIToggle}
 disabled={isScanning}
 className={clsx(
 "relative p-2 rounded-full transition-colors flex items-center justify-center",
 isAIPanelOpen || isScanning
 ? "bg-primary/20 text-primary"
 : "text-muted-foreground hover:bg-muted dark:hover:bg-slate-700",
 (!isAIPanelOpen && !isScanning) && "animate-living-glow text-primary",
 isScanning && "animate-pulse"
 )}
 >
 <Sparkles className={clsx("w-5 h-5", isScanning && "animate-spin")} />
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
 <button className={clsx(
 "relative p-2 rounded-full transition-colors",
 resolvedMode === "dark" ? "text-muted-foreground hover:bg-slate-700" : "text-muted-foreground hover:bg-muted"
 )}>
 <Bell className="w-5 h-5" />
 <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-rose-500 rounded-full border-2 border-white"></span>
 </button>
 <Button onClick={() => navigate('/leads')} className="hidden sm:flex">
 + Novo Lead
 </Button>
 </div>
 </header>

 {/* Page Content & AI Chat Wrapper */}
        <div className="flex-1 flex overflow-hidden relative">
          <main className="flex-1 overflow-auto relative">
            <Outlet />
            
            {/* AI Scanning Overlay - Sophisticated Aurora/Apple Intelligence Style */}
            {isScanning && (
              <div className="absolute inset-0 z-50 pointer-events-none overflow-hidden transition-all duration-700 ease-in-out">
                {/* Subtle dark/light wash with soft blur over the main content */}
                <div className="absolute inset-0 bg-background/30 dark:bg-background/20 backdrop-blur-[2px] transition-all duration-700" />
                
                {/* Organic Edge Glows (Aurora Effect) */}
                <div className="absolute -top-32 left-[10%] w-[40%] h-[200px] bg-indigo-500/30 dark:bg-indigo-500/20 blur-[60px] rounded-[100%] animate-pulse" style={{ animationDuration: '3s' }} />
                <div className="absolute -top-32 right-[10%] w-[40%] h-[200px] bg-purple-500/30 dark:bg-purple-500/20 blur-[60px] rounded-[100%] animate-pulse" style={{ animationDuration: '4s' }} />
                
                <div className="absolute -bottom-32 left-[10%] w-[40%] h-[200px] bg-teal-500/30 dark:bg-teal-500/20 blur-[60px] rounded-[100%] animate-pulse" style={{ animationDuration: '3.5s' }} />
                <div className="absolute -bottom-32 right-[10%] w-[40%] h-[200px] bg-emerald-500/30 dark:bg-emerald-500/20 blur-[60px] rounded-[100%] animate-pulse" style={{ animationDuration: '4.5s' }} />
                
                <div className="absolute top-[20%] -left-32 w-[200px] h-[60%] bg-blue-500/20 dark:bg-blue-500/10 blur-[60px] rounded-[100%] animate-pulse" style={{ animationDuration: '4s' }} />
                <div className="absolute top-[20%] -right-32 w-[200px] h-[60%] bg-pink-500/20 dark:bg-pink-500/10 blur-[60px] rounded-[100%] animate-pulse" style={{ animationDuration: '3.8s' }} />
                
                {/* Inner border glass frame effect */}
                <div className="absolute inset-2 rounded-2xl border border-white/20 dark:border-white/10 shadow-[inset_0_0_30px_rgba(255,255,255,0.05)] transition-all duration-700" />

                {/* Elegant Floating Pill Indicator (Dynamic Island style) */}
                <div className="absolute top-8 left-1/2 animate-pill-drop">
                  <div className="flex items-center gap-3 px-5 py-2.5 bg-background/90 dark:bg-card/90 backdrop-blur-xl border border-border/50 rounded-full shadow-[0_8px_30px_rgb(0,0,0,0.12)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.3)]">
                    <div className="relative flex items-center justify-center">
                      <Sparkles className="w-4 h-4 text-primary animate-spin" style={{ animationDuration: '3s' }} />
                      <div className="absolute inset-0 bg-primary/40 blur-md rounded-full animate-pulse" />
                    </div>
                    <span className="text-sm font-medium tracking-tight bg-gradient-to-r from-foreground to-foreground/70 bg-clip-text text-transparent">
                      Analisando contexto...
                    </span>
                  </div>
                </div>
              </div>
            )}
          </main>
          
          {/* AI Assistant Side Panel */}
          <AIChat isOpen={isAIPanelOpen} onClose={() => setIsAIPanelOpen(false)} />
        </div>
      </div>
      
      <Toaster position="bottom-right" richColors closeButton />
    </div>
  );
}
