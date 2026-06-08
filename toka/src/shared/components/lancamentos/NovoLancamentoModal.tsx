import { ArrowDownCircle, ArrowUpCircle, Briefcase, DollarSign, Home } from "lucide-react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../ui/dialog";

export type NovoLancamentoKind = "charge" | "commission" | "transfer" | "entrada" | "saida";

interface NovoLancamentoModalProps {
  onClose: () => void;
  onSelect: (kind: NovoLancamentoKind) => void;
}

const CHOICES: { kind: NovoLancamentoKind; label: string; description: string; icon: typeof DollarSign }[] = [
  { kind: "charge", label: "Cobrança", description: "Cobrança manual vinculada a um contrato.", icon: DollarSign },
  { kind: "commission", label: "Comissão", description: "Splits de comissão para um negócio.", icon: Briefcase },
  { kind: "transfer", label: "Repasse", description: "Repasse ao proprietário (aluguel − deduções).", icon: Home },
  { kind: "entrada", label: "Entrada (caixa)", description: "Recebimento avulso fora de contrato.", icon: ArrowDownCircle },
  { kind: "saida", label: "Saída (caixa)", description: "Despesa avulsa (ex.: conta do escritório).", icon: ArrowUpCircle },
];

export function NovoLancamentoModal({ onClose, onSelect }: NovoLancamentoModalProps) {
  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
        <div className="border-b border-border bg-muted/50 px-6 py-4 pr-12">
          <DialogTitle className="text-lg font-bold text-foreground">Novo Lançamento</DialogTitle>
          <DialogDescription className="text-xs">Escolha o tipo de lançamento que deseja criar.</DialogDescription>
        </div>

        <div className="p-4 space-y-2">
          {CHOICES.map((c) => {
            const Icon = c.icon;
            return (
              <button
                key={c.kind}
                type="button"
                onClick={() => onSelect(c.kind)}
                className="w-full flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left transition-all hover:border-primary-500 hover:bg-primary-50/40 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
              >
                <span className="p-2 bg-primary-100 rounded-xl shrink-0">
                  <Icon className="w-5 h-5 text-primary-600" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-foreground">{c.label}</span>
                  <span className="block text-xs text-muted-foreground">{c.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

