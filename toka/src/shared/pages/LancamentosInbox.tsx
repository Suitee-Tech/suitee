import { useMemo, useState, useCallback, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { AlertOctagon, Plus } from "lucide-react";
import { toast } from "sonner";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { Button } from "../ui/button";

import { LancamentosKpis } from "../components/lancamentos/LancamentosKpis";
import { LancamentosFilters } from "../components/lancamentos/LancamentosFilters";
import { LancamentosTable } from "../components/lancamentos/LancamentosTable";
import { LancamentoSimpleDrawer } from "../components/lancamentos/LancamentoSimpleDrawer";
import { NovoLancamentoModal, type NovoLancamentoKind } from "../components/lancamentos/NovoLancamentoModal";
import { NovaComissaoModal } from "../components/lancamentos/NovaComissaoModal";
import { NovaTransacaoModal, type NovaTransacaoDirection } from "../components/lancamentos/NovaTransacaoModal";
import { PagadoresView, type PagadorGroup } from "../components/lancamentos/PagadoresView";

import { ChargeDetailDrawer } from "../components/ChargeDetailDrawer";
import { CommissionDetailDrawer, type CommissionDrawerAction } from "../components/CommissionDetailDrawer";
import { NovoRepasseModal } from "../components/NovoRepasseModal";
import { NovaCobrancaModal } from "../components/NovaCobrancaModal";
import { MarkPaidModal } from "../components/MarkPaidModal";
import { MarkPaidCommissionModal } from "../components/MarkPaidCommissionModal";
import { CancelarCobrancaDialog } from "../components/CancelarCobrancaDialog";

import { groupByKind, useLancamentosList, type LancamentosFilters as FiltersState } from "../queries/lancamentos";
import type { Lancamento, LancamentoKind } from "../lib/lancamentos/types";

import { chargeService, type Charge } from "../services/charge.service";
import { commissionService, type Commission } from "../services/commission.service";
import { transferService } from "../services/transfer.service";
import { transactionService } from "../services/transaction.service";

import { useContractsContext } from "../context/ContractsContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import { usePermissionsContext } from "../context/PermissionsContext";

import { formatCurrencyBRL0 } from "../utils/format";
import { mapChargeStatus } from "../utils/charge";

type ActiveTab = LancamentoKind | "all" | "pagadores";

function parseKindTab(v: string | null): ActiveTab {
  if (!v) return "all";
  if (v === "all") return "all";
  if (v === "pagadores") return "pagadores";
  if (v === "charge" || v === "commission" || v === "transfer" || v === "royalty" || v === "transaction") return v;
  return "all";
}

function kindLabel(kind: ActiveTab) {
  switch (kind) {
    case "charge":
      return "Cobranças";
    case "commission":
      return "Comissões";
    case "transfer":
      return "Repasses";
    case "royalty":
      return "Royalties";
    case "transaction":
      return "Caixa";
    case "pagadores":
      return "Pagadores";
    default:
      return "Todos";
  }
}

type DrawerKind = "charge" | "commission" | "transfer" | "royalty" | "transaction" | null;

export function LancamentosInbox() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<ActiveTab>(() => parseKindTab(searchParams.get("kind")));
  const [filters, setFilters] = useState<FiltersState>(() => {
    const counterparty_id = searchParams.get("counterparty_id");
    const counterparty_kind = searchParams.get("counterparty_kind") || undefined;
    const q = searchParams.get("q") || "";
    const divergentOnly = searchParams.get("divergent") === "1";
    return {
      search: q,
      statuses: [],
      from: undefined,
      to: undefined,
      divergentOnly: divergentOnly || undefined,
      counterparty: counterparty_id ? { id: counterparty_id, kind: (counterparty_kind as any) || undefined } : undefined,
    };
  });

  const { can } = usePermissionsContext();
  const canWrite = can("finance:write");
  const canApproveTransfer = can("finance:approve_transfer");

  const { contracts } = useContractsContext();
  const { properties } = usePropertiesContext();

  const queryFilters = useMemo(() => {
    const kinds = activeTab === "all" || activeTab === "pagadores" ? undefined : [activeTab as LancamentoKind];
    return { ...filters, kinds };
  }, [filters, activeTab]);

  const { data: lancamentos, isLoading, partialFailures, refetchAll } = useLancamentosList(queryFilters);
  const grouped = useMemo(() => groupByKind(lancamentos), [lancamentos]);
  const allCount = lancamentos.length;

  const [drawerOpen, setDrawerOpen] = useState<DrawerKind>(null);
  const [selectedLancamento, setSelectedLancamento] = useState<Lancamento | null>(null);

  const [showNovoLancamento, setShowNovoLancamento] = useState(false);
  const [novoKind, setNovoKind] = useState<NovoLancamentoKind | null>(null);

  const [editingCharge, setEditingCharge] = useState<Charge | null>(null);
  const [markPaidCharge, setMarkPaidCharge] = useState<Charge | null>(null);
  const [cancelCharge, setCancelCharge] = useState<Charge | null>(null);

  const [editingCommission, setEditingCommission] = useState<Commission | null>(null);
  const [markPaidCommission, setMarkPaidCommission] = useState<Commission | null>(null);

  const [novoRepasseOpen, setNovoRepasseOpen] = useState(false);
  const [novaTransacaoDir, setNovaTransacaoDir] = useState<NovaTransacaoDirection | null>(null);

  useEffect(() => {
    const next = parseKindTab(searchParams.get("kind"));
    setActiveTab(next);
  }, [searchParams]);

  const updateUrl = useCallback(
    (patch: Record<string, string | null | undefined>) => {
      const next = new URLSearchParams(searchParams);
      Object.entries(patch).forEach(([k, v]) => {
        if (!v) next.delete(k);
        else next.set(k, v);
      });
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const onTabChange = (tab: ActiveTab) => {
    setActiveTab(tab);
    updateUrl({ kind: tab === "all" ? null : tab });
  };

  const handleSelect = (l: Lancamento) => {
    setSelectedLancamento(l);
    setDrawerOpen(l.kind);
  };

  const closeDrawer = () => {
    setDrawerOpen(null);
    setSelectedLancamento(null);
  };

  const openGenericDrawer = (l: Lancamento) => {
    setSelectedLancamento(l);
    setDrawerOpen(l.kind);
  };

  const openChargeDetail = async (l: Lancamento) => {
    if (l.kind !== "charge") return;
    const charge = l.source as Charge;
    setEditingCharge(charge);
  };

  const openCommissionDetail = async (l: Lancamento) => {
    if (l.kind !== "commission") return;
    const commission = l.source as Commission;
    setEditingCommission(commission);
  };

  const openTransferDetail = (l: Lancamento) => {
    openGenericDrawer(l);
  };

  const openRoyaltyDetail = (l: Lancamento) => {
    openGenericDrawer(l);
  };

  const navigateToSpecific = (l: Lancamento) => {
    if (l.kind === "charge") {
      navigate("/finance?tab=cobrancas");
      return;
    }
    if (l.kind === "commission") {
      navigate("/finance?tab=comissoes");
      return;
    }
    if (l.kind === "transfer") {
      navigate("/finance?tab=repasses");
      return;
    }
    if (l.kind === "royalty") {
      navigate("/finance?tab=royalties");
      return;
    }
    if (l.kind === "transaction") {
      navigate("/financeiro/lancamentos?kind=transaction");
      return;
    }
  };

  const handleSettleTransaction = async (l: Lancamento) => {
    try {
      await transactionService.settle(l.id);
      toast.success("Lançamento baixado.");
      closeDrawer();
      refetchAll();
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível dar baixa no lançamento.");
    }
  };

  const handleApproveTransfer = async (l: Lancamento) => {
    try {
      await transferService.approve(l.id);
      toast.success("Repasse aprovado.");
      closeDrawer();
      refetchAll();
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível aprovar o repasse.");
    }
  };

  const handleProcessTransfer = async (l: Lancamento) => {
    try {
      await transferService.process(l.id);
      toast.success("Repasse processado.");
      closeDrawer();
      refetchAll();
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível processar o repasse.");
    }
  };

  const onSelectPagador = (g: PagadorGroup) => {
    if (g.id) {
      setFilters((f) => ({ ...f, counterparty: { id: g.id as string, kind: g.kind as never } }));
      updateUrl({ counterparty_id: g.id, counterparty_kind: g.kind });
    } else {
      setFilters((f) => ({ ...f, search: g.label }));
      updateUrl({ q: g.label });
    }
    onTabChange("all");
  };

  const selectedContractInfo = useMemo(() => {
    if (!selectedLancamento) return undefined;
    const contractId = selectedLancamento.origin.entity_kind === "contract" ? selectedLancamento.origin.entity_id : undefined;
    if (!contractId) return undefined;
    const contract = contracts.find((c) => c.id === contractId);
    const property = properties.find((p) => p.id === contract?.property_id);
    return {
      id: contract?.id,
      property_title: property?.title,
      client: contract?.client,
    };
  }, [selectedLancamento, contracts, properties]);

  const selectedChargeLabels = useMemo(() => {
    if (!selectedLancamento || selectedLancamento.kind !== "charge") return {};
    const charge = selectedLancamento.source as Charge;
    const contract = contracts.find((c) => c.id === charge.contract_id);
    const property = properties.find((p) => p.id === charge.property_id);
    return {
      tenantLabel: contract?.client,
      propertyLabel: property?.title,
      ownerLabel: charge.owner_id,
    };
  }, [selectedLancamento, contracts, properties]);

  const onChargeAction = async (action: any, charge: Charge) => {
    if (action === "edit") {
      setEditingCharge(charge);
      return;
    }
    if (action === "pay") {
      setMarkPaidCharge(charge);
      return;
    }
    if (action === "cancel") {
      setCancelCharge(charge);
      return;
    }
    if (action === "notify") {
      toast.info("Notificação enviada.");
      return;
    }
    if (action === "receipt") {
      toast.info("Abrindo recibo...");
      return;
    }
  };

  const onCommissionAction = async (action: CommissionDrawerAction, commission: Commission) => {
    if (commission.payout_order_id) {
      toast.info("Esta comissão é gerenciada pela ordem de payout vinculada.");
      closeDrawer();
      navigate("/financeiro/payouts");
      return;
    }
    if (action === "pay") {
      setMarkPaidCommission(commission);
      return;
    }
    if (action === "approve") {
      try {
        await commissionService.approve(commission.id);
        toast.success("Comissão aprovada.");
        refetchAll();
        closeDrawer();
      } catch (err) {
        console.error(err);
        toast.error("Não foi possível aprovar a comissão.");
      }
      return;
    }
    if (action === "cancel") {
      try {
        await commissionService.cancel(commission.id);
        toast.success("Comissão cancelada.");
        refetchAll();
        closeDrawer();
      } catch (err) {
        console.error(err);
        toast.error("Não foi possível cancelar a comissão.");
      }
      return;
    }
    if (action === "reverse") {
      const reason = window.prompt("Motivo do estorno da comissão:");
      if (reason === null) return;
      try {
        await commissionService.reverse(commission.id, reason);
        toast.success("Comissão estornada.");
        refetchAll();
        closeDrawer();
      } catch (err) {
        console.error(err);
        toast.error("Não foi possível estornar a comissão.");
      }
      return;
    }
  };

  const handleCreateNovoKind = (kind: NovoLancamentoKind) => {
    setShowNovoLancamento(false);
    if (kind === "entrada" || kind === "saida") {
      setNovaTransacaoDir(kind);
      return;
    }
    setNovoKind(kind);
    if (kind === "transfer") setNovoRepasseOpen(true);
  };

  const handleCreateCharge = async (data: any) => {
    try {
      await chargeService.create(data);
      toast.success("Cobrança criada.");
      setNovoKind(null);
      refetchAll();
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível criar a cobrança.");
    }
  };

  const handleCreateRepasse = async (data: any) => {
    try {
      await transferService.create(data);
      toast.success("Repasse criado.");
      setNovoRepasseOpen(false);
      setNovoKind(null);
      refetchAll();
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível criar o repasse.");
    }
  };

  const handleMarkPaidCharge = async (chargeId: string, payload: any) => {
    try {
      await chargeService.markPaid(chargeId, payload);
      toast.success("Cobrança marcada como paga.");
      setMarkPaidCharge(null);
      refetchAll();
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível marcar como paga.");
    }
  };

  const handleCancelCharge = async (reason: string) => {
    if (!cancelCharge) return;
    try {
      await chargeService.cancel(cancelCharge.id, reason);
      toast.success("Cobrança cancelada.");
      setCancelCharge(null);
      refetchAll();
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível cancelar a cobrança.");
    }
  };

  const handleMarkPaidCommission = async (commissionId: string, payload: any) => {
    try {
      await commissionService.pay(commissionId, payload);
      toast.success("Comissão marcada como paga.");
      setMarkPaidCommission(null);
      refetchAll();
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível marcar a comissão como paga.");
    }
  };

  const headerRight = (
    <div className="flex items-center gap-2">
      {partialFailures.length > 0 && (
        <button type="button" onClick={refetchAll} className="inline-flex items-center gap-2 px-3 py-2 text-xs font-bold rounded-xl border border-status-warning/40 bg-status-warning-soft text-status-warning">
          <AlertOctagon className="w-4 h-4" />
          Falha parcial ({partialFailures.length}) — tentar novamente
        </button>
      )}
      {canWrite && (
        <Button onClick={() => setShowNovoLancamento(true)}>
          <Plus className="w-4 h-4" /> Novo
        </Button>
      )}
    </div>
  );

  const visible = useMemo(() => {
    if (activeTab === "all" || activeTab === "pagadores") return lancamentos;
    return grouped[activeTab as LancamentoKind];
  }, [activeTab, grouped, lancamentos]);

  const extensionColumn = useMemo(() => {
    if (activeTab !== "charge") return undefined;
    return {
      header: "Inquilino",
      render: (l: Lancamento) => {
        if (l.kind !== "charge") return null;
        const charge = l.source as Charge;
        const tenantPartyId = charge.tenant_party_id;
        if (!tenantPartyId) return <span className="text-muted-foreground">—</span>;
        const contract = contracts.find((c) => c.id === charge.contract_id);
        return <span className="text-sm text-foreground">{contract?.client || tenantPartyId}</span>;
      },
    };
  }, [activeTab, contracts]);

  const tableSelect = (l: Lancamento) => {
    if (l.kind === "charge") openChargeDetail(l);
    else if (l.kind === "commission") openCommissionDetail(l);
    else if (l.kind === "transfer") openTransferDetail(l);
    else if (l.kind === "royalty") openRoyaltyDetail(l);
    else openGenericDrawer(l);
  };

  return (
    <div className="space-y-4 p-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Lançamentos</h1>
          <p className="text-sm text-muted-foreground">
            Inbox unificada de cobranças, comissões, repasses, royalties e caixa · {formatCurrencyBRL0(visible.reduce((s, l) => s + (l.amount || 0), 0))} · {visible.length} itens
          </p>
        </div>
        {headerRight}
      </div>

      <LancamentosKpis lancamentos={lancamentos} />

      <Tabs value={activeTab} onValueChange={(v) => onTabChange(parseKindTab(v))} className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <TabsList>
            <TabsTrigger value="all">Todos ({allCount})</TabsTrigger>
            <TabsTrigger value="charge">Cobranças ({grouped.charge.length})</TabsTrigger>
            <TabsTrigger value="commission">Comissões ({grouped.commission.length})</TabsTrigger>
            <TabsTrigger value="transfer">Repasses ({grouped.transfer.length})</TabsTrigger>
            <TabsTrigger value="royalty">Royalties ({grouped.royalty.length})</TabsTrigger>
            <TabsTrigger value="transaction">Caixa ({grouped.transaction.length})</TabsTrigger>
            <TabsTrigger value="pagadores">Pagadores</TabsTrigger>
          </TabsList>
          <div className="text-xs text-muted-foreground font-bold">{kindLabel(activeTab)}</div>
        </div>

        <LancamentosFilters value={filters} onChange={(next) => { setFilters(next); updateUrl({ q: next.search || null, divergent: next.divergentOnly ? "1" : null }); }} />

        <TabsContent value={activeTab}>
          {activeTab === "pagadores" ? (
            <PagadoresView lancamentos={lancamentos} onSelect={onSelectPagador} />
          ) : (
            <LancamentosTable
              lancamentos={visible}
              isLoading={isLoading}
              onSelect={tableSelect}
              extensionColumn={extensionColumn}
            />
          )}
        </TabsContent>
      </Tabs>

      {drawerOpen && selectedLancamento && (drawerOpen === "transfer" || drawerOpen === "royalty" || drawerOpen === "transaction") && (
        <LancamentoSimpleDrawer
          lancamento={selectedLancamento}
          onClose={closeDrawer}
          onNavigate={navigateToSpecific}
          actions={{
            canApprove: drawerOpen === "transfer" && selectedLancamento.status === "pendente" && canApproveTransfer,
            canProcess: drawerOpen === "transfer" && selectedLancamento.status === "aprovado" && canApproveTransfer,
            canSettle: drawerOpen === "transaction" && (selectedLancamento.status === "pendente" || selectedLancamento.status === "vencido") && canWrite,
            onApprove: () => handleApproveTransfer(selectedLancamento),
            onProcess: () => handleProcessTransfer(selectedLancamento),
            onSettle: () => handleSettleTransaction(selectedLancamento),
          }}
        />
      )}

      {editingCharge && (
        <ChargeDetailDrawer
          charge={editingCharge}
          contract={selectedContractInfo}
          ownerLabel={selectedChargeLabels.ownerLabel}
          tenantLabel={selectedChargeLabels.tenantLabel}
          propertyLabel={selectedChargeLabels.propertyLabel}
          onClose={() => setEditingCharge(null)}
          onAction={onChargeAction}
        />
      )}

      {editingCommission && (
        <CommissionDetailDrawer
          commission={editingCommission}
          brokerLabel={editingCommission.broker_id}
          contractLabel={editingCommission.contract_id}
          onClose={() => setEditingCommission(null)}
          onAction={onCommissionAction}
          onCommissionChange={(updated) => setEditingCommission(updated)}
        />
      )}

      {showNovoLancamento && <NovoLancamentoModal onClose={() => setShowNovoLancamento(false)} onSelect={handleCreateNovoKind} />}

      {novoKind === "charge" && (
        <NovaCobrancaModal
          onClose={() => setNovoKind(null)}
          onSave={handleCreateCharge}
          contracts={contracts}
          properties={properties}
        />
      )}

      {novoKind === "commission" && <NovaComissaoModal onClose={() => setNovoKind(null)} onCreated={refetchAll} />}

      {novaTransacaoDir && (
        <NovaTransacaoModal
          direction={novaTransacaoDir}
          onClose={() => setNovaTransacaoDir(null)}
          onCreated={refetchAll}
        />
      )}

      {novoRepasseOpen && (
        <NovoRepasseModal
          onClose={() => { setNovoRepasseOpen(false); setNovoKind(null); }}
          onSave={handleCreateRepasse}
          contracts={contracts}
        />
      )}

      {markPaidCharge && (
        <MarkPaidModal
          chargeId={markPaidCharge.id}
          defaultAmount={markPaidCharge.total_amount || markPaidCharge.amount}
          onClose={() => setMarkPaidCharge(null)}
          onSave={handleMarkPaidCharge}
        />
      )}

      {markPaidCommission && (
        <MarkPaidCommissionModal
          commissionId={markPaidCommission.id}
          brokerLabel={markPaidCommission.broker_id}
          netAmount={markPaidCommission.net_amount}
          onClose={() => setMarkPaidCommission(null)}
          onSave={handleMarkPaidCommission}
        />
      )}

      <CancelarCobrancaDialog
        open={!!cancelCharge}
        contextLine={cancelCharge ? `${cancelCharge.description || "Cobrança"} · ${formatCurrencyBRL0(cancelCharge.total_amount || cancelCharge.amount)} · ${mapChargeStatus(cancelCharge.status)}` : undefined}
        onCancel={() => setCancelCharge(null)}
        onConfirm={handleCancelCharge}
      />
    </div>
  );
}
