import { AlertTriangle, Info, RefreshCw } from 'lucide-react';
import { clsx } from 'clsx';
import type { Charge } from '../../services/charge.service';
import { Button } from '../../ui/button';
import { formatCurrencyBRL, formatISODateBR } from '../../utils/format';
import { CHARGE_DUE_TONE_CLASS, chargeDueLabel } from '../../utils/chargeDueLabel';
import { useIsMobile } from '../../ui/use-mobile';
import { AUTO_CREATE_CASE_AFTER_DAYS } from './delinquencyUi';

/**
 * Faixa de COBRANÇAS VENCIDAS SEM CASO ABERTO.
 *
 * Por que existe: o caso de cobrança só nasce depois do limiar de dias de
 * atraso (hoje 5). Entre o vencimento e o limiar, `GET /collections` não tem
 * nada para a aba Inadimplentes mostrar — o operador processava a inadimplência
 * e continuava vendo a tela vazia, sem saber se o processamento fez efeito. Aqui
 * aparecem justamente essas cobranças (`GET /charges/overdue`), com o rótulo da
 * régua do backend: "Venceu ontem", "Venceu há N dias" — e "Vence hoje" quando a
 * cobrança ainda está no dia dela (vence no dia, atrasa no dia seguinte).
 *
 * A régua de dias vem de `days_overdue` (backend); sem o campo, do `due_date`.
 */
export function OverdueChargesWithoutCase({
  charges,
  caseChargeIds,
  loading,
  error,
  crossCheckError,
  onReload,
}: {
  /** Cobranças devolvidas por `GET /charges/overdue`. */
  charges: Charge[];
  /** IDs que já estão dentro de um caso aberto — não repetir na faixa. */
  caseChargeIds: Set<string>;
  loading: boolean;
  error: string | null;
  /** Falha ao conferir os casos abertos: a lista pode repetir cobranças. */
  crossCheckError: string | null;
  onReload: () => void;
}) {
  const isMobile = useIsMobile();

  const rows = charges
    .map((charge) => ({ charge, due: chargeDueLabel(charge) }))
    .filter(({ charge }) => !caseChargeIds.has(charge.id))
    .sort((a, b) => b.due.daysOverdue - a.due.daysOverdue || a.charge.due_date.localeCompare(b.charge.due_date));

  return (
    <section
      aria-label="Cobranças vencidas sem caso aberto"
      className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-muted/50 p-4">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-foreground">
            {`Cobranças vencidas sem caso aberto (${rows.length})`}
          </h2>
          <p className="mt-1 flex items-start gap-1.5 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              O caso de cobrança é aberto automaticamente quando o atraso alcança {AUTO_CREATE_CASE_AFTER_DAYS} dias
              (limiar da régua) — antes disso a cobrança aparece só aqui. O caso também pode ser aberto manualmente.
            </span>
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onReload} loading={loading} loadingText="Atualizando...">
          <RefreshCw className="w-4 h-4" /> Atualizar cobranças
        </Button>
      </div>

      {crossCheckError && (
        <p className="flex items-start gap-2 border-b border-border bg-status-warning-soft/50 px-4 py-3 text-xs text-status-warning">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {`${crossCheckError} A lista pode repetir cobranças que já estão em um caso.`}
        </p>
      )}

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-status-critical-soft/40 px-4 py-3">
          <span className="text-sm text-status-critical">{error}</span>
          <Button variant="outline" size="sm" onClick={onReload}>
            Tentar novamente
          </Button>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">
          {loading
            ? 'Carregando cobranças vencidas…'
            : error
              ? 'Não foi possível listar as cobranças vencidas.'
              : 'Nenhuma cobrança vencida fora de um caso de cobrança.'}
        </p>
      ) : isMobile ? (
        <ul className="divide-y divide-border">
          {rows.map(({ charge, due }) => (
            <li key={charge.id} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-foreground" title={charge.description}>
                    {charge.description || 'Cobrança'}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground" title={charge.tenant_party_id}>
                    Inquilino {charge.tenant_party_id || '—'}
                  </p>
                  <p className="truncate text-xs text-muted-foreground" title={charge.contract_id}>
                    Contrato {charge.contract_id || '—'}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-bold tabular-nums text-foreground">
                    {formatCurrencyBRL(charge.total_amount ?? charge.amount)}
                  </p>
                  <p className="text-xs text-muted-foreground">{formatISODateBR(charge.due_date) || '—'}</p>
                </div>
              </div>
              <span
                className={clsx(
                  'mt-2 inline-flex rounded-full px-2.5 py-1 text-micro font-bold',
                  CHARGE_DUE_TONE_CLASS[due.tone],
                )}
              >
                {due.label}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] border-collapse text-left">
            <thead>
              <tr className="border-b border-border text-xs font-medium tracking-wide text-muted-foreground">
                <th className="px-4 py-3">Cobrança</th>
                <th className="px-4 py-3">Inquilino</th>
                <th className="px-4 py-3">Contrato</th>
                <th className="px-4 py-3">Vencimento</th>
                <th className="px-4 py-3 text-right">Valor</th>
                <th className="px-4 py-3">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map(({ charge, due }) => (
                <tr key={charge.id} className="hover:bg-muted/60 transition-colors">
                  <td className="px-4 py-3 text-sm font-bold text-foreground">
                    <span className="block max-w-[260px] truncate" title={charge.description}>
                      {charge.description || 'Cobrança'}
                    </span>
                    {charge.reference_month && (
                      <span className="block text-xs font-normal text-muted-foreground">
                        Competência {charge.reference_month}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-foreground">
                    <span className="block max-w-[180px] truncate" title={charge.tenant_party_id}>
                      {charge.tenant_party_id || '—'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm text-foreground">
                    <span className="block max-w-[180px] truncate" title={charge.contract_id}>
                      {charge.contract_id || '—'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm tabular-nums text-muted-foreground">
                    {formatISODateBR(charge.due_date) || '—'}
                  </td>
                  <td className="px-4 py-3 text-right text-sm font-bold tabular-nums text-foreground">
                    {formatCurrencyBRL(charge.total_amount ?? charge.amount)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={clsx(
                        'inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-micro font-bold',
                        CHARGE_DUE_TONE_CLASS[due.tone],
                      )}
                    >
                      {due.label}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
