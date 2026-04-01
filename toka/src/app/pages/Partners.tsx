import { useState, useEffect } from "react";
import { 
  Building2, 
  MapPin, 
  Percent, 
  Share2, 
  Search, 
  Filter, 
  Plus,
  MoreVertical,
  Users
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { EmptyState } from "../components/ui/EmptyState";
import { partnershipService, Partnership } from "../services/partnership.service";
import { useFocusMode } from "../context/FocusModeContext";
import { getCompany } from "../services/auth.service";

interface PartnerUI extends Partnership {
  name: string;
  location: string;
  logo: string;
  sharedProperties: number;
  agentCount: number;
}

export function Partners() {
  const [activeTab, setActiveTab] = useState<string>('Todos');
  const [partners, setPartners] = useState<PartnerUI[]>([]);
  const [loading, setLoading] = useState(true);
  const { focusMode } = useFocusMode();

  useEffect(() => {
    loadPartners();
  }, []);

  const loadPartners = async () => {
    try {
      setLoading(true);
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
                name: "Unknown Company",
                location: "N/A",
                logo: "",
                sharedProperties: 0, 
                agentCount: 0, 
            };
        }
      }));
      
      setPartners(enriched);
    } catch (error) {
      console.error("Failed to load partnerships", error);
    } finally {
      setLoading(false);
    }
  };

  const tabs = ['Todos', 'Parcerias Ativas', 'Franquias', 'Em Análise'];

  const filteredPartners = partners.filter(p => {
    if (activeTab === 'Todos') return true;
    if (activeTab === 'Parcerias Ativas') return p.type === 'partner' && p.status === 'active';
    if (activeTab === 'Franquias') return p.type === 'franchise';
    if (activeTab === 'Em Análise') return p.status === 'pending';
    return true;
  });

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 overflow-auto">
      {/* Header */}
      <div className="flex-none px-6 py-4 lg:px-8 border-b border-slate-200 bg-white sticky top-0 z-10">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Parceiros & Franquias</h1>
            <p className="text-sm text-slate-500 mt-1">Gestão da rede de imobiliárias parceiras e franquias suitee.</p>
          </div>
          
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input 
                type="text" 
                placeholder="Buscar parceiro..." 
                className="w-full pl-9 pr-4 py-2 bg-slate-100 border-transparent rounded-lg text-sm focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-200 outline-none transition-all"
              />
            </div>
            
            <button className="flex items-center justify-center p-2 text-slate-600 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors">
              <Filter className="w-4 h-4" />
            </button>
            <button className="flex items-center justify-center gap-2 px-4 py-2 bg-primary-600 text-white text-sm font-medium rounded-lg hover:bg-primary-700 transition-colors shadow-sm whitespace-nowrap">
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Novo Parceiro</span>
            </button>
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
                  : "bg-white text-slate-600 hover:bg-slate-50 border-slate-200"
              )}
            >
              {tab}
            </button>
          ))}
        </div>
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
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="p-3 bg-primary-100 text-primary-600 rounded-xl">
                      <Building2 className="w-6 h-6" />
                    </div>
                  </div>
                  <div className="mt-4">
                    <p className="text-slate-500 text-sm font-medium">Imóveis Compartilhados</p>
                    <h3 className="text-2xl font-bold text-slate-900 mt-1">183</h3>
                  </div>
                </div>
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="p-3 bg-emerald-100 text-emerald-600 rounded-xl">
                      <Share2 className="w-6 h-6" />
                    </div>
                  </div>
                  <div className="mt-4">
                    <p className="text-slate-500 text-sm font-medium">Parcerias Ativas</p>
                    <h3 className="text-2xl font-bold text-slate-900 mt-1">{partners.filter(p => p.status === 'active').length}</h3>
                  </div>
                </div>
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="p-3 bg-amber-100 text-amber-600 rounded-xl">
                      <Users className="w-6 h-6" />
                    </div>
                  </div>
                  <div className="mt-4">
                    <p className="text-slate-500 text-sm font-medium">Corretores em Rede</p>
                    <h3 className="text-2xl font-bold text-slate-900 mt-1">59</h3>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {loading ? (
            <div className="text-center py-10 text-slate-500">Carregando parceiros...</div>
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
                <div key={partner.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden hover:shadow-md transition-shadow group flex flex-col">
                <div className="p-6">
                    <div className="flex justify-between items-start mb-4">
                    <div className="flex items-center gap-4">
                        <img 
                        src={partner.logo} 
                        alt={partner.name} 
                        className="w-14 h-14 rounded-xl object-cover border border-slate-100"
                        />
                        <div>
                        <h3 className="text-lg font-bold text-slate-900 group-hover:text-primary-600 transition-colors">
                            {partner.name}
                        </h3>
                        <div className="flex items-center text-sm text-slate-500 mt-0.5">
                            <MapPin className="w-3.5 h-3.5 mr-1" /> {partner.location}
                        </div>
                        </div>
                    </div>
                    <button className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-50 transition-colors">
                        <MoreVertical className="w-5 h-5" />
                    </button>
                    </div>

                    <div className="flex flex-wrap gap-2 mb-6">
                    <span className={clsx(
                        "px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider",
                        partner.type === 'franchise' ? "bg-purple-50 text-purple-700" : "bg-primary-50 text-primary-700"
                    )}>
                        {partner.type === 'franchise' ? 'Franquia' : 'Imobiliária Parceira'}
                    </span>
                    <span className={clsx(
                        "px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider",
                        partner.status === 'active' ? "bg-emerald-50 text-emerald-700" : 
                        partner.status === 'pending' ? "bg-amber-50 text-amber-700" : 
                        "bg-slate-100 text-slate-600"
                    )}>
                        {partner.status === 'active' ? 'Ativo' : partner.status === 'pending' ? 'Em Análise' : 'Inativo'}
                    </span>
                    </div>

                    <div className="space-y-3">
                    <div className="flex items-center justify-between text-sm">
                        <span className="text-slate-500 flex items-center gap-2"><Share2 className="w-4 h-4 text-slate-400"/> Imóveis em Rede</span>
                        <span className="font-semibold text-slate-900">{partner.sharedProperties}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                        <span className="text-slate-500 flex items-center gap-2"><Percent className="w-4 h-4 text-slate-400"/> Regra Financeira</span>
                        <span className="font-semibold text-slate-900">{partner.financial_config?.commission_split || 'N/A'}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                        <span className="text-slate-500 flex items-center gap-2"><Users className="w-4 h-4 text-slate-400"/> Corretores</span>
                        <span className="font-semibold text-slate-900">{partner.agentCount}</span>
                    </div>
                    </div>
                </div>
                
                <div className="mt-auto p-4 bg-slate-50 border-t border-slate-100 flex gap-3">
                    <button className="flex-1 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-100 transition-colors shadow-sm">
                    Ver Portfólio
                    </button>
                    <button className="flex-1 px-4 py-2 bg-primary-50 text-primary-700 text-sm font-medium rounded-lg hover:bg-primary-100 transition-colors">
                    Gerenciar Acordo
                    </button>
                </div>
                </div>
            ))}
            </div>
        )}
      </div>
    </div>
  );
}
