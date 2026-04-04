import { MoreVertical, Mail, Phone, ExternalLink, Calendar, User, Building2, ShoppingBag, Key, Home } from "lucide-react";
import { useNavigate } from "react-router";
import { Lead } from "../data";
import { useCRM } from "../context/CRMContext";

interface ListViewProps {
  leads: Lead[];
}

const getLeadTypeDetails = (type?: string) => {
  switch (type) {
    case 'captacao': return { label: 'Captação', icon: Building2, color: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'compra_venda': return { label: 'Compra e Venda', icon: ShoppingBag, color: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'locacao': return { label: 'Locação', icon: Key, color: 'bg-purple-50 text-purple-700 border-purple-200' };
    default: return { label: 'Geral', icon: Home, color: 'bg-slate-50 text-slate-700 border-slate-200' };
  }
};

export function ListView({ leads }: ListViewProps) {
  const navigate = useNavigate();
  const { agents } = useCRM();

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden h-full flex flex-col">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase font-semibold text-slate-500 tracking-wider">
              <th className="px-6 py-4">Lead</th>
              <th className="px-6 py-4">Responsável</th>
              <th className="px-6 py-4">Contato</th>
              <th className="px-6 py-4">Interesse (Imóvel)</th>
              <th className="px-6 py-4">Orçamento (VGV)</th>
              <th className="px-6 py-4">Status</th>
              <th className="px-6 py-4">Data</th>
              <th className="px-6 py-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {leads.map((lead) => {
              const formattedBudget = new Intl.NumberFormat("pt-BR", {
                style: "currency",
                currency: "BRL",
                maximumFractionDigits: 0,
              }).format(lead.budget);

              const formattedDate = new Intl.DateTimeFormat("pt-BR", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              }).format(new Date(lead.date));

              const assignedAgent = agents.find(a => a.id === lead.agentId);

              return (
                <tr 
                  key={lead.id} 
                  onClick={() => navigate(`/leads/${lead.id}`)}
                  className="hover:bg-slate-50/50 transition-colors group cursor-pointer"
                >
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <img 
                        src={lead.avatar} 
                        alt={lead.name} 
                        className="w-10 h-10 rounded-full object-cover border border-slate-200"
                      />
                      <div>
                        <div className="font-semibold text-slate-900 group-hover:text-primary-600 transition-colors flex items-center gap-2">
                          {lead.name}
                          {(() => {
                            const { label, icon: Icon, color } = getLeadTypeDetails(lead.leadType);
                            return (
                              <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${color}`}>
                                <Icon className="w-3 h-3 mr-1" />
                                {label}
                              </span>
                            );
                          })()}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">Ref: {lead.displayId || lead.id.substring(0, 8)}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    {assignedAgent ? (
                      <div className="flex items-center gap-2">
                        {assignedAgent.avatar ? (
                          <img 
                            src={assignedAgent.avatar} 
                            alt={assignedAgent.name} 
                            className="w-6 h-6 rounded-full object-cover border border-slate-200"
                          />
                        ) : (
                          <div className="w-6 h-6 rounded-full bg-primary-100 flex items-center justify-center text-xs font-bold text-primary-700">
                            {assignedAgent.name.charAt(0)}
                          </div>
                        )}
                        <span className="text-sm text-slate-700 font-medium">{assignedAgent.name}</span>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400 italic">Não atribuído</span>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex flex-col gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center text-sm text-slate-600 hover:text-primary-600 cursor-pointer">
                        <Mail className="w-3.5 h-3.5 mr-2 text-slate-400" />
                        {lead.email}
                      </div>
                      <div className="flex items-center text-sm text-slate-600 hover:text-primary-600 cursor-pointer">
                        <Phone className="w-3.5 h-3.5 mr-2 text-slate-400" />
                        {lead.phone}
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center text-sm text-slate-800 font-medium">
                      {lead.property}
                      <ExternalLink className="w-3.5 h-3.5 ml-2 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer hover:text-primary-600" />
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="text-sm font-semibold text-slate-900">
                      {formattedBudget}
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium border
                      ${lead.status === 'Novo' ? 'bg-primary-50 text-primary-700 border-primary-200' :
                        lead.status === 'Em Atendimento' ? 'bg-primary-50 text-primary-700 border-primary-200' :
                        lead.status === 'Qualificado' ? 'bg-cyan-50 text-cyan-700 border-cyan-200' :
                        lead.status === 'Visita Agendada' ? 'bg-purple-50 text-purple-700 border-purple-200' :
                        lead.status === 'Em Negociação' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                        lead.status === 'Proposta Enviada' ? 'bg-orange-50 text-orange-700 border-orange-200' :
                        lead.status === 'Convertido' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                        'bg-rose-50 text-rose-700 border-rose-200'
                      }
                    `}>
                      <span className={`w-1.5 h-1.5 rounded-full mr-1.5
                        ${lead.status === 'Novo' ? 'bg-primary-500' :
                          lead.status === 'Em Atendimento' ? 'bg-primary-500' :
                          lead.status === 'Qualificado' ? 'bg-cyan-500' :
                          lead.status === 'Visita Agendada' ? 'bg-purple-500' :
                          lead.status === 'Em Negociação' ? 'bg-amber-500' :
                          lead.status === 'Proposta Enviada' ? 'bg-orange-500' :
                          lead.status === 'Convertido' ? 'bg-emerald-500' :
                          'bg-rose-500'
                        }
                      `}></span>
                      {lead.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center text-sm text-slate-600">
                      <Calendar className="w-4 h-4 mr-2 text-slate-400" />
                      {formattedDate}
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right">
                    <button 
                      onClick={(e) => { e.stopPropagation(); }}
                      className="p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-900 rounded-lg transition-colors"
                    >
                      <MoreVertical className="w-5 h-5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      
      {/* Pagination Footer */}
      <div className="mt-auto px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
        <span className="text-sm text-slate-500">
          Mostrando <span className="font-medium text-slate-900">1</span> até <span className="font-medium text-slate-900">{leads.length}</span> de <span className="font-medium text-slate-900">{leads.length}</span> leads
        </span>
        <div className="flex gap-2">
          <button className="px-3 py-1.5 border border-slate-200 text-sm font-medium rounded-lg text-slate-400 bg-white cursor-not-allowed">Anterior</button>
          <button className="px-3 py-1.5 border border-slate-200 text-sm font-medium rounded-lg text-slate-700 bg-white hover:bg-slate-50 transition-colors">Próxima</button>
        </div>
      </div>
    </div>
  );
}
