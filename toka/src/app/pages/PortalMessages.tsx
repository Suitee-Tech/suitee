import { useEffect, useMemo, useState } from "react";
import { DealDTO } from "../services/deal.service";
import { portalService, PortalCharge } from "../services/portal.service";

type ChatMessage = {
  id: string;
  role: "assistant" | "user";
  content: string;
};

function formatCurrencyBRL(value: number) {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatDateBR(dateStr: string) {
  try {
    return new Date(dateStr).toLocaleDateString("pt-BR");
  } catch {
    return dateStr;
  }
}

function pickNextCharge(charges: PortalCharge[]) {
  const open = charges.filter((c) => c.status === "PENDING" || c.status === "OVERDUE");
  if (open.length === 0) return null;
  return open.reduce((prev, curr) => (new Date(prev.due_date) < new Date(curr.due_date) ? prev : curr));
}

export function PortalMessages() {
  const [deals, setDeals] = useState<DealDTO[]>([]);
  const [activeDeal, setActiveDeal] = useState<DealDTO | null>(null);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "m1",
      role: "assistant",
      content: "Olá! Sou a assistente da Suitee. Posso ajudar com seu imóvel, contrato, pagamentos e chamados. O que você precisa?",
    },
  ]);
  const [isTyping, setIsTyping] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const d = await portalService.getDeals();
        const list = Array.isArray(d) ? d : [];
        setDeals(list);
        const open = list.find((x) => x.status !== "CONVERTED" && x.status !== "CANCELLED") || list[0] || null;
        setActiveDeal(open);
      } catch {
        setDeals([]);
        setActiveDeal(null);
      }
    })();
  }, []);

  const quickActions = useMemo(
    () => [
      { label: "Qual o status do meu contrato?", text: "Qual o status do meu contrato?" },
      { label: "Quando vence meu boleto?", text: "Quando vence meu boleto?" },
      { label: "Tenho uma dúvida sobre o imóvel", text: "Tenho uma dúvida sobre o imóvel" },
    ],
    []
  );

  const answer = async (text: string) => {
    const dealId = activeDeal?.id;
    const lower = text.toLowerCase();

    if (!dealId) {
      return "Não encontrei nenhum negócio ativo para esta conta. Se você recebeu um convite, tente entrar com o mesmo e-mail do convite.";
    }

    if (lower.includes("boleto") || lower.includes("venc") || lower.includes("pix")) {
      const charges = await portalService.getDealCharges(dealId);
      const next = pickNextCharge(Array.isArray(charges) ? charges : []);
      if (!next) return "Você não tem cobranças em aberto no momento.";
      const amount = next.total_amount || next.amount;
      if (next.payment_url) {
        return `Seu próximo vencimento é em ${formatDateBR(next.due_date)} no valor de ${formatCurrencyBRL(amount)}. Você pode pagar aqui: ${next.payment_url}`;
      }
      return `Seu próximo vencimento é em ${formatDateBR(next.due_date)} no valor de ${formatCurrencyBRL(amount)}.`;
    }

    if (lower.includes("contrato") || lower.includes("status")) {
      const d = await portalService.getDealById(dealId);
      if (!d?.status) return "Não consegui carregar o status do seu negócio agora.";
      return `Seu negócio está na etapa: ${d.status}. Acompanhe detalhes na aba Início.`;
    }

    if (lower.includes("imóvel") || lower.includes("imovel") || lower.includes("apart") || lower.includes("casa")) {
      const p = await portalService.getDealProperty(dealId);
      const addr = p?.address || p?.title || "Imóvel";
      const city = `${p?.neighborhood || ""}${p?.neighborhood ? ", " : ""}${p?.city || ""}${p?.city ? ", " : ""}${p?.state || ""}`;
      return `Seu imóvel vinculado é: ${addr}${city ? " (" + city + ")" : ""}. Se quiser ver opções, acesse a aba Buscar.`;
    }

    return "Consigo ajudar com: status do negócio/contrato, vencimento e pagamento (boleto/PIX) e informações do imóvel. Você pode escolher uma opção abaixo.";
  };

  const send = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", content: trimmed }]);
    setInput("");
    setIsTyping(true);

    try {
      const resp = await answer(trimmed);
      setMessages((prev) => [...prev, { id: `a-${Date.now()}`, role: "assistant", content: resp }]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: "assistant", content: "Tive um problema para consultar seus dados agora. Tente novamente." },
      ]);
    } finally {
      setIsTyping(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20 flex flex-col">
      <header className="px-5 pt-8 pb-4">
        <h1 className="text-[22px] font-bold text-slate-800 tracking-tight">Suitee Assistente</h1>
        <p className="text-[12px] text-slate-500 mt-1">Online agora</p>
      </header>

      <div className="flex-1 px-5 pb-4 overflow-y-auto">
        <div className="space-y-4">
          {messages.map((m) => (
            <div key={m.id} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
              <div
                className={
                  m.role === "user"
                    ? "max-w-[85%] bg-emerald-500 text-white rounded-2xl rounded-tr-sm px-4 py-3 text-[14px] leading-relaxed"
                    : "max-w-[85%] bg-white border border-slate-100 text-slate-800 rounded-2xl rounded-tl-sm px-4 py-3 text-[14px] leading-relaxed"
                }
              >
                {m.content}
              </div>
            </div>
          ))}

          {isTyping && (
            <div className="flex justify-start">
              <div className="bg-white border border-slate-100 rounded-2xl rounded-tl-sm px-4 py-3 text-[14px] text-slate-500">
                Digitando...
              </div>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-col gap-2">
          {quickActions.map((a) => (
            <button
              key={a.label}
              onClick={() => send(a.text)}
              className="self-start bg-white border border-slate-100 rounded-full px-4 py-2 text-[13px] font-medium text-slate-700"
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-5 pb-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="flex items-center gap-3"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Digite sua mensagem..."
            className="flex-1 h-12 rounded-full border border-slate-200 px-4 text-sm outline-none bg-white"
          />
          <button
            type="submit"
            disabled={!input.trim() || isTyping}
            className="w-12 h-12 rounded-full bg-emerald-500 text-white font-semibold disabled:opacity-50"
          >
            →
          </button>
        </form>
      </div>
    </div>
  );
}

