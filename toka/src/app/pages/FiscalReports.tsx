import React from "react";
import { 
  FileText, 
  Receipt, 
  DollarSign, 
  AlertCircle, 
  Calendar, 
  History, 
  Download, 
  CheckCircle2, 
  FileCode,
  ArrowRight
} from "lucide-react";
import { clsx } from "clsx";

export function FiscalReports() {
  return (
    <div className="flex flex-col h-full bg-slate-50/50 dark:bg-slate-900 font-sans overflow-hidden">
      {/* Header */}
      <div className="flex-none px-6 lg:px-8 py-6 border-b border-slate-200 bg-white sticky top-0 z-10">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Relatórios Fiscais</h1>
              <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-full border border-indigo-100">Ano 2026</span>
            </div>
            <p className="text-sm text-slate-500">
              Geração e gerenciamento de documentos e declarações fiscais obrigatórias para administradoras de imóveis e proprietários
            </p>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6 lg:p-8 space-y-8">
        {/* Alert Banner */}
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
          <p className="text-sm text-amber-800 font-medium">
            <span className="font-bold">Atenção:</span> A DIMOB deve ser entregue até o último dia útil de fevereiro. Não deixe para a última hora!
          </p>
        </div>

        {/* Action Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* DIMOB Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden hover:border-indigo-300 transition-colors">
            <div className="p-6 flex-1 flex flex-col">
              <div className="flex justify-between items-start mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-indigo-50 flex items-center justify-center text-indigo-600">
                    <FileText className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">DIMOB</h2>
                    <p className="text-xs text-slate-500 font-medium">Declaração de Atividades Imobiliárias</p>
                  </div>
                </div>
                <span className="px-2 py-1 bg-slate-100 text-slate-600 text-[10px] font-bold rounded uppercase tracking-wider">Disponível</span>
              </div>
              <p className="text-sm text-slate-600 flex-1">
                Gerar arquivo para envio à Receita Federal com informações sobre aluguéis recebidos e pagos durante o ano-calendário.
              </p>
              <div className="mt-6 flex items-center gap-4 text-xs font-medium text-slate-500">
                <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> Frequência: Anual</span>
              </div>
            </div>
            <div className="p-4 bg-slate-50 border-t border-slate-100">
              <button className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 text-white text-sm font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-sm">
                <Download className="w-4 h-4" /> Gerar DIMOB
              </button>
            </div>
          </div>

          {/* NFS-e Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden hover:border-emerald-300 transition-colors">
            <div className="p-6 flex-1 flex flex-col">
              <div className="flex justify-between items-start mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600">
                    <Receipt className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">Nota Fiscal de Serviço</h2>
                    <p className="text-xs text-slate-500 font-medium">NFS-e de administração</p>
                  </div>
                </div>
                <span className="px-2 py-1 bg-slate-100 text-slate-600 text-[10px] font-bold rounded uppercase tracking-wider">Disponível</span>
              </div>
              <p className="text-sm text-slate-600 flex-1">
                Emitir nota fiscal dos serviços de administração de imóveis prestados aos proprietários conforme legislação municipal.
              </p>
              <div className="mt-6 flex items-center gap-4 text-xs font-medium text-slate-500">
                <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> Frequência: Mensal</span>
              </div>
            </div>
            <div className="p-4 bg-slate-50 border-t border-slate-100">
              <button className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-emerald-200 text-emerald-700 text-sm font-bold rounded-xl hover:bg-emerald-50 transition-colors shadow-sm">
                <ArrowRight className="w-4 h-4" /> Ir para Emissão
              </button>
            </div>
          </div>

          {/* Informe de Rendimentos Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden hover:border-amber-300 transition-colors">
            <div className="p-6 flex-1 flex flex-col">
              <div className="flex justify-between items-start mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-amber-50 flex items-center justify-center text-amber-600">
                    <DollarSign className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">Informe de Rendimentos</h2>
                    <p className="text-xs text-slate-500 font-medium">Para proprietários</p>
                  </div>
                </div>
                <span className="px-2 py-1 bg-slate-100 text-slate-600 text-[10px] font-bold rounded uppercase tracking-wider">Disponível</span>
              </div>
              <p className="text-sm text-slate-600 flex-1">
                Comprovante anual de rendimentos recebidos para Declaração de Imposto de Renda dos proprietários locadores.
              </p>
              <div className="mt-6 flex items-center gap-4 text-xs font-medium text-slate-500">
                <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> Frequência: Anual</span>
              </div>
            </div>
            <div className="p-4 bg-slate-50 border-t border-slate-100">
              <button className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-amber-200 text-amber-700 text-sm font-bold rounded-xl hover:bg-amber-50 transition-colors shadow-sm">
                <Download className="w-4 h-4" /> Gerar Informes
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Calendário Fiscal */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
            <div className="flex items-center gap-3 mb-6">
              <Calendar className="w-5 h-5 text-indigo-600" />
              <div>
                <h2 className="text-lg font-bold text-slate-900">Calendário Fiscal</h2>
                <p className="text-xs text-slate-500 mt-0.5">Próximos prazos e vencimentos importantes</p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="bg-indigo-50/50 border border-indigo-100 rounded-xl p-4 flex items-center justify-between">
                <div className="flex items-start gap-3">
                  <FileCode className="w-5 h-5 text-indigo-500 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">DIMOB 2026</h3>
                    <p className="text-xs text-slate-500 mt-0.5">Entrega da declaração anual</p>
                    <p className="text-xs font-medium text-indigo-700 mt-1">Prazo: 28/02/2027</p>
                  </div>
                </div>
                <span className="px-2.5 py-1 bg-indigo-100 text-indigo-700 text-[10px] font-bold rounded uppercase tracking-wider">Futuro</span>
              </div>

              <div className="bg-rose-50 border border-rose-100 rounded-xl p-4 flex items-center justify-between">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-rose-500 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">NFS-e Março</h3>
                    <p className="text-xs text-slate-500 mt-0.5">Emissão mensal de notas fiscais</p>
                    <p className="text-xs font-medium text-rose-700 mt-1">Prazo: 05/04/2026</p>
                  </div>
                </div>
                <span className="px-2.5 py-1 bg-rose-600 text-white text-[10px] font-bold rounded uppercase tracking-wider">Próximo</span>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-center justify-between">
                <div className="flex items-start gap-3">
                  <DollarSign className="w-5 h-5 text-slate-500 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Informe de Rendimentos</h3>
                    <p className="text-xs text-slate-500 mt-0.5">Disponível após fechamento anual</p>
                    <p className="text-xs font-medium text-slate-700 mt-1">Prazo: 28/02/2027</p>
                  </div>
                </div>
                <span className="px-2.5 py-1 bg-slate-200 text-slate-600 text-[10px] font-bold rounded uppercase tracking-wider">Futuro</span>
              </div>
            </div>
          </div>

          {/* Histórico de Relatórios */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <History className="w-5 h-5 text-indigo-600" />
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Histórico de Relatórios</h2>
                  <p className="text-xs text-slate-500 mt-0.5">Últimos relatórios gerados</p>
                </div>
              </div>
              <button className="text-sm font-bold text-indigo-600 hover:text-indigo-700 transition-colors">
                Ver todos
              </button>
            </div>

            <div className="space-y-3">
              {[
                { tag: 'NFS-e', name: 'nfse-2026-03-001.pdf', date: '01 de março de 2026', tagColor: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
                { tag: 'Informe', name: 'informe-rendimentos-2025.pdf', date: '10 de dezembro de 2025', tagColor: 'bg-amber-50 text-amber-700 border-amber-200' },
                { tag: 'DIMOB', name: 'dimob-2025.txt', date: '20 de fevereiro de 2026', tagColor: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
                { tag: 'NFS-e', name: 'nfse-2026-02-001.pdf', date: '01 de fevereiro de 2026', tagColor: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
              ].map((item, index) => (
                <div key={index} className="flex items-center justify-between p-3 border border-slate-100 rounded-xl hover:bg-slate-50 transition-colors group">
                  <div className="flex items-center gap-4">
                    <span className={clsx("px-2 py-1 text-[10px] font-bold rounded-md border min-w-[56px] text-center", item.tagColor)}>
                      {item.tag}
                    </span>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 group-hover:text-indigo-600 transition-colors cursor-pointer">{item.name}</h4>
                      <p className="text-xs text-slate-500">{item.date}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-slate-400">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <button className="p-2 hover:bg-indigo-50 hover:text-indigo-600 rounded-lg transition-colors" title="Baixar arquivo">
                      <Download className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}