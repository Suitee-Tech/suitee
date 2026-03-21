import { useParams, useNavigate } from "react-router";
import { 
  ArrowLeft, 
  Mail, 
  Phone, 
  Building2, 
  Wallet, 
  Calendar, 
  Clock, 
  MessageSquare,
  CheckCircle2,
  FileText,
  Edit,
  MoreVertical,
  MapPin,
  Tag,
  ThumbsUp,
  X,
  Save,
  Link as LinkIcon,
  User,
  Users
} from "lucide-react";
import { leadService } from "../services/lead.service";
import { LeadStatus, Lead } from "../data";
import { clsx } from "clsx";
import { useState, useEffect } from "react";
import { useCRM } from "../context/CRMContext";
import { EsteiraDealModal } from "../components/EsteiraDealModal";

const PIPELINE_STAGES: LeadStatus[] = [
  'Novo', 'Em Atendimento', 'Qualificado', 'Visita Agendada', 
  'Em Negociação', 'Proposta Enviada', 'Convertido'
];

export function LeadDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { leads, updateLead, agents } = useCRM();
  
  const originalLead = leads.find(l => l.id === id);

  const [isEditing, setIsEditing] = useState(false);
  const [isCreatingDeal, setIsCreatingDeal] = useState(false);
  const [lead, setLead] = useState<Lead | null>(originalLead || null);
  const [noteText, setNoteText] = useState("");
  const [isSubmittingNote, setIsSubmittingNote] = useState(false);
  const [history, setHistory] = useState<any[]>([]);

  useEffect(() => {
    if (originalLead) {
      setLead(originalLead);
    }
  }, [originalLead]);

  const fetchLeadDetails = async () => {
    if (!id) return;
    try {
      const data = await leadService.getById(id);
      // Update local lead state with fresh data from API
      // We might need to map it if structure differs, but for now assuming compatibility
      // setLead(data as any); 
      
      // Process history
      if (data.history) {
        const mappedHistory = data.history.map(h => ({
          id: h.id,
          type: h.action === 'NOTE' ? 'note' : h.action === 'STATUS_CHANGED' ? 'status' : 'system',
          title: h.action === 'NOTE' ? 'Nota adicionada' : h.action === 'STATUS_CHANGED' ? `Status alterado para ${h.new_status}` : h.action,
          desc: h.details || (h.action === 'NOTE' ? h.details : ''),
          date: new Date(h.timestamp).toLocaleString('pt-BR'),
          icon: h.action === 'NOTE' ? FileText : CheckCircle2,
          color: h.action === 'NOTE' ? 'text-indigo-600' : 'text-slate-600',
          bg: h.action === 'NOTE' ? 'bg-indigo-100' : 'bg-slate-100'
        })).reverse(); // Newest first
        setHistory(mappedHistory);
      }
    } catch (error) {
      console.error("Error fetching lead details:", error);
    }
  };

  useEffect(() => {
    fetchLeadDetails();
  }, [id]);

  const handleAddNote = async () => {
    if (!id || !noteText.trim()) return;
    
    setIsSubmittingNote(true);
    try {
      await leadService.addNote(id, noteText);
      setNoteText("");
      // Refresh history
      fetchLeadDetails();
    } catch (error) {
      console.error("Error adding note:", error);
    } finally {
      setIsSubmittingNote(false);
    }
  };

  if (!lead) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-slate-50 p-8">
        <h2 className="text-xl font-bold text-slate-800">Lead não encontrado</h2>
        <button onClick={() => navigate(-1)} className="mt-4 px-4 py-2 bg-indigo-600 text-white rounded-lg">Voltar</button>
      </div>
    );
  }

  const formattedBudget = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(lead.budget);

  const handleSave = () => {
    updateLead(lead.id, lead);
    setIsEditing(false);
  };

  const handleCancel = () => {
    setLead(originalLead!);
    setIsEditing(false);
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 overflow-auto">
      {/* Header */}
      <div className="flex-none px-6 py-4 lg:px-8 border-b border-slate-200 bg-white sticky top-0 z-20">
        <div className="flex items-center gap-4 mb-4">
          <button 
            onClick={() => navigate(-1)}
            className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex-1 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <img src={lead.avatar} alt={lead.name} className="w-12 h-12 rounded-full object-cover border border-slate-200" />
              <div>
                {isEditing ? (
                  <input 
                    type="text" 
                    value={lead.name}
                    onChange={(e) => setLead({...lead, name: e.target.value})}
                    className="text-2xl font-bold text-slate-900 leading-tight bg-slate-50 border border-slate-200 rounded px-2 py-0.5 outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                ) : (
                  <h1 className="text-2xl font-bold text-slate-900 leading-tight">{lead.name}</h1>
                )}
                <p className="text-sm text-slate-500 mt-0.5">ID: {lead.id} • Adicionado em {new Date(lead.date).toLocaleDateString('pt-BR')}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {isEditing ? (
                <>
                  <button 
                    onClick={handleCancel}
                    className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-lg hover:bg-slate-50 transition-colors shadow-sm"
                  >
                    <X className="w-4 h-4" /> Cancelar
                  </button>
                  <button 
                    onClick={handleSave}
                    className="flex items-center gap-2 px-4 py-2 bg-indigo-600 border border-indigo-600 text-white text-sm font-bold rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
                  >
                    <Save className="w-4 h-4" /> Salvar
                  </button>
                </>
              ) : (
                <>
                  <button 
                    onClick={() => setIsEditing(true)}
                    className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-lg hover:bg-slate-50 transition-colors shadow-sm"
                  >
                    <Edit className="w-4 h-4" /> Editar Perfil
                  </button>
                  {lead.status === 'Convertido' ? (
                    <button 
                      onClick={() => setIsCreatingDeal(true)}
                      className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white text-sm font-bold rounded-lg hover:bg-emerald-700 transition-colors shadow-sm"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Criar Negócio
                    </button>
                  ) : (
                    <button 
                      onClick={() => {
                        const updated = {...lead, status: 'Convertido' as LeadStatus};
                        setLead(updated);
                        updateLead(lead.id, { status: 'Convertido' });
                        setIsCreatingDeal(true);
                      }}
                      className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white text-sm font-bold rounded-lg hover:bg-emerald-700 transition-colors shadow-sm"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Converter Lead
                    </button>
                  )}
                  <button className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors border border-transparent">
                    <MoreVertical className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Pipeline / Funnel Progress */}
        <div className="mt-6 mb-2 hidden sm:block">
          <div className="flex items-center justify-between relative max-w-5xl mx-auto px-4">
            <div className="absolute left-4 right-4 top-1/2 -translate-y-1/2 h-1 bg-slate-100 rounded-full z-0"></div>
            {PIPELINE_STAGES.map((stage, idx) => {
              const currentIdx = PIPELINE_STAGES.indexOf(lead.status);
              const isCompleted = idx <= currentIdx;
              const isCurrent = idx === currentIdx;
              
              return (
                <div 
                  key={stage} 
                  className={clsx(
                    "relative z-10 flex flex-col items-center gap-2 cursor-pointer group",
                    !isEditing && "hover:opacity-80"
                  )}
                  onClick={() => {
                    if (!isEditing) {
                      const updated = {...lead, status: stage};
                      setLead(updated);
                      updateLead(lead.id, { status: stage });
                    }
                  }}
                >
                  <div className={clsx(
                    "w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold border-4 transition-colors",
                    isCompleted ? "bg-indigo-600 border-indigo-600 text-white" : "bg-white border-slate-200 text-slate-400",
                    isCurrent && "ring-4 ring-indigo-100 border-indigo-600 bg-white text-indigo-600"
                  )}>
                    {isCompleted && !isCurrent ? <CheckCircle2 className="w-4 h-4" /> : idx + 1}
                  </div>
                  <span className={clsx(
                    "text-[10px] font-bold uppercase tracking-wider absolute -bottom-6 whitespace-nowrap",
                    isCurrent ? "text-indigo-700" : isCompleted ? "text-slate-700" : "text-slate-400"
                  )}>
                    {stage}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex-1 p-6 lg:p-8 pt-10">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 max-w-7xl mx-auto">
          
          {/* Left Column: Details */}
          <div className="lg:col-span-1 space-y-6">
            {/* Lead Assignment Card */}
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-24 h-24 bg-gradient-to-br from-indigo-50 to-transparent rounded-bl-full -z-0"></div>
              
              <h3 className="text-base font-bold text-slate-900 mb-6 relative z-10 flex items-center gap-2">
                <Users className="w-5 h-5 text-indigo-500" /> Corretor Responsável
              </h3>
              
              <div className="space-y-5 relative z-10">
                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Atribuído para</p>
                  {isEditing ? (
                    <select
                      value={lead.agentId || ""}
                      onChange={(e) => setLead({...lead, agentId: e.target.value || undefined})}
                      className="w-full text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">Não atribuído</option>
                      {agents.map(agent => (
                        <option key={agent.id} value={agent.id}>{agent.name}</option>
                      ))}
                    </select>
                  ) : (
                    <div className="flex items-center gap-3">
                      {lead.agentId ? (
                        <>
                          <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center text-sm font-bold text-indigo-700">
                            {agents.find(a => a.id === lead.agentId)?.name.charAt(0)}
                          </div>
                          <div>
                            <div className="text-sm font-bold text-slate-900">
                              {agents.find(a => a.id === lead.agentId)?.name}
                            </div>
                            <div className="text-xs text-slate-500">
                              {agents.find(a => a.id === lead.agentId)?.role}
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="text-sm font-medium text-slate-500 italic">Não atribuído</div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Contact Card */}
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-24 h-24 bg-gradient-to-br from-indigo-50 to-transparent rounded-bl-full -z-0"></div>
              
              <h3 className="text-base font-bold text-slate-900 mb-6 relative z-10 flex items-center gap-2">
                <Mail className="w-5 h-5 text-indigo-500" /> Informações de Contato
              </h3>
              
              <div className="space-y-5 relative z-10">
                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">E-mail Principal</p>
                  {isEditing ? (
                    <input 
                      type="email" 
                      value={lead.email}
                      onChange={(e) => setLead({...lead, email: e.target.value})}
                      className="w-full text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  ) : (
                    <p className="text-sm font-bold text-slate-900">{lead.email}</p>
                  )}
                </div>
                
                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Telefone / WhatsApp</p>
                  {isEditing ? (
                    <input 
                      type="tel" 
                      value={lead.phone}
                      onChange={(e) => {
                        let value = e.target.value.replace(/\D/g, "");
                        if (value.length > 11) value = value.slice(0, 11);
                        if (value.length > 10) {
                          value = value.replace(/^(\d{2})(\d{5})(\d{4})/, "($1) $2-$3");
                        } else if (value.length > 6) {
                          value = value.replace(/^(\d{2})(\d{4})(\d{0,4})/, "($1) $2-$3");
                        } else if (value.length > 2) {
                          value = value.replace(/^(\d{2})(\d{0,5})/, "($1) $2");
                        }
                        setLead({...lead, phone: value});
                      }}
                      className="w-full text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  ) : (
                    <p className="text-sm font-bold text-slate-900">{lead.phone}</p>
                  )}
                </div>
              </div>
              
              {!isEditing && (
                <div className="mt-6 flex gap-2 relative z-10">
                  <button className="flex-1 flex justify-center items-center gap-2 px-4 py-2.5 bg-[#25D366]/10 text-[#075E54] text-sm font-bold rounded-xl hover:bg-[#25D366]/20 transition-colors">
                    <MessageSquare className="w-4 h-4" /> WhatsApp
                  </button>
                  <button className="flex-1 flex justify-center items-center gap-2 px-4 py-2.5 bg-slate-100 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-200 transition-colors">
                    <Phone className="w-4 h-4" /> Ligar
                  </button>
                </div>
              )}
            </div>

            {/* Interest Card */}
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6">
              <h3 className="text-base font-bold text-slate-900 mb-6 flex items-center gap-2">
                <Building2 className="w-5 h-5 text-amber-500" /> Perfil e Interesse
              </h3>
              
              <div className="space-y-6">
                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Imóvel de Interesse Principal</p>
                  {isEditing ? (
                    <input 
                      type="text" 
                      value={lead.property}
                      onChange={(e) => setLead({...lead, property: e.target.value})}
                      className="w-full text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  ) : (
                    <div className="p-3 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/50 transition-all cursor-pointer group">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-slate-100 overflow-hidden shrink-0">
                          <img src="https://images.unsplash.com/photo-1689574666546-75e1036e55fb?auto=format&fit=crop&q=80&w=150" className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold text-slate-900 truncate group-hover:text-indigo-700 transition-colors">{lead.property}</p>
                          <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5"><LinkIcon className="w-3 h-3" /> Visualizar Imóvel</p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Orçamento Previsto</p>
                  {isEditing ? (
                    <input 
                      type="number" 
                      value={lead.budget}
                      onChange={(e) => setLead({...lead, budget: Number(e.target.value)})}
                      className="w-full text-lg font-black text-emerald-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  ) : (
                    <div className="flex items-center gap-2 text-2xl font-black text-slate-900">
                      <Wallet className="w-6 h-6 text-emerald-500" />
                      {formattedBudget}
                    </div>
                  )}
                </div>

                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Características Desejadas (Tags)</p>
                  <div className="flex flex-wrap gap-2">
                    {['Varanda Gourmet', 'Andar Alto', 'Aceita Pet'].map(tag => (
                      <span key={tag} className="px-2.5 py-1 bg-slate-100 text-slate-600 text-xs font-bold rounded-md border border-slate-200">
                        {tag}
                      </span>
                    ))}
                    {isEditing && (
                      <button className="px-2.5 py-1 bg-white text-indigo-600 text-xs font-bold rounded-md border border-dashed border-indigo-300 hover:bg-indigo-50">
                        + Adicionar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Timeline & Activity */}
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm flex flex-col h-full overflow-hidden">
              
              <div className="p-6 border-b border-slate-100 bg-slate-50/50">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold text-slate-900">Registro de Atividades</h3>
                  <button className="px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors shadow-sm flex items-center gap-2">
                    <Calendar className="w-4 h-4" />
                    Agendar Ação
                  </button>
                </div>

                {/* Quick Add Note */}
                <div className="relative">
                  <textarea 
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Registre uma anotação, ligação ou visita..."
                    className="w-full h-24 text-sm text-slate-700 bg-white border border-slate-200 rounded-xl p-4 pr-32 focus:ring-2 focus:ring-indigo-500 outline-none resize-none shadow-inner"
                  />
                  <button 
                    disabled={!noteText.trim() || isSubmittingNote}
                    onClick={handleAddNote}
                    className="absolute bottom-3 right-3 px-4 py-1.5 bg-indigo-600 text-white text-sm font-bold rounded-lg disabled:opacity-50 hover:bg-indigo-700 transition-colors"
                  >
                    {isSubmittingNote ? 'Salvando...' : 'Salvar Nota'}
                  </button>
                </div>
              </div>

              <div className="flex-1 p-6 relative bg-white">
                <div className="absolute left-8 top-6 bottom-6 w-0.5 bg-gradient-to-b from-indigo-100 via-slate-100 to-transparent z-0"></div>
                <div className="space-y-8 relative z-10">
                  {history.length > 0 ? (
                    history.map((event) => (
                      <div key={event.id} className="flex gap-4 items-start group">
                        <div className={clsx("w-10 h-10 rounded-full border-4 border-white flex items-center justify-center shrink-0 shadow-sm transition-transform group-hover:scale-110", event.bg, event.color)}>
                          <event.icon className="w-4 h-4" />
                        </div>
                        <div className="flex-1 pt-1.5">
                          <div className="flex items-baseline justify-between gap-4 mb-1">
                            <h4 className="text-sm font-bold text-slate-900">{event.title}</h4>
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                              <Clock className="w-3 h-3" /> {event.date}
                            </span>
                          </div>
                          {event.desc && (
                            <div className={clsx(
                              "mt-2 text-sm p-4 rounded-2xl shadow-sm border",
                              event.type === 'message' 
                                ? "bg-[#25D366]/5 border-[#25D366]/20 text-[#075E54] rounded-tl-sm" 
                                : "bg-slate-50 border-slate-100 text-slate-700"
                            )}>
                              {event.desc}
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-center text-slate-400 py-8 text-sm">
                      Nenhuma atividade registrada ainda.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

        </div>
      </div>
      {isCreatingDeal && (
        <EsteiraDealModal 
          onClose={() => {
            setIsCreatingDeal(false);
            navigate('/esteira');
          }}
          initialLeadId={lead.id}
          initialPropertyTitle={lead.property}
        />
      )}
    </div>
  );
}