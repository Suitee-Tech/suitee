import { useState, useMemo, useRef, useEffect } from "react";
import { getMediaUrl } from "../components/Layout";
import { 
  FileCheck, 
  UploadCloud, 
  PenTool, 
  CheckCircle2, 
  Clock, 
  AlertCircle,
  Search,
  Plus,
  ArrowRightLeft,
  Filter,
  MoreHorizontal,
  FileText,
  MessageSquare,
  XCircle,
  CheckCircle,
  FileSignature,
  Download,
  FolderArchive,
  RefreshCw,
  Wallet,
  LayoutGrid,
  List,
  SlidersHorizontal,
  ArrowDown,
  ArrowUp,
  Calendar,
  History
} from "lucide-react";
import { clsx } from "clsx";
import { DndProvider, useDrag, useDrop } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { motion, AnimatePresence } from "motion/react";
import { EsteiraDealDetails } from "../components/EsteiraDealDetails";
import { EsteiraDealModal } from "../components/EsteiraDealModal";
import { AuditTrailPanel } from "../components/AuditTrailPanel";
import { useCRM } from "../context/CRMContext";
import { DealStage, EsteiraDeal } from "../context/CRMContext";
import { EmptyState } from "../components/ui/EmptyState";
import { Badge } from "../components/ui/badge";

const STAGES: { id: DealStage; label: string; icon: any; colorClass: string; bgClass: string }[] = [
  { id: 'Em Negociação', label: 'Em Negociação', icon: ArrowRightLeft, colorClass: 'text-slate-500', bgClass: 'bg-slate-100' },
  { id: 'Proposta', label: 'Proposta', icon: FileCheck, colorClass: 'text-primary-500', bgClass: 'bg-primary-50' },
  { id: 'Análise', label: 'Análise (Doc)', icon: UploadCloud, colorClass: 'text-amber-500', bgClass: 'bg-amber-50' },
  { id: 'Contrato', label: 'Contrato', icon: PenTool, colorClass: 'text-purple-500', bgClass: 'bg-purple-50' },
  { id: 'Concluído', label: 'Concluído', icon: CheckCircle2, colorClass: 'text-emerald-500', bgClass: 'bg-emerald-50' }
];

const ALL_STAGES = [...STAGES, { id: 'Perdido', label: 'Perdido', icon: XCircle, colorClass: 'text-rose-500', bgClass: 'bg-rose-50' }] as { id: DealStage; label: string; icon: any; colorClass: string; bgClass: string }[];

const ITEM_TYPE = 'CONTRACT_CARD';

function EsteiraBoard() {
  const { deals, moveDeal, deleteDeal } = useCRM();
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'Todos' | 'Venda' | 'Locação'>('Todos');
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const [selectedDeal, setSelectedDeal] = useState<EsteiraDeal | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDeal, setEditingDeal] = useState<EsteiraDeal | null>(null);
  
  const [activeTab, setActiveTab] = useState<'Consolidada' | DealStage>('Consolidada');
  const [showFilters, setShowFilters] = useState(false);
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week'>('all');
  const [sortBy, setSortBy] = useState<'recent' | 'value-desc' | 'value-asc'>('recent');
  const [auditDealId, setAuditDealId] = useState<string | null>(null);

  const filteredDeals = useMemo(() => {
    let result = deals.filter(c => {
      const matchSearch = c.client.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          c.property.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          c.id.toLowerCase().includes(searchQuery.toLowerCase());
      const matchType = filterType === 'Todos' || c.type === filterType;
      
      let matchDate = true;
      if (dateFilter === 'today') {
        matchDate = c.date === 'Hoje';
      } else if (dateFilter === 'week') {
        matchDate = c.date === 'Hoje' || c.date === 'Ontem' || c.date.includes('dias');
      }

      return matchSearch && matchType && matchDate;
    });

    if (sortBy === 'value-desc') {
      result.sort((a, b) => b.value - a.value);
    } else if (sortBy === 'value-asc') {
      result.sort((a, b) => a.value - b.value);
    }

    return result;
  }, [deals, searchQuery, filterType, dateFilter, sortBy]);

  const formatCurrency = (val: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(val);

  const handleOpenEdit = (deal: EsteiraDeal) => {
    setEditingDeal(deal);
    setIsModalOpen(true);
  };

  const handleCreateNew = () => {
    setEditingDeal(null);
    setIsModalOpen(true);
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 overflow-hidden relative">
      {/* Header */}
      <div className="flex-none px-6 py-4 lg:px-8 border-b border-slate-200 bg-white z-10">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight font-sans">Esteira Digital</h1>
            <p className="text-sm text-slate-500 mt-1">Gestão de propostas, due diligence e assinaturas.</p>
          </div>
          <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
            <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-sm">
              <button 
                onClick={() => setViewMode('kanban')}
                className={clsx("p-1.5 rounded-md transition-colors", viewMode === 'kanban' ? "bg-slate-100 text-primary-600" : "text-slate-400 hover:text-slate-600")}
                title="Visualização em Kanban"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button 
                onClick={() => setViewMode('list')}
                className={clsx("p-1.5 rounded-md transition-colors", viewMode === 'list' ? "bg-slate-100 text-primary-600" : "text-slate-400 hover:text-slate-600")}
                title="Visualização em Lista"
              >
                <List className="w-4 h-4" />
              </button>
            </div>
            
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input 
                type="text" 
                placeholder="Buscar negócio..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-100 border-transparent rounded-lg text-sm focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-200 outline-none transition-all"
              />
            </div>
            
            <div className="flex bg-slate-100 p-1 rounded-lg w-full sm:w-auto">
              {(['Todos', 'Venda', 'Locação'] as const).map(type => (
                <button
                  key={type}
                  onClick={() => setFilterType(type)}
                  className={clsx(
                    "px-3 py-1.5 text-xs font-medium rounded-md flex-1 sm:flex-none transition-colors",
                    filterType === type ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  )}
                >
                  {type}
                </button>
              ))}
            </div>

            <button 
              onClick={() => setShowFilters(!showFilters)}
              className={clsx(
                "flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium rounded-lg border transition-colors shadow-sm whitespace-nowrap w-full sm:w-auto relative",
                showFilters || dateFilter !== 'all' || sortBy !== 'recent'
                  ? "bg-primary-50 text-primary-700 border-primary-200" 
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              )}
            >
              <Filter className="w-4 h-4" />
              <span className="hidden sm:inline">Filtros</span>
              {(dateFilter !== 'all' || sortBy !== 'recent') && (
                <span className="absolute -top-1 -right-1 w-3 h-3 bg-primary-600 rounded-full border-2 border-white"></span>
              )}
            </button>

            <button 
              onClick={handleCreateNew}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-primary-600 text-white text-sm font-medium rounded-lg hover:bg-primary-700 transition-colors shadow-sm whitespace-nowrap w-full sm:w-auto"
            >
              <Plus className="w-4 h-4" /> 
              <span className="hidden sm:inline">Nova Proposta</span>
            </button>
          </div>
        </div>

        {/* Advanced Filters */}
        <AnimatePresence>
          {showFilters && (
            <motion.div 
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="flex flex-col sm:flex-row gap-8 mt-4 pt-4 border-t border-slate-100">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> Data de Atualização
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: 'all', label: 'Qualquer data' },
                      { id: 'today', label: 'Hoje' },
                      { id: 'week', label: 'Últimos 7 dias' }
                    ].map(opt => (
                      <button
                        key={opt.id}
                        onClick={() => setDateFilter(opt.id as any)}
                        className={clsx(
                          "px-3 py-1.5 text-xs font-medium rounded-lg border transition-all",
                          dateFilter === opt.id 
                            ? "bg-primary-50 border-primary-200 text-primary-700 shadow-sm" 
                            : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5" /> Ordenar por
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: 'recent', label: 'Mais recentes', icon: Clock },
                      { id: 'value-desc', label: 'Maior valor', icon: ArrowDown },
                      { id: 'value-asc', label: 'Menor valor', icon: ArrowUp }
                    ].map(opt => (
                      <button
                        key={opt.id}
                        onClick={() => setSortBy(opt.id as any)}
                        className={clsx(
                          "flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-all",
                          sortBy === opt.id 
                            ? "bg-primary-50 border-primary-200 text-primary-700 shadow-sm" 
                            : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                        )}
                      >
                        <opt.icon className="w-3.5 h-3.5" />
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Sub Header Tabs */}
      <div className="flex-none px-6 lg:px-8 bg-white border-b border-slate-200 overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        <div className="flex gap-6 min-w-max">
          <button
            onClick={() => setActiveTab('Consolidada')}
            className={clsx(
              "py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap",
              activeTab === 'Consolidada' ? "border-primary-600 text-primary-600" : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
            )}
          >
            Visão Consolidada
          </button>
          {ALL_STAGES.map(stage => (
            <button
              key={stage.id}
              onClick={() => setActiveTab(stage.id)}
              className={clsx(
                "py-3 text-sm font-medium flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap",
                activeTab === stage.id ? "border-primary-600 text-primary-600" : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
              )}
            >
              {stage.icon && <stage.icon className="w-4 h-4" />}
              {stage.label}
              <span className={clsx(
                "px-2 py-0.5 rounded-full text-[10px]",
                activeTab === stage.id ? "bg-primary-100 text-primary-700" : "bg-slate-100 text-slate-600"
              )}>
                {filteredDeals.filter(c => c.stage === stage.id).length}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Board / List */}
      {activeTab === 'Consolidada' ? (
        viewMode === 'kanban' ? (
          <div className="flex-1 overflow-x-auto p-6 lg:p-8">
            <div className="flex gap-6 h-full min-w-max pb-4">
              {ALL_STAGES.map((stage) => {
                const stageDeals = filteredDeals.filter(c => c.stage === stage.id);
                const totalValue = stageDeals.reduce((acc, curr) => acc + curr.value, 0);

                // Ocultar coluna "Perdido" se estiver vazia no modo Kanban para não poluir
                if (stage.id === 'Perdido' && stageDeals.length === 0) return null;

                return (
                  <KanbanColumn 
                    key={stage.id} 
                    stage={stage} 
                    deals={stageDeals} 
                    totalValue={totalValue}
                    formatCurrency={formatCurrency}
                    moveDeal={moveDeal}
                    onOpenDetails={(deal) => setSelectedDeal(deal)}
                    onEdit={handleOpenEdit}
                    onDelete={deleteDeal}
                    onAuditTrail={(id) => setAuditDealId(id)}
                  />
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 lg:p-8">
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
              <table className="w-full text-left border-collapse min-w-[800px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-500 uppercase tracking-wider">
                    <th className="px-6 py-4">Negócio</th>
                    <th className="px-6 py-4">Cliente</th>
                    <th className="px-6 py-4">Estágio</th>
                    <th className="px-6 py-4">Valor</th>
                    <th className="px-6 py-4 text-right">Ações</th>
                  </tr>
                </thead>
              </table>
              {filteredDeals.length === 0 ? (
                <EmptyState
                  icon={Search}
                  title="Nenhum negócio encontrado"
                  message="Tente ajustar os filtros ou os termos de busca."
                  className="border-none bg-transparent my-12"
                />
              ) : (
                <table className="w-full text-left text-sm whitespace-nowrap">
                  <tbody className="divide-y divide-slate-100">
                    {filteredDeals.map((deal) => {
                      const stageInfo = ALL_STAGES.find(s => s.id === deal.stage);
                      const StageIcon = stageInfo?.icon || ArrowRightLeft;

                      return (
                        <tr 
                          key={deal.id} 
                          className="hover:bg-slate-50/50 transition-colors cursor-pointer"
                          onClick={() => setSelectedDeal(deal)}
                        >
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center flex-shrink-0">
                                <FileText className="w-4 h-4 text-slate-500" />
                              </div>
                              <div>
                                <div className="font-bold text-slate-900">{deal.property}</div>
                                <div className="flex items-center gap-2 mt-0.5">
                                  <span className="text-[10px] font-mono font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                                    {deal.displayId || deal.id.substring(0, 8)}
                                  </span>
                                  <span className={clsx(
                                    "text-[10px] font-bold px-1.5 py-0.5 rounded",
                                    deal.type === 'Venda' ? "bg-emerald-100 text-emerald-700" : "bg-primary-100 text-primary-700"
                                  )}>
                                    {deal.type}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              {deal.avatarUrl ? (
                                <img src={getMediaUrl(deal.avatarUrl)} alt={deal.client} className="w-8 h-8 rounded-full object-cover" />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center font-bold text-xs">
                                  {deal.client?.charAt(0).toUpperCase() || 'C'}
                                </div>
                              )}
                              <div className="font-medium text-sm text-slate-700">{deal.client}</div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex flex-col gap-1.5 items-start">
                              <div className={clsx("flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold w-fit", stageInfo?.bgClass, stageInfo?.colorClass)}>
                                <StageIcon className="w-3.5 h-3.5" />
                                {deal.stage}
                              </div>
                              <div className="flex items-center gap-1 text-[10px] text-slate-400 font-medium">
                                <Clock className="w-3 h-3" /> Atualizado {deal.date.toLowerCase()}
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="font-bold text-slate-900">{formatCurrency(deal.value)}</div>
                          </td>
                          <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                              <button 
                                onClick={() => handleOpenEdit(deal)}
                                className="p-2 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors" 
                                title="Editar Negócio"
                              >
                                <PenTool className="w-4 h-4" />
                              </button>
                              <button 
                                onClick={() => setAuditDealId(deal.id)}
                                className="p-2 text-slate-400 hover:text-violet-600 hover:bg-violet-50 rounded-lg transition-colors" 
                                title="Histórico de Alterações"
                              >
                                <History className="w-4 h-4" />
                              </button>
                              {deal.stage !== 'Perdido' ? (
                                <button 
                                  onClick={() => moveDeal(deal.id, 'Perdido')}
                                  className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors" 
                                  title="Marcar como Perdido"
                                >
                                  <XCircle className="w-4 h-4" />
                                </button>
                              ) : (
                                <button 
                                  onClick={() => deleteDeal(deal.id)}
                                  className="p-2 text-rose-400 hover:text-white hover:bg-rose-500 rounded-lg transition-colors" 
                                  title="Excluir Definitivamente"
                                >
                                  <XCircle className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )
      ) : (
        <StageDashboard 
          stage={ALL_STAGES.find(s => s.id === activeTab)!}
          deals={filteredDeals.filter(c => c.stage === activeTab)}
          formatCurrency={formatCurrency}
          onOpenDetails={(c) => setSelectedDeal(c)}
          onEdit={handleOpenEdit}
          onDelete={deleteDeal}
          onAuditTrail={(id) => setAuditDealId(id)}
          moveDeal={moveDeal}
        />
      )}

      {selectedDeal && (
        <EsteiraDealDetails 
          contract={selectedDeal} 
          onClose={() => setSelectedDeal(null)} 
        />
      )}

      {isModalOpen && (
        <EsteiraDealModal
          onClose={() => setIsModalOpen(false)}
          dealToEdit={editingDeal}
        />
      )}

      {auditDealId && (
        <AuditTrailPanel
          entityId={auditDealId}
          entityLabel={`Negociacao ${auditDealId}`}
          entityType="deal"
          onClose={() => setAuditDealId(null)}
        />
      )}
    </div>
  );
}

function KanbanColumn({ 
  stage, 
  deals, 
  totalValue,
  formatCurrency,
  moveDeal,
  onOpenDetails,
  onEdit,
  onDelete,
  onAuditTrail
}: { 
  stage: typeof ALL_STAGES[0]; 
  deals: EsteiraDeal[]; 
  totalValue: number;
  formatCurrency: (val: number) => string;
  moveDeal: (id: string, stage: DealStage) => void;
  onOpenDetails: (deal: EsteiraDeal) => void;
  onEdit: (deal: EsteiraDeal) => void;
  onDelete: (id: string) => void;
  onAuditTrail: (id: string) => void;
}) {
  const [{ isOver }, dropRef] = useDrop({
    accept: ITEM_TYPE,
    drop: (item: { id: string }) => moveDeal(item.id, stage?.id),
    collect: (monitor) => ({
      isOver: monitor.isOver(),
    }),
  });

  return (
    <div 
      ref={dropRef as any}
      className={clsx(
        "flex flex-col bg-slate-100/50 rounded-2xl border w-80 flex-shrink-0 h-full max-h-full transition-colors",
        isOver ? "border-primary-400 bg-primary-50/30" : "border-slate-200",
        stage?.id === 'Perdido' ? "opacity-70" : ""
      )}
    >
      <div className="p-4 border-b border-slate-200/60">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-bold text-slate-800 flex items-center gap-2 text-sm">
            <span className={clsx("p-1.5 rounded-lg", stage?.bgClass)}>
              {stage?.icon && <stage.icon className={clsx("w-4 h-4", stage?.colorClass)} />}
            </span>
            {stage?.label}
          </h3>
          <span className="bg-slate-200 text-slate-600 text-xs font-bold px-2 py-1 rounded-full">
            {deals.length}
          </span>
        </div>
        <div className="text-xs font-mono text-slate-500 flex justify-between">
          <span>Vol. Negociado:</span>
          <span className="font-medium text-slate-700">{formatCurrency(totalValue)}</span>
        </div>
      </div>
      
      <div className="flex-1 p-3 overflow-y-auto space-y-3 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        <AnimatePresence>
          {deals.map(deal => (
            <DraggableCard 
              key={deal.id} 
              deal={deal} 
              formatCurrency={formatCurrency} 
              onClick={() => onOpenDetails(deal)}
              onEdit={() => onEdit(deal)}
              onDelete={() => onDelete(deal.id)}
              onAuditTrail={() => onAuditTrail(deal.id)}
              moveDeal={moveDeal}
            />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function DraggableCard({ deal, formatCurrency, onClick, onEdit, onDelete, onAuditTrail, moveDeal }: { deal: EsteiraDeal; formatCurrency: (val: number) => string; onClick?: () => void, onEdit: () => void, onDelete: () => void, onAuditTrail?: () => void, moveDeal: (id: string, toStage: DealStage) => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const [{ isDragging }, dragRef] = useDrag({
    type: ITEM_TYPE,
    item: { id: deal.id },
    collect: (monitor) => ({
      isDragging: monitor.isDragging(),
    }),
  });

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const getStageActions = (stage: DealStage) => {
    switch(stage) {
      case 'Em Negociação':
        return [
          { label: 'Editar Negócio', icon: PenTool, color: 'text-primary-600', action: onEdit },
          { label: 'Avançar para Proposta', icon: FileCheck, color: 'text-emerald-600', action: () => moveDeal(deal.id, 'Proposta') },
          { label: 'Marcar como Perdido', icon: XCircle, color: 'text-rose-600', action: () => moveDeal(deal.id, 'Perdido') },
        ];
      case 'Proposta':
        return [
          { label: 'Editar Proposta', icon: PenTool, color: 'text-primary-600', action: onEdit },
          { label: 'Avançar para Análise', icon: UploadCloud, color: 'text-amber-600', action: () => moveDeal(deal.id, 'Análise') },
          { label: 'Voltar para Negociação', icon: ArrowRightLeft, color: 'text-slate-600', action: () => moveDeal(deal.id, 'Em Negociação') },
          { label: 'Marcar como Perdido', icon: XCircle, color: 'text-rose-600', action: () => moveDeal(deal.id, 'Perdido') },
        ];
      case 'Análise':
        return [
          { label: 'Editar Análise', icon: PenTool, color: 'text-primary-600', action: onEdit },
          { label: 'Avançar para Contrato', icon: PenTool, color: 'text-purple-600', action: () => moveDeal(deal.id, 'Contrato') },
          { label: 'Reprovar Análise (Perdido)', icon: XCircle, color: 'text-rose-600', action: () => moveDeal(deal.id, 'Perdido') },
        ];
      case 'Contrato':
        return [
          { label: 'Editar Contrato', icon: PenTool, color: 'text-primary-600', action: onEdit },
          { label: 'Concluir Negócio', icon: CheckCircle2, color: 'text-emerald-600', action: () => moveDeal(deal.id, 'Concluído') },
          { label: 'Cancelar (Perdido)', icon: XCircle, color: 'text-rose-600', action: () => moveDeal(deal.id, 'Perdido') },
        ];
      case 'Concluído':
        return [
          { label: 'Editar Registro', icon: PenTool, color: 'text-primary-600', action: onEdit },
          { label: 'Arquivar Negócio', icon: FolderArchive, color: 'text-slate-600', action: onDelete },
        ];
      case 'Perdido':
        return [
          { label: 'Reativar Negócio', icon: ArrowRightLeft, color: 'text-primary-600', action: () => moveDeal(deal.id, 'Em Negociação') },
          { label: 'Excluir Definitivamente', icon: XCircle, color: 'text-rose-600', action: onDelete },
        ];
      default:
        return [
          { label: 'Editar', icon: PenTool, color: 'text-primary-600', action: onEdit },
          { label: 'Excluir', icon: XCircle, color: 'text-rose-600', action: onDelete },
        ];
    }
  };

  const actions = getStageActions(deal.stage);

  return (
    <motion.div
      ref={dragRef as any}
      layout
      onClick={onClick}
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      whileHover={{ y: -2 }}
      className={clsx(
        "bg-white p-4 rounded-xl shadow-sm border border-slate-200 cursor-grab active:cursor-grabbing group transition-all relative",
        isDragging ? "opacity-50 shadow-lg scale-105 rotate-2 z-50" : "opacity-100 hover:shadow-md hover:border-slate-300"
      )}
    >
      <div className="flex justify-between items-start mb-3">
        <span className="text-[10px] font-mono font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
            {deal.displayId || deal.id.substring(0, 8)}
          </span>
        <div className="relative" ref={menuRef}>
          <button 
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(!menuOpen);
            }}
            className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded transition-colors cursor-pointer"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
          
          {menuOpen && (
            <div className="absolute right-0 top-full mt-1 w-48 bg-white rounded-xl shadow-lg border border-slate-200 py-1.5 z-[100] overflow-hidden">
              <div className="px-3 py-1.5 border-b border-slate-100 mb-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Ações do Estágio</span>
              </div>
              {actions.map((action, idx) => (
                <button 
                  key={idx}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    action.action();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors text-left"
                >
                  <action.icon className={clsx("w-3.5 h-3.5", action.color)} />
                  {action.label}
                </button>
              ))}
              <div className="border-t border-slate-100 mt-1 pt-1">
                <button 
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onAuditTrail && onAuditTrail();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors text-left"
                >
                  <History className="w-3.5 h-3.5 text-violet-600" />
                  Historico de Alteracoes
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3 mb-3">
        {deal.avatarUrl ? (
          <img
            src={getMediaUrl(deal.avatarUrl)}
            alt={deal.client}
            className="w-8 h-8 rounded-full border border-slate-200 object-cover"
          />
        ) : (
          <div className="w-8 h-8 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center font-bold text-xs border border-slate-200">
            {deal.client?.charAt(0).toUpperCase() || 'C'}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <h4 className="font-bold text-slate-900 text-sm truncate">{deal.client}</h4>
          <p className="text-xs text-slate-500 truncate">{deal.property}</p>
        </div>
      </div>
      
      {deal.alerts && deal.alerts.length > 0 && (
        <div className="mb-3 space-y-1.5">
          {deal.alerts.map(alert => (
            <div key={alert} className="flex items-start gap-1.5 text-amber-700 bg-amber-50 p-2 rounded-lg text-[11px] font-medium leading-tight">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" /> 
              <span>{alert}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-100">
        <div>
          <span className={clsx(
            "text-[10px] font-bold px-2 py-0.5 rounded-full",
            deal.type === 'Venda' ? "bg-primary-50 text-primary-700" : "bg-emerald-50 text-emerald-700"
          )}>
            {deal.type}
          </span>
          <div className="font-bold text-slate-900 text-sm mt-1">{formatCurrency(deal.value)}</div>
        </div>
        <div className="flex items-center text-slate-400 text-xs font-medium bg-slate-50 px-2 py-1 rounded-md">
          <Clock className="w-3 h-3 mr-1" /> {deal.date}
        </div>
      </div>
    </motion.div>
  );
}

function StageDashboard({ 
  stage, 
  deals, 
  formatCurrency, 
  onOpenDetails,
  onEdit,
  onDelete,
  onAuditTrail,
  moveDeal
}: { 
  stage: typeof ALL_STAGES[0]; 
  deals: EsteiraDeal[]; 
  formatCurrency: (val: number) => string; 
  onOpenDetails: (c: EsteiraDeal) => void;
  onEdit: (c: EsteiraDeal) => void;
  onDelete: (id: string) => void;
  onAuditTrail?: (id: string) => void;
  moveDeal: (id: string, stage: DealStage) => void;
}) {
  const totalValue = deals.reduce((acc, c) => acc + c.value, 0);

  return (
    <div className="flex-1 overflow-y-auto p-6 lg:p-8 bg-slate-50">
      <div className="max-w-7xl mx-auto">
        <div className="mb-8 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row items-start sm:items-center gap-6">
          <div className={clsx("w-16 h-16 rounded-2xl flex items-center justify-center flex-shrink-0", stage?.bgClass, stage?.colorClass)}>
            {stage?.icon && <stage.icon className="w-8 h-8" />}
          </div>
          <div>
            <h2 className="text-2xl font-bold text-slate-900">{stage?.label}</h2>
            <p className="text-slate-500 mt-1">
              <span className="font-medium text-slate-700">{deals.length}</span> negócios nesta etapa, 
              totalizando <span className="font-medium text-slate-700">{formatCurrency(totalValue)}</span>
            </p>
          </div>
        </div>
        
        {deals.length === 0 ? (
          <EmptyState
            icon={stage?.icon || FileText}
            title="Nenhum negócio"
            message={`Não há negócios na etapa ${stage?.label} no momento.`}
            className="border-2 border-dashed border-slate-200 bg-white/50 mt-8"
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {deals.map(deal => (
              <DraggableCard 
                key={deal.id} 
                deal={deal} 
                formatCurrency={formatCurrency}
                onClick={() => onOpenDetails(deal)}
                onEdit={() => onEdit(deal)}
                onDelete={() => onDelete(deal.id)}
                onAuditTrail={onAuditTrail ? () => onAuditTrail(deal.id) : undefined}
                moveDeal={moveDeal}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function Esteira() {
  return (
    <DndProvider backend={HTML5Backend}>
      <EsteiraBoard />
    </DndProvider>
  );
}