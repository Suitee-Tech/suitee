import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { AlertTriangle, RefreshCw, Inbox as InboxIcon, X, Plus } from "lucide-react";
import { toast } from "sonner";

export { LancamentosInbox } from "../../shared/pages/LancamentosInbox";

import { Tabs, TabsList, TabsTrigger, TabsContent } from "../components/ui/tabs";
import { Button } from "../components/ui/button";

import { LancamentosKpis } from "../components/lancamentos/LancamentosKpis";
import { LancamentosFilters } from "../components/lancamentos/LancamentosFilters";
import { LancamentosTable } from "../components/lancamentos/LancamentosTable";
import { LancamentoSimpleDrawer } from "../components/lancamentos/LancamentoSimpleDrawer";
import { ChargeDetailDrawer } from "../components/ChargeDetailDrawer";
import { CommissionDetailDrawer } from "../components/CommissionDetailDrawer";
import { NovaCobrancaModal } from "../components/NovaCobrancaModal";
import { NovoRepasseModal } from "../components/NovoRepasseModal";
import { MarkPaidModal } from "../components/MarkPaidModal";
import { MarkPaidCommissionModal } from "../components/MarkPaidCommissionModal";
import { CancelarCobrancaDialog } from "../components/CancelarCobrancaDialog";
import {
  NovoLancamentoModal,
  type NovoLancamentoKind,
} from "../components/lancamentos/NovoLancamentoModal";
import { NovaComissaoModal } from "../components/lancamentos/NovaComissaoModal";

import {
  useLancamentosList,
  groupByKind,
  type LancamentosFilters as FiltersState,
} from "../queries/lancamentos";
import type {
  CounterpartyKind,
  Lancamento,
  LancamentoKind,
} from "../lib/lancamentos/types";
import {
  chargeService,
  type Charge as ChargeDTO,
} from "../services/charge.service";
import {
  commissionService,
  type Commission as CommissionDTO,
} from "../services/commission.service";
import {
  transferService,
  type CreateTransferDTO,
} from "../services/transfer.service";
import { formatCurrencyBRL0 } from "../utils/format";
import type { ChargeAction } from "../utils/charge";
import type { CommissionDrawerAction } from "../components/CommissionDetailDrawer";
import { useContractsContext } from "../context/ContractsContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";

type TabKey = "todos" | LancamentoKind;

const TAB_ORDER: TabKey[] = [
  "todos",
  "charge",
  "commission",
  "transfer",
  "royalty",
];

const TAB_LABEL: Record<TabKey, string> = {
  todos: "Todos",
  charge: "Cobranças",
  commission: "Comissões",
  transfer: "Repasses",
  royalty: "Royalties",
};

const VALID_COUNTERPARTY_KINDS: CounterpartyKind[] = [
  "tenant",
  "owner",
  "broker",
  "partner",
  "external",
  "desconhecido",
];

function initialFiltersFromUrl(
  params: URLSearchParams,
): FiltersState {
  const initial: FiltersState = {};
  const search = params.get("search");
  if (search) initial.search = search;
  const cpId = params.get("counterparty_id");
  const cpKindRaw = params.get("counterparty_kind") || undefined;
  const cpKind = cpKindRaw && (VALID_COUNTERPARTY_KINDS as string[]).includes(cpKindRaw)
    ? (cpKindRaw as CounterpartyKind)
    : undefined;
  if (cpId) initial.counterparty = { id: cpId, kind: cpKind };
  return initial;
}

function LancamentosInboxApp() {
  const navigate = useNavigate();
  const { can } = usePermissionsContext();
  const { contracts } = useContractsContext();
  const { properties } = usePropertiesContext();
  const canSeeRoyalties = can("partnerships:read");
  const canWrite = can("finance:write");

  // Inicializa os filtros a partir da URL apenas no primeiro render —
  // o usuário pode mexer livremente depois sem que a URL "force"
  // o estado de volta. Deep link via CounterpartyLancamentosLink
  // (Fase 4) cai aqui.
  const [searchParams] = useSearchParams();
  const [filters, setFilters] = useState<FiltersState>(() =>
    initialFiltersFromUrl(searchParams),
  );
  const [tab, setTab] = useState<TabKey>("todos");
  const [selected, setSelected] = useState<Lancamento | null>(null);

  // Criação: seletor de tipo + qual modal de criação está aberto.
  const [showKindSelector, setShowKindSelector] = useState(false);
  const [createKind, setCreateKind] = useState<NovoLancamentoKind | null>(null);

  // Ações in-place sobre o item selecionado (substituem o redirect para
  // /financeiro). Guardamos o objeto cru (source) já narrow-ado.
  const [payingCharge, setPayingCharge] = useState<ChargeDTO | null>(null);
  const [cancellingCharge, setCancellingCharge] = useState<ChargeDTO | null>(null);
  const [payingCommission, setPayingCommission] = useState<CommissionDTO | null>(null);

  const queryFilters = useMemo<FiltersState>(() => {
    if (tab === "todos") return filters;
    return { ...filters, kinds: [tab] };
  }, [filters, tab]);

  const { data, isLoading, isError, partialFailures, refetchAll } =
    useLancamentosList(queryFilters);

  // Para os contadores das abas usamos a coleção SEM o filtro de kind
  // (mas com filtros de busca/status/período aplicados) — assim cada
  // aba mostra "quantos itens existem ali agora", coerente com o que
  // o usuário verá ao clicar.
  const { data: dataAcrossKinds } = useLancamentosList(filters);
  const grouped = useMemo(() => groupByKind(dataAcrossKinds), [dataAcrossKinds]);

  const visibleTabs = useMemo<TabKey[]>(
    () => TAB_ORDER.filter((t) => t !== "royalty" || canSeeRoyalties),
    [canSeeRoyalties],
  );

  const totalBruto = useMemo(
    () => dataAcrossKinds.reduce((s, l) => s + (l.amount || 0), 0),
    [dataAcrossKinds],
  );

  const openDrawer = (l: Lancamento) => setSelected(l);
  const closeDrawer = () => setSelected(null);

  // ── Criação ──────────────────────────────────────────────────────────
  const handleSelectKind = (kind: NovoLancamentoKind) => {
    setShowKindSelector(false);
    setCreateKind(kind);
  };
  const closeCreate = () => setCreateKind(null);
  const afterCreate = () => {
    refetchAll();
    closeCreate();
  };

  // Mapeia o form (loose) do NovoRepasseModal para um CreateTransferDTO
  // válido, resolvendo owner_id/property_id a partir do contrato e o
  // reference_month do campo `month`. O modal coleta deduções em R$;
  // convertemos admin_fee (R$) para admin_fee_percent quando há bruto e
  // dobramos irrf + other_discounts em other_deductions. O backend
  // revalida e recalcula o net.
  const buildTransferDTO = (
    data: Partial<CreateTransferDTO> & {
      admin_fee?: number;
      irrf?: number;
      other_discounts?: number;
      month?: string;
      description?: string;
    },
  ): CreateTransferDTO | null => {
    const contract = contracts.find((c) => c.id === data.contract_id);
    if (!contract) {
      toast.error("Contrato do repasse não encontrado.");
      return null;
    }
    const property = contract.property_id
      ? properties.find((p) => p.id === contract.property_id)
      : undefined;
    const ownerId = property?.ownerId ?? property?.owners?.[0]?.id ?? "";
    const propertyId = contract.property_id ?? "";
    if (!ownerId || !propertyId) {
      toast.error("Imóvel sem proprietário vinculado — corrija o contrato antes.");
      return null;
    }
    const referenceMonth = data.month || "";
    if (!referenceMonth) {
      toast.error("Informe o mês de referência do repasse.");
      return null;
    }
    const grossRent = data.gross_rent ?? 0;
    const adminFeeBRL = data.admin_fee ?? 0;
    const adminFeePercent =
      grossRent > 0 ? Number(((adminFeeBRL / grossRent) * 100).toFixed(4)) : 0;
    const otherDeductions = (data.irrf ?? 0) + (data.other_discounts ?? 0);
    return {
      contract_id: contract.id,
      owner_id: ownerId,
      property_id: propertyId,
      reference_month: referenceMonth,
      gross_rent: grossRent,
      admin_fee_percent: adminFeePercent,
      other_deductions: otherDeductions > 0 ? otherDeductions : undefined,
      notes: data.description?.trim() || undefined,
    };
  };

  // ── Ações de cobrança (drawer) ───────────────────────────────────────
  const handleChargeAction = (action: ChargeAction, charge: ChargeDTO) => {
    switch (action) {
      case "pay":
        closeDrawer();
        setPayingCharge(charge);
        break;
      case "cancel":
        closeDrawer();
        setCancellingCharge(charge);
        break;
      case "edit":
        // Edição mora em /financeiro (modal dual). A Inbox foca em criar +
        // liquidar; redirecionamos só nesse caso.
        toast.info("Edição de cobrança fica em /financeiro. Levando você para lá.");
        navigate("/financeiro");
        closeDrawer();
        break;
      case "notify":
        chargeService
          .notify(charge.id)
          .then(() => toast.success("Lembrete enviado."))
          .catch(() => toast.error("Não foi possível enviar o lembrete."));
        break;
      case "receipt":
        toast.info("Recibo disponível em /financeiro.");
        break;
    }
  };

  // ── Ações de comissão (drawer) ───────────────────────────────────────
  const handleCommissionAction = async (
    action: CommissionDrawerAction,
    commission: CommissionDTO,
  ) => {
    if (action === "approve") {
      try {
        await commissionService.approve(commission.id);
        toast.success("Comissão aprovada.");
        refetchAll();
        closeDrawer();
      } catch {
        toast.error("Não foi possível aprovar a comissão.");
      }
      return;
    }
    if (action === "pay") {
      closeDrawer();
      setPayingCommission(commission);
      return;
    }
    if (action === "cancel") {
      try {
        await commissionService.cancel(commission.id);
        toast.success("Comissão cancelada.");
        refetchAll();
        closeDrawer();
      } catch {
        toast.error("Não foi possível cancelar a comissão.");
      }
    }
  };

  // ── Ações de repasse / royalty (drawer simples) ──────────────────────
  const handleTransferAction = async (action: "approve" | "process", l: Lancamento) => {
    try {
      if (action === "approve") {
        await transferService.approve(l.id);
        toast.success("Repasse aprovado.");
      } else {
        await transferService.process(l.id);
        toast.success("Repasse processado.");
      }
      refetchAll();
      closeDrawer();
    } catch {
      toast.error("Não foi possível atualizar o repasse.");
    }
  };

  const handleDownloadReceipt = async (l: Lancamento) => {
    try {
      const blob = await transferService.downloadReceipt(l.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `recibo-repasse-${l.id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Não foi possível baixar o recibo.");
    }
  };

  return (
    <div className="px-4 sm:px-6 lg:px-8 py-6 space-y-6 max-w-[1440px] mx-auto w-full">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <InboxIcon className="w-6 h-6 text-primary-600" /> Lançamentos
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Visão única de cobranças, comissões, repasses e royalties.{" "}
            <span className="hidden sm:inline">
              Total bruto filtrado:{" "}
              <strong className="text-foreground tabular-nums">
                {formatCurrencyBRL0(totalBruto)}
              </strong>
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={refetchAll}>
            <RefreshCw className="w-4 h-4" /> Atualizar
          </Button>
          {canWrite && (
            <Button size="sm" onClick={() => setShowKindSelector(true)}>
              <Plus className="w-4 h-4" /> Novo Lançamento
            </Button>
          )}
        </div>
      </header>

      {isError && (
        <div className="rounded-xl border border-status-critical/30 bg-status-critical-soft text-status-critical px-4 py-3 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          Não foi possível carregar os lançamentos. Tente novamente em instantes.
        </div>
      )}
      {!isError && partialFailures.length > 0 && (
        <div className="rounded-xl border border-status-warning/30 bg-status-warning-soft text-status-warning px-4 py-3 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          Falha parcial — não foi possível carregar: {partialFailures.join(", ")}.
        </div>
      )}

      {filters.counterparty?.id && (
        <div className="rounded-xl border border-primary/40 bg-primary-50 text-primary-800 px-4 py-2.5 text-sm flex items-center justify-between gap-2">
          <span>
            Filtrando por contraparte{" "}
            <strong>
              {filters.counterparty.kind ?? "—"} · {filters.counterparty.id}
            </strong>
            . Os lançamentos abaixo correspondem apenas a este ID.
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              setFilters((curr) => ({ ...curr, counterparty: undefined }))
            }
          >
            <X className="w-3.5 h-3.5" /> Limpar
          </Button>
        </div>
      )}

      <LancamentosKpis lancamentos={dataAcrossKinds} />

      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
        <TabsList>
          {visibleTabs.map((t) => {
            const count =
              t === "todos"
                ? dataAcrossKinds.length
                : grouped[t as LancamentoKind].length;
            return (
              <TabsTrigger key={t} value={t}>
                {TAB_LABEL[t]}
                <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-muted text-muted-foreground">
                  {count}
                </span>
              </TabsTrigger>
            );
          })}
        </TabsList>

        {visibleTabs.map((t) => (
          <TabsContent key={t} value={t} className="mt-4 space-y-4">
            <LancamentosFilters value={filters} onChange={setFilters} />
            <LancamentosTable
              lancamentos={data}
              isLoading={isLoading}
              onSelect={openDrawer}
              extensionColumn={extensionColumnFor(t)}
            />
          </TabsContent>
        ))}
      </Tabs>

      {selected?.kind === "charge" && (
        <ChargeDetailDrawer
          charge={selected.source as ChargeDTO}
          onClose={closeDrawer}
          onAction={handleChargeAction}
        />
      )}
      {selected?.kind === "commission" && (
        <CommissionDetailDrawer
          commission={selected.source as CommissionDTO}
          onClose={closeDrawer}
          onAction={handleCommissionAction}
          onCommissionChange={() => refetchAll()}
        />
      )}
      {(selected?.kind === "transfer" || selected?.kind === "royalty") && (
        <LancamentoSimpleDrawer
          lancamento={selected}
          onClose={closeDrawer}
          // Repasse ganha ações reais (aprovar/processar/recibo); royalty
          // segue read-only por enquanto (gerenciado em /financeiro).
          actions={
            selected.kind === "transfer"
              ? {
                  canApprove:
                    canWrite && selected.status === "pendente",
                  canProcess:
                    canWrite && selected.status === "aprovado",
                  canDownloadReceipt: selected.status === "processado",
                  onApprove: () => handleTransferAction("approve", selected),
                  onProcess: () => handleTransferAction("process", selected),
                  onDownloadReceipt: () => handleDownloadReceipt(selected),
                }
              : undefined
          }
          onNavigate={
            selected.kind === "royalty"
              ? () => {
                  toast.info("Royalty será gerenciado em /financeiro.");
                  navigate("/financeiro");
                  closeDrawer();
                }
              : undefined
          }
        />
      )}

      {/* Seletor de tipo de lançamento */}
      {showKindSelector && (
        <NovoLancamentoModal
          onClose={() => setShowKindSelector(false)}
          onSelect={handleSelectKind}
        />
      )}

      {/* Criar Cobrança */}
      {createKind === "charge" && (
        <NovaCobrancaModal
          contracts={contracts}
          properties={properties}
          onClose={closeCreate}
          onSave={async (dto) => {
            await chargeService.create(dto);
            toast.success("Cobrança criada.");
            afterCreate();
          }}
        />
      )}

      {/* Criar Comissão */}
      {createKind === "commission" && (
        <NovaComissaoModal onClose={closeCreate} onCreated={afterCreate} />
      )}

      {/* Criar Repasse */}
      {createKind === "transfer" && (
        <NovoRepasseModal
          contracts={contracts}
          onClose={closeCreate}
          onSave={async (data) => {
            const dto = buildTransferDTO(data);
            if (!dto) throw new Error("Dados do repasse incompletos.");
            await transferService.create(dto);
            toast.success("Repasse agendado.");
            afterCreate();
          }}
        />
      )}

      {/* Marcar cobrança paga (conciliação manual quando há comprovante) */}
      {payingCharge && (
        <MarkPaidModal
          chargeId={payingCharge.id}
          defaultAmount={payingCharge.total_amount}
          onClose={() => setPayingCharge(null)}
          onSave={async (chargeId, data) => {
            await chargeService.markPaid(chargeId, data);
            toast.success("Cobrança marcada como paga. Ciclo financeiro disparado.");
            refetchAll();
            setPayingCharge(null);
          }}
        />
      )}

      {/* Marcar comissão paga */}
      {payingCommission && (
        <MarkPaidCommissionModal
          commissionId={payingCommission.id}
          netAmount={payingCommission.net_amount ?? payingCommission.amount}
          onClose={() => setPayingCommission(null)}
          onSave={async (commissionId, data) => {
            await commissionService.pay(commissionId, data);
            toast.success("Comissão marcada como paga.");
            refetchAll();
            setPayingCommission(null);
          }}
        />
      )}

      {/* Cancelar cobrança */}
      <CancelarCobrancaDialog
        open={!!cancellingCharge}
        contextLine={cancellingCharge?.description}
        onCancel={() => setCancellingCharge(null)}
        onConfirm={async (reason) => {
          if (!cancellingCharge) return;
          try {
            await chargeService.cancel(cancellingCharge.id, reason);
            toast.success("Cobrança cancelada.");
            refetchAll();
            setCancellingCharge(null);
          } catch {
            toast.error("Não foi possível cancelar a cobrança.");
          }
        }}
      />
    </div>
  );
}

void LancamentosInboxApp;

function extensionColumnFor(tab: TabKey) {
  if (tab === "commission") {
    return {
      header: "Líquido",
      render: (l: Lancamento) =>
        l.kind === "commission"
          ? formatCurrencyBRL0(l.net_amount ?? l.amount - l.kind_data.deductions_total)
          : "—",
    };
  }
  if (tab === "transfer") {
    return {
      header: "Líquido",
      render: (l: Lancamento) =>
        l.kind === "transfer"
          ? formatCurrencyBRL0(l.net_amount ?? l.amount)
          : "—",
    };
  }
  if (tab === "charge") {
    return {
      header: "Pago",
      render: (l: Lancamento) =>
        l.kind === "charge" && l.kind_data.paid_amount != null
          ? formatCurrencyBRL0(l.kind_data.paid_amount)
          : "—",
    };
  }
  return undefined;
}
