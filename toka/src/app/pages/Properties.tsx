import { useState, useMemo } from "react";
import {
 Building2,
 MapPin,
 Bed,
 Bath,
 Square,
 Search,
 Filter,
 Plus,
 MoreVertical,
 SlidersHorizontal,
 X,
 LayoutGrid,
 Map as MapIcon
} from "lucide-react";
import { useNavigate } from "react-router";
import { PropertyStatus, formatPropertyAddress } from "../data";
import { PropertyMap } from "../components/PropertyMap";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { ExpandableSidePanel } from "../components/ExpandableSidePanel";

const getStatusColor = (status: PropertyStatus) => {
 switch (status) {
 case 'Em Captação': return 'bg-stage-contract text-white';
 case 'Em Portfólio': return 'bg-primary-500 text-white';
 case 'Anunciado': return 'bg-primary-500 text-white';
 case 'Em Atendimento': return 'bg-cyan-500 text-white';
 case 'Em Negociação': return 'bg-status-warning text-white';
 case 'Em Proposta': return 'bg-orange-500 text-white';
 case 'Em Análise': return 'bg-yellow-500 text-white';
 case 'Em Contrato': return 'bg-status-ok/80 text-white';
 case 'Alugado': return 'bg-status-ok/90 text-white';
 case 'Vendido': return 'bg-status-critical text-white';
 case 'Em Administração': return 'bg-teal-600 text-white';
 case 'Em Rescisão': return 'bg-status-critical text-white';
 case 'Disponível': return 'bg-status-ok text-white';
 case 'Inativo': return 'bg-muted-foreground/50 text-white';
 default: return 'bg-muted-foreground/50 text-white';
 }
};

import { usePropertiesContext } from "../context/PropertiesContext";
import { PropertyModal } from "../components/PropertyModal";
import { EmptyState } from "../components/ui/EmptyState";
import { Button } from "../components/ui/button";
import { SharedBadge } from "../components/SharedBadge";

import { Can } from "../../lib/permissions/Can";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";

export function Properties() {
 const { properties } = usePropertiesContext();
 const { can } = usePermissionsContext();
 const canSeeShared = can('shared_content:read');
 const [activeTab, setActiveTab] = useState<string>('Todos');
 const [searchQuery, setSearchQuery] = useState("");
 const [showFilters, setShowFilters] = useState(false);
 const [isModalOpen, setIsModalOpen] = useState(false);
 const [viewMode, setViewMode] = useState<'grid' | 'map'>('grid');

 // Advanced filters state
 const [typeFilter, setTypeFilter] = useState<string>("Todos");
 const [priceRange, setPriceRange] = useState<string>("Todos");
 const [bedsFilter, setBedsFilter] = useState<string>("Todos");

 const navigate = useNavigate();

 // Aba "Compartilhados" só aparece quando o usuário pode ler conteúdo
 // compartilhado por parceiros (RBAC `shared_content:read`).
 const tabs = [
 'Todos',
 'Captação & Portfólio',
 'Anunciado',
 'Em Negociação',
 'Fechados',
 ...(canSeeShared ? ['Compartilhados'] : []),
 ];

 const filteredProperties = useMemo(() => {
 return properties.filter(p => {
 // 1. Tab Filter
 let matchTab = true;
 if (activeTab === 'Captação & Portfólio') matchTab = ['Em Captação', 'Em Portfólio'].includes(p.status);
 else if (activeTab === 'Anunciado') matchTab = p.status === 'Anunciado' || p.status === 'Disponível';
 else if (activeTab === 'Em Negociação') matchTab = ['Em Atendimento', 'Em Negociação', 'Em Proposta', 'Em Análise', 'Em Contrato'].includes(p.status);
 else if (activeTab === 'Fechados') matchTab = ['Vendido', 'Alugado', 'Em Administração'].includes(p.status);
 // Aba "Compartilhados" — apenas imóveis vindos de parceiros. Na aba
 // "Todos" eles também aparecem (cada um com o selo de procedência).
 else if (activeTab === 'Compartilhados') matchTab = !!p.sharedFrom;

 // 2. Search Query
 const formattedAddr = formatPropertyAddress(p.address);
 const matchSearch = p.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
 formattedAddr.toLowerCase().includes(searchQuery.toLowerCase()) ||
 p.id.toLowerCase().includes(searchQuery.toLowerCase());

 // 3. Advanced Filters
 const matchType = typeFilter === "Todos" || p.type === typeFilter;
 const matchBeds = bedsFilter === "Todos" || p.beds >= parseInt(bedsFilter);

 let matchPrice = true;
 if (priceRange === "Ate 1M") matchPrice = p.price <= 1000000;
 else if (priceRange === "1M - 3M") matchPrice = p.price > 1000000 && p.price <= 3000000;
 else if (priceRange === "Acima 3M") matchPrice = p.price > 3000000;

 return matchTab && matchSearch && matchType && matchPrice && matchBeds;
 });
 }, [properties, activeTab, searchQuery, typeFilter, priceRange, bedsFilter]);

 const activeFiltersCount = (typeFilter !== "Todos" ? 1 : 0) + (priceRange !== "Todos" ? 1 : 0) + (bedsFilter !== "Todos" ? 1 : 0);

 return (
 <div className="flex flex-col h-full bg-muted overflow-hidden">
 {/* Header & Tabs */}
 <div className="flex-none px-6 py-4 lg:px-8 border-b border-border bg-card z-20">
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
 <div>
 <h1 className="text-2xl font-bold text-foreground tracking-tight">Estoque de Imóveis</h1>
 <p className="text-sm text-muted-foreground mt-1">Busque e gerencie os imóveis do portfólio.</p>
 </div>

 <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
 <div className="flex items-center gap-3 w-full sm:w-auto">
 <div className="relative flex-1 sm:w-72">
 <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
 <input
 type="text"
 placeholder="Buscar por ID, bairro ou título..."
 value={searchQuery}
 onChange={(e) => setSearchQuery(e.target.value)}
 className="w-full pl-9 pr-4 py-2.5 bg-muted border border-transparent rounded-xl text-sm focus:bg-card focus:border-primary-500 focus:ring-2 focus:ring-primary-200 outline-none transition-all placeholder:text-muted-foreground font-medium"
 />
 </div>

 {/* Alternância grade / mapa */}
 <div className="flex items-center bg-muted rounded-xl p-1 shrink-0">
 <button
 type="button"
 onClick={() => setViewMode('grid')}
 aria-label="Visualização em grade"
 className={clsx(
 "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all",
 viewMode === 'grid'
 ? "bg-card text-primary-700 shadow-sm"
 : "text-muted-foreground hover:text-foreground"
 )}
 >
 <LayoutGrid className="w-4 h-4" />
 <span className="hidden md:inline">Grade</span>
 </button>
 <button
 type="button"
 onClick={() => setViewMode('map')}
 aria-label="Visualização em mapa"
 className={clsx(
 "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all",
 viewMode === 'map'
 ? "bg-card text-primary-700 shadow-sm"
 : "text-muted-foreground hover:text-foreground"
 )}
 >
 <MapIcon className="w-4 h-4" />
 <span className="hidden md:inline">Mapa</span>
 </button>
 </div>

 <Button
 variant="outline"
 size="icon"
 onClick={() => setShowFilters(!showFilters)}
 className={clsx(
 "relative shrink-0",
 (showFilters || activeFiltersCount > 0) &&
 "bg-primary-50 border-primary-200 text-primary-700 hover:bg-primary-100"
 )}
 >
 <SlidersHorizontal className="w-4 h-4" />
 {activeFiltersCount > 0 && (
 <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-primary-600 text-white text-micro font-bold flex items-center justify-center rounded-full border-2 border-white">
 {activeFiltersCount}
 </span>
 )}
 </Button>
 </div>

 <Can permission="properties:write">
 <Button
 onClick={() => setIsModalOpen(true)}
 className="w-full sm:w-auto"
 >
 <Plus className="w-4 h-4" />
 <span className="hidden sm:inline">Novo Cadastro</span>
 </Button>
 </Can>
 </div>
 </div>

 {/* Status Tabs */}
 <div className="flex items-center gap-2 mt-6 overflow-x-auto pb-1 scrollbar-hide">
 {tabs.map(tab => (
 <button
 key={tab}
 onClick={() => setActiveTab(tab)}
 className={`px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap transition-colors border-b-2 ${activeTab === tab
 ? 'border-foreground text-foreground bg-muted'
 : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-muted'
 }`}
 >
 {tab}
 </button>
 ))}
 </div>
 </div>

 <div className="flex flex-1 overflow-hidden">
 {/* Main Grid */}
 <div className="flex-1 overflow-y-auto p-6 lg:p-8">

 <div className="mb-6 flex justify-between items-center">
 <h2 className="text-sm font-bold text-muted-foreground uppercase tracking-wider">
 {filteredProperties.length} Imóveis encontrados
 </h2>
 </div>

 {properties.length === 0 ? (
 <div className="flex flex-col items-center justify-center h-full text-center py-20 px-4">
 <div className="w-16 h-16 bg-primary-50 dark:bg-primary-900/20 rounded-full flex items-center justify-center mb-4">
 <Building2 className="w-8 h-8 text-primary-400 dark:text-primary-500" />
 </div>
 <h4 className="text-lg font-semibold text-foreground mb-2">Seu portfólio está vazio</h4>
 <p className="text-sm text-muted-foreground mb-6 max-w-[320px] leading-relaxed">
 Comece a construir sua carteira de imóveis adicionando seu primeiro cadastro para gerenciar e anunciar.
 </p>
 <Button
 onClick={() => setIsModalOpen(true)}
 >
 <Plus className="w-4 h-4" />
 Adicionar Novo Imóvel
 </Button>
 </div>
 ) : filteredProperties.length > 0 && viewMode === 'map' ? (
 <PropertyMap
 properties={filteredProperties}
 height={620}
 onSelectProperty={(p) => navigate(`/imoveis/${p.id}`)}
 />
 ) : filteredProperties.length > 0 ? (
 <motion.div layout className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-6">
 <AnimatePresence>
 {filteredProperties.map((property, idx) => {
 const formattedPrice = new Intl.NumberFormat("pt-BR", {
 style: "currency",
 currency: "BRL",
 maximumFractionDigits: 0,
 }).format(property.price);

 return (
 <motion.div
 key={property.id}
 layout
 initial={{ opacity: 0, scale: 0.9 }}
 animate={{ opacity: 1, scale: 1 }}
 exit={{ opacity: 0, scale: 0.9 }}
 transition={{ duration: 0.2 }}
 onClick={() => navigate(`/imoveis/${property.id}`)}
 className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden group hover:shadow-xl hover:-translate-y-1 transition-all flex flex-col cursor-pointer hover:border-primary-300 duration-300"
 >
 <div className="relative h-56 overflow-hidden bg-muted">
 <img
 src={property.images?.[0]?.url || property.image}
 alt={property.title}
 className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
 />
 <div className="absolute inset-0 bg-gradient-to-t from-slate-900/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>

 <div className="absolute top-3 left-3">
 <span className={`px-2.5 py-1.5 rounded-lg text-micro font-black uppercase tracking-wider shadow-sm backdrop-blur-md bg-opacity-95 ${getStatusColor(property.status)}`}>
 {property.status}
 </span>
 </div>
 <div className="absolute top-3 right-3">
 <Button
 variant="ghost"
 size="icon"
 className="size-8 bg-card/90 hover:bg-card backdrop-blur-md shadow-sm"
 onClick={(e) => { e.stopPropagation(); }}
 >
 <MoreVertical className="w-4 h-4" />
 </Button>
 </div>

 <div className="absolute bottom-3 left-3 right-3 flex justify-between items-end">
 <span className="px-2.5 py-1 rounded-md text-xs font-bold bg-card/95 text-foreground backdrop-blur-md shadow-sm">
 {property.type}
 </span>
 <span className="text-micro font-bold text-white bg-foreground/80 px-2 py-1 rounded backdrop-blur-sm">
 REF: {property.displayId || property.id.substring(0, 8)}
 </span>
 </div>
 </div>

 <div className="p-5 flex flex-col flex-1">
 <div className="mb-4">
 {property.sharedFrom && (
 <div className="mb-1.5">
 <SharedBadge companyName={property.sharedFrom.companyName} />
 </div>
 )}
 <h3 className="text-lg font-bold text-foreground line-clamp-1 group-hover:text-primary-600 transition-colors mb-1">
 {property.title}
 </h3>
 <div className="flex items-start text-sm text-muted-foreground">
 <MapPin className="w-4 h-4 mr-1.5 text-muted-foreground shrink-0 mt-0.5" />
 <span className="line-clamp-1 leading-snug">{formatPropertyAddress(property.address)}</span>
 </div>
 </div>

 <div className="mt-auto">
 <div className="flex items-center gap-4 text-muted-foreground mb-4 bg-muted p-2.5 rounded-xl border border-border">
 <div className="flex items-center gap-1.5" title="Quartos">
 <Bed className="w-4 h-4 text-primary-400" />
 <span className="text-sm font-bold">{property.beds}</span>
 </div>
 <div className="w-px h-4 bg-muted"></div>
 <div className="flex items-center gap-1.5" title="Banheiros">
 <Bath className="w-4 h-4 text-primary-400" />
 <span className="text-sm font-bold">{property.baths}</span>
 </div>
 <div className="w-px h-4 bg-muted"></div>
 <div className="flex items-center gap-1.5" title="Área">
 <Square className="w-4 h-4 text-primary-400" />
 <span className="text-sm font-bold">{property.area}m²</span>
 </div>
 </div>

 <div className="flex items-end justify-between pt-1">
 <p className="text-micro font-bold text-muted-foreground uppercase tracking-wider mb-1">Valor Venda</p>
 <div className="text-xl font-black text-foreground tracking-tight">
 {formattedPrice}
 </div>
 </div>
 </div>
 </div>
 </motion.div>
 );
 })}
 </AnimatePresence>
 </motion.div>
 ) : (
 <div className="h-full flex items-center justify-center py-20">
 <EmptyState
 icon={Search}
 title="Nenhum imóvel encontrado"
 message="Não encontramos nenhum imóvel com os filtros aplicados. Tente ajustar seus termos de busca."
 action={
 <Button
 variant="outline"
 onClick={() => {
 setSearchQuery("");
 setTypeFilter("Todos");
 setPriceRange("Todos");
 setBedsFilter("Todos");
 }}
 >
 Limpar Filtros
 </Button>
 }
 />
 </div>
 )}
 </div>

 {/* Sidebar Filters */}
 {showFilters && (
 <div className="w-80 border-l border-border bg-card flex flex-col z-10 shrink-0 shadow-[-10px_0_15px_-5px_rgba(0,0,0,0.05)]">
 <div className="p-5 border-b border-border flex items-center justify-between">
 <h3 className="font-bold text-foreground flex items-center gap-2">
 <Filter className="w-4 h-4 text-primary-500" /> Filtros Avançados
 </h3>
 <Button
 variant="ghost"
 size="icon"
 onClick={() => setShowFilters(false)}
 className="size-8"
 >
 <X className="w-4 h-4" />
 </Button>
 </div>

 <div className="flex-1 overflow-y-auto p-5 space-y-6">
 {/* Filter: Tipo */}
 <div>
 <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-3">Tipo de Imóvel</label>
 <div className="flex flex-wrap gap-2">
 {['Todos', 'Apartamento', 'Casa', 'Cobertura', 'Studio', 'Loft'].map(t => (
 <button
 key={t}
 onClick={() => setTypeFilter(t)}
 className={clsx(
 "px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors",
 typeFilter === t
 ? "bg-foreground border-foreground text-white"
 : "bg-card border-border text-muted-foreground hover:border-border"
 )}
 >
 {t}
 </button>
 ))}
 </div>
 </div>

 {/* Filter: Faixa de Preço */}
 <div>
 <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-3">Faixa de Preço</label>
 <div className="space-y-2">
 {['Todos', 'Ate 1M', '1M - 3M', 'Acima 3M'].map(p => (
 <label key={p} className="flex items-center gap-3 p-2 rounded-lg hover:bg-muted cursor-pointer group">
 <div className="relative flex items-center justify-center">
 <input
 type="radio"
 name="price"
 checked={priceRange === p}
 onChange={() => setPriceRange(p)}
 className="peer sr-only"
 />
 <div className="w-4 h-4 rounded-full border-2 border-border peer-checked:border-primary-600 peer-checked:bg-card transition-colors"></div>
 <div className="absolute w-2 h-2 rounded-full bg-primary-600 opacity-0 peer-checked:opacity-100 transition-opacity"></div>
 </div>
 <span className="text-sm font-medium text-foreground group-hover:text-foreground">{p}</span>
 </label>
 ))}
 </div>
 </div>

 {/* Filter: Quartos */}
 <div>
 <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-3">Quartos (Mínimo)</label>
 <div className="flex bg-muted p-1 rounded-lg">
 {['Todos', '1', '2', '3', '4'].map(b => (
 <button
 key={b}
 onClick={() => setBedsFilter(b)}
 className={clsx(
 "flex-1 py-1.5 text-sm font-bold rounded-md transition-all",
 bedsFilter === b
 ? "bg-card text-primary-700 shadow-sm"
 : "text-muted-foreground hover:text-foreground"
 )}
 >
 {b === 'Todos' ? 'Qqr' : `${b}+`}
 </button>
 ))}
 </div>
 </div>
 </div>

 <div className="p-5 border-t border-border bg-muted">
 <Button
 variant="outline"
 onClick={() => {
 setTypeFilter("Todos");
 setPriceRange("Todos");
 setBedsFilter("Todos");
 }}
 className="w-full"
 >
 Limpar Filtros
 </Button>
 </div>
 </div>
 )}
 </div>

 {/* New Property Panel */}
 <ExpandableSidePanel
 open={isModalOpen}
 onClose={() => setIsModalOpen(false)}
 defaultSize="xl"
 expandedSize="full"
 bgClass="bg-card "
 renderHeader={({ expandButton, closeButton }) => (
 <div className="flex-none px-6 py-4 border-b border-border flex items-center justify-between bg-muted/50 /50">
 <div className="flex items-center gap-3">
 <div className="w-10 h-10 bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 rounded-xl flex items-center justify-center">
 <Building2 className="w-5 h-5" />
 </div>
 <div>
 <h2 className="text-lg font-bold text-foreground ">
 Novo Imóvel
 </h2>
 <p className="text-xs text-muted-foreground font-medium">
 Adicione um novo imóvel ao portfólio
 </p>
 </div>
 </div>
 <div className="flex items-center gap-2">
 {expandButton}
 {closeButton}
 </div>
 </div>
 )}
 >
 <PropertyModal
 isOpen={isModalOpen}
 onClose={() => setIsModalOpen(false)}
 />
 </ExpandableSidePanel>
 </div>
 );
}
