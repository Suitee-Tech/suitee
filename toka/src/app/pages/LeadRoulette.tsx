import React, { useState, useRef } from "react";
import { 
  Users, 
  Clock, 
  RefreshCw, 
  Settings, 
  History, 
  Play, 
  Pause, 
  AlertCircle, 
  CheckCircle2, 
  Sliders, 
  Zap, 
  MessageSquare,
  Smartphone,
  Mail,
  Filter,
  ArrowRight,
  UserCheck,
  Building2,
  ListPlus,
  Activity,
  ArrowDown,
  LayoutGrid,
  List
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { QualificationFormBuilder } from "../components/QualificationFormBuilder";
import { SLARulesConfig } from "../components/SLARulesConfig";
import { useCRM } from "../context/CRMContext";

const initialBrokersData = [
  { id: 'A-1', name: 'João Corretor', status: 'online', load: 12, maxLoad: 20, specialty: ['Alto Padrão', 'Venda'], region: 'Zona Sul', lastAssigned: '2 min atrás' },
  { id: 'A-2', name: 'Maria Silva', status: 'online', load: 18, maxLoad: 20, specialty: ['Locação', 'Comercial'], region: 'Centro', lastAssigned: '15 min atrás' },
  { id: 'A-3', name: 'Ana Souza', status: 'paused', load: 5, maxLoad: 15, specialty: ['Lançamentos'], region: 'Zona Oeste', lastAssigned: '2 horas atrás' },
];

const historyData = [
  { id: 'LD-2026-892', lead: 'Ricardo Mendes', intent: 'Compra - Alto Padrão', broker: 'Carlos Silva', status: 'aceito', time: '10:32', sla: '1m 45s' },
  { id: 'LD-2026-891', lead: 'Juliana Castro', intent: 'Locação - Comercial', broker: 'Marina Costa', status: 'aguardando', time: '10:45', sla: 'Correndo (3m)' },
  { id: 'LD-2026-890', lead: 'Empresa XYZ', intent: 'Compra - Galpão', broker: 'Fernando Souza', status: 'redirecionado', time: '09:15', sla: 'Expirado (5m)' },
  { id: 'LD-2026-889', lead: 'Empresa XYZ', intent: 'Compra - Galpão', broker: 'Marina Costa', status: 'aceito', time: '09:21', sla: '0m 30s' },
  { id: 'LD-2026-888', lead: 'Lucas Santos', intent: 'Venda - Médio Padrão', broker: 'Ana Oliveira', status: 'aceito', time: '08:50', sla: '2m 10s' },
];

type TabState = 'geral' | 'regras' | 'historico' | 'qualificacao' | 'aovivo';

export function LeadRoulette() {
  const { isRouletteEnabled, setIsRouletteEnabled, activeRouletteAgents, setActiveRouletteAgents, agents } = useCRM();
  const [activeTab, setActiveTab] = useState<TabState>('aovivo');
  // const [rouletteActive, setRouletteActive] = useState(true); // Replaced by context
  const [liveViewMode, setLiveViewMode] = useState<'cards' | 'list'>('cards');
  
  // Merge context agents with mock data for display
  const [brokers, setBrokers] = useState(initialBrokersData); 
  
  // Sync context agents state with local display
  React.useEffect(() => {
    // This is a simplification. In a real app, we would fetch broker stats from backend.
    // Here we map the "active" state from context to the "status" field in UI
    setBrokers(prev => {
       // Map existing mock data or create new entries based on real agents
       return agents.map(agent => {
         const existing = prev.find(b => b.id === agent.id);
         const isActive = activeRouletteAgents.includes(agent.id);
         if (existing) {
           return { ...existing, status: isActive ? 'online' : 'paused' };
         }
         return {
           id: agent.id,
           name: agent.name,
           status: isActive ? 'online' : 'paused',
           load: 0,
           maxLoad: 10,
           specialty: ['Geral'],
           region: 'Todas',
           lastAssigned: 'Nunca'
         };
       });
    });
  }, [agents, activeRouletteAgents]);

  const [liveFeed, setLiveFeed] = useState<any[]>([]);
  const leadCounterRef = useRef(0);

  // Simulation Effect
  React.useEffect(() => {
    if (!isRouletteEnabled) return;
    
    const names = ['Mariana Silva', 'João Pedro', 'Fernanda Lima', 'Lucas Alves', 'Amanda Costa', 'Rafael Souza', 'Empresa Tech', 'Construtora Beta'];
    const intents = ['Compra - Alto Padrão', 'Locação - Comercial', 'Venda - Médio Padrão', 'Compra - Galpão', 'Investimento'];

    const interval = setInterval(() => {
      // Simulate random lead arrival (roughly 60% chance every 3.5s)
      if (Math.random() > 0.4) {
        setBrokers(prev => {
          const onlineBrokers = prev.filter(b => b.status === 'online');
          const otherBrokers = prev.filter(b => b.status !== 'online');
          
          if (onlineBrokers.length === 0) return prev; // No active brokers

          const nextBroker = onlineBrokers[0];
          
          // Generate new lead with unique key
          leadCounterRef.current += 1;
          const uniqueKey = `lead-${Date.now()}-${leadCounterRef.current}`;
          const newLead = {
            id: `LD-${Math.floor(1000 + Math.random() * 9000)}`,
            uniqueKey,
            name: names[Math.floor(Math.random() * names.length)],
            intent: intents[Math.floor(Math.random() * intents.length)],
            broker: nextBroker.name,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
          };

          // Update Feed (mantém um histórico maior para permitir o scroll)
          setLiveFeed(curr => [newLead, ...curr].slice(0, 100));

          // Rotate broker to bottom and increase load
          const updatedBroker = { ...nextBroker, load: nextBroker.load + 1, lastAssigned: 'Agora' };
          const rotatedOnline = [...onlineBrokers.slice(1), updatedBroker];

          // Return combined list, keeping their original relative orders (online first, then paused/offline)
          return [...rotatedOnline, ...otherBrokers];
        });
      }
    }, 3500);

    return () => clearInterval(interval);
  }, [isRouletteEnabled]);

  const toggleBrokerStatus = (brokerId: string, currentStatus: string) => {
    if (currentStatus === 'paused') {
      // Activate
      setActiveRouletteAgents(prev => [...prev, brokerId]);
    } else {
      // Pause
      setActiveRouletteAgents(prev => prev.filter(id => id !== brokerId));
    }
  };

  const getStatusColor = (status: string) => {
    switch(status) {
      case 'online': return 'bg-emerald-500';
      case 'paused': return 'bg-amber-500';
      case 'offline': return 'bg-slate-300';
      default: return 'bg-slate-300';
    }
  };

  const getHistoryStatusStyle = (status: string) => {
    switch(status) {
      case 'aceito': return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'aguardando': return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'redirecionado': return 'bg-rose-50 text-rose-700 border-rose-200';
      default: return 'bg-slate-50 text-slate-700 border-slate-200';
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50/50 dark:bg-slate-900 font-sans relative overflow-hidden">
      {/* Header */}
      <div className="flex-none px-6 lg:px-8 py-6 border-b border-slate-200 bg-white sticky top-0 z-10">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Roleta de Leads</h1>
              <span className={clsx(
                "px-2.5 py-1 text-xs font-bold rounded-full border flex items-center gap-1.5",
                isRouletteEnabled ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-600 border-slate-200"
              )}>
                <span className={clsx("w-2 h-2 rounded-full", isRouletteEnabled ? "bg-emerald-500" : "bg-slate-400")}></span>
                {isRouletteEnabled ? "Roleta Ativa" : "Roleta Pausada"}
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-1">
              Distribuição automática, qualificação inteligente e balanceamento de carga entre corretores
            </p>
          </div>
          <button 
            onClick={() => setIsRouletteEnabled(!isRouletteEnabled)}
            className={clsx(
              "flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-xl transition-colors shadow-sm",
              isRouletteEnabled ? "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50" : "bg-indigo-600 text-white hover:bg-indigo-700"
            )}
          >
            {isRouletteEnabled ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {isRouletteEnabled ? "Pausar Distribuição" : "Ativar Distribuição"}
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-6 mt-8 border-b border-slate-200 overflow-x-auto no-scrollbar">
          <button 
            onClick={() => setActiveTab('aovivo')}
            className={clsx(
              "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap",
              activeTab === 'aovivo' ? "border-rose-500 text-rose-600" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            <Activity className={clsx("w-4 h-4", isRouletteEnabled && "animate-pulse")} /> Monitor Ao Vivo
          </button>
          <button 
            onClick={() => setActiveTab('geral')}
            className={clsx(
              "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2",
              activeTab === 'geral' ? "border-indigo-600 text-indigo-600" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            <Users className="w-4 h-4" /> Corretores & Fila
          </button>
          <button 
            onClick={() => setActiveTab('regras')}
            className={clsx(
              "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2",
              activeTab === 'regras' ? "border-indigo-600 text-indigo-600" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            <Sliders className="w-4 h-4" /> Regras e SLA
          </button>
          <button 
            onClick={() => setActiveTab('qualificacao')}
            className={clsx(
              "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2",
              activeTab === 'qualificacao' ? "border-indigo-600 text-indigo-600" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            <ListPlus className="w-4 h-4" /> Qualificação (Forms)
          </button>
          <button 
            onClick={() => setActiveTab('historico')}
            className={clsx(
              "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2",
              activeTab === 'historico' ? "border-indigo-600 text-indigo-600" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            <History className="w-4 h-4" /> Histórico de Envios
          </button>
        </div>
      </div>

      <div className={clsx("flex-1 p-6 lg:p-8", activeTab === 'aovivo' ? "flex flex-col overflow-hidden" : "overflow-y-auto")}>
        
        <AnimatePresence mode="wait">
          {/* TAB: MONITOR AO VIVO */}
          {activeTab === 'aovivo' && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="h-full flex flex-col flex-1 min-h-0">
              
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 h-full min-h-0">
                {/* Coluna 1: Fila da Roleta */}
                <div className="lg:col-span-2 flex flex-col h-full bg-slate-50/50 overflow-hidden">
                  <div className="flex items-center justify-between mb-4 flex-none">
                    <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                      <RefreshCw className={clsx("w-5 h-5 text-indigo-600", isRouletteEnabled && "animate-spin")} /> 
                      Roleta de Distribuição
                    </h3>
                    <div className="flex items-center gap-3">
                      <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-sm">
                        <button 
                          onClick={() => setLiveViewMode('cards')}
                          className={clsx("p-1.5 rounded-md transition-colors", liveViewMode === 'cards' ? "bg-slate-100 text-indigo-600" : "text-slate-400 hover:text-slate-600")}
                          title="Visualização em Cards"
                        >
                          <LayoutGrid className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={() => setLiveViewMode('list')}
                          className={clsx("p-1.5 rounded-md transition-colors", liveViewMode === 'list' ? "bg-slate-100 text-indigo-600" : "text-slate-400 hover:text-slate-600")}
                          title="Visualização em Lista"
                        >
                          <List className="w-4 h-4" />
                        </button>
                      </div>
                      <span className="hidden sm:inline-block text-xs font-medium text-slate-500 bg-white px-3 py-1.5 border border-slate-200 rounded-lg shadow-sm">
                        Apenas corretores online
                      </span>
                    </div>
                  </div>

                  <div className={clsx("flex flex-col relative w-full overflow-y-auto pr-2 flex-1 pb-4", liveViewMode === 'cards' ? "gap-4" : "gap-2")}>
                    {brokers.filter(b => b.status === 'online').map((broker, index) => (
                      <motion.div
                        key={broker.id}
                        layout
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ type: "spring", stiffness: 300, damping: 25, mass: 1 }}
                        className={clsx(
                          "bg-white flex z-10",
                          liveViewMode === 'cards' 
                            ? "p-4 rounded-2xl flex-col sm:flex-row items-start sm:items-center justify-between gap-4" 
                            : "p-3 rounded-xl items-center justify-between gap-3",
                          index === 0 
                            ? (liveViewMode === 'cards' ? "border-2 border-indigo-500 shadow-md ring-4 ring-indigo-500/10" : "border-l-4 border-indigo-500 shadow-sm border-t border-r border-b border-y-slate-200 border-r-slate-200") 
                            : "border border-slate-200 shadow-sm opacity-90"
                        )}
                      >
                        <div className="flex items-center gap-4 flex-1 w-full min-w-0">
                          {/* Rank / Order */}
                          <div className={clsx(
                            "rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0",
                            liveViewMode === 'cards' ? "w-10 h-10" : "w-8 h-8 text-xs",
                            index === 0 ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-500"
                          )}>
                            {index + 1}º
                          </div>
                          
                          {/* Avatar & Name */}
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={clsx(
                              "rounded-full bg-indigo-100 flex items-center justify-center text-indigo-700 font-bold flex-shrink-0",
                              liveViewMode === 'cards' ? "w-10 h-10" : "w-8 h-8 text-xs"
                            )}>
                              {broker.name.split(' ').map(n => n[0]).join('')}
                            </div>
                            <div className="min-w-0">
                              <div className={clsx("font-bold text-slate-900 flex items-center gap-2 truncate", liveViewMode === 'list' && "text-sm")}>
                                {broker.name}
                                {index === 0 && <span className={clsx("bg-indigo-100 text-indigo-700 rounded-full uppercase tracking-wider font-bold", liveViewMode === 'cards' ? "px-2 py-0.5 text-[10px]" : "px-1.5 py-0.5 text-[9px]")}>Próximo</span>}
                              </div>
                              <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-1">
                                {broker.specialty.slice(0, liveViewMode === 'list' ? 1 : undefined).map(s => <span key={s} className="bg-slate-100 px-1.5 py-0.5 rounded text-[10px] truncate">{s}</span>)}
                                {liveViewMode === 'list' && broker.specialty.length > 1 && <span className="text-[10px] text-slate-400">+{broker.specialty.length - 1}</span>}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Workload Progress */}
                        <div className={clsx(
                          "bg-slate-50 border border-slate-100 flex-shrink-0",
                          liveViewMode === 'cards' ? "w-full sm:w-48 p-3 rounded-xl" : "w-32 p-2 rounded-lg ml-auto"
                        )}>
                          <div className={clsx("flex items-center justify-between mb-1.5", liveViewMode === 'cards' ? "text-xs" : "text-[10px]")}>
                            <span className="font-bold text-slate-700">{liveViewMode === 'cards' ? 'Carga Atual' : 'Carga'}</span>
                            <span className="text-slate-400 font-medium">{broker.load}/{broker.maxLoad}</span>
                          </div>
                          <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                            <motion.div 
                              className={clsx("h-full rounded-full", (broker.load / broker.maxLoad) > 0.8 ? "bg-amber-500" : "bg-indigo-500")}
                              initial={{ width: 0 }}
                              animate={{ width: `${(broker.load/broker.maxLoad)*100}%` }}
                              transition={{ duration: 0.5 }}
                            />
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                </div>

                {/* Coluna 2: Feed de Leads */}
                <div className="flex flex-col h-full bg-white rounded-2xl border border-slate-200 shadow-sm p-5 relative overflow-hidden min-h-0">
                  <h3 className="text-sm font-bold text-slate-900 mb-4 flex items-center gap-2 uppercase tracking-wider flex-none">
                    <Activity className="w-4 h-4 text-emerald-500" /> Últimos Leads
                  </h3>

                  <div className="flex flex-col gap-3 relative flex-1 overflow-y-auto pr-1 pb-4">
                    <AnimatePresence>
                      {liveFeed.length === 0 ? (
                        <motion.div 
                          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                          className="flex flex-col items-center justify-center h-40 text-center"
                        >
                          <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center mb-3">
                            <Activity className="w-6 h-6 text-slate-400 animate-pulse" />
                          </div>
                          <p className="text-sm font-medium text-slate-500">Aguardando novos leads entrarem na roleta...</p>
                        </motion.div>
                      ) : (
                        liveFeed.map((lead, i) => (
                          <motion.div
                            key={lead.uniqueKey}
                            layout
                            initial={{ opacity: 0, x: 20, y: -20, scale: 0.95 }}
                            animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.2 } }}
                            transition={{ type: "spring", stiffness: 400, damping: 25 }}
                            className={clsx(
                              "bg-white border shadow-sm relative overflow-hidden rounded-xl flex-shrink-0",
                              i === 0 ? "border-emerald-300 ring-1 ring-emerald-100" : "border-slate-200"
                            )}
                          >
                            {i === 0 && <div className="absolute top-0 left-0 w-1 h-full bg-emerald-500 rounded-l-xl" />}
                            
                            <div className="p-4 pl-5">
                              <div className="flex justify-between items-center mb-2">
                                <span className="text-[11px] font-bold text-slate-400 font-mono">{lead.id}</span>
                                <span className="text-[11px] font-medium text-slate-400 bg-slate-100 px-2 py-0.5 rounded-md">{lead.time}</span>
                              </div>
                              <p className="text-sm font-bold text-slate-900 truncate">{lead.name}</p>
                              <p className="text-xs text-slate-500 mt-0.5">{lead.intent}</p>
                              <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center gap-2">
                                <ArrowRight className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                                <span className="text-[11px] font-bold text-emerald-700 truncate">Enviado p/ {lead.broker}</span>
                              </div>
                            </div>
                          </motion.div>
                        ))
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>

            </motion.div>
          )}

          {/* TAB: GERAL (CORRETORES E FILA) */}
          {activeTab === 'geral' && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
              {/* KPIs */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-emerald-50 flex items-center justify-center">
                      <UserCheck className="w-4 h-4 text-emerald-600" />
                    </div>
                    <span className="text-sm font-medium text-slate-600">Corretores Online</span>
                  </div>
                  <h2 className="text-3xl font-bold text-slate-900">3 <span className="text-sm font-medium text-slate-500">/ 5 ativos</span></h2>
                </div>
                
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-indigo-50 flex items-center justify-center">
                      <Zap className="w-4 h-4 text-indigo-600" />
                    </div>
                    <span className="text-sm font-medium text-slate-600">Leads Hoje</span>
                  </div>
                  <h2 className="text-3xl font-bold text-slate-900">42</h2>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-amber-50 flex items-center justify-center">
                      <Clock className="w-4 h-4 text-amber-600" />
                    </div>
                    <span className="text-sm font-medium text-slate-600">Tempo Médio (SLA)</span>
                  </div>
                  <h2 className="text-3xl font-bold text-slate-900">1m 15s</h2>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-rose-50 flex items-center justify-center">
                      <RefreshCw className="w-4 h-4 text-rose-600" />
                    </div>
                    <span className="text-sm font-medium text-slate-600">Redirecionados (Hoje)</span>
                  </div>
                  <h2 className="text-3xl font-bold text-slate-900">4 <span className="text-sm font-medium text-slate-500">(9%)</span></h2>
                </div>
              </div>

              {/* Corretores List */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-5 border-b border-slate-200 bg-slate-50/50 flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Users className="w-5 h-5 text-indigo-600" /> Fila e Balanceamento de Carga
                  </h3>
                  <button className="text-sm font-bold text-indigo-600 hover:text-indigo-700">
                    Adicionar Corretor à Roleta
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-400 text-xs font-medium tracking-wide">
                        <th className="px-6 py-4">Corretor</th>
                        <th className="px-6 py-4">Especialidade / Região</th>
                        <th className="px-6 py-4">Carga de Atendimento</th>
                        <th className="px-6 py-4">Último Lead</th>
                        <th className="px-6 py-4 text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {brokers.map((broker) => (
                        <tr key={broker.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <div className="relative">
                                <div className="w-10 h-10 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-700 font-bold text-sm">
                                  {broker.name.split(' ').map(n => n[0]).join('')}
                                </div>
                                <span className={clsx("absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white", getStatusColor(broker.status))}></span>
                              </div>
                              <div>
                                <div className="text-sm font-bold text-slate-900">{broker.name}</div>
                                <div className="text-xs text-slate-500 capitalize">{broker.status === 'paused' ? 'Em Pausa' : broker.status}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex flex-wrap gap-1 mb-1">
                              {broker.specialty.map((spec, i) => (
                                <span key={i} className="px-2 py-0.5 bg-slate-100 text-slate-600 text-[10px] font-bold rounded">
                                  {spec}
                                </span>
                              ))}
                            </div>
                            <div className="text-[10px] text-slate-400 font-medium flex items-center gap-1">
                              <Building2 className="w-3 h-3" /> {broker.region}
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center justify-between text-xs mb-1">
                              <span className="font-bold text-slate-700">{broker.load} leads ativos</span>
                              <span className="text-slate-400">Máx {broker.maxLoad}</span>
                            </div>
                            <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                              <div 
                                className={clsx("h-full rounded-full transition-all", (broker.load / broker.maxLoad) > 0.8 ? "bg-amber-500" : "bg-indigo-500")}
                                style={{ width: `${(broker.load / broker.maxLoad) * 100}%` }}
                              ></div>
                            </div>
                          </td>
                          <td className="px-6 py-4 text-sm text-slate-600">
                            {broker.lastAssigned}
                          </td>
                          <td className="px-6 py-4 text-right">
                            <button 
                              onClick={() => toggleBrokerStatus(broker.id, broker.status)}
                              className={clsx(
                                "px-3 py-1.5 text-xs font-bold border rounded-lg transition-colors",
                                broker.status === 'paused' 
                                  ? "bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100" 
                                  : "border-slate-200 text-slate-600 hover:bg-slate-50"
                              )}
                            >
                              {broker.status === 'paused' ? 'Retomar' : 'Pausar'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}

          {/* TAB: REGRAS E SLA */}
          {activeTab === 'regras' && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
              <SLARulesConfig />
            </motion.div>
          )}

          {/* TAB: QUALIFICAÇÃO (FORMS) */}
          {activeTab === 'qualificacao' && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="max-w-5xl">
              <QualificationFormBuilder />
            </motion.div>
          )}

          {/* TAB: HISTÓRICO */}
          {activeTab === 'historico' && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                <div className="p-4 border-b border-slate-200 bg-slate-50/50 flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <History className="w-5 h-5 text-indigo-600" /> Log de Distribuições Recentes
                  </h3>
                  <button className="flex items-center gap-2 px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-bold text-slate-600 hover:bg-white transition-colors">
                    <Filter className="w-3.5 h-3.5" /> Filtrar
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[800px]">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-400 text-xs font-medium tracking-wide">
                        <th className="px-6 py-4">ID Lead</th>
                        <th className="px-6 py-4">Intenção / Qualificação</th>
                        <th className="px-6 py-4">Corretor Atribuído</th>
                        <th className="px-6 py-4">Horário / SLA</th>
                        <th className="px-6 py-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {historyData.map((item, index) => (
                        <tr key={index} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-6 py-4">
                            <span className="text-sm font-bold text-slate-900">{item.lead}</span>
                            <div className="text-xs text-slate-400 font-mono mt-0.5">{item.id}</div>
                          </td>
                          <td className="px-6 py-4">
                            <span className="text-sm text-slate-700">{item.intent}</span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-slate-700">{item.broker}</span>
                              {item.status === 'redirecionado' && (
                                <span title="Foi redirecionado para outro corretor">
                                  <ArrowRight className="w-4 h-4 text-rose-400" />
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className="block text-sm font-medium text-slate-900">{item.time}</span>
                            <span className={clsx(
                              "block text-[10px] font-bold mt-0.5",
                              item.sla.includes('Expirado') ? "text-rose-500" : "text-slate-500"
                            )}>
                              SLA: {item.sla}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <span className={clsx("px-2.5 py-1 text-[11px] font-bold rounded-full uppercase tracking-wider", getHistoryStatusStyle(item.status))}>
                              {item.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

      </div>
    </div>
  );
}
