import React, { useState, useRef, useEffect } from "react";
import { brokerService } from "../services/broker.service";
import { leadService } from "../services/lead.service";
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
  List,
  X
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { QualificationFormBuilder } from "../components/QualificationFormBuilder";
import { SLARulesConfig } from "../components/SLARulesConfig";
import { useCRM } from "../context/CRMContext";
import { useWebSocket } from "../hooks/useWebSocket";
import { getWsUrl } from "../services/api";

type RouletteHistory = { id: string; lead: string; intent: string; broker: string; status: string; time: string; sla: string };

type TabState = 'geral' | 'regras' | 'historico' | 'qualificacao' | 'aovivo';

export function LeadRoulette() {
  const { isRouletteEnabled, setIsRouletteEnabled, activeRouletteAgents, setActiveRouletteAgents, leads, agents } = useCRM();
  const [activeTab, setActiveTab] = useState<TabState>('aovivo');
  const [liveViewMode, setLiveViewMode] = useState<'cards' | 'list'>('cards');
  const [historyData, setHistoryData] = useState<RouletteHistory[]>([]);
  const [stagePoolsError, setStagePoolsError] = useState<string>('');
  const [stagePools, setStagePools] = useState<Array<{ stage: string; brokerIds: string[] }>>([]);
  const [newStage, setNewStage] = useState<string>('NEW');
  const [openStage, setOpenStage] = useState<string | null>(null);
  const [brokerSearch, setBrokerSearch] = useState<string>('');

  const [simCount, setSimCount] = useState<number>(10);
  const [simStage, setSimStage] = useState<string>('NEW');
  const [simPersist, setSimPersist] = useState<boolean>(false);
  const [simResult, setSimResult] = useState<any | null>(null);

  // Broker display state — loaded from API and enriched with roulette status
  const [brokers, setBrokers] = useState<{ id: string; name: string; avatar: string; status: string; load: number; maxLoad: number; specialty: string[]; region: string; lastAssigned: string }[]>([]);

  // Load brokers from backend and map roulette status from context
  useEffect(() => {
    brokerService.getAll().then(res => {
      const data = res.data?.data || [];
      setBrokers(data.map(b => ({
        id: b.id,
        name: b.name,
        avatar: b.avatar || '',
        status: activeRouletteAgents.includes(b.id) ? 'online' : 'paused',
        load: 0,
        maxLoad: 10,
        specialty: [b.role || 'Geral'],
        region: 'Todas',
        lastAssigned: 'Nunca',
      })));
    }).catch(err => console.error("Erro ao carregar corretores:", err));
  }, []);

  // Sync roulette status when activeRouletteAgents changes
  useEffect(() => {
    setBrokers(prev => prev.map(b => ({
      ...b,
      status: activeRouletteAgents.includes(b.id) ? 'online' : 'paused',
    })));
  }, [activeRouletteAgents]);

  // Carrega stage_broker_pools quando abrir a aba de regras
  useEffect(() => {
    if (activeTab !== 'regras') return;
    leadService.getRouletteConfig()
      .then((cfg: any) => {
        const pools = (cfg as any)?.stage_broker_pools || {};
        const rows = Object.entries(pools).map(([stage, brokerIds]) => ({
          stage: String(stage || '').toUpperCase(),
          brokerIds: Array.isArray(brokerIds) ? (brokerIds as any[]).filter(Boolean).map(String) : [],
        }));
        rows.sort((a, b) => a.stage.localeCompare(b.stage));
        setStagePools(rows);
        setStagePoolsError('');
      })
      .catch(() => {
        setStagePools([]);
        setStagePoolsError('');
      });
  }, [activeTab]);

  const eligibleBrokers = brokers.filter(b => activeRouletteAgents.includes(b.id));
  const eligibleBrokersFiltered = eligibleBrokers.filter(b =>
    (b.name || '').toLowerCase().includes(brokerSearch.toLowerCase())
  );

  const removeStageRow = (stage: string) => {
    setStagePools(prev => prev.filter(r => r.stage !== stage));
    setOpenStage(prev => (prev === stage ? null : prev));
  };

  const toggleBrokerInStage = (stage: string, brokerId: string) => {
    setStagePools(prev =>
      prev.map(r => {
        if (r.stage !== stage) return r;
        const has = r.brokerIds.includes(brokerId);
        return { ...r, brokerIds: has ? r.brokerIds.filter(id => id !== brokerId) : [...r.brokerIds, brokerId] };
      })
    );
  };

  const [liveFeed, setLiveFeed] = useState<any[]>([]);
  const leadCounterRef = useRef(0);

  // Tempo real: recebe eventos do WebSocket (toca-comm) e atualiza feed sem refresh
  const wsUrl = getWsUrl();
  const { isConnected: isWsConnected, setMessageHandler } = useWebSocket(wsUrl, localStorage.getItem('token'));

  // Carrega últimos eventos reais ao abrir o Monitor Ao Vivo (serve como "estado inicial")
  useEffect(() => {
    if (activeTab !== 'aovivo') return;
    leadService.getRouletteHistory({ limit: 20, offset: 0 })
      .then((res: any) => {
        const items = (res as any)?.items || (res as any)?.data?.items || [];
        const mapped = (items || []).slice(0, 20).map((h: any) => {
          const leadId = String(h.lead_id || '');
          const brokerId = String(h.to_broker_id || '');
          const leadObj = leads.find(l => l.id === leadId);
          const brokerObj = agents.find(a => a.id === brokerId);
          return {
            id: leadObj?.displayId || leadId.slice(0, 8) || '—',
            uniqueKey: `history-${String(h.id || `${leadId}-${brokerId}`)}`,
            name: leadObj?.name || `Lead ${leadId.slice(0, 6)}`,
            intent: leadObj?.property || h.stage || '—',
            broker: brokerObj?.name || brokerId.slice(0, 6),
            status: String(h.stage || ''),
            time: h.created_at ? new Date(h.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''
          };
        });
        setLiveFeed(mapped);
      })
      .catch(() => {
        // silencioso — WS ainda pode preencher
      });
  }, [activeTab, leads, agents]);

  useEffect(() => {
    setMessageHandler((event) => {
      if (event.type === 'lead_assigned') {
        const leadId = event.payload?.lead_id as string | undefined;
        const brokerId = event.payload?.broker_id as string | undefined;
        const status = event.payload?.status as string | undefined;
        if (!leadId || !brokerId) return;

        const leadObj = leads.find(l => l.id === leadId);
        const brokerObj = agents.find(a => a.id === brokerId);

        leadCounterRef.current += 1;
        const uniqueKey = `lead-assigned-${Date.now()}-${leadCounterRef.current}`;
        setLiveFeed(curr => [{
          id: leadObj?.displayId || leadId.slice(0, 8),
          uniqueKey,
          name: leadObj?.name || `Lead ${leadId.slice(0, 6)}`,
          intent: leadObj?.property || '—',
          broker: brokerObj?.name || brokerId.slice(0, 6),
          status: status || '',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        }, ...curr].slice(0, 100));
      }
    });
  }, [setMessageHandler, leads, agents]);

  // Histórico real (backend)
  useEffect(() => {
    if (activeTab !== 'historico') return;
    leadService.getRouletteHistory({ limit: 50, offset: 0 })
      .then((res: any) => {
        const items = (res as any)?.items || (res as any)?.data?.items || [];
        const mapped: RouletteHistory[] = (items || []).map((h: any) => {
          const leadObj = leads.find(l => l.id === h.lead_id);
          const brokerObj = agents.find(a => a.id === h.to_broker_id);
          const reason = String(h.reason || '');
          const isSla = reason.startsWith('sla:');
          return {
            id: h.id,
            lead: leadObj?.name || `Lead ${String(h.lead_id || '').slice(0, 6)}`,
            intent: leadObj?.property || h.stage || '—',
            broker: brokerObj?.name || String(h.to_broker_id || '').slice(0, 6),
            status: isSla ? 'redirecionado' : 'aceito',
            time: h.created_at ? new Date(h.created_at).toLocaleString() : '',
            sla: isSla ? 'Expirado' : 'OK'
          };
        });
        setHistoryData(mapped);
      })
      .catch(() => setHistoryData([]));
  }, [activeTab, leads, agents]);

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
              isRouletteEnabled ? "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50" : "bg-primary-600 text-white hover:bg-primary-700"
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
              activeTab === 'geral' ? "border-primary-600 text-primary-600" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            <Users className="w-4 h-4" /> Corretores & Fila
          </button>
          <button 
            onClick={() => setActiveTab('regras')}
            className={clsx(
              "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2",
              activeTab === 'regras' ? "border-primary-600 text-primary-600" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            <Sliders className="w-4 h-4" /> Regras e SLA
          </button>
          <button 
            onClick={() => setActiveTab('qualificacao')}
            className={clsx(
              "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2",
              activeTab === 'qualificacao' ? "border-primary-600 text-primary-600" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            <ListPlus className="w-4 h-4" /> Qualificação (Forms)
          </button>
          <button 
            onClick={() => setActiveTab('historico')}
            className={clsx(
              "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2",
              activeTab === 'historico' ? "border-primary-600 text-primary-600" : "border-transparent text-slate-500 hover:text-slate-700"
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
                      <RefreshCw className={clsx("w-5 h-5 text-primary-600", isRouletteEnabled && "animate-spin")} /> 
                      Roleta de Distribuição
                    </h3>
                    <div className="flex items-center gap-3">
                      <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-sm">
                        <button 
                          onClick={() => setLiveViewMode('cards')}
                          className={clsx("p-1.5 rounded-md transition-colors", liveViewMode === 'cards' ? "bg-slate-100 text-primary-600" : "text-slate-400 hover:text-slate-600")}
                          title="Visualização em Cards"
                        >
                          <LayoutGrid className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={() => setLiveViewMode('list')}
                          className={clsx("p-1.5 rounded-md transition-colors", liveViewMode === 'list' ? "bg-slate-100 text-primary-600" : "text-slate-400 hover:text-slate-600")}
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
                            ? (liveViewMode === 'cards' ? "border-2 border-primary-500 shadow-md ring-4 ring-primary-500/10" : "border-l-4 border-primary-500 shadow-sm border-t border-r border-b border-y-slate-200 border-r-slate-200") 
                            : "border border-slate-200 shadow-sm opacity-90"
                        )}
                      >
                        <div className="flex items-center gap-4 flex-1 w-full min-w-0">
                          {/* Rank / Order */}
                          <div className={clsx(
                            "rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0",
                            liveViewMode === 'cards' ? "w-10 h-10" : "w-8 h-8 text-xs",
                            index === 0 ? "bg-primary-600 text-white" : "bg-slate-100 text-slate-500"
                          )}>
                            {index + 1}º
                          </div>
                          
                          {/* Avatar & Name */}
                          <div className="flex items-center gap-3 min-w-0">
                            {broker.avatar ? (
                              <div className={clsx(
                                "rounded-full overflow-hidden flex-shrink-0 border border-slate-200 shadow-sm",
                                liveViewMode === 'cards' ? "w-10 h-10" : "w-8 h-8"
                              )}>
                                <img src={broker.avatar} alt={broker.name} className="w-full h-full object-cover" />
                              </div>
                            ) : (
                              <div className={clsx(
                                "rounded-full bg-primary-100 flex items-center justify-center text-primary-700 font-bold flex-shrink-0",
                                liveViewMode === 'cards' ? "w-10 h-10" : "w-8 h-8 text-xs"
                              )}>
                                {broker.name.split(' ').map(n => n[0]).join('')}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className={clsx("font-bold text-slate-900 flex items-center gap-2 truncate", liveViewMode === 'list' && "text-sm")}>
                                {broker.name}
                                {index === 0 && <span className={clsx("bg-primary-100 text-primary-700 rounded-full uppercase tracking-wider font-bold", liveViewMode === 'cards' ? "px-2 py-0.5 text-[10px]" : "px-1.5 py-0.5 text-[9px]")}>Próximo</span>}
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
                              className={clsx("h-full rounded-full", (broker.load / broker.maxLoad) > 0.8 ? "bg-amber-500" : "bg-primary-500")}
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
                    <span
                      className={clsx(
                        "text-xs px-2 py-0.5 rounded-full ml-2 border",
                        isWsConnected
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-slate-100 text-slate-600 border-slate-200"
                      )}
                    >
                      {isWsConnected ? "Ao vivo" : "Reconectando"}
                    </span>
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
                    <div className="w-8 h-8 rounded-full bg-primary-50 flex items-center justify-center">
                      <Zap className="w-4 h-4 text-primary-600" />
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
                    <Users className="w-5 h-5 text-primary-600" /> Fila e Balanceamento de Carga
                  </h3>
                  <button className="text-sm font-bold text-primary-600 hover:text-primary-700">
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
                                {broker.avatar ? (
                                  <div className="w-10 h-10 rounded-full overflow-hidden border border-slate-200 shadow-sm">
                                    <img src={broker.avatar} alt={broker.name} className="w-full h-full object-cover" />
                                  </div>
                                ) : (
                                  <div className="w-10 h-10 rounded-full bg-primary-100 flex items-center justify-center text-primary-700 font-bold text-sm">
                                    {broker.name.split(' ').map(n => n[0]).join('')}
                                  </div>
                                )}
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
                                className={clsx("h-full rounded-full transition-all", (broker.load / broker.maxLoad) > 0.8 ? "bg-amber-500" : "bg-primary-500")}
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
                                  ? "bg-primary-50 border-primary-200 text-primary-700 hover:bg-primary-100" 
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

              {/* Pools por etapa (fonte única de verdade no CRM) */}
              <div className="mt-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200 bg-slate-50/50">
                  <h3 className="text-base font-bold text-slate-900">Pools por etapa (esteira)</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Defina quais corretores concorrem em cada etapa (por status do lead). Se uma etapa não estiver configurada, cai no pool padrão (active_brokers).
                  </p>
                </div>
                <div className="p-4 space-y-3">
                  <div className="flex flex-col lg:flex-row gap-3 lg:items-end">
                    <div className="flex-1">
                      <label className="block text-xs font-bold text-slate-600 mb-1">Etapa (status do lead)</label>
                      <input
                        value={newStage}
                        onChange={(e) => setNewStage(e.target.value.toUpperCase())}
                        placeholder="Ex.: NEW, QUALIFIED, PROPOSAL..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          const stage = newStage.trim().toUpperCase();
                          if (!stage) return;
                          if (stagePools.some(r => r.stage === stage)) {
                            setOpenStage(stage);
                            return;
                          }
                          setStagePools(prev => [...prev, { stage, brokerIds: [] }].sort((a, b) => a.stage.localeCompare(b.stage)));
                          setOpenStage(stage);
                        }}
                        className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-black transition-colors"
                      >
                        Adicionar etapa
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            setStagePoolsError('');
                            const obj: Record<string, string[]> = {};
                            stagePools.forEach(r => {
                              const key = r.stage.trim().toUpperCase();
                              const ids = (r.brokerIds || []).filter(Boolean);
                              if (key && ids.length > 0) obj[key] = ids;
                            });
                            await leadService.updateRouletteConfig({ stage_broker_pools: obj });
                          } catch {
                            setStagePoolsError('Não foi possível salvar os pools. Verifique sua conexão e tente novamente.');
                          }
                        }}
                        className="px-4 py-2 rounded-xl bg-primary-600 text-white text-sm font-bold hover:bg-primary-700 transition-colors"
                      >
                        Salvar
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            const cfg = await leadService.getRouletteConfig();
                            const pools = (cfg as any)?.stage_broker_pools || {};
                            const rows = Object.entries(pools).map(([stage, brokerIds]) => ({
                              stage: String(stage || '').toUpperCase(),
                              brokerIds: Array.isArray(brokerIds) ? (brokerIds as any[]).filter(Boolean).map(String) : [],
                            }));
                            rows.sort((a, b) => a.stage.localeCompare(b.stage));
                            setStagePools(rows);
                            setStagePoolsError('');
                          } catch {
                            // ignore
                          }
                        }}
                        className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-bold hover:bg-slate-50 transition-colors"
                      >
                        Recarregar
                      </button>
                    </div>
                  </div>

                  {stagePoolsError && (
                    <div className="text-xs font-bold text-rose-600">{stagePoolsError}</div>
                  )}

                  <div className="rounded-2xl border border-slate-200 overflow-hidden">
                    <div className="px-4 py-3 bg-white border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div className="text-xs font-bold text-slate-600">
                        Corretores disponíveis: <span className="text-slate-900">{eligibleBrokers.length}</span>
                        <span className="text-slate-400 font-medium"> (apenas os ativos na roleta)</span>
                      </div>
                      <div className="w-full sm:w-72">
                        <input
                          value={brokerSearch}
                          onChange={(e) => setBrokerSearch(e.target.value)}
                          placeholder="Buscar corretor..."
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                        />
                      </div>
                    </div>

                    {stagePools.length === 0 ? (
                      <div className="p-6 text-sm text-slate-500">
                        Nenhuma etapa configurada. Adicione uma etapa acima para definir o pool específico.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {stagePools.map((row) => {
                          const selected = row.brokerIds || [];
                          const selectedNames = selected
                            .map(id => eligibleBrokers.find(b => b.id === id)?.name || id)
                            .filter(Boolean);

                          return (
                            <div key={row.stage} className="p-4 flex flex-col lg:flex-row lg:items-center gap-3">
                              <div className="w-full lg:w-44">
                                <div className="text-xs font-bold text-slate-500">Etapa</div>
                                <div className="mt-1 inline-flex items-center gap-2">
                                  <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-bold">
                                    {row.stage}
                                  </span>
                                  <button
                                    onClick={() => removeStageRow(row.stage)}
                                    className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
                                    title="Remover etapa"
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>

                              <div className="flex-1">
                                <div className="text-xs font-bold text-slate-500">Corretores</div>
                                <div className="mt-1 flex flex-wrap gap-2">
                                  {selectedNames.length === 0 ? (
                                    <span className="text-sm text-slate-500">Nenhum (vai cair no pool padrão)</span>
                                  ) : (
                                    selectedNames.slice(0, 6).map((name, idx) => (
                                      <span key={idx} className="px-2.5 py-1 rounded-full bg-primary-50 text-primary-700 text-xs font-bold border border-primary-100">
                                        {name}
                                      </span>
                                    ))
                                  )}
                                  {selectedNames.length > 6 && (
                                    <span className="px-2.5 py-1 rounded-full bg-slate-50 text-slate-700 text-xs font-bold border border-slate-200">
                                      +{selectedNames.length - 6}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="w-full lg:w-72">
                                <button
                                  onClick={() => {
                                    setOpenStage(prev => (prev === row.stage ? null : row.stage));
                                  }}
                                  className="w-full px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-bold hover:bg-slate-50 transition-colors"
                                >
                                  {openStage === row.stage ? 'Fechar seleção' : 'Selecionar corretores'}
                                </button>

                                {openStage === row.stage && (
                                  <div className="mt-2 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                                    <div className="max-h-56 overflow-auto p-2">
                                      {(eligibleBrokersFiltered.length === 0 ? eligibleBrokers : eligibleBrokersFiltered).map(b => (
                                        <label key={b.id} className="flex items-center gap-2 px-2 py-2 rounded-xl hover:bg-slate-50 cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={selected.includes(b.id)}
                                            onChange={() => toggleBrokerInStage(row.stage, b.id)}
                                          />
                                          <span className="text-sm font-bold text-slate-800">{b.name}</span>
                                        </label>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Simulador */}
              <div className="mt-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200 bg-slate-50/50">
                  <h3 className="text-base font-bold text-slate-900">Simular distribuição (N leads)</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Útil para validar regras. Com <span className="font-mono">persist=true</span>, o ponteiro avança como se leads reais tivessem entrado.
                  </p>
                </div>
                <div className="p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row gap-3">
                    <div className="flex-1">
                      <label className="block text-xs font-bold text-slate-600 mb-1">Stage</label>
                      <input value={simStage} onChange={(e) => setSimStage(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm" />
                    </div>
                    <div className="w-full sm:w-40">
                      <label className="block text-xs font-bold text-slate-600 mb-1">Quantidade</label>
                      <input type="number" min={1} value={simCount} onChange={(e) => setSimCount(parseInt(e.target.value || '1', 10))} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm" />
                    </div>
                    <div className="w-full sm:w-40 flex items-end">
                      <label className="flex items-center gap-2 text-sm font-bold text-slate-700">
                        <input type="checkbox" checked={simPersist} onChange={(e) => setSimPersist(e.target.checked)} />
                        persist
                      </label>
                    </div>
                  </div>
                  <button
                    onClick={async () => {
                      try {
                        const r = await leadService.simulateRoulette({ count: simCount, stage: simStage, persist: simPersist });
                        setSimResult(r);
                      } catch {
                        setSimResult(null);
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-black transition-colors"
                  >
                    Rodar simulação
                  </button>

                  {simResult && (
                    <pre className="text-xs bg-slate-50 border border-slate-200 rounded-xl p-3 overflow-x-auto">
{JSON.stringify(simResult, null, 2)}
                    </pre>
                  )}
                </div>
              </div>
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
                    <History className="w-5 h-5 text-primary-600" /> Log de Distribuições Recentes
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
