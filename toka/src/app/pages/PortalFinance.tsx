import { useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, QrCode, FileText } from "lucide-react";
import { clsx } from "clsx";

interface Bill {
  id: string;
  title: string;
  dueDate: string;
  amount: string;
  status: "OPEN" | "PAID";
}

const MOCK_BILLS: Bill[] = [
  { id: "1", title: "Aluguel Abril 2026", dueDate: "05/04/2026", amount: "2.800,00", status: "OPEN" },
  { id: "2", title: "Aluguel Março 2026", dueDate: "05/03/2026", amount: "2.800,00", status: "PAID" },
  { id: "3", title: "Aluguel Fevereiro 2026", dueDate: "05/02/2026", amount: "2.800,00", status: "PAID" },
  { id: "4", title: "Aluguel Janeiro 2026", dueDate: "05/01/2026", amount: "2.800,00", status: "PAID" },
];

export function PortalFinance() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<"ALL" | "OPEN" | "PAID">("ALL");

  const filteredBills = MOCK_BILLS.filter(bill => {
    if (filter === "OPEN") return bill.status === "OPEN";
    if (filter === "PAID") return bill.status === "PAID";
    return true;
  });

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-[#fafafa] px-5 pt-8 pb-4 flex items-center gap-4">
        <button onClick={() => navigate("/portal")} className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 transition-colors hover:bg-slate-200">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-[22px] font-bold text-slate-800 tracking-tight">Financeiro</h1>
      </header>

      {/* Next Due Card */}
      <section className="px-5 mt-2">
        <div className="bg-[#1f232b] rounded-3xl p-6 shadow-md text-white">
          <p className="text-[13px] text-slate-400 font-medium mb-1">Próximo vencimento</p>
          <h2 className="text-[36px] font-bold tracking-tight leading-tight mb-1">R$ 2.800,00</h2>
          <p className="text-[14px] text-slate-400 mb-6">Vence em 5 dias — 05/04/2026</p>
          
          <div className="flex gap-3">
            <button className="flex-1 flex items-center justify-center gap-2 py-3 bg-white/10 hover:bg-white/20 rounded-xl text-sm font-semibold transition-colors">
              <QrCode className="w-4 h-4" />
              Pagar via PIX
            </button>
            <button className="flex-1 flex items-center justify-center gap-2 py-3 bg-white/10 hover:bg-white/20 rounded-xl text-sm font-semibold transition-colors">
              <FileText className="w-4 h-4" />
              Ver boleto
            </button>
          </div>
        </div>
      </section>

      {/* Filters */}
      <div className="flex items-center gap-2 mt-8 px-5">
        <button
          onClick={() => setFilter("OPEN")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            filter === "OPEN"
              ? "bg-[#1f232b] text-white"
              : "bg-white border border-slate-100 text-slate-500"
          )}
        >
          Em aberto
        </button>
        <button
          onClick={() => setFilter("PAID")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            filter === "PAID"
              ? "bg-[#1f232b] text-white"
              : "bg-white border border-slate-100 text-slate-500"
          )}
        >
          Pagos
        </button>
        <button
          onClick={() => setFilter("ALL")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            filter === "ALL"
              ? "bg-[#1f232b] text-white"
              : "bg-white border border-slate-100 text-slate-500"
          )}
        >
          Todos
        </button>
      </div>

      {/* List */}
      <section className="px-5 mt-6 space-y-4">
        {filteredBills.map((bill) => (
          <div key={bill.id} className="bg-white border border-slate-100 rounded-3xl p-5 shadow-sm">
            <div className="flex items-start justify-between mb-3">
              <div>
                <h3 className="text-[15px] font-bold text-slate-800">{bill.title}</h3>
                <p className="text-[13px] text-slate-500 mt-0.5">Vencimento: {bill.dueDate}</p>
              </div>
              <span className={clsx(
                "px-2.5 py-1 rounded-md text-[11px] font-semibold tracking-wide",
                bill.status === "OPEN" ? "bg-slate-100 text-slate-600" : "bg-slate-100 text-slate-600"
              )}>
                {bill.status === "OPEN" ? "Em aberto" : "Pago"}
              </span>
            </div>
            
            <p className="text-[18px] font-bold text-slate-800 mb-4">R$ {bill.amount}</p>
            
            <div className="flex items-center gap-4">
              <button className="text-[13px] font-bold text-emerald-500 hover:text-emerald-600">2ª via</button>
              <button className="text-[13px] font-bold text-emerald-500 hover:text-emerald-600">Comprovante</button>
              <button className="text-[13px] font-bold text-emerald-500 hover:text-emerald-600">PIX</button>
            </div>
          </div>
        ))}
      </section>

      <div className="h-4" />
    </div>
  );
}