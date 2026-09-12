import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router";
import { ShieldAlert, TrendingUp, Loader2, FileSignature } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import type { Contract } from "../contracts/types";
import {
  contractService,
  TerminateContractRequest,
  ReadjustContractRequest,
  AmendContractRequest,
  TerminationFeeBreakdown,
} from "../services/contract.service";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog";
import { MoneyInput } from "../ui/money-input";
import { PercentInput } from "../ui/percent-input";

interface BaseModalProps {
  open: boolean;
  onClose: () => void;
  contract: Contract;
  onCompleted?: (updated: Contract) => void;
}

const formatCurrency = (val: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val || 0);

function ModalShell({
  open,
  onClose,
  title,
  icon: Icon,
  iconClass,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  iconClass: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-lg">
        <div className="flex items-start gap-4 px-6 pt-6 pr-12">
          <div className={clsx("p-3 rounded-xl flex-shrink-0", iconClass)}>
            <Icon className="w-6 h-6" />
          </div>
          <div className="flex-1 min-w-0">
            <DialogTitle className="text-lg font-bold text-foreground">{title}</DialogTitle>
          </div>
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function TerminateContractModal({ open, onClose, contract, onCompleted }: BaseModalProps) {
  const [reason, setReason] = useState("");
  const [fee, setFee] = useState<number>(0);
  const [depositReturn, setDepositReturn] = useState<number>(contract.security_deposit || 0);
  const [deductions, setDeductions] = useState<number>(0);
  const [requireExit, setRequireExit] = useState(true);
  const isRental = (contract.type || "").toLowerCase() === "locacao";
  const [submitting, setSubmitting] = useState(false);
  const [previewBreakdown, setPreviewBreakdown] = useState<TerminationFeeBreakdown | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setReason("");
      setFee(0);
      setDepositReturn(contract.security_deposit || 0);
      setDeductions(0);
      setRequireExit(true);
      setPreviewLoading(true);
      contractService
        .previewTerminationFee(contract.id)
        .then((b) => setPreviewBreakdown(b))
        .catch(() => setPreviewBreakdown(null))
        .finally(() => setPreviewLoading(false));
    }
  }, [open, contract.id, contract.security_deposit]);

  const suggestedFee = useMemo(() => {
    if (!previewBreakdown) return 0;
    return Math.round(previewBreakdown.fee_cents) / 100;
  }, [previewBreakdown]);

  const previewExplanation = useMemo(() => {
    if (!previewBreakdown) return "";
    if (previewBreakdown.reason === "contract_already_ended") {
      return "Contrato já cumpriu o prazo — multa zero.";
    }
    if (previewBreakdown.reason === "no_monthly_rent") {
      return "Aluguel zero — multa zero.";
    }
    if (previewBreakdown.reason === "no_end_date") {
      return "Contrato sem prazo definido — sugerido o teto de 3 alugueis.";
    }
    const { months_remaining, total_months } = previewBreakdown;
    if (total_months > 0) {
      return `3 alugueis × ${months_remaining}/${total_months} meses restantes (Lei 8245/91 Art. 4)`;
    }
    return "";
  }, [previewBreakdown]);

  const netReturn = Math.max(0, depositReturn - deductions);

  const handleSubmit = async () => {
    if (!reason.trim()) {
      toast.error("Informe o motivo do encerramento.");
      return;
    }
    setSubmitting(true);
    try {
      const req: TerminateContractRequest = {
        reason: reason.trim(),
        early_termination_fee: fee || 0,
        security_deposit_return: isRental ? netReturn : 0,
        security_deposit_deductions: isRental ? deductions || 0 : 0,
        require_exit_inspection: isRental ? requireExit : false,
      };
      const updated = await contractService.terminate(contract.id, req);
      toast.success("Contrato encerrado. Cobranças futuras serão canceladas.");
      onCompleted?.(updated);
      onClose();
    } catch (err: any) {
      const status = err?.response?.status;
      const message =
        status === 409
          ? "Vistoria de saída obrigatória — registre uma vistoria EXIT concluída com laudo antes de encerrar."
          : err?.response?.data?.message || "Erro ao encerrar contrato.";
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Encerrar Contrato"
      icon={ShieldAlert}
      iconClass="bg-status-critical-soft text-status-critical"
    >
      <div className="px-6 py-5 space-y-4">
        <p className="text-sm text-muted-foreground">
          Ao confirmar, o contrato será marcado como{" "}
          <span className="font-semibold text-status-critical">TERMINATED</span>. Cobranças futuras pendentes serão
          canceladas. Cobranças já pagas e despesas lançadas permanecem no histórico.
        </p>

        <div>
          <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">
            Motivo do encerramento *
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ex.: locatário entregou as chaves; rescisão acordada"
            rows={2}
            className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none resize-none"
          />
        </div>

        <div className={isRental ? "grid grid-cols-2 gap-3" : ""}>
          <div>
            <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">
              Multa por rescisão (R$)
            </label>
            <MoneyInput
              withSymbol
              placeholder="R$ 0,00"
              value={typeof fee === 'number' ? fee : undefined}
              onChange={(v) => setFee(v ?? 0)}
              className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
            />
            {previewLoading ? (
              <p className="mt-1 text-xs text-muted-foreground flex items-center gap-1">
                <Loader2 className="w-3 h-3 animate-spin" /> Calculando...
              </p>
            ) : suggestedFee > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => setFee(suggestedFee)}
                  className="mt-1 text-xs text-primary-600 hover:text-primary-700 underline"
                >
                  Sugerir {formatCurrency(suggestedFee)}
                </button>
                {previewExplanation && <p className="mt-0.5 text-[11px] text-muted-foreground">{previewExplanation}</p>}
              </>
            ) : previewExplanation ? (
              <p className="mt-1 text-xs text-status-ok">{previewExplanation}</p>
            ) : null}
          </div>

          {isRental && (
            <div>
              <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">
                Devolução de caução (R$)
              </label>
              <MoneyInput
                withSymbol
                placeholder="R$ 0,00"
                value={typeof depositReturn === 'number' ? depositReturn : undefined}
                onChange={(v) => setDepositReturn(v ?? 0)}
                className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
              />
            </div>
          )}
        </div>

        {isRental && (
          <div>
            <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">
              Descontos / danos identificados (R$)
            </label>
            <MoneyInput
              withSymbol
              placeholder="R$ 0,00"
              value={typeof deductions === 'number' ? deductions : undefined}
              onChange={(v) => setDeductions(v ?? 0)}
              className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
            />
            <p className="text-xs text-muted-foreground mt-1">
              Líquido a devolver: <span className="font-semibold text-foreground">{formatCurrency(netReturn)}</span>
            </p>
          </div>
        )}

        {isRental && (
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={requireExit}
              onChange={(e) => setRequireExit(e.target.checked)}
              className="mt-0.5"
            />
            <div>
              <p className="text-sm font-medium text-foreground">Exigir vistoria de saída concluída</p>
              <p className="text-xs text-muted-foreground">
                Bloqueia o encerramento até existir vistoria EXIT com status "Concluída" e laudo anexado.
              </p>
            </div>
          </label>
        )}
      </div>

      <div className="px-6 py-4 border-t border-border bg-muted/40 flex items-center justify-end gap-3">
        <button
          onClick={onClose}
          disabled={submitting}
          className="px-5 py-2.5 border border-border text-sm font-bold rounded-xl text-foreground hover:bg-muted transition-colors disabled:opacity-50"
        >
          Cancelar
        </button>
        <button
          onClick={handleSubmit}
          disabled={submitting || !reason.trim()}
          className="px-6 py-2.5 bg-status-critical/90 hover:bg-status-critical text-white text-sm font-bold rounded-xl transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50"
        >
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldAlert className="w-4 h-4" />}
          Encerrar Contrato
        </button>
      </div>
    </ModalShell>
  );
}

export function ReadjustContractModal({ open, onClose, contract, onCompleted }: BaseModalProps) {
  const currentValue = contract.value || 0;
  const indexFromContract = contract.adjust_index || contract.index || "IGPM";

  const [mode, setMode] = useState<"index" | "value">("index");
  const [indexName, setIndexName] = useState(indexFromContract);
  const [indexValue, setIndexValue] = useState<number>(0);
  const [newValue, setNewValue] = useState<number>(currentValue);
  const [effectiveFrom, setEffectiveFrom] = useState<string>(new Date().toISOString().slice(0, 10));
  const [nextAdjustment, setNextAdjustment] = useState<string>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setMode("index");
      setIndexName(indexFromContract);
      setIndexValue(0);
      setNewValue(currentValue);
      setEffectiveFrom(new Date().toISOString().slice(0, 10));
      const d = new Date();
      d.setFullYear(d.getFullYear() + 1);
      setNextAdjustment(d.toISOString().slice(0, 10));
      setNote("");
    }
  }, [open, indexFromContract, currentValue]);

  const calculatedValue = useMemo(() => {
    if (mode === "value") return newValue;
    return Math.round(currentValue * (1 + indexValue / 100) * 100) / 100;
  }, [mode, newValue, currentValue, indexValue]);

  const delta = calculatedValue - currentValue;
  const deltaPct = currentValue > 0 ? (delta / currentValue) * 100 : 0;

  const handleSubmit = async () => {
    if (calculatedValue <= 0) {
      toast.error("Informe um índice ou valor novo válidos.");
      return;
    }
    setSubmitting(true);
    try {
      const req: ReadjustContractRequest = {
        index_name: indexName,
        effective_from: new Date(effectiveFrom + "T00:00:00").toISOString(),
        next_adjustment: nextAdjustment,
        note: note.trim() || undefined,
      };
      if (mode === "value") {
        req.new_value = newValue;
      } else {
        req.index_value = indexValue;
      }
      const updated = await contractService.readjust(contract.id, req);
      toast.success(`Contrato reajustado. Novo valor: ${formatCurrency(calculatedValue)}.`);
      onCompleted?.(updated);
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Erro ao reajustar contrato.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Reajustar Contrato"
      icon={TrendingUp}
      iconClass="bg-primary-100 text-primary-600"
    >
      <div className="px-6 py-5 space-y-4">
        <div className="bg-muted border border-border rounded-xl px-4 py-3 flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground">Valor atual</p>
            <p className="text-lg font-bold text-foreground">{formatCurrency(currentValue)}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Novo valor</p>
            <p className="text-lg font-bold text-primary-600">{formatCurrency(calculatedValue)}</p>
            <p
              className={clsx(
                "text-xs font-medium",
                delta > 0 ? "text-status-warning" : delta < 0 ? "text-status-info" : "text-muted-foreground",
              )}
            >
              {delta >= 0 ? "+" : ""}
              {formatCurrency(delta)} ({deltaPct.toFixed(2)}%)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 p-1 bg-muted rounded-xl border border-border">
          <button
            onClick={() => setMode("index")}
            className={clsx(
              "flex-1 px-3 py-2 text-sm font-medium rounded-lg transition-colors",
              mode === "index" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            Por índice
          </button>
          <button
            onClick={() => setMode("value")}
            className={clsx(
              "flex-1 px-3 py-2 text-sm font-medium rounded-lg transition-colors",
              mode === "value" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            Valor direto
          </button>
        </div>

        {mode === "index" ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">Índice</label>
              <select
                value={indexName}
                onChange={(e) => setIndexName(e.target.value)}
                className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none appearance-none"
              >
                <option value="IGPM">IGP-M</option>
                <option value="IPCA">IPCA</option>
                <option value="INPC">INPC</option>
                <option value="IGPDI">IGP-DI</option>
                <option value="OUTRO">Outro</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">% de reajuste</label>
              <PercentInput
                value={indexValue || undefined}
                onChange={(v) => setIndexValue(v ?? 0)}
                placeholder="4,5"
                className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
              />
            </div>
          </div>
        ) : (
          <div>
            <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">Novo valor mensal (R$)</label>
            <MoneyInput
              withSymbol
              placeholder="R$ 0,00"
              value={typeof newValue === 'number' ? newValue : undefined}
              onChange={(v) => setNewValue(v ?? 0)}
              className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">Vigente a partir de</label>
            <input
              type="date"
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
              className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">Próximo reajuste</label>
            <input
              type="date"
              value={nextAdjustment}
              onChange={(e) => setNextAdjustment(e.target.value)}
              className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">Observação (opcional)</label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ex.: reajuste anual pelo IGP-M acumulado"
            className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
          />
        </div>

        <div className="rounded-xl bg-primary-50 border border-primary-100 px-4 py-3 text-xs text-primary-900 dark:text-primary-100">
          Cobranças já emitidas <strong>não</strong> são alteradas — apenas a geração futura usa o novo valor.
        </div>
      </div>

      <div className="px-6 py-4 border-t border-border bg-muted/40 flex items-center justify-end gap-3">
        <button
          onClick={onClose}
          disabled={submitting}
          className="px-5 py-2.5 border border-border text-sm font-bold rounded-xl text-foreground hover:bg-muted transition-colors disabled:opacity-50"
        >
          Cancelar
        </button>
        <button
          onClick={handleSubmit}
          disabled={submitting || calculatedValue <= 0}
          className="px-6 py-2.5 bg-primary-600 hover:bg-primary-700 text-white text-sm font-bold rounded-xl transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50"
        >
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <TrendingUp className="w-4 h-4" />}
          Aplicar Reajuste
        </button>
      </div>
    </ModalShell>
  );
}

export function AmendContractModal({ open, onClose, contract, onCompleted }: BaseModalProps) {
  const navigate = useNavigate();
  const [reason, setReason] = useState("");
  const [changeValue, setChangeValue] = useState(false);
  const [newValue, setNewValue] = useState<number>(contract.value || 0);
  const [changeEnd, setChangeEnd] = useState(false);
  const [newEndDate, setNewEndDate] = useState<string>(contract.end_date ? contract.end_date.slice(0, 10) : "");
  const [changeIndex, setChangeIndex] = useState(false);
  const [newIndex, setNewIndex] = useState<string>(contract.adjust_index || "IGPM");
  const isRental = (contract.type || "").toLowerCase() === "locacao";
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReason("");
      setChangeValue(false);
      setNewValue(contract.value || 0);
      setChangeEnd(false);
      setNewEndDate(contract.end_date ? contract.end_date.slice(0, 10) : "");
      setChangeIndex(false);
      setNewIndex(contract.adjust_index || "IGPM");
    }
  }, [open, contract.value, contract.end_date, contract.adjust_index]);

  const handleSubmit = async () => {
    if (!reason.trim()) {
      toast.error("Informe o motivo do aditivo.");
      return;
    }
    setSubmitting(true);
    try {
      const req: AmendContractRequest = { reason: reason.trim() };
      if (changeValue && newValue > 0) req.value = newValue;
      if (changeEnd && newEndDate) req.end_date = new Date(newEndDate + "T00:00:00").toISOString();
      if (changeIndex && newIndex) req.adjust_index = newIndex;
      const created = await contractService.amend(contract.id, req);
      toast.success("Aditivo criado em rascunho. Envie para assinatura na aba Assinatura.");
      onCompleted?.(created);
      onClose();
      navigate(`/contratos/${created.id}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Erro ao criar aditivo.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} title="Criar Aditivo" icon={FileSignature} iconClass="bg-primary-100 text-primary-600">
      <div className="px-6 py-5 space-y-4">
        <p className="text-sm text-muted-foreground">
          Um aditivo é um <strong>novo contrato em rascunho</strong> que herda os termos do atual. Ao ser assinado, o contrato
          original passa para <em>EXPIRED</em> automaticamente. Marque apenas os campos que devem mudar.
        </p>

        <div>
          <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">Motivo do aditivo *</label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ex.: prorrogação de prazo por 12 meses; mudança de fiador"
            rows={2}
            className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none resize-none"
          />
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-3 cursor-pointer p-3 rounded-xl border border-border hover:bg-muted">
            <input type="checkbox" checked={changeValue} onChange={(e) => setChangeValue(e.target.checked)} />
            <div className="flex-1">
              <p className="text-sm font-medium text-foreground">
                {(contract.type || "").toLowerCase() === "locacao" ? "Alterar valor mensal" : "Alterar valor"}
              </p>
              <p className="text-xs text-muted-foreground">Atual: {formatCurrency(contract.value || 0)}</p>
            </div>
            {changeValue && (
              <MoneyInput
                withSymbol
                placeholder="R$ 0,00"
                value={typeof newValue === 'number' ? newValue : undefined}
                onChange={(v) => setNewValue(v ?? 0)}
                onClick={(e) => e.stopPropagation()}
                className="w-32 px-3 py-1.5 bg-card border border-border rounded-lg text-sm"
              />
            )}
          </label>

          <label className="flex items-center gap-3 cursor-pointer p-3 rounded-xl border border-border hover:bg-muted">
            <input type="checkbox" checked={changeEnd} onChange={(e) => setChangeEnd(e.target.checked)} />
            <div className="flex-1">
              <p className="text-sm font-medium text-foreground">Alterar data de término</p>
              <p className="text-xs text-muted-foreground">
                Atual: {contract.end_date ? new Date(contract.end_date).toLocaleDateString("pt-BR") : "—"}
              </p>
            </div>
            {changeEnd && (
              <input
                type="date"
                value={newEndDate}
                onChange={(e) => setNewEndDate(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                className="w-40 px-3 py-1.5 bg-card border border-border rounded-lg text-sm"
              />
            )}
          </label>

          {isRental && (
            <label className="flex items-center gap-3 cursor-pointer p-3 rounded-xl border border-border hover:bg-muted">
              <input type="checkbox" checked={changeIndex} onChange={(e) => setChangeIndex(e.target.checked)} />
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Alterar índice de reajuste</p>
                <p className="text-xs text-muted-foreground">Atual: {contract.adjust_index || "Não configurado"}</p>
              </div>
              {changeIndex && (
                <select
                  value={newIndex}
                  onChange={(e) => setNewIndex(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  className="w-32 px-3 py-1.5 bg-card border border-border rounded-lg text-sm"
                >
                  <option value="IGPM">IGP-M</option>
                  <option value="IPCA">IPCA</option>
                  <option value="INPC">INPC</option>
                  <option value="IGPDI">IGP-DI</option>
                </select>
              )}
            </label>
          )}
        </div>

        <div className="rounded-xl bg-amber-50 border border-amber-200 dark:bg-amber-950/20 dark:border-amber-800 px-4 py-3 text-xs text-amber-900 dark:text-amber-100">
          Os signatários são copiados do contrato original mas precisam <strong>assinar novamente</strong> o aditivo. Após assinar,
          o contrato atual fica EXPIRED e o aditivo passa a ser o contrato vigente.
        </div>
      </div>

      <div className="px-6 py-4 border-t border-border bg-muted/40 flex items-center justify-end gap-3">
        <button
          onClick={onClose}
          disabled={submitting}
          className="px-5 py-2.5 border border-border text-sm font-bold rounded-xl text-foreground hover:bg-muted transition-colors disabled:opacity-50"
        >
          Cancelar
        </button>
        <button
          onClick={handleSubmit}
          disabled={submitting || !reason.trim()}
          className="px-6 py-2.5 bg-primary-600 hover:bg-primary-700 text-white text-sm font-bold rounded-xl transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50"
        >
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSignature className="w-4 h-4" />}
          Criar aditivo em rascunho
        </button>
      </div>
    </ModalShell>
  );
}
