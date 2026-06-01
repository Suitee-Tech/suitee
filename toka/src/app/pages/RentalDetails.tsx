export { RentalDetails } from "../../shared/pages/RentalDetails";

import { useState, type ReactNode } from "react";
import { useParams, useNavigate, Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  DollarSign,
  Download,
  Droplet,
  FileCheck,
  FileText,
  Flame,
  Handshake,
  Home,
  Loader2,
  Play,
  Plus,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Trash2,
  User,
  UserCheck,
  Wallet,
  Wrench,
  Zap,
} from "lucide-react";
import { clsx } from "clsx";
import { fetchRental, rentalQueryKey } from "../queries/rentals";
import { chargeService, type Charge } from "../services/charge.service";
import { maintenanceService, type MaintenanceTicket } from "../services/maintenance.service";
import { transferService } from "../services/transfer.service";
import type { UtilityAccount, UtilityAccountType } from "../services/utilityAccount.service";
import type { ReminderRule } from "../services/reminderRule.service";
import { unwrapApiData } from "../services/api";
import { useLeadsContext } from "../context/LeadsContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import {
  useUtilityAccountsQuery,
  useDeleteUtilityAccountMutation,
  useContractTransfersQuery,
  useApproveTransferMutation,
  useProcessTransferMutation,
  useReminderRulesQuery,
  useDeleteReminderRuleMutation,
  useRunReminderRulesNowMutation,
} from "../hooks/useContracts";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { UtilityAccountModal } from "../components/UtilityAccountModal";
import { ReminderRuleModal } from "../components/ReminderRuleModal";
import { EmptyState } from "../components/ui/EmptyState";
import { Button } from "../components/ui/button";
import { Contract } from "../types";
import { formatCurrencyBRL, formatCurrencyBRL0 } from "../utils/format";

/**
 * Phase 4.5 — RentalDetails consolidates a single Rental aggregate so the
 * admin can review a locação at a glance: tenant lead, owner lead,
 * property, charges (cobranças), maintenance tickets, utility accounts
 * (contas de consumo), owner transfers (repasses) and reminder rules
 * (régua de lembretes) — all linked back to their respective detail pages
 * so navigation stays one click away.
 *
 * Powered by:
 *  - GET /rentals/:id              (toca-financial — RentalDetails service)
 *  - GET /charges?deal_id=...       (filtered by deal_id, fallback contract_id)
 *  - GET /maintenance?rental_id=...
 *  - GET /utility-accounts?contract_id=...
 *  - GET /transfers?contract_id=...
 *  - GET /reminder-rules            (tenant-wide reminder ruler)
 */
function RentalDetailsApp() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { leads } = useLeadsContext();
  const { properties } = usePropertiesContext();
  const { can } = usePermissionsContext();

  const [utilityModalOpen, setUtilityModalOpen] = useState(false);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<ReminderRule | null>(null);

  const rentalQuery = useQuery({
    queryKey: id ? rentalQueryKey(id) : ['rental', ''] as const,
    queryFn: () => fetchRental(id!),
    enabled: Boolean(id),
    staleTime: 30_000,
  });

  const rental = rentalQuery.data;

  const chargesQuery = useQuery({
    queryKey: ['rental-charges', id, rental?.deal_id],
    queryFn: async () => {
      // Prefer deal_id (denormalized in Phase 2.1); fallback to contract_id.
      const params = rental?.deal_id
        ? { deal_id: rental.deal_id, limit: 50 }
        : { contract_id: rental?.contract_id, limit: 50 };
      const res = await chargeService.getAll(params);
      return unwrapApiData<Charge[]>(res);
    },
    enabled: Boolean(rental?.deal_id || rental?.contract_id),
    staleTime: 60_000,
  });

  const ticketsQuery = useQuery({
    queryKey: ['rental-maintenance', id],
    queryFn: async () => {
      const res = await maintenanceService.getAll({ rental_id: id });
      return unwrapApiData<MaintenanceTicket[]>(res);
    },
    enabled: Boolean(id),
    staleTime: 60_000,
  });

  // Phase 5 (Onda 7) — utility accounts, owner transfers and reminder rules
  // are keyed off the rental's contract_id. Hooks run unconditionally (rules
  // of hooks) and stay disabled until contract_id is known.
  const utilityQuery = useUtilityAccountsQuery(rental?.contract_id);
  const transfersQuery = useContractTransfersQuery(rental?.contract_id);
  const reminderRulesQuery = useReminderRulesQuery();
  const deleteUtility = useDeleteUtilityAccountMutation(rental?.contract_id);
  const approveTransfer = useApproveTransferMutation(rental?.contract_id);
  const processTransfer = useProcessTransferMutation(rental?.contract_id);
  const deleteRule = useDeleteReminderRuleMutation();
  const runReminders = useRunReminderRulesNowMutation();

  const canWrite = can('rentals:write');
  const canApproveTransfer = can('finance:approve_transfer');

  if (rentalQuery.isLoading) {
    return (
      <div className="p-8 flex items-center justify-center text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin mr-2" />
        Carregando locação…
      </div>
    );
  }

  // A network/server failure is NOT the same as a missing record — surface a
  // clear message and a retry instead of the misleading "não encontrada".
  if (rentalQuery.isError) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        <AlertCircle className="w-8 h-8 mx-auto mb-3 text-status-critical" />
        <p className="font-medium text-foreground">Não foi possível carregar a locação.</p>
        <p className="text-sm mt-1">O serviço pode estar temporariamente indisponível.</p>
        <div className="flex items-center justify-center gap-2 mt-4">
          <Button variant="outline" onClick={() => navigate(-1)}>Voltar</Button>
          <Button onClick={() => rentalQuery.refetch()}>
            <RefreshCw className="w-4 h-4" /> Tentar novamente
          </Button>
        </div>
      </div>
    );
  }

  if (!rental) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        <p>Locação não encontrada.</p>
        <Button onClick={() => navigate(-1)} className="mt-4">
          Voltar
        </Button>
      </div>
    );
  }

  const tenantLead = leads.find(l => l.id === rental.tenant_lead_id);
  const ownerLead = leads.find(l => l.id === rental.owner_lead_id);
  const property = properties.find(p => p.id === rental.property_id);

  const charges = chargesQuery.data ?? [];
  const tickets = ticketsQuery.data ?? [];
  const utilityAccounts = utilityQuery.data ?? [];
  const transfers = transfersQuery.data ?? [];
  const reminderRules = reminderRulesQuery.data ?? [];

  const monthlyValue = (rental.monthly_value_cents || 0) / 100;
  const startFmt = rental.start_date ? new Date(rental.start_date).toLocaleDateString('pt-BR') : '—';
  const endFmt = rental.end_date ? new Date(rental.end_date).toLocaleDateString('pt-BR') : '—';

  const handleRemoveUtility = (account: UtilityAccount) => {
    const ok = typeof window !== 'undefined'
      ? window.confirm(`Remover ${utilityTypeLabel(account.type)} (${account.provider})?`)
      : true;
    if (!ok) return;
    deleteUtility.mutate(account.id);
  };

  const handleRemoveRule = (rule: ReminderRule) => {
    const ok = typeof window !== 'undefined'
      ? window.confirm(`Remover a regra "${rule.name}"?`)
      : true;
    if (!ok) return;
    deleteRule.mutate(rule.id);
  };

  const handleDownloadReceipt = async (transferId: string) => {
    try {
      const blob = await transferService.downloadReceipt(transferId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `repasse-${transferId.slice(0, 8)}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error: any) {
      toast.error(error?.response?.data?.message ?? "Falha ao baixar o comprovante");
    }
  };

  return (
    <div className="flex flex-col h-full bg-muted overflow-auto">
      {/* Header */}
      <div className="flex-none px-6 py-4 lg:px-8 border-b border-border bg-card sticky top-0 z-20">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => navigate(-1)}
              className="shrink-0"
              aria-label="Voltar"
            >
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-foreground truncate">
                Locação #{rental.id.slice(0, 8)}
              </h1>
              <p className="text-xs text-muted-foreground truncate">
                {property?.title || 'Imóvel'} · {formatCurrencyBRL0(monthlyValue)}/mês
              </p>
            </div>
          </div>
          <span className={clsx(
            "px-3 py-1 text-xs font-bold rounded-full shrink-0",
            rental.status === 'ACTIVE' ? "bg-status-ok-soft text-status-ok" :
            rental.status === 'ENDED' ? "bg-muted text-muted-foreground" :
            "bg-status-critical-soft text-status-critical"
          )}>
            {rental.status === 'ACTIVE' ? 'Ativa' : rental.status === 'ENDED' ? 'Encerrada' : 'Rescindida'}
          </span>
        </div>
      </div>

      <div className="flex-1 p-6 lg:p-8">
        <div className="max-w-6xl mx-auto space-y-6">
          {/* Top: 3 participant cards (tenant, owner, property). Each is a
              navigable link to its detail page so the admin can drill in. */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <ParticipantCard
              icon={UserCheck}
              accent="text-status-info"
              accentBg="bg-status-info-soft"
              title="Inquilino"
              name={tenantLead?.name || rental.tenant_lead_id}
              subtitle={tenantLead?.email || tenantLead?.phone}
              to={`/leads/${rental.tenant_lead_id}`}
            />
            <ParticipantCard
              icon={User}
              accent="text-status-warning"
              accentBg="bg-status-warning-soft"
              title="Proprietário"
              name={ownerLead?.name || rental.owner_lead_id}
              subtitle={ownerLead?.email || ownerLead?.phone}
              to={`/leads/${rental.owner_lead_id}`}
            />
            <ParticipantCard
              icon={Building2}
              accent="text-primary-600"
              accentBg="bg-primary-50"
              title="Imóvel"
              name={property?.title || rental.property_id}
              subtitle={property?.address ? formatPropertyAddressShort(property) : undefined}
              to={`/imoveis/${rental.property_id}`}
            />
          </div>

          {/* Meta facts row */}
          <div className="bg-card rounded-2xl border border-border p-5 grid grid-cols-2 md:grid-cols-4 gap-4">
            <Fact icon={Calendar} label="Início" value={startFmt} />
            <Fact icon={Calendar} label="Fim previsto" value={endFmt} />
            <Fact icon={DollarSign} label="Aluguel mensal" value={formatCurrencyBRL0(monthlyValue)} />
            {/* "Negócio" is hidden when the rental was not created from a deal. */}
            {rental.deal_id && (
              <Fact icon={Handshake} label="Negócio" value={`#${rental.deal_id.slice(0, 8)}`} to={`/esteira/deals/${rental.deal_id}`} />
            )}
          </div>

          {/* Charges + Maintenance side-by-side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-card rounded-2xl border border-border p-5">
              <h3 className="text-base font-bold text-foreground flex items-center gap-2 mb-4">
                <Wallet className="w-4 h-4 text-primary" /> Cobranças
              </h3>
              {chargesQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Carregando…</p>
              ) : charges.length === 0 ? (
                <EmptyState icon={Wallet} message="Sem cobranças geradas ainda." />
              ) : (
                <ul className="space-y-2 max-h-[420px] overflow-y-auto">
                  {charges.map(c => (
                    <li key={c.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-background/50">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground truncate">{c.description || c.type}</p>
                        <p className="text-xs text-muted-foreground">
                          Vence: {c.due_date ? new Date(c.due_date).toLocaleDateString('pt-BR') : '—'}
                        </p>
                      </div>
                      <span className={clsx(
                        "px-2 py-0.5 text-xs font-bold rounded-full shrink-0",
                        c.status === 'PAID' ? "bg-status-ok-soft text-status-ok" :
                        c.status === 'OVERDUE' ? "bg-status-critical-soft text-status-critical" :
                        c.status === 'CANCELLED' ? "bg-muted text-muted-foreground" :
                        "bg-status-warning-soft text-status-warning"
                      )}>
                        {c.status === 'PAID' ? 'Pago' :
                         c.status === 'OVERDUE' ? 'Vencido' :
                         c.status === 'CANCELLED' ? 'Cancelado' :
                         c.status === 'PARTIALLY_PAID' ? 'Parcial' : 'Pendente'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="bg-card rounded-2xl border border-border p-5">
              <h3 className="text-base font-bold text-foreground flex items-center gap-2 mb-4">
                <Wrench className="w-4 h-4 text-primary" /> Manutenção
              </h3>
              {ticketsQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Carregando…</p>
              ) : tickets.length === 0 ? (
                <EmptyState icon={Wrench} message="Sem chamados de manutenção" />
              ) : (
                <ul className="space-y-2 max-h-[420px] overflow-y-auto">
                  {tickets.map(t => (
                    <li key={t.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-background/50">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground truncate">{t.category || 'Manutenção'}</p>
                        <p className="text-xs text-muted-foreground line-clamp-1">{t.description || '—'}</p>
                      </div>
                      <span className={clsx(
                        "px-2 py-0.5 text-xs font-bold rounded-full shrink-0",
                        t.status === 'Concluído' ? "bg-status-ok-soft text-status-ok" :
                        t.status === 'Em Andamento' ? "bg-status-info-soft text-status-info" :
                        t.status === 'Cancelado' ? "bg-muted text-muted-foreground" :
                        "bg-status-warning-soft text-status-warning"
                      )}>
                        {t.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Utility accounts + Owner transfers side-by-side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Contas de consumo */}
            <div className="bg-card rounded-2xl border border-border p-5">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                  <Droplet className="w-4 h-4 text-primary" /> Contas de Consumo
                </h3>
                {canWrite && (
                  <Button size="sm" onClick={() => setUtilityModalOpen(true)}>
                    <Plus className="w-4 h-4" /> Adicionar Conta
                  </Button>
                )}
              </div>
              {utilityQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Carregando…</p>
              ) : utilityAccounts.length === 0 ? (
                <EmptyState icon={Droplet} message="Nenhuma conta de consumo vinculada." />
              ) : (
                <ul className="space-y-2 max-h-[420px] overflow-y-auto">
                  {utilityAccounts.map(account => (
                    <li key={account.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-background/50">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-9 h-9 rounded-lg bg-primary-50 text-primary-600 flex items-center justify-center shrink-0">
                          {utilityTypeIcon(account.type)}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground truncate">{utilityTypeLabel(account.type)}</p>
                          <p className="text-xs text-muted-foreground truncate">
                            {account.provider} · {account.responsible_party === 'TENANT' ? 'Inquilino' : 'Proprietário'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-bold text-foreground">
                          {formatCurrencyBRL((account.estimated_amount_cents || 0) / 100)}
                        </span>
                        {canWrite && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft"
                            onClick={() => handleRemoveUtility(account)}
                            disabled={deleteUtility.isPending}
                            aria-label="Remover conta"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Repasses ao proprietário */}
            <div className="bg-card rounded-2xl border border-border p-5">
              <h3 className="text-base font-bold text-foreground flex items-center gap-2 mb-4">
                <Banknote className="w-4 h-4 text-primary" /> Repasses ao Proprietário
              </h3>
              {transfersQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Carregando…</p>
              ) : transfers.length === 0 ? (
                <EmptyState icon={Banknote} message="Nenhum repasse registrado." />
              ) : (
                <ul className="space-y-2 max-h-[420px] overflow-y-auto">
                  {transfers.map(transfer => {
                    const badge = transferStatusBadge(transfer.status);
                    const status = (transfer.status || '').toUpperCase();
                    return (
                      <li key={transfer.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-background/50">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-foreground truncate">{transfer.reference_month || '—'}</p>
                          <p className="text-xs text-muted-foreground">
                            Líquido: {formatCurrencyBRL(transfer.net_amount || 0)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={clsx("px-2 py-0.5 text-xs font-bold rounded-full", badge.cls)}>
                            {badge.label}
                          </span>
                          {status === 'PENDING' && canApproveTransfer && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => approveTransfer.mutate(transfer.id)}
                              disabled={approveTransfer.isPending}
                              className="text-status-ok hover:text-status-ok hover:bg-status-ok-soft"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Aprovar
                            </Button>
                          )}
                          {status === 'APPROVED' && canApproveTransfer && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => processTransfer.mutate(transfer.id)}
                              disabled={processTransfer.isPending}
                            >
                              <Banknote className="w-3 h-3" /> Processar
                            </Button>
                          )}
                          {status === 'PROCESSED' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDownloadReceipt(transfer.id)}
                            >
                              <Download className="w-3 h-3" /> Comprovante
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Régua de lembretes (reminder rules — tenant-wide) */}
          <div className="bg-card rounded-2xl border border-border p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                <Bell className="w-4 h-4 text-primary" /> Régua de Lembretes
              </h3>
              {canWrite && (
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => runReminders.mutate()}
                    disabled={runReminders.isPending}
                  >
                    <Play className="w-3.5 h-3.5" /> Executar lembretes
                  </Button>
                  <Button size="sm" onClick={() => { setEditingRule(null); setReminderModalOpen(true); }}>
                    <Plus className="w-4 h-4" /> Nova Regra
                  </Button>
                </div>
              )}
            </div>
            {reminderRulesQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">Carregando…</p>
            ) : reminderRulesQuery.isError ? (
              <p className="text-sm text-muted-foreground">Régua de lembretes indisponível no momento.</p>
            ) : reminderRules.length === 0 ? (
              <EmptyState icon={Bell} message="Nenhuma régua de lembrete configurada." />
            ) : (
              <ul className="space-y-2">
                {reminderRules.map(rule => (
                  <li key={rule.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-background/50">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground truncate">{rule.name}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {reminderTriggerLabel(rule)} · {rule.channels.join(', ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={clsx(
                        "px-2 py-0.5 text-xs font-bold rounded-full",
                        rule.enabled ? "bg-status-ok-soft text-status-ok" : "bg-muted text-muted-foreground"
                      )}>
                        {rule.enabled ? 'Ativa' : 'Inativa'}
                      </span>
                      {canWrite && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => { setEditingRule(rule); setReminderModalOpen(true); }}
                          >
                            Editar
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft"
                            onClick={() => handleRemoveRule(rule)}
                            disabled={deleteRule.isPending}
                            aria-label="Remover regra"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Linked contract — prominent entry into the full contract page
              (minuta, signatários, PDF assinado). */}
          {rental.contract_id && (
            <Link
              to={`/contratos/${rental.contract_id}`}
              className="bg-card rounded-2xl border border-border p-5 flex items-center gap-4 hover:border-primary-300 hover:shadow-md transition-all group"
            >
              <div className="w-12 h-12 rounded-xl bg-status-ok-soft flex items-center justify-center shrink-0">
                <FileCheck className="w-6 h-6 text-status-ok" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-foreground group-hover:text-primary-700 transition-colors">
                  Ver contrato vinculado
                </p>
                <p className="text-xs text-muted-foreground">
                  Abrir o contrato desta locação — minuta, assinaturas e PDF assinado.
                </p>
              </div>
              <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" />
            </Link>
          )}
        </div>
      </div>

      {utilityModalOpen && (
        <UtilityAccountModal
          contract={{
            id: rental.contract_id,
            property_id: rental.property_id,
            client: tenantLead?.name ?? '',
            property_title: property?.title ?? '',
          } as Contract}
          onClose={() => setUtilityModalOpen(false)}
        />
      )}

      {reminderModalOpen && (
        <ReminderRuleModal
          rule={editingRule}
          onClose={() => { setReminderModalOpen(false); setEditingRule(null); }}
        />
      )}
    </div>
  );
}

type ParticipantCardProps = {
  icon: typeof Home;
  accent: string;
  accentBg: string;
  title: string;
  name: string;
  subtitle?: string;
  to: string;
};

function ParticipantCard({ icon: Icon, accent, accentBg, title, name, subtitle, to }: ParticipantCardProps) {
  return (
    <Link
      to={to}
      className="bg-card rounded-2xl border border-border p-5 hover:border-primary-300 hover:shadow-md transition-all group block"
    >
      <div className="flex items-center gap-3">
        <div className={clsx("w-10 h-10 rounded-full flex items-center justify-center shrink-0", accentBg)}>
          <Icon className={clsx("w-5 h-5", accent)} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">{title}</p>
          <p className="text-sm font-bold text-foreground truncate group-hover:text-primary-700 transition-colors">{name}</p>
          {subtitle && <p className="text-xs text-muted-foreground truncate mt-0.5">{subtitle}</p>}
        </div>
      </div>
    </Link>
  );
}

type FactProps = {
  icon: typeof Home;
  label: string;
  value: string;
  to?: string;
};

function Fact({ icon: Icon, label, value, to }: FactProps) {
  const content = (
    <>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold mb-1 flex items-center gap-1.5">
        <Icon className="w-3 h-3" /> {label}
      </p>
      <p className="text-sm font-bold text-foreground">{value}</p>
    </>
  );
  if (to) {
    return (
      <Link to={to} className="block hover:text-primary-700 transition-colors">
        {content}
      </Link>
    );
  }
  return <div>{content}</div>;
}

function formatPropertyAddressShort(property: { address?: { street?: string; neighborhood?: string; city?: string } }): string {
  if (!property.address) return '';
  const parts = [property.address.street, property.address.neighborhood, property.address.city].filter(Boolean);
  return parts.join(', ');
}

function utilityTypeLabel(type: UtilityAccountType): string {
  return ({
    AGUA: 'Água',
    ENERGIA: 'Energia',
    GAS: 'Gás',
    CONDOMINIO: 'Condomínio',
    IPTU: 'IPTU',
    INTERNET: 'Internet',
    SEGURO: 'Seguro',
    OUTROS: 'Outros',
  } as Record<UtilityAccountType, string>)[type] ?? type;
}

function utilityTypeIcon(type: UtilityAccountType): ReactNode {
  switch (type) {
    case 'AGUA': return <Droplet className="w-4 h-4" />;
    case 'ENERGIA': return <Zap className="w-4 h-4" />;
    case 'GAS': return <Flame className="w-4 h-4" />;
    case 'CONDOMINIO': return <Building2 className="w-4 h-4" />;
    case 'IPTU': return <Receipt className="w-4 h-4" />;
    case 'SEGURO': return <ShieldCheck className="w-4 h-4" />;
    default: return <FileText className="w-4 h-4" />;
  }
}

function transferStatusBadge(status: string): { label: string; cls: string } {
  const normalized = (status || '').toUpperCase();
  if (normalized === 'PROCESSED') return { label: 'Processado', cls: 'bg-status-ok-soft text-status-ok' };
  if (normalized === 'APPROVED') return { label: 'Aprovado', cls: 'bg-status-info-soft text-status-info' };
  if (normalized === 'CANCELLED') return { label: 'Cancelado', cls: 'bg-muted text-muted-foreground' };
  return { label: 'Pendente', cls: 'bg-status-warning-soft text-status-warning' };
}

function reminderTriggerLabel(rule: ReminderRule): string {
  const days = rule.offset_days;
  switch (rule.trigger_type) {
    case 'BEFORE_DUE': return `${days} dia(s) antes do vencimento`;
    case 'AFTER_DUE': return `${days} dia(s) após o vencimento`;
    default: return 'No vencimento';
  }
}

void RentalDetailsApp;
