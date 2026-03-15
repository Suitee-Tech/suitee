import { 
  Users, 
  Calendar, 
  FileText, 
  Wallet,
  Clock,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  TrendingUp,
  MapPin,
  MessageCircle,
  Phone,
  Home,
  Target,
  Building2
} from "lucide-react";
import { useNavigate } from "react-router";
import { clsx } from "clsx";
import { useCRM } from "../context/CRMContext";
import { useAuth } from "../context/AuthContext";
import { useEffect } from "react";

const tasks = [
  { id: 1, type: "visita", title: "Visita: Apto 402 - Vila Nova", time: "10:00", client: "Carlos Almeida", status: "pending" },
  { id: 2, type: "ligacao", title: "Ligar para Mariana (Follow-up)", time: "14:30", client: "Mariana Silva", status: "pending" },
  { id: 3, type: "tarefa", title: "Enviar minuta do contrato", time: "16:00", client: "Roberto Nogueira", status: "completed" },
];

const priorityLeads = [
  { 
    id: "LD-001", 
    name: "Fernanda Costa", 
    interest: "Casa Cond. Giverny", 
    status: "Novo", 
    sla: "SLA Crítico", 
    time: "Entrou há 2h", 
    source: "Zap Imóveis",
    avatar: "https://images.unsplash.com/photo-1720670751137-019756ac8414?auto=format&fit=crop&q=80&w=150&h=150"
  },
  { 
    id: "LD-002", 
    name: "Ricardo Mendes", 
    interest: "Apto 101 - Centro", 
    status: "Aguardando Contato", 
    sla: "SLA Estourado", 
    time: "Último contato há 3 dias", 
    source: "Site TOKA",
    avatar: "https://images.unsplash.com/photo-1695927621677-ec96e048dce2?auto=format&fit=crop&q=80&w=150&h=150"
  },
];

const myNegotiations = [
  {
    id: "NEG-001",
    client: "Carlos Almeida",
    property: "Apto 402 - Vila Nova",
    value: 850000,
    stage: "Em Proposta",
    action: "Aguardando aceite do proprietário",
    image: "https://images.unsplash.com/photo-1689574666546-75e1036e55fb?auto=format&fit=crop&q=80&w=300&h=200"
  },
  {
    id: "NEG-002",
    client: "Mariana Silva",
    property: "Casa Cond. Giverny",
    value: 1250000,
    stage: "Em Análise",
    action: "Enviar CND Estadual",
    image: "https://images.unsplash.com/photo-1654175868733-6e60cc6f9ff4?auto=format&fit=crop&q=80&w=300&h=200"
  }
];

export function Dashboard() {
  const navigate = useNavigate();
  const { leads, contracts } = useCRM();
  const { user, companies, isLoading } = useAuth();
  
  useEffect(() => {
    // Redirect to onboarding if user has no companies and is not loading
    if (!isLoading && user && (!companies || companies.length === 0)) {
      navigate('/onboarding');
    }
  }, [user, companies, isLoading, navigate]);

  const today = new Intl.DateTimeFormat('pt-BR', { 
    weekday: 'long', 
    day: 'numeric', 
    month: 'long' 
  }).format(new Date());

  const formatCurrency = (val: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(val);

  if (isLoading) {
    return <div className="flex h-full items-center justify-center bg-slate-50 dark:bg-slate-900">
      <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
    </div>;
  }

  // Get current company name
  const companiesList = Array.isArray(companies) ? companies : [];
  const currentCompany = companiesList.find(c => c.id === user?.current_company_id) || companiesList[0];
  const companyName = currentCompany?.name || "Sua Imobiliária";

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 overflow-auto">
      {/* Header */}
      <div className="flex-none px-6 py-6 lg:px-8 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 sticky top-0 z-10">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Olá, {user?.firstname || "Corretor"}
            </h1>
            <div className="flex items-center gap-2 mt-1">
              <Building2 className="w-4 h-4 text-indigo-500" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{companyName}</p>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <p className="text-sm text-slate-500 dark:text-slate-400 capitalize">{today}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button className="flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors shadow-sm">
              <Users className="w-4 h-4" /> 
              <span>Atender Novo Lead</span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 p-6 lg:p-8 space-y-6">
        
        {/* Top KPIs (Resumo do Dia) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-between group cursor-pointer hover:border-indigo-300 dark:hover:border-indigo-600 transition-all">
            <div>
              <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Leads Ativos</p>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">42</h2>
            </div>
            <div className="p-3 bg-indigo-50 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 rounded-xl group-hover:bg-indigo-100 dark:group-hover:bg-indigo-900/60 transition-colors">
              <Users className="w-6 h-6" />
            </div>
          </div>
          
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-between group cursor-pointer hover:border-purple-300 dark:hover:border-purple-600 transition-all">
            <div>
              <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Visitas Hoje</p>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">3</h2>
            </div>
            <div className="p-3 bg-purple-50 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 rounded-xl group-hover:bg-purple-100 dark:group-hover:bg-purple-900/60 transition-colors">
              <Calendar className="w-6 h-6" />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-between group cursor-pointer hover:border-orange-300 dark:hover:border-orange-600 transition-all">
            <div>
              <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Propostas Pendentes</p>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">5</h2>
            </div>
            <div className="p-3 bg-orange-50 dark:bg-orange-900/40 text-orange-600 dark:text-orange-400 rounded-xl group-hover:bg-orange-100 dark:group-hover:bg-orange-900/60 transition-colors">
              <FileText className="w-6 h-6" />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-between group cursor-pointer hover:border-emerald-300 dark:hover:border-emerald-600 transition-all">
            <div>
              <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Comissões (Mês)</p>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">R$ 18k</h2>
            </div>
            <div className="p-3 bg-emerald-50 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 rounded-xl group-hover:bg-emerald-100 dark:group-hover:bg-emerald-900/60 transition-colors">
              <Wallet className="w-6 h-6" />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column: Agenda & Tarefas */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col">
            <div className="p-5 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Calendar className="w-5 h-5 text-indigo-500 dark:text-indigo-400" /> Agenda do Dia
              </h3>
              <button className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300">Ver todas</button>
            </div>
            <div className="p-5 flex-1">
              <div className="space-y-6 relative before:absolute before:inset-0 before:ml-2 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-slate-200 dark:before:via-slate-700 before:to-transparent">
                {tasks.map((task) => (
                  <div key={task.id} className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
                    <div className={clsx(
                      "flex items-center justify-center w-5 h-5 rounded-full border-2 bg-white dark:bg-slate-800 shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2 z-10",
                      task.status === 'completed' ? "border-emerald-500 text-emerald-500" : "border-indigo-500 text-indigo-500"
                    )}>
                      {task.status === 'completed' ? <CheckCircle2 className="w-3 h-3" /> : <div className="w-1.5 h-1.5 bg-indigo-500 rounded-full" />}
                    </div>
                    <div className="w-[calc(100%-2rem)] md:w-[calc(50%-1.5rem)] p-3 rounded-xl border border-slate-100 dark:border-slate-700 shadow-sm bg-slate-50/50 dark:bg-slate-700/50 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400">{task.time}</span>
                        {task.type === 'visita' && <MapPin className="w-3.5 h-3.5 text-slate-400" />}
                        {task.type === 'ligacao' && <Phone className="w-3.5 h-3.5 text-slate-400" />}
                        {task.type === 'tarefa' && <FileText className="w-3.5 h-3.5 text-slate-400" />}
                      </div>
                      <h4 className={clsx("text-sm font-semibold text-slate-900 dark:text-slate-100", task.status === 'completed' && "line-through text-slate-500 dark:text-slate-500")}>
                        {task.title}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{task.client}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="p-4 border-t border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 rounded-b-2xl">
              <button className="w-full py-2 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-300 text-sm font-medium rounded-lg hover:bg-slate-100 dark:hover:bg-slate-600 transition-colors shadow-sm">
                + Adicionar Tarefa
              </button>
            </div>
          </div>

          {/* Middle Column: Leads em Foco (SLA Alerts) */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col">
            <div className="p-5 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-500" /> Leads em Foco
              </h3>
              <span className="bg-rose-100 text-rose-700 text-xs font-bold px-2 py-1 rounded-md">
                2 Atrasados
              </span>
            </div>
            <div className="p-5 flex-1 space-y-4">
              {priorityLeads.map((lead) => (
                <div key={lead.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <img src={lead.avatar} alt={lead.name} className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-600" />
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">{lead.name}</h4>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 rounded uppercase font-medium">
                          {lead.source}
                        </span>
                      </div>
                    </div>
                    <span className={clsx(
                      "text-[10px] font-bold px-2 py-1 rounded-md",
                      lead.sla === 'SLA Crítico' ? "bg-amber-100 text-amber-700" : "bg-rose-100 text-rose-700"
                    )}>
                      {lead.sla}
                    </span>
                  </div>
                  <div className="space-y-1.5 mb-4">
                    <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <Home className="w-3.5 h-3.5 text-slate-400" /> {lead.interest}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400" /> {lead.time}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button className="flex-1 py-1.5 bg-indigo-50 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 text-xs font-medium rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors flex items-center justify-center gap-1">
                      <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                    </button>
                    <button className="flex-1 py-1.5 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-300 text-xs font-medium rounded-lg hover:bg-slate-50 dark:hover:bg-slate-600 transition-colors flex items-center justify-center gap-1">
                      Ver Ficha <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="p-4 border-t border-slate-100 dark:border-slate-700">
              <button 
                onClick={() => navigate('/leads')}
                className="w-full text-center text-sm font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
              >
                Ver todos os leads ativos
              </button>
            </div>
          </div>

          {/* Right Column: Performance & Negociações */}
          <div className="space-y-6">
            {/* Metas Card */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm p-5">
              <h3 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 mb-4">
                <Target className="w-5 h-5 text-emerald-500" /> Metas do Mês
              </h3>
              
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">VGV Vendido</span>
                    <span className="font-bold text-slate-900 dark:text-slate-100">R$ 2.5M <span className="text-slate-400 font-normal">/ 3.0M</span></span>
                  </div>
                  <div className="h-2 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-500 rounded-full" style={{ width: '83%' }}></div>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 text-right">83% da meta alcançada</p>
                </div>

                <div>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Taxa de Conversão</span>
                    <span className="font-bold text-slate-900 dark:text-slate-100">18% <span className="text-slate-400 font-normal">/ 20%</span></span>
                  </div>
                  <div className="h-2 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div className="h-full bg-indigo-500 rounded-full" style={{ width: '90%' }}></div>
                  </div>
                </div>
              </div>
            </div>

            {/* Minhas Negociações */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col flex-1">
              <div className="p-5 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
                <h3 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <TrendingUp className="w-5 h-5 text-indigo-500 dark:text-indigo-400" /> Negociações Ativas
                </h3>
              </div>
              <div className="p-5 space-y-4">
                {myNegotiations.map((neg) => (
                  <div key={neg.id} className="flex gap-4 group cursor-pointer">
                    <img src={neg.image} alt={neg.property} className="w-16 h-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between mb-1">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">{neg.client}</h4>
                        <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-900/40 px-1.5 py-0.5 rounded whitespace-nowrap">
                          {neg.stage}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mb-1">{neg.property}</p>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">{formatCurrency(neg.value)}</span>
                      </div>
                      <div className="mt-2 bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 text-[10px] font-medium p-1.5 rounded flex items-center gap-1.5">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span className="truncate">{neg.action}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="p-4 border-t border-slate-100 dark:border-slate-700 mt-auto">
                <button 
                  onClick={() => navigate('/esteira')}
                  className="w-full text-center text-sm font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                >
                  Ir para Esteira Digital
                </button>
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}