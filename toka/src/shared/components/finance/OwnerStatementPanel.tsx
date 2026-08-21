import { useMemo, useState } from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Card } from "../../ui/card";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { formatMoneyBR } from "../../utils/format";
import { ownerStatementService, type MonthlyStatement } from "../../services/ownerStatement.service";

const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

export function OwnerStatementPanel() {
  const now = new Date();
  const [ownerLeadId, setOwnerLeadId] = useState("");
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [loading, setLoading] = useState(false);
  const [statement, setStatement] = useState<MonthlyStatement | null>(null);

  const ownerBalanceSummary = useMemo(() => {
    if (!statement) return null;
    const transfers = statement.transfers ?? [];
    const coveredCount = statement.balance_covered_count ?? 0;
    if (coveredCount > 0) {
      return {
        total: statement.owner_balance_total ?? 0,
        reserved: statement.reserved_amount ?? 0,
        blocked: statement.blocked_amount ?? 0,
        available: statement.available_amount ?? 0,
        coveredTransfers: coveredCount,
        totalTransfers: transfers.length,
      };
    }

    const balances = transfers.flatMap((transfer) => (transfer.owner_balance ? [transfer.owner_balance] : []));
    if (balances.length === 0) return null;

    const cents = balances.reduce(
      (sum, balance) => ({
        total: sum.total + balance.total_cents,
        reserved: sum.reserved + balance.reserved_cents,
        blocked: sum.blocked + balance.blocked_cents,
        available: sum.available + Math.max(balance.total_cents - balance.reserved_cents - balance.blocked_cents, 0),
      }),
      { total: 0, reserved: 0, blocked: 0, available: 0 },
    );

    return {
      total: cents.total / 100,
      reserved: cents.reserved / 100,
      blocked: cents.blocked / 100,
      available: cents.available / 100,
      coveredTransfers: balances.length,
      totalTransfers: transfers.length,
    };
  }, [statement]);

  const generate = async () => {
    if (!ownerLeadId.trim()) {
      toast.error("Informe o ID do proprietário (lead).");
      return;
    }
    setLoading(true);
    setStatement(null);
    try {
      const s = await ownerStatementService.getAdmin(ownerLeadId.trim(), year, month);
      setStatement(s);
      if (!s || (s.transfers?.length ?? 0) === 0) toast.info("Nenhum repasse no período.");
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível gerar o extrato.");
    } finally {
      setLoading(false);
    }
  };

  const downloadPdf = async () => {
    if (!ownerLeadId.trim()) return;
    try {
      const blob = await ownerStatementService.downloadAdminPdf(ownerLeadId.trim(), year, month);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `extrato-${ownerLeadId.trim()}-${year}-${String(month).padStart(2, "0")}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível baixar o PDF.");
    }
  };

  return (
    <Card className="space-y-4 p-4">
      <div className="flex items-center gap-2">
        <FileText className="h-4 w-4 text-primary-600" />
        <h3 className="text-sm font-bold text-foreground">Extrato do Proprietário</h3>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <label htmlFor="owner-statement-owner-id" className="mb-1 block text-xs font-bold text-foreground">ID do proprietário (lead)</label>
          <Input id="owner-statement-owner-id" value={ownerLeadId} onChange={(e) => setOwnerLeadId(e.target.value)} placeholder="lead_…" />
        </div>
        <div>
          <label htmlFor="owner-statement-month" className="mb-1 block text-xs font-bold text-foreground">Mês</label>
          <select
            id="owner-statement-month"
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20"
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="owner-statement-year" className="mb-1 block text-xs font-bold text-foreground">Ano</label>
          <Input id="owner-statement-year" type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} />
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button onClick={generate} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} Gerar extrato
        </Button>
        {statement && (
          <Button variant="outline" onClick={downloadPdf}>
            <Download className="h-4 w-4" /> Baixar PDF
          </Button>
        )}
      </div>

      {statement && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Aluguel bruto" value={statement.gross_rent} />
            <Stat label="Taxa admin" value={statement.admin_fee_amount} negative />
            <Stat label="Manutenção" value={statement.maintenance_deductions} negative />
            <Stat label="Outras deduções" value={statement.other_deductions} negative />
            <Stat label="Líquido" value={statement.net_amount} accent />
          </div>

          {ownerBalanceSummary && (
            <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
              <div>
                <p className="text-sm font-bold text-foreground">Composição econômica dos repasses</p>
                <p className="text-xs text-muted-foreground">
                  Bolsões informados pelo motor financeiro para esta competência; não representam saldo bancário.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="Total do proprietário" value={ownerBalanceSummary.total} />
                <Stat label="Reservado para encargos" value={ownerBalanceSummary.reserved} />
                <Stat label="Bloqueado" value={ownerBalanceSummary.blocked} />
                <Stat label="Disponível para repasse" value={ownerBalanceSummary.available} accent />
              </div>
              {ownerBalanceSummary.coveredTransfers < ownerBalanceSummary.totalTransfers && (
                <p className="text-xs text-status-warning">
                  Composição disponível em {ownerBalanceSummary.coveredTransfers} de {ownerBalanceSummary.totalTransfers} repasses; registros legados foram omitidos deste resumo.
                </p>
              )}
            </div>
          )}

          {(statement.transfers?.length ?? 0) > 0 && (
            <div className="overflow-hidden rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-bold">Mês ref.</th>
                    <th className="px-3 py-2 text-right font-bold">Bruto</th>
                    <th className="px-3 py-2 text-right font-bold">Taxa</th>
                    <th className="px-3 py-2 text-right font-bold">Líquido</th>
                    <th className="px-3 py-2 text-left font-bold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {statement.transfers.map((t) => (
                    <tr key={t.id} className="border-t border-border">
                      <td className="px-3 py-2">{t.reference_month}</td>
                      <td className="px-3 py-2 text-right">{formatMoneyBR(t.gross_rent, { withSymbol: true })}</td>
                      <td className="px-3 py-2 text-right">{formatMoneyBR(t.admin_fee_amount, { withSymbol: true })}</td>
                      <td className="px-3 py-2 text-right">{formatMoneyBR(t.net_amount, { withSymbol: true })}</td>
                      <td className="px-3 py-2 text-muted-foreground">{t.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function Stat({ label, value, negative, accent }: { label: string; value: number; negative?: boolean; accent?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-sm font-bold ${accent ? "text-status-ok" : negative ? "text-status-critical" : "text-foreground"}`}>
        {negative && value > 0 ? "− " : ""}
        {formatMoneyBR(value, { withSymbol: true })}
      </p>
    </div>
  );
}
