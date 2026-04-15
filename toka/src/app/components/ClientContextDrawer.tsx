import React, { useState, useEffect } from 'react';
import { clsx } from 'clsx';
import api, { unwrapApiData } from '../services/api';
import { User, Briefcase, FileText, MessageSquare, Clock, Calendar, CheckCircle2, Wallet, Ticket, X } from 'lucide-react';

export const ClientContextDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  clientId: string;
}> = ({ open, onClose, clientId }) => {
  const [activeTab, setActiveTab] = useState('resumo');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open && clientId) {
      setLoading(true);
      // Fetching the 360° summary
      api.get(`/customers/${clientId}/summary`)
        .then(res => {
          setData(unwrapApiData(res));
        })
        .catch(err => {
          console.error("Error fetching client summary:", err);
        })
        .finally(() => setLoading(false));
    }
  }, [open, clientId]);

  if (!open) return null;

  const tabs = [
    { id: 'resumo', label: 'Resumo', icon: User },
    { id: 'leads', label: 'Leads', icon: User },
    { id: 'deals', label: 'Negócios', icon: Briefcase },
    { id: 'finance', label: 'Financeiro', icon: Wallet },
    { id: 'visits', label: 'Visitas', icon: Calendar },
    { id: 'tickets', label: 'Tickets', icon: Ticket },
    { id: 'docs', label: 'Docs', icon: FileText },
    { id: 'messages', label: 'Mensagens', icon: MessageSquare },
    { id: 'timeline', label: 'Timeline', icon: Clock },
  ];

  return (
    <div className="fixed inset-0 z-[100] flex justify-end">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity" onClick={onClose} />
      <div className="w-full max-w-2xl bg-white h-full shadow-2xl relative flex flex-col animate-in slide-in-from-right duration-300">
        
        {/* Header */}
        <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Perfil 360° do Cliente</h2>
            <p className="text-sm text-gray-500 mt-1">ID: {clientId}</p>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 border-b border-gray-100 flex overflow-x-auto no-scrollbar bg-white">
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={clsx(
                "flex items-center gap-2 py-4 px-4 border-b-2 text-sm font-medium whitespace-nowrap transition-colors",
                activeTab === tab.id
                  ? "border-blue-600 text-blue-600"
                  : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
              )}
            >
              <tab.icon className="w-4 h-4" />
              {tab.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto flex-1 bg-gray-50">
          {loading ? (
            <div className="flex items-center justify-center h-40">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
            </div>
          ) : data ? (
            <div className="space-y-6">
              {activeTab === 'resumo' && (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <div className="text-gray-500 text-sm mb-1 flex items-center gap-2"><User className="w-4 h-4" /> Leads Ativos</div>
                    <div className="text-2xl font-bold text-gray-900">{data.leads || 0}</div>
                  </div>
                  <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <div className="text-gray-500 text-sm mb-1 flex items-center gap-2"><Briefcase className="w-4 h-4" /> Negócios</div>
                    <div className="text-2xl font-bold text-gray-900">{data.deals || 0}</div>
                  </div>
                  <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <div className="text-gray-500 text-sm mb-1 flex items-center gap-2"><Ticket className="w-4 h-4" /> Tickets</div>
                    <div className="text-2xl font-bold text-gray-900">{data.tickets_count || 0}</div>
                  </div>
                  <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <div className="text-gray-500 text-sm mb-1 flex items-center gap-2"><Wallet className="w-4 h-4" /> Cobranças Abertas</div>
                    <div className="text-2xl font-bold text-red-600">
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(data.open_charges || 0)}
                    </div>
                  </div>
                  <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <div className="text-gray-500 text-sm mb-1 flex items-center gap-2"><MessageSquare className="w-4 h-4" /> Mensagens Não Lidas</div>
                    <div className="text-2xl font-bold text-gray-900">{data.unread_messages || 0}</div>
                  </div>
                  <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <div className="text-gray-500 text-sm mb-1 flex items-center gap-2"><Calendar className="w-4 h-4" /> Próxima Visita</div>
                    <div className="text-sm font-bold text-gray-900 mt-2">
                      {data.next_visit ? new Date(data.next_visit).toLocaleDateString('pt-BR') : 'Nenhuma agendada'}
                    </div>
                  </div>
                </div>
              )}
              {activeTab !== 'resumo' && (
                <div className="bg-white p-8 rounded-xl shadow-sm border border-gray-100 text-center">
                  <div className="mx-auto w-12 h-12 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mb-3">
                    <Clock className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg font-bold text-gray-900">Em Desenvolvimento</h3>
                  <p className="text-gray-500 mt-1">Esta aba ({activeTab}) será integrada em breve com as respectivas APIs de serviço.</p>
                </div>
              )}
            </div>
          ) : (
            <div className="text-center text-gray-500 mt-10">Não foi possível carregar os dados.</div>
          )}
        </div>
      </div>
    </div>
  );
};
