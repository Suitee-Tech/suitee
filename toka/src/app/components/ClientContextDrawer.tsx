import React, { useState, useEffect } from 'react';
import { clsx } from 'clsx';
import api, { unwrapApiData } from '../services/api';
import { User, Briefcase, FileText, MessageSquare, Clock, Calendar, CheckCircle2, Wallet, Ticket, X } from 'lucide-react';
import { usePermissionsContext } from '../../lib/permissions/PermissionsContext';

export const ClientContextDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  clientId: string;
}> = ({ open, onClose, clientId }) => {
  const [activeTab, setActiveTab] = useState('resumo');
  const [summary, setSummary] = useState<any>(null);
  const [tabData, setTabData] = useState<Record<string, any>>({});
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [loadingTab, setLoadingTab] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { can, isLoading: permsLoading } = usePermissionsContext();

  useEffect(() => {
    if (open && clientId) {
      setError(null);
      setActiveTab('resumo');
      setTabData({});
      setLoadingSummary(true);
      api.get(`/customers/${clientId}/summary`)
        .then(res => {
          setSummary(unwrapApiData(res));
        })
        .catch(err => {
          console.error("Error fetching client summary:", err);
          setSummary(null);
          setError('Não foi possível carregar os dados.');
        })
        .finally(() => setLoadingSummary(false));
    }
  }, [open, clientId]);

  useEffect(() => {
    if (!open || !clientId) return;
    if (activeTab === 'resumo') return;
    if (tabData[activeTab]) return;

    const endpoints: Record<string, string> = {
      dados: `/customers/${clientId}`,
      leads: `/customers/${clientId}/leads`,
      deals: `/customers/${clientId}/deals?limit=50&offset=0`,
      finance: `/customers/${clientId}/charges?limit=50&offset=0`,
      visits: `/customers/${clientId}/appointments?limit=50&offset=0`,
      tickets: `/customers/${clientId}/tickets?limit=50&offset=0`,
    };
    const url = endpoints[activeTab];
    if (!url) return;

    setLoadingTab(true);
    api.get(url)
      .then(res => {
        setTabData(prev => ({ ...prev, [activeTab]: unwrapApiData(res) }));
      })
      .catch(err => {
        console.error("Error fetching client tab:", err);
        setTabData(prev => ({ ...prev, [activeTab]: { __error: true } }));
      })
      .finally(() => setLoadingTab(false));
  }, [open, clientId, activeTab, tabData]);

  if (!open) return null;

  const allTabs = [
    { id: 'resumo', label: 'Resumo', icon: User, permission: 'customers:read' },
    { id: 'dados', label: 'Dados', icon: User, permission: 'customers:read' },
    { id: 'leads', label: 'Leads', icon: User, permission: 'leads:read' },
    { id: 'deals', label: 'Negócios', icon: Briefcase, permission: 'deals:read' },
    { id: 'finance', label: 'Financeiro', icon: Wallet, permission: 'charges:read' },
    { id: 'visits', label: 'Visitas', icon: Calendar, permission: 'leads:read' },
    { id: 'tickets', label: 'Tickets', icon: Ticket, permission: 'tickets:read' },
    { id: 'docs', label: 'Docs', icon: FileText, permission: 'documents:read' },
    { id: 'messages', label: 'Mensagens', icon: MessageSquare, permission: 'module:crm' },
    { id: 'timeline', label: 'Timeline', icon: Clock, permission: 'module:crm' },
  ] as const;

  const tabs = allTabs.filter(t => t.permission === 'customers:read' || can(t.permission));
  const customerName = summary?.customer?.name || summary?.customer?.email || clientId;

  return (
    <div className="fixed inset-0 z-[100] flex justify-end">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity" onClick={onClose} />
      <div className="w-full max-w-2xl bg-white h-full shadow-2xl relative flex flex-col animate-in slide-in-from-right duration-300">

        <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Perfil 360° do Cliente</h2>
            <p className="text-sm text-gray-500 mt-1">{customerName}</p>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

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

        <div className="p-6 overflow-y-auto flex-1 bg-gray-50">
          {permsLoading ? (
            <div className="flex items-center justify-center h-40">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
            </div>
          ) : !can('customers:read') ? (
            <div className="bg-white p-8 rounded-xl shadow-sm border border-gray-100 text-center">
              <h3 className="text-lg font-bold text-gray-900">Acesso negado</h3>
              <p className="text-gray-500 mt-1">Você não tem permissão para visualizar clientes.</p>
            </div>
          ) : loadingSummary ? (
            <div className="flex items-center justify-center h-40">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
            </div>
          ) : error ? (
            <div className="text-center text-gray-500 mt-10">{error}</div>
          ) : summary ? (
            <div className="space-y-6">
              {activeTab === 'resumo' && (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <div className="text-gray-500 text-sm mb-1 flex items-center gap-2"><User className="w-4 h-4" /> Leads</div>
                    <div className="text-2xl font-bold text-gray-900">{summary.leads || 0}</div>
                  </div>
                  <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <div className="text-gray-500 text-sm mb-1 flex items-center gap-2"><Briefcase className="w-4 h-4" /> Negócios</div>
                    <div className="text-2xl font-bold text-gray-900">{summary.deals || 0}</div>
                  </div>
                  <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <div className="text-gray-500 text-sm mb-1 flex items-center gap-2"><Ticket className="w-4 h-4" /> Tickets</div>
                    <div className="text-2xl font-bold text-gray-900">{summary.tickets_count || 0}</div>
                  </div>
                  <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <div className="text-gray-500 text-sm mb-1 flex items-center gap-2"><Wallet className="w-4 h-4" /> Cobranças Abertas</div>
                    <div className="text-2xl font-bold text-red-600">
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(summary.open_charges || 0)}
                    </div>
                  </div>
                  <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <div className="text-gray-500 text-sm mb-1 flex items-center gap-2"><MessageSquare className="w-4 h-4" /> Mensagens Não Lidas</div>
                    <div className="text-2xl font-bold text-gray-900">{summary.unread_messages || 0}</div>
                  </div>
                  <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <div className="text-gray-500 text-sm mb-1 flex items-center gap-2"><Calendar className="w-4 h-4" /> Próxima Visita</div>
                    <div className="text-sm font-bold text-gray-900 mt-2">
                      {summary.next_visit ? new Date(summary.next_visit).toLocaleDateString('pt-BR') : 'Nenhuma agendada'}
                    </div>
                  </div>
                </div>
              )}

              {activeTab !== 'resumo' && (
                <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
                  {loadingTab ? (
                    <div className="flex items-center justify-center h-32">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                    </div>
                  ) : tabData[activeTab]?.__error ? (
                    <div className="text-center text-gray-500 py-10">Não foi possível carregar os dados.</div>
                  ) : activeTab === 'dados' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <div className="text-xs font-bold text-gray-500 uppercase tracking-wider">Nome</div>
                        <div className="text-sm font-semibold text-gray-900 mt-1">{(tabData.dados?.primary_lead?.name || summary.customer?.name) ?? '-'}</div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-gray-500 uppercase tracking-wider">Email</div>
                        <div className="text-sm font-semibold text-gray-900 mt-1">{(tabData.dados?.primary_lead?.email || summary.customer?.email) ?? '-'}</div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-gray-500 uppercase tracking-wider">Telefone</div>
                        <div className="text-sm font-semibold text-gray-900 mt-1">{(tabData.dados?.primary_lead?.phone || summary.customer?.phone) ?? '-'}</div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-gray-500 uppercase tracking-wider">Role</div>
                        <div className="text-sm font-semibold text-gray-900 mt-1">{(tabData.dados?.primary_lead?.role || summary.customer?.role) ?? '-'}</div>
                      </div>
                      <div className="md:col-span-2">
                        <div className="text-xs font-bold text-gray-500 uppercase tracking-wider">Account ID</div>
                        <div className="text-sm font-semibold text-gray-900 mt-1">{tabData.dados?.account_id || summary.customer?.account_id || '-'}</div>
                      </div>
                    </div>
                  ) : activeTab === 'leads' ? (
                    <div className="space-y-3">
                      {(tabData.leads || []).length === 0 ? (
                        <div className="text-center text-gray-500 py-10">Nenhum lead encontrado.</div>
                      ) : (
                        (tabData.leads || []).map((l: any) => (
                          <div key={l.id} className="p-4 rounded-lg border border-gray-100 bg-gray-50 flex items-center justify-between">
                            <div>
                              <div className="text-sm font-bold text-gray-900">{l.name}</div>
                              <div className="text-xs text-gray-500 mt-1">{l.email} · {l.phone}</div>
                            </div>
                            <div className="text-xs text-gray-500">{l.display_id || l.id}</div>
                          </div>
                        ))
                      )}
                    </div>
                  ) : activeTab === 'deals' ? (
                    <div className="space-y-3">
                      {(tabData.deals || []).length === 0 ? (
                        <div className="text-center text-gray-500 py-10">Nenhum negócio encontrado.</div>
                      ) : (
                        (tabData.deals || []).map((d: any) => (
                          <div key={d.id} className="p-4 rounded-lg border border-gray-100 bg-gray-50 flex items-center justify-between">
                            <div>
                              <div className="text-sm font-bold text-gray-900">{d.display_id || d.id}</div>
                              <div className="text-xs text-gray-500 mt-1">{d.type} · {d.status}</div>
                            </div>
                            <div className="text-sm font-bold text-gray-900">
                              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(d.value || 0)}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  ) : activeTab === 'finance' ? (
                    <div className="space-y-3">
                      {(tabData.finance || []).length === 0 ? (
                        <div className="text-center text-gray-500 py-10">Nenhuma cobrança encontrada.</div>
                      ) : (
                        (tabData.finance || []).map((ch: any) => (
                          <div key={ch.id} className="p-4 rounded-lg border border-gray-100 bg-gray-50 flex items-center justify-between">
                            <div>
                              <div className="text-sm font-bold text-gray-900">{ch.description || ch.id}</div>
                              <div className="text-xs text-gray-500 mt-1">{ch.status} · {ch.due_date ? new Date(ch.due_date).toLocaleDateString('pt-BR') : '-'}</div>
                            </div>
                            <div className="text-sm font-bold text-gray-900">
                              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(ch.total_amount || 0)}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  ) : activeTab === 'visits' ? (
                    <div className="space-y-3">
                      {(tabData.visits || []).length === 0 ? (
                        <div className="text-center text-gray-500 py-10">Nenhuma visita encontrada.</div>
                      ) : (
                        (tabData.visits || []).map((a: any) => (
                          <div key={a.id} className="p-4 rounded-lg border border-gray-100 bg-gray-50 flex items-center justify-between">
                            <div>
                              <div className="text-sm font-bold text-gray-900">{a.title || a.type}</div>
                              <div className="text-xs text-gray-500 mt-1">{a.date} {a.time} · {a.status}</div>
                            </div>
                            <div className="text-xs text-gray-500">{a.property || '-'}</div>
                          </div>
                        ))
                      )}
                    </div>
                  ) : activeTab === 'tickets' ? (
                    <div className="space-y-3">
                      {(tabData.tickets || []).length === 0 ? (
                        <div className="text-center text-gray-500 py-10">Nenhum ticket encontrado.</div>
                      ) : (
                        (tabData.tickets || []).map((t: any) => (
                          <div key={t.id} className="p-4 rounded-lg border border-gray-100 bg-gray-50 flex items-center justify-between">
                            <div>
                              <div className="text-sm font-bold text-gray-900">{t.subject || t.id}</div>
                              <div className="text-xs text-gray-500 mt-1">{t.status} · {t.priority}</div>
                            </div>
                            <div className="text-xs text-gray-500">{t.created_at ? new Date(t.created_at).toLocaleDateString('pt-BR') : '-'}</div>
                          </div>
                        ))
                      )}
                    </div>
                  ) : (
                    <div className="text-center text-gray-500 py-10">
                      <div className="mx-auto w-12 h-12 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mb-3">
                        <Clock className="w-6 h-6" />
                      </div>
                      <h3 className="text-lg font-bold text-gray-900">Em Desenvolvimento</h3>
                      <p className="text-gray-500 mt-1">Esta aba será integrada em breve.</p>
                    </div>
                  )}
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
