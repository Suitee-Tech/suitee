import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { RefreshCw, Plus, History } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { AnimatePresence } from "motion/react";
import { Button } from "../../ui/button";
import { PageHeader } from "../../ui/page-header";
import { useIsMobile } from "../../ui/use-mobile";
import { useContractsContext } from "../../context/ContractsContext";
import { useLeadsContext } from "../../context/LeadsContext";
import { useMaintenanceContext } from "../../context/MaintenanceContext";
import { useOptionalInspectionsContext } from "../../context/InspectionsContext";
import { usePropertiesContext } from "../../context/PropertiesContext";
import type { AdvancedBy, BillingTarget, MaintenanceTicket, PayerRole } from "../../services/maintenance.service";
import { maintenanceService } from "../../services/maintenance.service";
import { chargeService, type Charge } from "../../services/charge.service";
import { transferService, type OwnerTransfer } from "../../services/transfer.service";
import { contractLabel } from "../../contracts/contractLabel";
import type { Supplier } from "../../services/supplier.service";
import { useQuery } from "@tanstack/react-query";
import { formatCompetencia, formatDateISOBRT, formatISODateBR, formatMoneyBR, formatMonthISOBRT } from "../../utils/format";
import { AuditTrailPanel } from "../../components/AuditTrailPanel";
import { useOptionalAuth } from "../../context/AuthContext";
import { useFocusMode } from "../../context/FocusModeContext";

import type { ModalState } from "./types";
import { readPanelDraft, writePanelDraft } from "./utils";
import { MaintenanceKpis } from "./components/MaintenanceKpis";
import { MaintenanceList } from "./components/MaintenanceList";
import { ModalShell } from "./components/ModalShell";
import { MaintenanceForm } from "./components/MaintenanceForm";
import { MaintenanceChat } from "./components/MaintenanceChat";
import { MaintenanceBilling } from "./components/MaintenanceBilling";
import { MaintenanceSchedule } from "./components/MaintenanceSchedule";

export function Maintenance() {
  const { tickets, isTicketsLoading, ticketsError, reloadTickets, addTicket, updateTicket } = useMaintenanceContext();
  const inspectionsCtx = useOptionalInspectionsContext();
  const { properties } = usePropertiesContext();
  const { contracts } = useContractsContext();
  const { leads } = useLeadsContext();
  const { focusMode } = useFocusMode();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const openedContractRef = useRef<string | null>(null);
  const [activeModal, setActiveModal] = useState<ModalState>(() => readPanelDraft()?.activeModal ?? 'none');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(() => readPanelDraft()?.ticket?.id ?? null);
  const [selectedItemSnapshot, setSelectedItemSnapshot] = useState<MaintenanceTicket | null>(() => readPanelDraft()?.ticket ?? null);
  const selectedItem = useMemo(() => {
    if (!selectedItemId) return null;
    return tickets.find((ticket) => ticket.id === selectedItemId) ?? selectedItemSnapshot;
  }, [selectedItemId, selectedItemSnapshot, tickets]);
  const setSelectedItem = (item: MaintenanceTicket | null) => {
    setSelectedItemId(item?.id ?? null);
    setSelectedItemSnapshot(item);
  };
  const closeTimerRef = useRef<number | null>(null);
  const [activeTab, setActiveTab] = useState<'Todas' | 'Manutenção' | 'Vistoria'>(() => {
    const tabParam = searchParams.get("tab")?.toLowerCase();
    if (tabParam === "vistorias" || tabParam === "vistoria") return "Vistoria";
    if (tabParam === "manutencao") return "Manutenção";
    return "Todas";
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [auditEntityId, setAuditEntityId] = useState<string | null>(null);
  const [auditEntityLabel, setAuditEntityLabel] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);
  const toggleExpand = () => setIsExpanded(prev => !prev);

  // Form states for Nova Solicitação
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('');
  const [selectedContractId, setSelectedContractId] = useState<string>('');
  const [selectedRequesterId, setSelectedRequesterId] = useState<string>('');
  const describeContract = (contract: { id: string; display_id?: string; type?: string; property_id?: string; customer_id?: string; client?: string }) =>
    contractLabel(contract, leads.find((lead) => lead.id === contract.customer_id)?.name, properties.find((property) => property.id === contract.property_id)?.title);
  const contractText = (id?: string) => {
    const contract = contracts.find((item) => item.id === id);
    return contract ? describeContract(contract) : "Contrato não disponível";
  };
  const [contractSearchOpen, setContractSearchOpen] = useState(false);
  const [requesterSearchOpen, setRequesterSearchOpen] = useState(false);
  const [newTicketSubmitting, setNewTicketSubmitting] = useState(false);
  const [schedulingTicketId, setSchedulingTicketId] = useState<string | null>(null);
  const [requesterProfile, setRequesterProfile] = useState<string>('Inquilino');

  // ── Cascata do formulário ────────────────────────────────────────────────
  const selectedContract = useMemo(
    () => contracts.find((item) => item.id === selectedContractId),
    [contracts, selectedContractId],
  );

  useEffect(() => {
    const tabParam = searchParams.get("tab")?.toLowerCase();
    if (tabParam === "vistorias" || tabParam === "vistoria") setActiveTab("Vistoria");
    else if (tabParam === "manutencao") setActiveTab("Manutenção");

    const contractId = searchParams.get("contrato");
    if (!contractId || tabParam === "vistorias" || tabParam === "vistoria" || openedContractRef.current === contractId || !contracts.some((contract) => contract.id === contractId)) return;
    openedContractRef.current = contractId;
    setSelectedItemId(null);
    setSelectedItemSnapshot(null);
    setSelectedContractId(contractId);
    setActiveModal('nova');
  }, [searchParams, contracts]);

  const contractProperty = useMemo(() => {
    const propertyId = selectedContract?.property_id;
    return propertyId ? properties.find((item) => item.id === propertyId) : undefined;
  }, [properties, selectedContract]);

  const propertyOwners = useMemo(() => {
    const property = properties.find((item) => item.id === selectedPropertyId);
    if (!property) return [];
    const ids = new Set<string>();
    for (const owner of property.owners ?? []) if (owner.id) ids.add(owner.id);
    if (property.ownerId) ids.add(property.ownerId);
    return leads.filter((lead) => ids.has(lead.id));
  }, [leads, properties, selectedPropertyId]);

  const contractTenant = useMemo(() => {
    if (!selectedContract) return undefined;
    return (
      leads.find((lead) => lead.id === selectedContract.customer_id) ??
      leads.find((lead) => lead.name?.trim() === selectedContract.client?.trim())
    );
  }, [leads, selectedContract]);

  const requesterOptions = useMemo(() => {
    const fromContract = [contractTenant, ...propertyOwners].filter(
      (lead): lead is NonNullable<typeof lead> => Boolean(lead),
    );
    const base = fromContract.length > 0 ? fromContract : leads.filter((lead) => lead.isClient);
    const unique = base.filter((lead, index) => base.findIndex((other) => other.id === lead.id) === index);

    if (requesterProfile === 'Proprietário') {
      const owners = unique.filter((lead) => propertyOwners.some((owner) => owner.id === lead.id));
      return owners.length > 0 ? owners : unique;
    }
    if (requesterProfile === 'Inquilino' && contractTenant) {
      return [contractTenant];
    }
    return unique;
  }, [contractTenant, leads, propertyOwners, requesterProfile]);

  useEffect(() => {
    if (!selectedContract) return;
    const contractPropertyId = selectedContract.property_id;
    setSelectedPropertyId((current) =>
      contractPropertyId && current !== contractPropertyId ? contractPropertyId : current,
    );
  }, [selectedContract]);

  useEffect(() => {
    if (selectedRequesterId && !requesterOptions.some((lead) => lead.id === selectedRequesterId)) {
      setSelectedRequesterId('');
    }
  }, [requesterOptions, selectedRequesterId]);

  // Form states for Cobrança
  const [cobrancaValor, setCobrancaValor] = useState<number | null>(null);
  const [cobrancaDesc, setCobrancaDesc] = useState('');
  const [cobrancaPayerRole, setCobrancaPayerRole] = useState<PayerRole>('tenant');
  const [cobrancaTarget, setCobrancaTarget] = useState<BillingTarget>('next_charge');
  const [cobrancaAdvancedBy, setCobrancaAdvancedBy] = useState<AdvancedBy>('imobiliaria');
  const [scheduleSupplierId, setScheduleSupplierId] = useState(() => readPanelDraft()?.schedule.supplierId ?? '');
  const [scheduleSupplier, setScheduleSupplier] = useState<Supplier | undefined>(undefined);
  const [scheduleDate, setScheduleDate] = useState(() => readPanelDraft()?.schedule.date ?? '');
  const [scheduleTime, setScheduleTime] = useState(() => readPanelDraft()?.schedule.time ?? '');
  const [scheduleInstructions, setScheduleInstructions] = useState(() => readPanelDraft()?.schedule.instructions ?? '');
  const [cobrancaSubmitting, setCobrancaSubmitting] = useState(false);
  const modalMutationPending =
    newTicketSubmitting || cobrancaSubmitting || schedulingTicketId !== null;

  const openModal = (type: ModalState, item?: MaintenanceTicket) => {
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (item) setSelectedItem(item);
    if (type === 'nova') setSelectedItem(null);
    if (type === 'agendamento') {
      setScheduleSupplierId(item?.supplier_id ?? '');
      setScheduleSupplier(undefined);
      setScheduleDate(item?.scheduled_at ? item.scheduled_at.slice(0, 10) : '');
      setScheduleTime(item?.scheduled_at ? item.scheduled_at.slice(11, 16) : '');
      setScheduleInstructions(item?.instructions ?? '');
    }
    if (type === 'cobranca') {
      setCobrancaValor(null);
      setCobrancaDesc('');
      setCobrancaPayerRole('tenant');
      setCobrancaTarget('next_charge');
      setCobrancaAdvancedBy('imobiliaria');
    }
    setActiveModal(type);
  };

  useEffect(() => {
    if (activeModal === 'none') {
      writePanelDraft(null);
      return;
    }
    writePanelDraft({
      activeModal,
      ticket: selectedItemSnapshot,
      schedule: {
        supplierId: scheduleSupplierId,
        date: scheduleDate,
        time: scheduleTime,
        instructions: scheduleInstructions,
      },
    });
  }, [activeModal, selectedItemSnapshot, scheduleSupplierId, scheduleDate, scheduleTime, scheduleInstructions]);

  const closeModal = () => {
    writePanelDraft(null);
    setActiveModal('none');
    closeTimerRef.current = window.setTimeout(() => {
      setSelectedItem(null);
      closeTimerRef.current = null;
    }, 300);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current != null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  // Billing computed values
  const billingContractLabel = useMemo(() => {
    if (!selectedItem) return '—';
    const contract = contracts.find((item) => item.id === selectedItem.contract_id);
    if (!contract) return 'Contrato não disponível';
    return contractLabel(contract);
  }, [contracts, selectedItem]);

  const billingPartyLabel = useMemo(() => {
    if (!selectedItem) return '—';
    const lead =
      leads.find((item) => item.id === selectedItem.requester_lead_id) ??
      leads.find((item) => item.name?.trim() === selectedItem.requester?.trim());
    return lead?.name || selectedItem.requester || 'não informada';
  }, [leads, selectedItem]);

  const tenantId = useOptionalAuth()?.user?.current_company_id ?? selectedItem?.tenant_id;
  const billingDestinationQuery = useQuery({
    queryKey: ["maintenance-billing-destination", tenantId ?? "no-tenant", selectedItem?.contract_id ?? "none"],
    queryFn: async () => {
      const contractId = selectedItem?.contract_id as string;
      const [chargesResponse, transfersResponse] = await Promise.all([
        chargeService.getAll({ contract_id: contractId, status: "PENDING", limit: 100 }),
        transferService.getAll({ contract_id: contractId, status: "PENDING", limit: 100 }),
      ]);
      return {
        charges: ((chargesResponse as { data?: Charge[] })?.data ?? []) as Charge[],
        transfers: ((transfersResponse as { data?: OwnerTransfer[] })?.data ?? []) as OwnerTransfer[],
      };
    },
    enabled: activeModal === 'cobranca' && Boolean(selectedItem?.contract_id),
    staleTime: 30_000,
  });

  const nextOpenCharge = useMemo(() => {
    const pending = [...(billingDestinationQuery.data?.charges ?? [])].sort((a, b) =>
      (a.due_date ?? "").localeCompare(b.due_date ?? ""),
    );
    if (pending.length === 0) return undefined;
    const today = formatDateISOBRT();
    return pending.find((charge) => (charge.due_date ?? "") >= today) ?? pending[0];
  }, [billingDestinationQuery.data]);

  const nextPendingTransfer = useMemo(() => {
    const pending = [...(billingDestinationQuery.data?.transfers ?? [])].sort((a, b) =>
      (a.reference_month ?? "").localeCompare(b.reference_month ?? ""),
    );
    if (pending.length === 0) return undefined;
    const currentMonth = formatMonthISOBRT();
    return pending.find((transfer) => (transfer.reference_month ?? "") >= currentMonth) ?? pending[0];
  }, [billingDestinationQuery.data]);

  const billingNature = useMemo(() => {
    const advanced: string = cobrancaAdvancedBy;
    const bears: string =
      cobrancaPayerRole === 'tenant'
        ? 'inquilino'
        : cobrancaPayerRole === 'owner' || cobrancaPayerRole === 'shared'
          ? 'proprietario'
          : 'imobiliaria';
    if (advanced === bears) {
      return {
        movement: false,
        message:
          advanced === 'proprietario'
            ? 'O proprietário pagou o serviço e assume o custo: nada é cobrado nem descontado.'
            : 'O inquilino pagou o serviço e assume o custo: nada é cobrado nem descontado.',
      };
    }
    if (advanced === 'imobiliaria') {
      return {
        movement: true,
        message: 'A imobiliária adiantou o pagamento: o valor entra como reembolso do custo, sem virar receita própria.',
      };
    }
    return {
      movement: true,
      message:
        advanced === 'proprietario'
          ? 'O proprietário adiantou: o reembolso pago pelo inquilino pertence a ele.'
          : 'O inquilino adiantou: o reembolso pago pelo proprietário pertence a ele.',
    };
  }, [cobrancaAdvancedBy, cobrancaPayerRole]);

  const nextOpenChargeIsComposed = (nextOpenCharge?.line_items?.length ?? 0) > 0;
  const canUseNextCharge = Boolean(nextOpenCharge) && nextOpenChargeIsComposed;

  const transferCapacity = useMemo(() => {
    if (!nextPendingTransfer) return 0;
    const balance = nextPendingTransfer.owner_balance;
    if (balance) return Math.max(0, (balance.total_cents - balance.reserved_cents) / 100);
    return Math.max(0, nextPendingTransfer.net_amount ?? 0);
  }, [nextPendingTransfer]);

  const transferAbsorbsValue = cobrancaValor === null || cobrancaValor <= transferCapacity;
  const canUseNextTransfer = Boolean(nextPendingTransfer) && transferAbsorbsValue;
  const destinationsLoading = billingDestinationQuery.isLoading;

  const destinationOptions = useMemo(() => {
    if (cobrancaPayerRole === 'owner') {
      return [
        {
          id: 'next_transfer' as BillingTarget,
          label: 'Descontar do próximo repasse',
          available: canUseNextTransfer,
          hint: !nextPendingTransfer
            ? 'O contrato não tem repasse pendente — encerrado ou já repassado ao proprietário.'
            : !transferAbsorbsValue
              ? `O repasse de ${formatCompetencia(nextPendingTransfer.reference_month)} absorve até ${formatMoneyBR(transferCapacity, { withSymbol: true })}; o excedente não é retido. Use a cobrança avulsa.`
              : `Abate no repasse de ${formatCompetencia(nextPendingTransfer.reference_month)} (até ${formatMoneyBR(transferCapacity, { withSymbol: true })}).`,
        },
        {
          id: 'standalone' as BillingTarget,
          label: 'Cobrança avulsa ao proprietário',
          available: true,
          hint: 'Cobrança de manutenção com vencimento em 30 dias, fora do repasse.',
        },
      ];
    }
    return [
      {
        id: 'next_charge' as BillingTarget,
        label: 'Somar na próxima cobrança do inquilino',
        available: canUseNextCharge,
        hint: !nextOpenCharge
          ? 'O contrato não tem cobrança em aberto para receber o valor.'
          : !nextOpenChargeIsComposed
            ? 'A cobrança em aberto não tem composição definida; use a cobrança avulsa.'
            : `Entra na cobrança de ${formatISODateBR(nextOpenCharge.due_date)}.`,
      },
      {
        id: 'standalone' as BillingTarget,
        label: 'Cobrança avulsa ao inquilino',
        available: true,
        hint: 'Cobrança de manutenção com vencimento em 30 dias, fora do aluguel.',
      },
    ];
  }, [
    canUseNextCharge,
    canUseNextTransfer,
    cobrancaPayerRole,
    nextOpenCharge,
    nextOpenChargeIsComposed,
    nextPendingTransfer,
    transferAbsorbsValue,
    transferCapacity,
  ]);

  useEffect(() => {
    if (activeModal !== 'cobranca' || destinationsLoading) return;
    const current = destinationOptions.find((option) => option.id === cobrancaTarget);
    if (current?.available) return;
    const fallback = destinationOptions.find((option) => option.available);
    if (fallback) setCobrancaTarget(fallback.id);
  }, [activeModal, cobrancaTarget, destinationOptions, destinationsLoading]);

  const selectedDestination = destinationOptions.find((option) => option.id === cobrancaTarget);
  const destinationBlocked = !destinationsLoading && selectedDestination !== undefined && !selectedDestination.available;

  const billingPreview = useMemo(() => {
    if (cobrancaValor === null) return null;
    if (cobrancaTarget === 'standalone') {
      return `Cobrança avulsa de ${formatMoneyBR(cobrancaValor, { withSymbol: true })} com vencimento em 30 dias.`;
    }
    if (cobrancaTarget === 'next_transfer') {
      if (destinationsLoading) return 'Buscando o próximo repasse pendente…';
      if (!nextPendingTransfer) return null;
      return `Entra no repasse de ${formatCompetencia(nextPendingTransfer.reference_month)} como desconto de manutenção.`;
    }
    if (destinationsLoading) return 'Buscando a próxima cobrança em aberto…';
    if (!nextOpenCharge) return null;
    const current = nextOpenCharge.total_amount ?? nextOpenCharge.amount ?? 0;
    const due = nextOpenCharge.due_date ? formatISODateBR(nextOpenCharge.due_date) : "sem vencimento";
    return `Entra na cobrança de ${due}: ${formatMoneyBR(current, { withSymbol: true })} → ${formatMoneyBR(
      current + cobrancaValor,
      { withSymbol: true },
    )} (item "Manutenção: ${selectedItem?.category ?? "serviço"}").`;
  }, [cobrancaTarget, cobrancaValor, destinationsLoading, nextOpenCharge, nextPendingTransfer, selectedItem?.category]);

  const handleCreateCobranca = async () => {
    if (!selectedItem || cobrancaValor === null) return;
    setCobrancaSubmitting(true);
    try {
      await maintenanceService.update(selectedItem.id, {
        payer_role: cobrancaPayerRole,
        billing_target: cobrancaTarget,
        advanced_by: cobrancaAdvancedBy,
        estimated_cost: cobrancaValor,
        actual_cost: cobrancaValor,
      });
      await maintenanceService.changeStatus(selectedItem.id, 'Concluído');
      await reloadTickets();
      toast.success(
        cobrancaTarget === 'next_transfer'
          ? 'Custo lançado: será descontado no próximo repasse ao proprietário.'
          : cobrancaTarget === 'next_charge'
            ? 'Custo somado na próxima cobrança do inquilino.'
            : 'Cobrança avulsa de manutenção emitida no financeiro.',
      );
      closeModal();
    } catch (err) {
      console.error('Failed to record maintenance billing', err);
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Não foi possível lançar o custo no financeiro.';
      toast.error(message);
    } finally {
      setCobrancaSubmitting(false);
    }
  };

  const handleCreateTicket = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (newTicketSubmitting) return;
    const fd = new FormData(event.currentTarget);

    const prop = properties.find((item) => item.id === selectedPropertyId);
    const propTitle = prop
      ? prop.displayId
        ? `${prop.displayId} - ${prop.title}`
        : prop.title
      : 'Imóvel não especificado';
    const requesterName =
      leads.find((item) => item.id === selectedRequesterId)?.name || 'Desconhecido';

    if (!selectedPropertyId) {
      toast.error('Selecione o imóvel do chamado.');
      return;
    }
    if (!selectedRequesterId) {
      toast.error('Selecione a parte responsável pelo chamado.');
      return;
    }

    setNewTicketSubmitting(true);
    try {
      const applied = await addTicket({
        type: fd.get('type') as string,
        category: fd.get('category') as string,
        property_id: selectedPropertyId,
        property_title: propTitle,
        contract_id: selectedContractId || undefined,
        rental_id: selectedContract?.deal_id || undefined,
        requester_lead_id: selectedRequesterId || undefined,
        requester: requesterName,
        profile: fd.get('profile') as string,
        status: 'Em Análise',
        priority: fd.get('priority') as string,
        description: fd.get('description') as string,
      } as any);
      if (!applied) return;

      setSelectedPropertyId('');
      setSelectedContractId('');
      setSelectedRequesterId('');
      setRequesterProfile('Inquilino');
      closeModal();
    } catch {
      // MaintenanceContext already surfaced the error; keep the form open for retry.
    } finally {
      setNewTicketSubmitting(false);
    }
  };

  const handleConfirmSchedule = async () => {
    if (!selectedItem || schedulingTicketId) return;
    if (!scheduleSupplierId) {
      toast.error('Selecione o profissional responsável pelo serviço.');
      return;
    }
    if (!scheduleDate) {
      toast.error('Informe a data agendada.');
      return;
    }

    setSchedulingTicketId(selectedItem.id);
    try {
      const scheduledAt = new Date(
        `${scheduleDate}T${scheduleTime || '09:00'}:00`,
      ).toISOString();
      const applied = await updateTicket(selectedItem.id, {
        status: 'Em Andamento',
        supplier_id: scheduleSupplierId,
        assigned_to: scheduleSupplier?.name ?? selectedItem.assigned_to,
        instructions: scheduleInstructions,
        scheduled_at: scheduledAt,
      });
      if (applied) closeModal();
    } catch {
      // Keep the scheduling drawer open after rollback/reconciliation.
    } finally {
      setSchedulingTicketId(null);
    }
  };

  return (
    <div className="flex flex-col h-full bg-muted/50 font-sans relative overflow-hidden">
      {/* Header */}
      <div className="flex-none px-6 lg:px-8 py-6 border-b border-border bg-card sticky top-0 z-10">
        <PageHeader
          title="Manutenção"
          description="Gerencie ordens de serviço, integre com atendimento e lance cobranças no financeiro"
        >
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              onClick={() => {
                reloadTickets();
                void inspectionsCtx?.reloadInspections();
              }}
              disabled={isTicketsLoading || Boolean(inspectionsCtx?.loading)}
            >
              <RefreshCw className={clsx("w-4 h-4", (isTicketsLoading || inspectionsCtx?.loading) && "animate-spin")} /> Atualizar
            </Button>
            <Button
              variant="outline"
              onClick={() => { setAuditEntityId('__all_tickets__'); setAuditEntityLabel(''); }}
            >
              <History className="w-4 h-4" /> Histórico
            </Button>
            <Button onClick={() => openModal('nova')}>
              <Plus className="w-4 h-4" /> Nova Solicitação
            </Button>
          </div>
        </PageHeader>
      </div>

      <div className="flex-1 overflow-y-auto p-6 lg:p-8 space-y-8">
        {/* KPIs */}
        <AnimatePresence>
          {!focusMode && (
            <MaintenanceKpis tickets={tickets} inspections={inspectionsCtx?.inspections ?? []} />
          )}
        </AnimatePresence>

        {/* Main Content Area */}
        <MaintenanceList
          tickets={tickets}
          isTicketsLoading={isTicketsLoading}
          ticketsError={ticketsError}
          reloadTickets={reloadTickets}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          isMobile={isMobile}
          contractText={contractText}
          openModal={openModal}
          setAuditEntityId={setAuditEntityId}
          setAuditEntityLabel={setAuditEntityLabel}
          inspectionsCount={inspectionsCtx?.inspections.length ?? 0}
          hasInspectionsContext={Boolean(inspectionsCtx)}
          initialContractId={searchParams.get("contrato") ?? undefined}
        />
      </div>

      {/* Slide-over Modals */}
      <AnimatePresence>
        {activeModal !== 'none' && (
          <ModalShell
            activeModal={activeModal}
            isExpanded={isExpanded}
            toggleExpand={toggleExpand}
            closeModal={closeModal}
            modalMutationPending={modalMutationPending}
            selectedItem={selectedItem}
          >
            {activeModal === 'nova' && (
              <MaintenanceForm
                contracts={contracts}
                properties={properties}
                leads={leads}
                selectedPropertyId={selectedPropertyId}
                setSelectedPropertyId={setSelectedPropertyId}
                selectedContractId={selectedContractId}
                setSelectedContractId={setSelectedContractId}
                selectedRequesterId={selectedRequesterId}
                setSelectedRequesterId={setSelectedRequesterId}
                requesterProfile={requesterProfile}
                setRequesterProfile={setRequesterProfile}
                contractSearchOpen={contractSearchOpen}
                setContractSearchOpen={setContractSearchOpen}
                requesterSearchOpen={requesterSearchOpen}
                setRequesterSearchOpen={setRequesterSearchOpen}
                newTicketSubmitting={newTicketSubmitting}
                contractProperty={contractProperty}
                propertyOwners={propertyOwners}
                requesterOptions={requesterOptions}
                describeContract={describeContract}
                contractText={contractText}
                handleCreateTicket={handleCreateTicket}
                closeModal={closeModal}
              />
            )}

            {activeModal === 'chat' && selectedItem && (
              <MaintenanceChat
                selectedItem={selectedItem}
                isExpanded={isExpanded}
                toggleExpand={toggleExpand}
                closeModal={closeModal}
                modalMutationPending={modalMutationPending}
                onTicketUpdated={(updated) => {
                  setSelectedItem(updated);
                  void reloadTickets();
                }}
              />
            )}

            {activeModal === 'cobranca' && selectedItem && (
              <MaintenanceBilling
                selectedItem={selectedItem}
                isExpanded={isExpanded}
                toggleExpand={toggleExpand}
                closeModal={closeModal}
                modalMutationPending={modalMutationPending}
                cobrancaValor={cobrancaValor}
                setCobrancaValor={setCobrancaValor}
                cobrancaDesc={cobrancaDesc}
                setCobrancaDesc={setCobrancaDesc}
                cobrancaPayerRole={cobrancaPayerRole}
                setCobrancaPayerRole={setCobrancaPayerRole}
                cobrancaTarget={cobrancaTarget}
                setCobrancaTarget={setCobrancaTarget}
                cobrancaAdvancedBy={cobrancaAdvancedBy}
                setCobrancaAdvancedBy={setCobrancaAdvancedBy}
                cobrancaSubmitting={cobrancaSubmitting}
                schedulingTicketId={schedulingTicketId}
                billingContractLabel={billingContractLabel}
                billingPartyLabel={billingPartyLabel}
                destinationsLoading={destinationsLoading}
                destinationOptions={destinationOptions}
                destinationBlocked={destinationBlocked}
                billingNature={billingNature}
                billingPreview={billingPreview}
                handleCreateCobranca={handleCreateCobranca}
              />
            )}

            {activeModal === 'agendamento' && selectedItem && (
              <MaintenanceSchedule
                selectedItem={selectedItem}
                isExpanded={isExpanded}
                toggleExpand={toggleExpand}
                closeModal={closeModal}
                modalMutationPending={modalMutationPending}
                scheduleSupplierId={scheduleSupplierId}
                setScheduleSupplierId={setScheduleSupplierId}
                setScheduleSupplier={setScheduleSupplier}
                scheduleDate={scheduleDate}
                setScheduleDate={setScheduleDate}
                scheduleTime={scheduleTime}
                setScheduleTime={setScheduleTime}
                scheduleInstructions={scheduleInstructions}
                setScheduleInstructions={setScheduleInstructions}
                schedulingTicketId={schedulingTicketId}
                handleConfirmSchedule={handleConfirmSchedule}
                contracts={contracts}
                navigate={navigate}
                contractText={contractText}
              />
            )}
          </ModalShell>
        )}
      </AnimatePresence>

      {/* Audit Trail Panel */}
      {auditEntityId && (
        <AuditTrailPanel
          entityId={auditEntityId === '__all_tickets__' ? undefined : auditEntityId}
          entityType={auditEntityId === '__all_tickets__' ? 'ticket' : undefined}
          entityLabel={auditEntityLabel}
          onClose={() => { setAuditEntityId(null); setAuditEntityLabel(''); }}
        />
      )}
    </div>
  );
}
