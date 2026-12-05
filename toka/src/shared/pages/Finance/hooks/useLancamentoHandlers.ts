import React from "react";
import { toast } from "sonner";
import {
  allocateManualCommissionCents,
  isPayableBrokerCommissionRole,
  localPostingDate,
  manualPostingIntentFingerprint,
  persistManualPostingAttempt,
  clearManualPostingAttempt,
  findManualPostingAttempt,
  payableBrokerCommissionEntries,
  type ManualPostingAttempt,
} from "../manualPosting";
import { discountSummaryFromSalePlan, paymentPlanLabelFromPreview } from "../formatters";
import { financialPreviewService } from "../../../services/financialPreview.service";
import { saleBillingPlanService } from "../../../services/saleBillingPlan.service";
import { rentalChargeConfigService } from "../../../services/rentalChargeConfig.service";
import { formatCurrency } from "../presentation";
import type { DraftAction, FilterAction } from "../state";
import type { CreateTransactionBatchItem, ManualCommissionBatchItem, ManualCommissionRetention } from "../../../services/transaction.service";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface UseLancamentoHandlersParams {
  // Data
  contracts: Array<{ id: string; type?: string; client?: string; property_title?: string; value?: number; commission_pct?: number; deal_id?: string; display_id?: string }>;
  deals: Array<{ id: string; stage?: string; type?: string; client?: string; property?: string; value?: number; commission?: number; brokerParticipations?: Array<{ broker_id?: string; role?: string; percentage?: number }> }>;
  brokers: Array<{ id: string; name: string }>;
  activeTenantID: string;
  tenantDefaults: { rent: number; sale: number; adminFeePct: number };
  commissionRulesByRole: Record<string, number>;

  // Draft state (read)
  lancamentoTipo: "recebimento" | "comissao";
  lancamentoOrigem: "venda" | "locacao";
  selectedContractId: string;
  selectedBeneficiaryId: string;
  selectedBeneficiaryName: string;
  baseValue: number;
  commissionPercent: number;
  distributeCommission: boolean;
  participants: Array<{ id: number; role: string; name: string; percent: number; brokerId?: string }>;
  paymentPlanLabel: string;
  firstDueDate: string;
  commissionDataError: string | undefined;

  // Computed
  payableCommissionParticipants: Array<{ id: number; role: string; name: string; percent: number; brokerId?: string }>;
  commissionDistribution: { totalPercentage: number; brokerPercentage: number; agencyPercentage: number; invalid: boolean; overallocated: boolean };
  totalCommissionValue: number;
  isRentReceipt: boolean;

  // Resolved lookups
  foundContract: { id: string; type?: string; client?: string; property_title?: string; value?: number; commission_pct?: number; deal_id?: string; display_id?: string } | undefined;
  foundDeal: { id: string; stage?: string; type?: string; client?: string; property?: string; value?: number; commission?: number; brokerParticipations?: Array<{ broker_id?: string; role?: string; percentage?: number }> } | undefined;

  // Refs
  contractFetchSeq: React.MutableRefObject<number>;
  manualPostingInFlightRef: React.MutableRefObject<boolean>;
  manualPostingAttemptRef: React.MutableRefObject<ManualPostingAttempt | null>;

  // Dispatches / setters
  draftDispatch: React.Dispatch<DraftAction>;
  filtersDispatch: React.Dispatch<FilterAction>;
  setFormTouched: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setShowPreview: React.Dispatch<React.SetStateAction<boolean>>;
  setManualPostingSaving: React.Dispatch<React.SetStateAction<boolean>>;

  // Helpers
  markTouched: (field: string) => void;
  clearDraft: () => void;
  appendAuditLogEntry: (entry: any) => void;
  addTransactionBatch: (
    items: CreateTransactionBatchItem[],
    operationID: string,
    commissions?: ManualCommissionBatchItem[],
    commissionRetention?: ManualCommissionRetention,
  ) => Promise<unknown>;
}

export interface UseLancamentoHandlersReturn {
  handleOrigemChange: (origem: "venda" | "locacao") => void;
  handleContractChange: (e: React.ChangeEvent<HTMLSelectElement>) => Promise<void>;
  handleBeneficiaryChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  handleParticipantPercentChange: (id: number, newPercent: string) => void;
  handleParticipantBrokerChange: (id: number, brokerId: string) => void;
  handleParticipantRoleChange: (id: number, role: string) => void;
  handleAddParticipant: () => void;
  handleRemoveParticipant: (id: number) => void;
  handleManualPosting: () => Promise<void>;
}

// ─── Hook ────────────────────────────────────────────────────────────────────

export function useLancamentoHandlers(params: UseLancamentoHandlersParams): UseLancamentoHandlersReturn {
  const {
    contracts,
    deals,
    brokers,
    activeTenantID,
    tenantDefaults,
    commissionRulesByRole,
    lancamentoTipo,
    lancamentoOrigem,
    selectedContractId,
    selectedBeneficiaryId,
    selectedBeneficiaryName,
    baseValue,
    commissionPercent,
    distributeCommission,
    paymentPlanLabel,
    firstDueDate,
    commissionDataError,
    payableCommissionParticipants,
    commissionDistribution,
    totalCommissionValue,
    isRentReceipt,
    foundContract,
    foundDeal,
    contractFetchSeq,
    manualPostingInFlightRef,
    manualPostingAttemptRef,
    draftDispatch,
    setFormTouched,
    setShowPreview,
    setManualPostingSaving,
    markTouched,
    clearDraft,
    appendAuditLogEntry,
    addTransactionBatch,
  } = params;

  // ─── handleOrigemChange ──────────────────────────────────────────────────

  const handleOrigemChange = (origem: "venda" | "locacao"): void => {
    const commissionPct = origem === "venda" ? tenantDefaults.sale : tenantDefaults.rent;
    draftDispatch({ type: "SET_ORIGEM", origem, commissionPercent: commissionPct });
    draftDispatch({ type: "SET_COMMISSION_ERROR", error: "" });
    setFormTouched({});
    setShowPreview(false);
  };

  // ─── handleContractChange (~180 lines of business logic) ─────────────────

  const handleContractChange = async (e: React.ChangeEvent<HTMLSelectElement>): Promise<void> => {
    const cId = e.target.value;
    const fetchSeq = ++contractFetchSeq.current;
    setShowPreview(false);
    markTouched("contractId");
    if (!cId) {
      draftDispatch({ type: "SET_CONTRACT", contractId: "" });
      draftDispatch({ type: "SET_COMMISSION_ERROR", error: "" });
      return;
    }

    const contract = contracts.find((c) => c.id === cId);
    // Busca o deal associado via contract.deal_id — não pelo contract.id,
    // que é diferente do deal.id. Sem isso, brokerParticipations nunca
    // é encontrado e os splits da esteira são ignorados. Seleção direta de
    // um [Negócio] também é suportada (contract fica undefined e o deal é o cId).
    const matchingDeal = contract?.deal_id
      ? deals.find((d) => d.id === contract.deal_id)
      : deals.find((d) => d.id === cId);
    if (!contract && !matchingDeal) {
      draftDispatch({ type: "SET_CONTRACT", contractId: cId });
      return;
    }

    // Phase 6 — monta participantes iniciais a partir de (a) deal.broker_participations
    // ou (b) commissionRulesByRole como esqueleto vazio.
    const pickName = (brokerId?: string): string => {
      if (!brokerId) return "";
      const b = brokers.find((x) => x.id === brokerId);
      return b?.name || "";
    };
    const pickPct = (role: string): number => commissionRulesByRole[role] ?? 0;
    const effectiveType = (contract?.type || matchingDeal?.type || "").toLowerCase();
    const bps: Array<{ broker_id?: string; role?: string; percentage?: number }> =
      matchingDeal?.brokerParticipations || [];
    let newParticipants;
    const brokerParticipations = payableBrokerCommissionEntries(bps);
    if (brokerParticipations.length > 0) {
      newParticipants = brokerParticipations.map((bp, idx) => ({
        id: idx + 1,
        role: bp.role || "Participante",
        name: pickName(bp.broker_id),
        percent: bp.percentage ?? pickPct(String(bp.role || "").toLowerCase()),
        brokerId: bp.broker_id,
      }));
    } else if (effectiveType === "venda") {
      newParticipants = [
        { id: 1, role: "captador", name: "", percent: pickPct("captador"), brokerId: undefined },
        { id: 2, role: "fechamento", name: "", percent: pickPct("fechamento"), brokerId: undefined },
      ];
    } else {
      newParticipants = [
        { id: 1, role: "fechamento", name: "", percent: pickPct("fechamento") || 100, brokerId: undefined },
      ];
    }

    draftDispatch({
      type: "SET_CONTRACT",
      contractId: cId,
      baseValue: contract?.value || matchingDeal?.value || 0,
      commissionPercent: contract?.commission_pct ?? matchingDeal?.commission ?? 0,
      participants: newParticipants,
    });

    // === Busca automática dos dados programados na esteira via API ===
    // Preenche: valor do lançamento, plano de pagamentos, primeiro vencimento,
    // descontos aplicáveis (dação/troca/saldo) e distribuição de comissão.
    // Tudo permanece editável — o preenchimento é apenas a sugestão inicial.
    draftDispatch({ type: "SET_COMMISSION_LOADING", loading: true });

    try {
      // Tenta primeiro por contract, fallback por deal
      let preview;
      try {
        preview = await financialPreviewService.getByContract(cId);
      } catch {
        // Fallback: tenta buscar pelo deal associado ao contrato
        // (ou pelo próprio negócio selecionado diretamente).
        if (matchingDeal?.id) {
          preview = await financialPreviewService.getByDeal(matchingDeal.id);
        } else {
          throw new Error("Sem deal_id no contrato para fallback");
        }
      }

      // Plano de pagamentos + primeiro vencimento derivados das cobranças projetadas.
      const planLabel = paymentPlanLabelFromPreview(preview);
      let firstDue = preview.charges?.[0]?.due_date
        ? preview.charges[0].due_date.slice(0, 10)
        : undefined;

      // Descontos aplicáveis: dação/troca/saldo do plano de venda.
      let discountSummaryValue: string | undefined;
      if (contract && effectiveType === "venda") {
        try {
          const salePlan = await saleBillingPlanService.getByContractId(cId);
          if (salePlan) {
            discountSummaryValue = discountSummaryFromSalePlan(salePlan);
          }
        } catch {
          // Plano de venda opcional — segue sem resumo de descontos.
        }
      } else if (contract && firstDue === undefined) {
        // Locação: fallback do primeiro vencimento na configuração recorrente.
        try {
          const rentConfig = await rentalChargeConfigService.getByContractId(cId);
          if (rentConfig?.first_charge_date) {
            firstDue = rentConfig.first_charge_date.slice(0, 10);
          }
        } catch {
          // Configuração opcional — segue sem primeiro vencimento.
        }
      }

      // Troca de contrato/negócio durante a busca: descarta a resposta obsoleta.
      if (fetchSeq !== contractFetchSeq.current) return;

      const hasCommissions = preview.commissions && preview.commissions.length > 0;

      if (!hasCommissions) {
        // Contrato sem dados de comissionamento — alerta o usuário
        draftDispatch({
          type: "SET_COMMISSION_ERROR",
          error:
            "Este contrato não possui dados de comissionamento cadastrados. Verifique as regras de comissão e as participações de corretores no negócio.",
        });
        draftDispatch({
          type: "SET_CONTRACT",
          contractId: cId,
          paymentPlanLabel: planLabel,
          firstDueDate: firstDue,
          discountSummary: discountSummaryValue,
        });
        toast.warning("Sem dados de comissionamento", {
          description:
            "O contrato selecionado não possui regras de comissionamento configuradas. Os participantes foram carregados com valores padrão.",
          duration: 6000,
        });

        // Audit: registro de busca sem dados de comissionamento
        appendAuditLogEntry({
          id: `comm-lookup-${Date.now()}`,
          entityType: "contract",
          entityId: cId,
          action: "edicao",
          changes: [
            {
              field: "commission_distribution",
              oldValue: "unloaded",
              newValue: "empty",
            },
          ],
          timestamp: new Date().toISOString(),
          user: "sistema",
        });
      } else {
        // Mapeia as comissões da API para participantes do formulário
        const apiParticipants = payableBrokerCommissionEntries(preview.commissions).map(
          (comm, idx) => ({
            id: idx + 1,
            role: comm.role || "Participante",
            name: pickName(comm.broker_id),
            percent: comm.percentage,
            brokerId: comm.broker_id || undefined,
            amount: comm.amount_cents / 100,
            commissionType: comm.role,
          }),
        );

        // Se houver participantes da API, usa-os; senão mantém os do contexto local
        if (apiParticipants.length > 0) {
          const totalCommissionCents = preview.total_commission_cents;
          const totalCommissionValueFromApi = totalCommissionCents / 100;
          // Recalcula o commissionPercent com base no baseValue.
          // Quando o preview não tem total (CommissionPct ainda não
          // configurado no deal), usa o fallback do deal/contract.
          const effectiveBaseValue =
            contract?.value && contract.value > 0
              ? contract.value
              : matchingDeal?.value || 0;
          const effectiveCommissionPct =
            effectiveBaseValue > 0 && totalCommissionCents > 0
              ? (totalCommissionValueFromApi / effectiveBaseValue) * 100
              : matchingDeal?.commission ?? contract?.commission_pct ?? 0;

          draftDispatch({
            type: "SET_COMMISSION_DATA",
            participants: apiParticipants,
            baseValue: effectiveBaseValue || contract?.value || 0,
            commissionPercent: Math.round(effectiveCommissionPct * 100) / 100,
            paymentPlanLabel: planLabel,
            firstDueDate: firstDue,
            discountSummary: discountSummaryValue,
          });

          toast.success("Comissionamento carregado", {
            description: `${apiParticipants.length} participante(s) carregado(s) do contrato. Total: ${new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(totalCommissionValueFromApi)}`,
            duration: 4000,
          });
        } else {
          draftDispatch({
            type: "SET_CONTRACT",
            contractId: cId,
            paymentPlanLabel: planLabel,
            firstDueDate: firstDue,
            discountSummary: discountSummaryValue,
          });
        }

        // Audit: registro de carregamento bem-sucedido dos dados de comissionamento
        appendAuditLogEntry({
          id: `comm-load-${Date.now()}`,
          entityType: "contract",
          entityId: cId,
          action: "edicao",
          changes: [
            {
              field: "commission_distribution",
              oldValue: "unloaded",
              newValue: `loaded_${preview.commissions.length}_participants`,
            },
          ],
          timestamp: new Date().toISOString(),
          user: "sistema",
        });
      }
    } catch (err: any) {
      // Tratamento de exceção: API indisponível ou erro de rede
      console.warn("Finance: failed to load commission distribution", err);
      const errorMsg =
        err?.response?.data?.message ||
        err?.message ||
        "Erro ao buscar dados de comissionamento";

      draftDispatch({
        type: "SET_COMMISSION_ERROR",
        error: `Falha ao carregar dados de comissionamento: ${errorMsg}. Os participantes foram carregados com valores do contexto local.`,
      });

      toast.error("Erro ao buscar comissionamento", {
        description:
          "Não foi possível carregar os dados de comissionamento do contrato. Usando dados disponíveis localmente.",
        duration: 5000,
      });

      // Audit: registro de falha na busca
      appendAuditLogEntry({
        id: `comm-error-${Date.now()}`,
        entityType: "contract",
        entityId: cId,
        action: "edicao",
        changes: [
          {
            field: "commission_distribution",
            oldValue: "unloaded",
            newValue: `error_${errorMsg.substring(0, 50)}`,
          },
        ],
        timestamp: new Date().toISOString(),
        user: "sistema",
      });
    }
  };

  // ─── handleBeneficiaryChange ─────────────────────────────────────────────

  const handleBeneficiaryChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
    const brokerId = e.target.value;
    setShowPreview(false);
    markTouched("beneficiary");

    if (!brokerId) {
      draftDispatch({ type: "SET_BENEFICIARY", beneficiaryId: "", beneficiaryName: "" });
      return;
    }

    const broker = brokers.find((b) => b.id === brokerId);
    if (!broker) {
      draftDispatch({ type: "SET_BENEFICIARY", beneficiaryId: brokerId, beneficiaryName: brokerId });
      return;
    }

    draftDispatch({ type: "SET_BENEFICIARY", beneficiaryId: brokerId, beneficiaryName: broker.name });

    // Resolve o percentual geral de comissão (sobre o valor do negócio).
    // Hierarquia: deal.commission → contract.commission_pct → tenant default.
    const matchingDeal = deals.find((d) => d.id === selectedContractId);
    const bps: Array<{ broker_id?: string; role?: string; percentage?: number }> =
      matchingDeal?.brokerParticipations || [];
    const overallPct =
      matchingDeal?.commission ??
      (lancamentoOrigem === "venda" ? tenantDefaults.sale : tenantDefaults.rent);

    // Auto-popula o percentual de comissão a partir dos dados disponíveis:
    // 1. Participação do broker no deal (broker_participations)
    //    bpMatch.percentage é o SPLIT (ex: 30%), precisa ser convertido
    //    para percentual efetivo: overallPct * (splitPct / 100)
    const bpMatch = bps.find((bp) => bp.broker_id === brokerId);
    if (bpMatch && bpMatch.percentage && bpMatch.percentage > 0) {
      const effectivePct = overallPct * (bpMatch.percentage / 100);
      draftDispatch({ type: "SET_COMMISSION_PERCENT", value: effectivePct });
      return;
    }

    // 2. Regra padrão por role (commissionRulesByRole)
    //    Mesmo tratamento: rolePct é split, converter para efetivo.
    if (bpMatch?.role) {
      const rolePct = commissionRulesByRole[bpMatch.role.toLowerCase()];
      if (rolePct && rolePct > 0) {
        const effectivePct = overallPct * (rolePct / 100);
        draftDispatch({ type: "SET_COMMISSION_PERCENT", value: effectivePct });
        return;
      }
    }

    // 3. Percentual geral do deal como fallback (já é o valor efetivo)
    const dealCommission = matchingDeal?.commission;
    if (dealCommission && dealCommission > 0) {
      draftDispatch({ type: "SET_COMMISSION_PERCENT", value: dealCommission });
      return;
    }

    // 4. Fallback: default do tenant conforme origem (já é valor efetivo)
    draftDispatch({ type: "SET_COMMISSION_PERCENT", value: overallPct });
  };

  // ─── Participant handlers ────────────────────────────────────────────────

  const handleParticipantPercentChange = (id: number, newPercent: string): void => {
    const val = parseFloat(newPercent) || 0;
    draftDispatch({ type: "UPDATE_PARTICIPANT_PERCENT", id, percent: val });
  };

  const handleParticipantBrokerChange = (id: number, brokerId: string): void => {
    const broker = brokers.find((candidate) => candidate.id === brokerId);
    draftDispatch({
      type: "UPDATE_PARTICIPANT_BROKER",
      id,
      brokerId,
      name: broker?.name || "",
    });
  };

  const handleParticipantRoleChange = (id: number, role: string): void => {
    draftDispatch({ type: "UPDATE_PARTICIPANT_ROLE", id, role });
  };

  const handleAddParticipant = (): void => {
    draftDispatch({
      type: "ADD_PARTICIPANT",
      participant: { id: Date.now(), role: "fechamento", name: "", percent: 0 },
    });
  };

  const handleRemoveParticipant = (id: number): void => {
    draftDispatch({ type: "REMOVE_PARTICIPANT", id });
  };

  // ─── handleManualPosting (submit) ────────────────────────────────────────

  const handleManualPosting = async (): Promise<void> => {
    if (manualPostingInFlightRef.current) return;
    if (!selectedContractId) {
      toast.error("Selecione um contrato ou negócio antes de prosseguir.");
      return;
    }
    if (!activeTenantID) {
      toast.error("Selecione uma empresa antes de gerar o lançamento.");
      return;
    }
    if (baseValue <= 0) {
      toast.error("O valor deve ser maior que zero.");
      return;
    }

    // Validações para comissão avulsa standalone
    if (lancamentoTipo === "comissao") {
      if (!selectedBeneficiaryId) {
        toast.error("Selecione o corretor/parceiro beneficiário.");
        return;
      }
      if (
        !Number.isFinite(commissionPercent) ||
        commissionPercent <= 0 ||
        commissionPercent > 100
      ) {
        toast.error("Informe um percentual de comissão entre 0% e 100%.");
        return;
      }
      if (totalCommissionValue <= 0) {
        toast.error("O valor da comissão a pagar deve ser maior que zero.");
        return;
      }
    }

    // Valida dados de comissionamento obrigatórios
    if (lancamentoTipo === "recebimento" && distributeCommission) {
      if (commissionDataError) {
        toast.error("Dados de comissionamento não foram carregados corretamente.", {
          description: commissionDataError,
        });
        return;
      }
      if (commissionDistribution.invalid) {
        toast.error("Cada percentual da distribuição deve estar entre 0% e 100%.");
        return;
      }
      if (commissionDistribution.overallocated) {
        toast.error("A soma destinada aos corretores não pode passar de 100%.");
        return;
      }
    }

    const baseCents = Math.round(baseValue * 100);
    const totalCommissionCents = Math.round(baseCents * (commissionPercent / 100));
    const effectiveValue =
      (lancamentoTipo === "comissao" ? totalCommissionCents : baseCents) / 100;
    const postingDate = localPostingDate();
    const batchItems: CreateTransactionBatchItem[] = [
      {
        contract_id: selectedContractId,
        type:
          lancamentoTipo === "recebimento"
            ? ("receita" as const)
            : ("comissao" as const),
        description:
          lancamentoTipo === "comissao"
            ? `Comissão Avulsa - ${selectedBeneficiaryName || "Beneficiário"} (${commissionPercent}% de ${formatCurrency(baseValue)}) - ${lancamentoOrigem === "venda" ? "Venda" : "Locação"}`
            : `Recebimento - ${lancamentoOrigem === "venda" ? "Venda" : "Locacao"}`,
        value: effectiveValue,
        date: postingDate,
        ...(lancamentoTipo === "recebimento"
          ? {
              flow:
                lancamentoOrigem === "venda"
                  ? ("sale" as const)
                  : ("rent" as const),
            }
          : {}),
        ...(lancamentoTipo === "recebimento" && firstDueDate
          ? { due_date: firstDueDate }
          : {}),
        ...(lancamentoTipo === "recebimento" && paymentPlanLabel
          ? { payment_plan: paymentPlanLabel }
          : {}),
      },
    ];

    const eligibleParticipants =
      lancamentoTipo === "recebimento" &&
      distributeCommission &&
      lancamentoOrigem === "venda"
        ? payableCommissionParticipants
        : [];
    const sourceDealID = foundContract?.deal_id || foundDeal?.id || "";
    const sourceContractID = foundContract?.id || "";
    const sourceDeal = foundContract?.deal_id
      ? deals.find((deal) => deal.id === foundContract?.deal_id)
      : foundDeal;
    const isSaleReceipt = lancamentoTipo === "recebimento" && lancamentoOrigem === "venda";
    const requiresCommission =
      lancamentoTipo === "comissao" ||
      eligibleParticipants.length > 0 ||
      isSaleReceipt ||
      isRentReceipt;
    if (requiresCommission && !sourceDealID) {
      toast.error("O contrato selecionado não possui um negócio de origem válido.");
      return;
    }
    if (requiresCommission && !sourceContractID) {
      toast.error("Selecione um contrato formalizado para gerar obrigações de comissão.");
      return;
    }
    if (
      isSaleReceipt &&
      (!Number.isFinite(commissionPercent) ||
        commissionPercent < 0 ||
        commissionPercent > 100)
    ) {
      toast.error(
        "Informe uma comissão total entre 0% e 100% para fechar o destino do recebimento.",
      );
      return;
    }
    if (lancamentoTipo === "recebimento") {
      batchItems[0].deal_id = sourceDealID;
    }
    const unresolvedParticipant = eligibleParticipants.find((p) => {
      const role = String(p.role || "").toLowerCase();
      return !p.brokerId || !isPayableBrokerCommissionRole(role);
    });
    if (unresolvedParticipant) {
      toast.error(
        `Defina um corretor e um papel financeiro válido para ${unresolvedParticipant.name || unresolvedParticipant.role}.`,
      );
      return;
    }
    const commissionItems: ManualCommissionBatchItem[] = [];
    if (lancamentoTipo === "comissao" && selectedBeneficiaryId) {
      const standaloneRole = String(
        sourceDeal?.brokerParticipations?.find(
          (participation) => participation.broker_id === selectedBeneficiaryId,
        )?.role || "",
      ).toLowerCase();
      if (!isPayableBrokerCommissionRole(standaloneRole)) {
        toast.error(
          "O beneficiário selecionado não possui um papel financeiro válido neste negócio.",
        );
        return;
      }
      commissionItems.push({
        deal_id: sourceDealID,
        contract_id: sourceContractID,
        broker_id: selectedBeneficiaryId,
        role: standaloneRole,
        percentage: commissionPercent,
        amount: totalCommissionCents / 100,
      });
      batchItems[0].broker_id = selectedBeneficiaryId;
      batchItems[0].role = standaloneRole;
    }
    const commissionAllocation = allocateManualCommissionCents(
      totalCommissionCents,
      eligibleParticipants.map((participant) => participant.percent),
    );
    const allocatedCommissionCents = commissionAllocation.brokerCents;
    const agencyRetentionPercentage = distributeCommission
      ? commissionDistribution.agencyPercentage
      : 100;
    const agencyRetentionCents = distributeCommission
      ? commissionAllocation.agencyCents
      : totalCommissionCents;
    const commissionRetention =
      lancamentoTipo === "recebimento" &&
      isSaleReceipt &&
      agencyRetentionPercentage > 0
        ? {
            percentage: agencyRetentionPercentage,
            amount: agencyRetentionCents / 100,
          }
        : undefined;
    if (allocatedCommissionCents.some((cents) => cents <= 0)) {
      toast.error(
        "O valor da comissão é insuficiente para distribuir ao menos R$ 0,01 por participante.",
      );
      return;
    }
    eligibleParticipants.forEach((p, index) => {
      const role = String(p.role || "").toLowerCase();
      const amount = allocatedCommissionCents[index] / 100;
      commissionItems.push({
        deal_id: sourceDealID,
        contract_id: sourceContractID,
        broker_id: p.brokerId!,
        role,
        percentage: p.percent,
        amount,
      });
      batchItems.push({
        contract_id: selectedContractId,
        type: "comissao",
        description: `Comissão - ${p.role} (${p.name || "sem broker"})`,
        value: amount,
        date: postingDate,
        broker_id: p.brokerId!,
        role,
      });
    });

    const intentFingerprint = manualPostingIntentFingerprint(
      batchItems,
      commissionItems,
      commissionRetention,
    );
    const postingTenantID = activeTenantID;
    let postingAttempt: ManualPostingAttempt;
    try {
      postingAttempt =
        manualPostingAttemptRef.current?.intentFingerprint === intentFingerprint
          ? manualPostingAttemptRef.current
          : findManualPostingAttempt(postingTenantID, intentFingerprint) ?? {
              intentFingerprint,
              operationID:
                typeof crypto !== "undefined" && crypto.randomUUID
                  ? `manual-posting:${crypto.randomUUID()}`
                  : `manual-posting:${Date.now()}`,
              createdAt: Date.now(),
              items: batchItems,
              commissions: commissionItems,
              commissionRetention,
            };
      persistManualPostingAttempt(postingTenantID, postingAttempt);
      manualPostingAttemptRef.current = postingAttempt;
    } catch (error) {
      console.error("manual financial posting persistence failed", error);
      toast.error(
        "Não foi possível preparar uma tentativa recuperável. O lançamento não foi enviado.",
      );
      return;
    }
    manualPostingInFlightRef.current = true;
    setManualPostingSaving(true);
    try {
      await addTransactionBatch(
        postingAttempt.items,
        postingAttempt.operationID,
        postingAttempt.commissions,
        postingAttempt.commissionRetention,
      );
      try {
        clearManualPostingAttempt(postingTenantID, postingAttempt.intentFingerprint);
        manualPostingAttemptRef.current = null;
      } catch (error) {
        console.error("manual financial posting cleanup failed", error);
        toast.warning(
          "Lançamento concluído, mas a confirmação local não pôde ser limpa com segurança.",
        );
      }
    } catch (err) {
      console.error("manual financial posting failed", err);
      toast.error("Não foi possível concluir todos os lançamentos.");
      return;
    } finally {
      manualPostingInFlightRef.current = false;
      setManualPostingSaving(false);
    }

    const commissionCount = eligibleParticipants.length;

    clearDraft();

    // Toast específico para comissão avulsa
    if (lancamentoTipo === "comissao") {
      toast.success("Comissão avulsa lançada com sucesso", {
        description: `${formatCurrency(totalCommissionValue)} para ${selectedBeneficiaryName} (${commissionPercent}% sobre ${formatCurrency(baseValue)})`,
        duration: 8000,
      });
    } else {
      toast.success("Recebimento gerado com sucesso", {
        description:
          commissionCount > 0
            ? `${formatCurrency(baseValue)} registrado + ${commissionCount} comissão${commissionCount > 1 ? "s" : ""} gerada${commissionCount > 1 ? "s" : ""}`
            : `${formatCurrency(baseValue)} registrado como receita pendente`,
        duration: 8000,
      });
    }

    // Reset apenas os campos do conteúdo do lançamento
    draftDispatch({ type: "SET_CONTRACT", contractId: "" });
    draftDispatch({ type: "SET_COMMISSION_ERROR", error: "" });
    setFormTouched({});
    setShowPreview(false);
  };

  return {
    handleOrigemChange,
    handleContractChange,
    handleBeneficiaryChange,
    handleParticipantPercentChange,
    handleParticipantBrokerChange,
    handleParticipantRoleChange,
    handleAddParticipant,
    handleRemoveParticipant,
    handleManualPosting,
  };
}
