import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router";
import {
 Building2,
 MapPin,
 Percent,
 Share2,
 Search,
 Filter,
 Plus,
 MoreVertical,
 Users,
 AlertCircle,
 RefreshCw,
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { EmptyState } from "../components/ui/EmptyState";
import { Button } from "../components/ui/button";
import { partnershipService, Partnership, type PartnershipType, type PartnershipStatus } from "../services/partnership.service";
import { useFocusMode } from "../context/FocusModeContext";
import { getCompany } from "../services/auth.service";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { NovoParceiroModal, GerenciarAcordoModal } from "../components/PartnerModals";

interface PartnerUI extends Partnership {
 name: string;
 location: string;
 logo: string;
 sharedProperties: number;
 agentCount: number;
}

const ALL_TYPES: PartnershipType[] = ['partner', 'franchise'];
const ALL_STATUSES: PartnershipStatus[] = ['active', 'pending', 'inactive'];

export function Partners() {
 const navigate = useNavigate();
 const { focusMode } = useFocusMode();
 const { can } = usePermissionsContext();
 const canManage = can('brokers:write');

 const [activeTab, setActiveTab] = useState<string>('Todos');
 const [partners, setPartners] = useState<PartnerUI[]>([]);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState<string | null>(null);
 const [search, setSearch] = useState('');
 const [showFilters, setShowFilters] = useState(false);
 const [typeFilter, setTypeFilter] = useState<Set<PartnershipType>>(new Set(ALL_TYPES));
 const [statusFilter, setStatusFilter] = useState<Set<PartnershipStatus>>(new Set(ALL_STATUSES));
 const [novoOpen, setNovoOpen] = useState(false);
 const [acordoPartner, setAcordoPartner] = useState<PartnerUI | null>(null);

 useEffect(() => {
 loadPartners();
 }, []);

 const loadPartners = async () => {
 try {
 setLoading(true);
 setError(null);
 const data = await partnershipService.list();

 const enriched = await Promise.all(data.map(async (p) => {
 try {
 // Fetch target company details
 // In a real scenario, we should determine if we are requester or target and fetch the OTHER one.
 // For this implementation, we assume we are viewing the "Target" (Partner/Franchisee).
 const company = await getCompany(p.target_id);
 return {
 ...p,
 name: company.name,
 location: company.address ? `${company.address.city}, ${company.address.state}` : 'N/A',
 logo: p.target_company_logo || `https://ui-avatars.com/api/?name=${encodeURIComponent(company.name)}&background=random`,
 sharedProperties: 0, // Placeholder
 agentCount: 0, // Placeholder
 };
 } catch (e) {
 console.error("Failed to load company", p.target_id, e);
 return {
 ...p,
 name: "Empresa não identificada",
 location: "N/A",
 logo: "",
 sharedProperties: 0,
 agentCount: 0,
 };
 }
 }));

 setPartners(enriched);
 } catch (err) {
 console.error("Failed to load partnerships", err);
 setError("Não foi possível carregar os parceiros.");
 } finally {
 setLoading(false);
 }
 };

 const tabs = ['Todos', 'Parcerias Ativas', 'Franquias', 'Em Análise'];

 const filteredPartners = useMemo(() => {
 const q = search.trim().toLowerCase();
 return partners.filter(p => {
 // Tab preset
 if (activeTab === 'Parcerias Ativas' && !(p.type === 'partner' && p.status === 'active')) return false;
 if (activeTab === 'Franquias' && p.type !== 'franchise') return false;
 if (activeTab === 'Em Análise' && p.status !== 'pending') return false;
 // Filter panel
 if (!typeFilter.has(p.type)) return false;
 if (!statusFilter.has(p.status)) return false;
 // Search by name or location
 if (q && !p.name.toLowerCase().includes(q) && !p.location.toLowerCase().includes(q)) return false;
 return true;
 });
 }, [partners, activeTab, search, typeFilter, statusFilter]);

 const toggleType = (t: PartnershipType) => {
 setTypeFilter(prev => { const n = new Set(prev); n.has(t) ? n.delete(t) : n.add(t); return n; });
 };
 const toggleStatus = (s: PartnershipStatus) => {
 setStatusFilter(prev => { const n = new Set(prev); n.has(s) ? n.delete(s) : n.add(s); return n; });
 };

 return (
 <div className="flex flex-col h-full bg-muted overflow-auto">
 {/* Header */}
 <div className="flex-none px-6 py-4 lg:px-8 border-b border-border bg-card sticky top-0 z-10">
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
 <div>
 <h1 className="text-2xl font-bold text-foreground tracking-tight">Parceiros & Franquias</h1>
 <p className="text-sm text-muted-foreground mt-1">Gestão da rede de imobiliárias parceiras e franquias suitee.</p>
 </div>

 <div className="flex items-center gap-3 w-full sm:w-auto">
 <div className="relative w-full sm:w-64">
 <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
 <input
 type="text"
 value={search}
 onChange={(e) => setSearch(e.target.value)}
 placeholder="Buscar parceiro..."
 className="w-full pl-9 pr-4 py-2 bg-muted border-transparent rounded-lg text-sm focus:bg-card focus:border-primary-500 focus:ring-2 focus:ring-primary-200 outline-none transition-all"
 />
 </div>

 <Button
 variant="outline"
 onClick={() => setShowFilters(v => !v)}
 className={clsx("whitespace-nowrap", showFilters && "bg-primary-50 border-primary-300 text-primary-700 hover:bg-primary-100 hover:text-primary-700")}
 >
 <Filter className="w-4 h-4" />
 <span className="hidden sm:inline">Filtros</span>
 </Button>
 {canManage && (
 <Button className="whitespace-nowrap" onClick={() => setNovoOpen(true)}>
 <Plus className="w-4 h-4" />
 <span className="hidden sm:inline">Novo Parceiro</span>
 </Button>
 )}
 </div>
 </div>

 {/* Tabs */}
 <div className="flex items-center gap-2 mt-6 overflow-x-auto pb-2 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
 {tabs.map(tab => (
 <button
 key={tab}
 onClick={() => setActiveTab(tab)}
 className={clsx(
 "px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap transition-colors border",
 activeTab === tab
 ? "bg-primary-50 text-primary-700 border-primary-200"
 : "bg-card text-muted-foreground hover:bg-muted border-border"
 )}
 >
 {tab}
 </button>
 ))}
 </div>

 {/* Filter panel */}
 <AnimatePresence>
 {showFilters && (
 <motion.div
 initial={{ height: 0, opacity: 0 }}
 animate={{ height: "auto", opacity: 1 }}
 exit={{ height: 0, opacity: 0 }}
 transition={{ duration: 0.2 }}
 className="overflow-hidden"
 >
 <div className="flex flex-wrap items-center gap-2 pt-3 mt-2 border-t border-border">
 <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider mr-1">Tipo:</span>
 {ALL_TYPES.map(t => (
 <button
 key={t}
 onClick={() => toggleType(t)}
 className={clsx(
 "px-2.5 py-1 rounded-lg text-xs font-medium border transition-all",
 typeFilter.has(t) ? "bg-primary-50 text-primary-700 border-primary-200" : "bg-muted text-muted-foreground border-border line-through"
 )}
 >
 {t === 'franchise' ? 'Franquia' : 'Imobiliária Parceira'}
 </button>
 ))}
 <div className="w-px h-5 bg-border mx-1" />
 <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider mr-1">Status:</span>
 {ALL_STATUSES.map(s => (
 <button
 key={s}
 onClick={() => toggleStatus(s)}
 className={clsx(
 "px-2.5 py-1 rounded-lg text-xs font-medium border transition-all",
 statusFilter.has(s) ? "bg-primary-50 text-primary-700 border-primary-200" : "bg-muted text-muted-foreground border-border line-through"
 )}
 >
 {s === 'active' ? 'Ativo' : s === 'pending' ? 'Em Análise' : 'Inativo'}
 </button>
 ))}
 </div>
 </motion.div>
 )}
 </AnimatePresence>
 </div>

 <div className="flex-1 p-6 lg:p-8">

 {/* KPI Cards */}
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0 }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 className="mb-8"
 >
 <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
 <div className="flex items-center justify-between">
 <div className="p-3 bg-primary-100 text-primary-600 rounded-xl">
 <Building2 className="w-6 h-6" />
 </div>
 </div>
 <div className="mt-4">
 <p className="text-muted-foreground text-sm font-medium">Imóveis Compartilhados</p>
 <h3 className="text-2xl font-bold text-foreground mt-1">{partners.reduce((acc, p) => acc + p.sharedProperties, 0)}</h3>
 </div>
 </div>
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
 <div className="flex items-center justify-between">
 <div className="p-3 bg-status-ok-soft text-status-ok rounded-xl">
 <Share2 className="w-6 h-6" />
 </div>
 </div>
 <div className="mt-4">
 <p className="text-muted-foreground text-sm font-medium">Parcerias Ativas</p>
 <h3 className="text-2xl font-bold text-foreground mt-1">{partners.filter(p => p.status === 'active').length}</h3>
 </div>
 </div>
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
 <div className="flex items-center justify-between">
 <div className="p-3 bg-status-warning-soft text-status-warning rounded-xl">
 <Users className="w-6 h-6" />
 </div>
 </div>
 <div className="mt-4">
 <p className="text-muted-foreground text-sm font-medium">Corretores em Rede</p>
 <h3 className="text-2xl font-bold text-foreground mt-1">{partners.reduce((acc, p) => acc + p.agentCount, 0)}</h3>
 </div>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 {loading ? (
 <div className="text-center py-10 text-muted-foreground">Carregando parceiros...</div>
 ) : error ? (
 <EmptyState
 icon={AlertCircle}
 title="Não foi possível carregar"
 message={error}
 className="border-none bg-transparent"
 action={
 <Button onClick={loadPartners}>
 <RefreshCw className="w-4 h-4" /> Tentar novamente
 </Button>
 }
 />
 ) : filteredPartners.length === 0 ? (
 <EmptyState
 icon={Users}
 title="Nenhum parceiro encontrado"
 message="Tente ajustar os filtros de busca ou adicione um novo parceiro."
 className="border-none bg-transparent"
 />
 ) : (
 <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
 {filteredPartners.map(partner => (
 <div key={partner.id} className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden hover:shadow-md transition-shadow group flex flex-col">
 <div className="p-6">
 <div className="flex justify-between items-start mb-4">
 <div className="flex items-center gap-4">
 <img
 src={partner.logo}
 alt={partner.name}
 className="w-14 h-14 rounded-xl object-cover border border-border"
 />
 <div>
 <h3 className="text-lg font-bold text-foreground group-hover:text-primary-600 transition-colors">
 {partner.name}
 </h3>
 <div className="flex items-center text-sm text-muted-foreground mt-0.5">
 <MapPin className="w-3.5 h-3.5 mr-1" /> {partner.location}
 </div>
 </div>
 </div>
 <Button variant="ghost" size="icon" className="size-8">
 <MoreVertical className="w-5 h-5" />
 </Button>
 </div>

 <div className="flex flex-wrap gap-2 mb-6">
 <span className={clsx(
 "px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider",
 partner.type === 'franchise' ? "bg-stage-contract/10 text-stage-contract" : "bg-primary-50 text-primary-700"
 )}>
 {partner.type === 'franchise' ? 'Franquia' : 'Imobiliária Parceira'}
 </span>
 <span className={clsx(
 "px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider",
 partner.status === 'active' ? "bg-status-ok-soft text-status-ok" :
 partner.status === 'pending' ? "bg-status-warning-soft text-status-warning" :
 "bg-muted text-muted-foreground"
 )}>
 {partner.status === 'active' ? 'Ativo' : partner.status === 'pending' ? 'Em Análise' : 'Inativo'}
 </span>
 </div>

 <div className="space-y-3">
 <div className="flex items-center justify-between text-sm">
 <span className="text-muted-foreground flex items-center gap-2"><Share2 className="w-4 h-4 text-muted-foreground"/> Imóveis em Rede</span>
 <span className="font-semibold text-foreground">{partner.sharedProperties}</span>
 </div>
 <div className="flex items-center justify-between text-sm">
 <span className="text-muted-foreground flex items-center gap-2"><Percent className="w-4 h-4 text-muted-foreground"/> Regra Financeira</span>
 <span className="font-semibold text-foreground">{partner.financial_config?.commission_split || 'N/A'}</span>
 </div>
 <div className="flex items-center justify-between text-sm">
 <span className="text-muted-foreground flex items-center gap-2"><Users className="w-4 h-4 text-muted-foreground"/> Corretores</span>
 <span className="font-semibold text-foreground">{partner.agentCount}</span>
 </div>
 </div>
 </div>

 <div className="mt-auto p-4 bg-muted border-t border-border flex gap-3">
 <Button variant="outline" className="flex-1" onClick={() => navigate('/imoveis')}>
 Ver Portfólio
 </Button>
 {canManage && (
 <Button className="flex-1" onClick={() => setAcordoPartner(partner)}>
 Gerenciar Acordo
 </Button>
 )}
 </div>
 </div>
 ))}
 </div>
 )}
 </div>

 {novoOpen && (
 <NovoParceiroModal
 onClose={() => setNovoOpen(false)}
 onCreated={loadPartners}
 />
 )}

 {acordoPartner && (
 <GerenciarAcordoModal
 partnership={acordoPartner}
 partnerName={acordoPartner.name}
 canEdit={canManage}
 onClose={() => setAcordoPartner(null)}
 onUpdated={loadPartners}
 />
 )}
 </div>
 );
}
