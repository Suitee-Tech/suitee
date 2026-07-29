import { useEffect, useMemo, useState } from "react";
import { Award, Coins, Lock, Pencil, AlertCircle, Loader2 } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../../../shared/ui/dialog";
import { Button } from "../../../../shared/ui/button";
import { PercentInput } from "../../../../shared/ui/percent-input";
import { formatCurrencyBRL0 } from "../../../../shared/utils/format";
import { dealService, type BrokerParticipation, type DealDTO } from "../../../../shared/services/deal.service";
import { brokerService, type BrokerDTO } from "../../../../shared/services/broker.service";
import { usePermissionsContext } from "../../../../lib/permissions/PermissionsContext";

// CommissionSplitCard — surfaces the broker_participations split alongside
// the deal value so admin/gestor can see "quem ganha quanto" antes da
// assinatura. Issue #420 — preenche o gap da J02 onde a UI não mostrava a
// distribuição e o usuário descobria os repasses apenas depois do contrato
// gerado.
//
// Lock: o backend congela a edição (HTTP 409) quando o deal já é CONVERTED
// ou CANCELLED. O frontend replica essa regra via prop `locked` derivada
// de `deal.status` no parent (ProposalTab). Mostrar o badge antes de
// tentar gravar evita um round-trip inútil ao backend.

type Role = BrokerParticipation["role"];

const ROLE_LABEL: Record<Role, string> = {
  captador: "Captador",
  co_captador: "Co-captador",
  visitador: "Visitador",
  atendente: "Atendente",
  fechamento: "Fechamento",
  imobiliaria: "Imobiliária",
};

// Default split aplicado quando o admin abre o modal e o deal ainda não
// tem participações registradas. Mantém o mesmo conjunto do backend
// (`commission.DefaultPercentages`) para que a UI e o engine financeiro
// fechem em 100% sem retrabalho manual. Issue #414/#420.
const DEFAULT_PERCENTAGES: Record<Role, number> = {
  captador: 30,
  co_captador: 0,
  visitador: 20,
  atendente: 0,
  fechamento: 50,
  imobiliaria: 0,
};

const ROLE_ORDER: Role[] = ["captador", "co_captador", "visitador", "atendente", "fechamento", "imobiliaria"];

interface CommissionSplitCardProps {
  deal: DealDTO;
  /** Backend trava em CONVERTED/CANCELLED — derive locally e passe true. */
  locked: boolean;
  /** Chamado após save bem-sucedido para o pai refetchar o deal. */
  onUpdated?: () => void;
}

export function CommissionSplitCard({ deal, locked, onUpdated }: CommissionSplitCardProps) {
  const { can } = usePermissionsContext();
  const canEdit = can("deals:write");

  const dealValue = deal.value || 0;
  const commissionPct = deal.commission || 0;
  const commissionAmount = (dealValue * commissionPct) / 100;
  const participations = deal.broker_participations || [];

  const [brokersById, setBrokersById] = useState<Record<string, BrokerDTO>>({});
  const [editing, setEditing] = useState(false);

  // Resolve broker names for every broker_id appearing nas participations.
  // Mesma pattern do ContractTab — pequeno o suficiente pra não justificar
  // um hook compartilhado, mas if a third caller appear esse fetch vira
  // useBrokerLookup(brokerIds).
  useEffect(() => {
    const ids = Array.from(new Set(participations.map((p) => p.broker_id).filter(Boolean)));
    const missing = ids.filter((id) => !brokersById[id]);
    if (missing.length === 0) return;
    let cancelled = false;
    Promise.all(
      missing.map((id) =>
        brokerService
          .getById(id)
          .then((res) => ({ id, data: res?.data?.data }))
          .catch(() => null),
      ),
    ).then((results) => {
      if (cancelled) return;
      const next = { ...brokersById };
      let changed = false;
      for (const r of results) {
        if (!r?.data) continue;
        next[r.id] = r.data;
        changed = true;
      }
      if (changed) setBrokersById(next);
    });
    return () => {
      cancelled = true;
    };
  }, [participations, brokersById]);

  const totalPct = useMemo(
    () => participations.reduce((sum, p) => sum + (p.percentage ?? 0), 0),
    [participations],
  );
  const sumMatches100 = Math.abs(totalPct - 100) < 0.01;

  return (
    <section className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
      <header className="px-5 py-3 border-b border-border flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Coins className="w-4 h-4 text-primary" aria-hidden="true" />
          <h3 className="text-label font-bold text-foreground uppercase tracking-wide truncate">
            Distribuição de Comissão
          </h3>
          {locked && (
            <span className="inline-flex items-center gap-1 text-micro font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border">
              <Lock className="w-3 h-3" /> Travado
            </span>
          )}
        </div>
        {canEdit && !locked && (
          <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => setEditing(true)}>
            <Pencil className="w-3.5 h-3.5" />
            Editar
          </Button>
        )}
      </header>

      <div className="p-5 space-y-4">
        {/* Total commission summary — cabeçalho em currency para situar o usuário */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="px-4 py-3 rounded-xl bg-muted">
            <div className="text-micro font-bold text-muted-foreground uppercase tracking-wide">Valor do Negócio</div>
            <div className="text-lg font-bold text-foreground tabular-nums">{formatCurrencyBRL0(dealValue)}</div>
          </div>
          <div className="px-4 py-3 rounded-xl bg-muted">
            <div className="text-micro font-bold text-muted-foreground uppercase tracking-wide">
              Comissão Total ({commissionPct.toFixed(1)}%)
            </div>
            <div className="text-lg font-bold text-foreground tabular-nums">{formatCurrencyBRL0(commissionAmount)}</div>
          </div>
        </div>

        {/* Per-broker split — empty state quando não há participations */}
        {participations.length === 0 ? (
          <div className="px-4 py-6 rounded-xl border border-dashed border-border text-center text-sm text-muted-foreground">
            Nenhuma participação registrada. Atribua captador, visitador e/ou fechamento para repartir a comissão.
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-muted/40 overflow-hidden">
            {participations.map((p) => {
              const brokerName = brokersById[p.broker_id]?.name || p.broker_id;
              const pct = p.percentage ?? 0;
              const amount = (commissionAmount * pct) / 100;
              return (
                <div
                  key={`${p.broker_id}-${p.role}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 bg-card border-b border-border last:border-b-0"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <Award className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-foreground truncate">{brokerName}</div>
                      <div className="text-micro text-muted-foreground uppercase tracking-wide">{ROLE_LABEL[p.role]}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold text-foreground tabular-nums">{pct.toFixed(1)}%</div>
                    <div className="text-caption text-muted-foreground tabular-nums">{formatCurrencyBRL0(amount)}</div>
                  </div>
                </div>
              );
            })}
            <div
              className={clsx(
                "flex items-center justify-between gap-3 px-4 py-3 border-t-2",
                sumMatches100
                  ? "bg-status-ok-soft border-status-ok/20 text-status-ok"
                  : "bg-status-warning-soft border-status-warning/20 text-status-warning",
              )}
            >
              <span className="text-caption font-bold uppercase tracking-wide inline-flex items-center gap-1.5">
                {sumMatches100 ? "Soma OK" : <><AlertCircle className="w-3.5 h-3.5" /> Soma divergente</>}
              </span>
              <span className="text-sm font-bold tabular-nums">{totalPct.toFixed(1)}%</span>
            </div>
          </div>
        )}
      </div>

      {/* Edit dialog — montagem condicional para não pagar custo até o user clicar */}
      {editing && (
        <CommissionSplitEditor
          deal={deal}
          brokersById={brokersById}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onUpdated?.();
          }}
        />
      )}
    </section>
  );
}

interface CommissionSplitEditorProps {
  deal: DealDTO;
  brokersById: Record<string, BrokerDTO>;
  onClose: () => void;
  onSaved: () => void;
}

// CommissionSplitEditor — modal restrito a admin/gestor (gate via prop
// canEdit no parent). Permite editar percentage de cada participation
// existente. Adicionar/remover broker fica para uma evolução posterior;
// hoje o gap principal é o ajuste percentual (issue #420 AC #2).
function CommissionSplitEditor({ deal, brokersById, onClose, onSaved }: CommissionSplitEditorProps) {
  const initialRows: BrokerParticipation[] = useMemo(() => {
    const existing = deal.broker_participations || [];
    if (existing.length > 0) return existing.map((p) => ({ ...p }));
    // Seed com os defaults do backend só quando o deal não tem nada — UX
    // mais didática que mostrar uma tela vazia para o admin preencher do
    // zero. As linhas só ganham broker_id quando o admin associar um
    // corretor (fora de escopo desta primeira rodada).
    return ROLE_ORDER.map((role) => ({
      broker_id: "",
      role,
      percentage: DEFAULT_PERCENTAGES[role],
    }));
  }, [deal.broker_participations]);

  const [rows, setRows] = useState<BrokerParticipation[]>(initialRows);
  const [saving, setSaving] = useState(false);

  const totalPct = rows.reduce((sum, r) => sum + (r.percentage ?? 0), 0);
  const sumMatches100 = Math.abs(totalPct - 100) < 0.01;
  const hasInvalidRow = rows.some((r) => !r.broker_id);
  const canSave = sumMatches100 && !hasInvalidRow && !saving;

  const updatePct = (index: number, num: number | undefined) => {
    const clamped = Math.max(0, Math.min(100, num ?? 0));
    setRows((curr) => curr.map((r, i) => (i === index ? { ...r, percentage: clamped } : r)));
  };

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      // Backend faz o gate definitivo (sum=100, lock) e devolve typed
      // errors — aqui apenas mapeamos pro toast usando o status HTTP do
      // axios error.
      await dealService.updateBrokerParticipations(deal.id, rows);
      toast.success("Distribuição atualizada com sucesso.");
      onSaved();
    } catch (err: any) {
      const status = err?.response?.status;
      const msg = err?.response?.data?.message || err?.message || "Erro ao salvar distribuição.";
      if (status === 422) {
        toast.error(`Soma inválida: ${msg}`);
      } else if (status === 409) {
        toast.error("Distribuição congelada — contrato já foi assinado.");
      } else {
        toast.error(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Editar distribuição de comissão</DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground -mt-2">
          A soma dos percentuais deve fechar em <strong>100%</strong>. Quem recebe e quanto define a comissão de cada
          corretor no fechamento.
        </p>

        <div className="space-y-2">
          {rows.map((row, i) => {
            const name = brokersById[row.broker_id]?.name || row.broker_id || "—";
            return (
              <div
                key={`${row.role}-${i}`}
                className="flex items-center gap-3 px-3 py-2 rounded-xl border border-border bg-card"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-micro font-bold text-muted-foreground uppercase tracking-wide">
                    {ROLE_LABEL[row.role]}
                  </div>
                  <div className="text-sm font-semibold text-foreground truncate">{name}</div>
                </div>
                <div className="shrink-0 flex items-center gap-1">
                  <PercentInput
                    value={row.percentage ?? undefined}
                    onChange={(v) => updatePct(i, v)}
                    disabled={!row.broker_id}
                    className="w-20 px-2 py-1.5 text-sm tabular-nums text-right rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
                  />
                  <span className="text-sm text-muted-foreground">%</span>
                </div>
              </div>
            );
          })}
        </div>

        <div
          className={clsx(
            "flex items-center justify-between px-3 py-2 rounded-xl border",
            sumMatches100
              ? "bg-status-ok-soft border-status-ok/20 text-status-ok"
              : "bg-status-warning-soft border-status-warning/30 text-status-warning",
          )}
        >
          <span className="text-sm font-semibold">
            {sumMatches100 ? "Soma: 100% ✓" : `Soma atual: ${totalPct.toFixed(1)}%`}
          </span>
          <span className="text-caption tabular-nums">
            Diferença: {(100 - totalPct).toFixed(1)} pp
          </span>
        </div>

        {hasInvalidRow && (
          <p className="text-caption text-status-warning flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5" />
            Pelo menos uma linha está sem corretor — adicione um corretor antes de salvar.
          </p>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={handleSave} disabled={!canSave}>
            {saving && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
