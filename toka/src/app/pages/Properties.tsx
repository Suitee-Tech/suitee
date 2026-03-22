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
  X
} from "lucide-react";
import { useNavigate } from "react-router";
import { PropertyStatus, formatPropertyAddress } from "../data";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { ExpandableSidePanel } from "../components/ExpandableSidePanel";

const getStatusColor = (status: PropertyStatus) => {
  switch (status) {
    case 'Em Captação': return 'bg-purple-500 text-white';
    case 'Em Portfólio': return 'bg-indigo-500 text-white';
    case 'Anunciado': return 'bg-indigo-500 text-white';
    case 'Em Atendimento': return 'bg-cyan-500 text-white';
    case 'Em Negociação': return 'bg-amber-500 text-white';
    case 'Em Proposta': return 'bg-orange-500 text-white';
    case 'Em Análise': return 'bg-yellow-500 text-white';
    case 'Em Contrato': return 'bg-emerald-400 text-white';
    case 'Alugado': return 'bg-emerald-600 text-white';
    case 'Vendido': return 'bg-rose-500 text-white';
    case 'Em Administração': return 'bg-teal-600 text-white';
    case 'Em Rescisão': return 'bg-red-500 text-white';
    case 'Disponível': return 'bg-emerald-500 text-white';
    case 'Inativo': return 'bg-slate-500 text-white';
    default: return 'bg-slate-500 text-white';
  }
};

import { useCRM } from "../context/CRMContext";
import { PropertyModal } from "../components/PropertyModal";

export function Properties() {
  const { properties } = useCRM();
  const [activeTab, setActiveTab] = useState<string>('Todos');
  const [searchQuery, setSearchQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  
  // Advanced filters state
  const [typeFilter, setTypeFilter] = useState<string>("Todos");
  const [priceRange, setPriceRange] = useState<string>("Todos");
  const [bedsFilter, setBedsFilter] = useState<string>("Todos");

  const navigate = useNavigate();

  const tabs = ['Todos', 'Captação & Portfólio', 'Anunciado', 'Em Negociação', 'Fechados'];

  const filteredProperties = useMemo(() => {
    return properties.filter(p => {
      // 1. Tab Filter
      let matchTab = true;
      if (activeTab === 'Captação & Portfólio') matchTab = ['Em Captação', 'Em Portfólio'].includes(p.status);
      else if (activeTab === 'Anunciado') matchTab = p.status === 'Anunciado' || p.status === 'Disponível';
      else if (activeTab === 'Em Negociação') matchTab = ['Em Atendimento', 'Em Negociação', 'Em Proposta', 'Em Análise', 'Em Contrato'].includes(p.status);
      else if (activeTab === 'Fechados') matchTab = ['Vendido', 'Alugado', 'Em Administração'].includes(p.status);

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
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 overflow-hidden">
      {/* Header & Tabs */}
      <div className="flex-none px-6 py-4 lg:px-8 border-b border-slate-200 bg-white z-20">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Estoque de Imóveis</h1>
            <p className="text-sm text-slate-500 mt-1">Busque e gerencie os imóveis do portfólio.</p>
          </div>
          
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input 
                type="text" 
                placeholder="Buscar por ID, bairro ou título..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2.5 bg-slate-100 border border-transparent rounded-xl text-sm focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 outline-none transition-all placeholder:text-slate-400 font-medium"
              />
            </div>
            
            <button 
              onClick={() => setShowFilters(!showFilters)}
              className={clsx(
                "relative flex items-center justify-center p-2.5 rounded-xl border transition-colors",
                showFilters || activeFiltersCount > 0
                  ? "bg-indigo-50 border-indigo-200 text-indigo-700" 
                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
              )}
            >
              <SlidersHorizontal className="w-4 h-4" />
              {activeFiltersCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center rounded-full border-2 border-white">
                  {activeFiltersCount}
                </span>
              )}
            </button>
            <button 
              onClick={() => setIsModalOpen(true)}
              className="flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 text-white text-sm font-bold rounded-xl hover:bg-slate-800 transition-colors shadow-sm whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Novo Cadastro</span>
            </button>
          </div>
        </div>

        {/* Status Tabs */}
        <div className="flex items-center gap-2 mt-6 overflow-x-auto pb-1 scrollbar-hide">
          {tabs.map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap transition-colors border-b-2 ${
                activeTab === tab 
                  ? 'border-slate-900 text-slate-900 bg-slate-50' 
                  : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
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
            <h2 className="text-sm font-bold text-slate-500 uppercase tracking-wider">
              {filteredProperties.length} Imóveis encontrados
            </h2>
          </div>

          {properties.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center py-20 px-4">
              <div className="w-16 h-16 bg-indigo-50 dark:bg-indigo-900/20 rounded-full flex items-center justify-center mb-4">
                <Building2 className="w-8 h-8 text-indigo-400 dark:text-indigo-500" />
              </div>
              <h4 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">Seu portfólio está vazio</h4>
              <p className="text-sm text-slate-500 dark:text-slate-400 mb-6 max-w-[320px] leading-relaxed">
                Comece a construir sua carteira de imóveis adicionando seu primeiro cadastro para gerenciar e anunciar.
              </p>
              <button 
                onClick={() => setIsModalOpen(true)}
                className="text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 px-6 py-2.5 rounded-lg transition-colors shadow-sm flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Adicionar Novo Imóvel
              </button>
            </div>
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
                      className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden group hover:shadow-xl hover:-translate-y-1 transition-all flex flex-col cursor-pointer hover:border-indigo-300 duration-300"
                    >
                    <div className="relative h-56 overflow-hidden bg-slate-100">
                      <img 
                        src={property.image} 
                        alt={property.title} 
                        className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-900/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
                      
                      <div className="absolute top-3 left-3">
                        <span className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider shadow-sm backdrop-blur-md bg-opacity-95 ${getStatusColor(property.status)}`}>
                          {property.status}
                        </span>
                      </div>
                      <div className="absolute top-3 right-3">
                        <button 
                          className="p-1.5 bg-white/90 hover:bg-white text-slate-700 rounded-lg backdrop-blur-md shadow-sm transition-colors"
                          onClick={(e) => { e.stopPropagation(); }}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </div>
                      
                      <div className="absolute bottom-3 left-3 right-3 flex justify-between items-end">
                        <span className="px-2.5 py-1 rounded-md text-xs font-bold bg-white/95 text-slate-800 backdrop-blur-md shadow-sm">
                          {property.type}
                        </span>
                        <span className="text-[10px] font-bold text-white bg-slate-900/80 px-2 py-1 rounded backdrop-blur-sm">
                          REF: {property.displayId || property.id.substring(0, 8)}
                        </span>
                      </div>
                    </div>

                    <div className="p-5 flex flex-col flex-1">
                      <div className="mb-4">
                        <h3 className="text-lg font-bold text-slate-900 line-clamp-1 group-hover:text-indigo-600 transition-colors mb-1">
                          {property.title}
                        </h3>
                        <div className="flex items-start text-sm text-slate-500">
                          <MapPin className="w-4 h-4 mr-1.5 text-slate-400 shrink-0 mt-0.5" />
                          <span className="line-clamp-1 leading-snug">{formatPropertyAddress(property.address)}</span>
                        </div>
                      </div>

                      <div className="mt-auto">
                        <div className="flex items-center gap-4 text-slate-600 mb-4 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                          <div className="flex items-center gap-1.5" title="Quartos">
                            <Bed className="w-4 h-4 text-indigo-400" />
                            <span className="text-sm font-bold">{property.beds}</span>
                          </div>
                          <div className="w-px h-4 bg-slate-200"></div>
                          <div className="flex items-center gap-1.5" title="Banheiros">
                            <Bath className="w-4 h-4 text-indigo-400" />
                            <span className="text-sm font-bold">{property.baths}</span>
                          </div>
                          <div className="w-px h-4 bg-slate-200"></div>
                          <div className="flex items-center gap-1.5" title="Área">
                            <Square className="w-4 h-4 text-indigo-400" />
                            <span className="text-sm font-bold">{property.area}m²</span>
                          </div>
                        </div>
                        
                        <div className="flex items-end justify-between pt-1">
                          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Valor Venda</p>
                          <div className="text-xl font-black text-slate-900 tracking-tight">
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
            <div className="flex flex-col items-center justify-center py-20 text-center px-4">
              <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4">
                <Search className="w-8 h-8 text-slate-400 dark:text-slate-500" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-2">Nenhum imóvel encontrado</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 mb-6 max-w-[320px] leading-relaxed">
                Não encontramos nenhum imóvel com os filtros aplicados. Tente ajustar seus termos de busca.
              </p>
              <button 
                onClick={() => {
                  setSearchQuery("");
                  setTypeFilter("Todos");
                  setPriceRange("Todos");
                  setBedsFilter("Todos");
                }}
                className="text-sm font-medium text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 px-6 py-2.5 rounded-lg transition-colors"
              >
                Limpar Filtros
              </button>
            </div>
          )}
        </div>

        {/* Sidebar Filters */}
        {showFilters && (
          <div className="w-80 border-l border-slate-200 bg-white flex flex-col z-10 shrink-0 shadow-[-10px_0_15px_-5px_rgba(0,0,0,0.05)]">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <Filter className="w-4 h-4 text-indigo-500" /> Filtros Avançados
              </h3>
              <button 
                onClick={() => setShowFilters(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {/* Filter: Tipo */}
              <div>
                <label className="block text-xs font-bold text-slate-900 uppercase tracking-wider mb-3">Tipo de Imóvel</label>
                <div className="flex flex-wrap gap-2">
                  {['Todos', 'Apartamento', 'Casa', 'Cobertura', 'Studio', 'Loft'].map(t => (
                    <button
                      key={t}
                      onClick={() => setTypeFilter(t)}
                      className={clsx(
                        "px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors",
                        typeFilter === t 
                          ? "bg-slate-900 border-slate-900 text-white" 
                          : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
                      )}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* Filter: Faixa de Preço */}
              <div>
                <label className="block text-xs font-bold text-slate-900 uppercase tracking-wider mb-3">Faixa de Preço</label>
                <div className="space-y-2">
                  {['Todos', 'Ate 1M', '1M - 3M', 'Acima 3M'].map(p => (
                    <label key={p} className="flex items-center gap-3 p-2 rounded-lg hover:bg-slate-50 cursor-pointer group">
                      <div className="relative flex items-center justify-center">
                        <input 
                          type="radio" 
                          name="price" 
                          checked={priceRange === p}
                          onChange={() => setPriceRange(p)}
                          className="peer sr-only" 
                        />
                        <div className="w-4 h-4 rounded-full border-2 border-slate-300 peer-checked:border-indigo-600 peer-checked:bg-white transition-colors"></div>
                        <div className="absolute w-2 h-2 rounded-full bg-indigo-600 opacity-0 peer-checked:opacity-100 transition-opacity"></div>
                      </div>
                      <span className="text-sm font-medium text-slate-700 group-hover:text-slate-900">{p}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Filter: Quartos */}
              <div>
                <label className="block text-xs font-bold text-slate-900 uppercase tracking-wider mb-3">Quartos (Mínimo)</label>
                <div className="flex bg-slate-100 p-1 rounded-lg">
                  {['Todos', '1', '2', '3', '4'].map(b => (
                    <button
                      key={b}
                      onClick={() => setBedsFilter(b)}
                      className={clsx(
                        "flex-1 py-1.5 text-sm font-bold rounded-md transition-all",
                        bedsFilter === b 
                          ? "bg-white text-indigo-700 shadow-sm" 
                          : "text-slate-500 hover:text-slate-700"
                      )}
                    >
                      {b === 'Todos' ? 'Qqr' : `${b}+`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-5 border-t border-slate-100 bg-slate-50">
              <button 
                onClick={() => {
                  setTypeFilter("Todos");
                  setPriceRange("Todos");
                  setBedsFilter("Todos");
                }}
                className="w-full py-2.5 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-100 transition-colors shadow-sm"
              >
                Limpar Filtros
              </button>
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
        bgClass="bg-white dark:bg-slate-900"
        renderHeader={({ expandButton, closeButton }) => (
          <div className="flex-none px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/50">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 rounded-xl flex items-center justify-center">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Novo Imóvel
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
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