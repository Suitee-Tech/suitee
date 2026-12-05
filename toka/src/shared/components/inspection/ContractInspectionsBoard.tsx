import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Calendar,
  ClipboardCheck,
  ExternalLink,
  GitCompare,
  Loader2,
  Plus,
  RefreshCw,
  User,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/EmptyState";
import { NativeSelect } from "../../ui/native-select";
import { LAYER } from "../../ui/layers";
import { ExpandableSidePanel } from "../ExpandableSidePanel";
import { useConfirmAction } from "../../hooks/useConfirmAction";
import { useOptionalAuth } from "../../context/AuthContext";
import { useOptionalInspectionsContext } from "../../context/InspectionsContext";
import { useContractsContext } from "../../context/ContractsContext";
import { usePropertiesContext } from "../../context/PropertiesContext";
import { useLeadsContext } from "../../context/LeadsContext";
import { contractLabel } from "../../contracts/contractLabel";
import type { Contract } from "../../contracts/types";
import { inspectionService, type Inspection } from "../../services/inspection.service";
import { formatISODateBR } from "../../utils/format";
import { InspectionChecklistDialog } from "./InspectionChecklistDialog";
import { InspectionDiffDialog } from "./InspectionDiffDialog";
import { InspectionScheduleForm } from "./InspectionScheduleForm";

const TYPE_LABELS: Record<string, string> = {
  ENTRY: "Vistoria de entrada",
  EXIT: "Vistoria de saída",
  PERIODIC: "Vistoria periódica",
};

const TYPE_FILTERS = ["Todos", "ENTRY", "EXIT", "PERIODIC"] as const;
const STATUS_FILTERS = ["Todas", "Agendada", "Em andamento", "Concluída", "Cancelada"] as const;

interface ContractInspectionsBoardProps {
  /** Termo de busca compartilhado quando exibido na tela de Manutenção. */
  searchTerm?: string;
  /** Contrato pré-selecionado quando a tela abre com ?contrato=... */
  initialContractId?: string;
  /** Embutido na aba Vistorias da tela de Manutenção. */
  embedded?: boolean;
}

/**
 * Lista conectada das vistorias vinculadas aos contratos de locação.
 * Reutiliza InspectionChecklistDialog (ExpandableSidePanel responsivo + DocumentViewerDialog)
 * e mantém InspectionsContext + React Query sincronizados com a tela /locacao.
 */
export function ContractInspectionsBoard({
  searchTerm = "",
  initialContractId,
  embedded = false,
}: ContractInspectionsBoardProps) {
  const inspectionsCtx = useOptionalInspectionsContext();
  const { contracts } = useContractsContext();
  const { properties } = usePropertiesContext();
  const { leads } = useLeadsContext();
  const queryClient = useQueryClient();
  const activeTenantId = useOptionalAuth()?.user?.current_company_id;
  const { confirmAction, confirmationDialog } = useConfirmAction();

  const [typeFilter, setTypeFilter] = useState<(typeof TYPE_FILTERS)[number]>("Todos");
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>("Todas");
  const [selectedChecklist, setSelectedChecklist] = useState<Inspection | null>(null);
  const [diffOpen, setDiffOpen] = useState<{ entryId: string; exitId: string } | null>(null);
  const [schedulePanelOpen, setSchedulePanelOpen] = useState(false);
  const [editingInspection, setEditingInspection] = useState<Inspection | undefined>(undefined);
  const [scheduleContractId, setScheduleContractId] = useState<string>(initialContractId ?? "");

  const inspections = useMemo(() => inspectionsCtx?.inspections ?? [], [inspectionsCtx?.inspections]);
  const loading = inspectionsCtx?.loading ?? false;

  const contractMap = useMemo(() => new Map(contracts.map((c) => [c.id, c])), [contracts]);
  const propertyMap = useMemo(() => new Map(properties.map((p) => [p.id, p])), [properties]);
  const leadMap = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);

  const rentalContracts = useMemo(() => {
    const filtered = contracts.filter((c) => c.type === "locacao" || c.type === "RENTAL");
    return filtered.length > 0 ? filtered : contracts;
  }, [contracts]);

  const entryExitByContract = useMemo(() => {
    const map = new Map<string, { entry?: Inspection; exit?: Inspection }>();
    for (const insp of inspections) {
      if (!insp.contract_id) continue;
      const bucket = map.get(insp.contract_id) ?? {};
      if (insp.type === "ENTRY" && !bucket.entry) bucket.entry = insp;
      if (insp.type === "EXIT" && !bucket.exit) bucket.exit = insp;
      map.set(insp.contract_id, bucket);
    }
    return map;
  }, [inspections]);

  const describeContract = (contract: Contract) => {
    const clientName =
      contract.client?.trim() ||
      (contract.customer_id ? leadMap.get(contract.customer_id)?.name : undefined);
    const propertyTitle =
      contract.property_title?.trim() ||
      (contract.property_id ? propertyMap.get(contract.property_id)?.title : undefined);
    return contractLabel(contract, clientName, propertyTitle);
  };

  const syncAfterMutation = async (updated?: Inspection) => {
    const tenantId = activeTenantId ?? updated?.tenant_id ?? contracts[0]?.tenant_id;
    if (updated) {
      inspectionsCtx?.upsertInspection(updated);
    }
    await Promise.all([
      inspectionsCtx?.reloadInspections(),
      queryClient.invalidateQueries({
        queryKey: ["rental-inspections", tenantId ?? "no-tenant"],
      }),
    ]);
  };

  const openScheduleNew = () => {
    setEditingInspection(undefined);
    if (initialContractId && contractMap.has(initialContractId)) {
      setScheduleContractId(initialContractId);
    } else if (rentalContracts.length > 0 && !scheduleContractId) {
      setScheduleContractId(rentalContracts[0].id);
    }
    setSchedulePanelOpen(true);
  };

  const openScheduleEdit = (insp: Inspection) => {
    setEditingInspection(insp);
    setScheduleContractId(insp.contract_id || "");
    setSchedulePanelOpen(true);
  };

  const scheduleContract: Contract | undefined = useMemo(() => {
    const targetId = editingInspection?.contract_id || scheduleContractId;
    if (targetId && contractMap.has(targetId)) return contractMap.get(targetId);
    if (editingInspection) {
      return {
        id: editingInspection.contract_id || editingInspection.id,
        type: "locacao",
        status: "SIGNED" as Contract["status"],
        property_id: editingInspection.property_id,
        client: "",
        customer_id: "",
        content: "",
        signatories: [],
        created_at: editingInspection.created_at,
        updated_at: editingInspection.updated_at,
        start_date: editingInspection.scheduled_date || editingInspection.created_at,
        tenant_id: editingInspection.tenant_id,
      };
    }
    return rentalContracts[0];
  }, [contractMap, editingInspection, rentalContracts, scheduleContractId]);

  const filteredInspections = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...inspections]
      .sort((a, b) => new Date(b.scheduled_date || b.created_at).getTime() - new Date(a.scheduled_date || a.created_at).getTime())
      .filter((insp) => {
        if (typeFilter !== "Todos" && insp.type !== typeFilter) return false;
        if (statusFilter !== "Todas" && insp.status !== statusFilter) return false;
        if (!q) return true;
        const prop = propertyMap.get(insp.property_id);
        const contract = insp.contract_id ? contractMap.get(insp.contract_id) : undefined;
        const clientName =
          contract?.client ||
          (contract?.customer_id ? leadMap.get(contract.customer_id)?.name : "") ||
          "";
        const haystack = [
          insp.id,
          TYPE_LABELS[insp.type] || insp.type,
          insp.inspector_name,
          insp.status,
          prop?.title,
          prop?.displayId,
          contract?.display_id,
          clientName,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      });
  }, [contractMap, inspections, leadMap, propertyMap, searchTerm, statusFilter, typeFilter]);

  if (!inspectionsCtx) {
    return null;
  }

  return (
    <div className={clsx("space-y-4", embedded && "border-b border-border bg-card p-4 sm:p-5")}>
      {confirmationDialog}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-bold text-foreground flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-primary-600 shrink-0" />
            Vistorias dos Contratos de Locação
            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground tabular-nums">
              {filteredInspections.length}
            </span>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Agendadas na criação ou gestão do contrato em Locação. Abra o checklist responsivo para vistoriar em campo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void syncAfterMutation()}
            disabled={loading}
            className="gap-1.5"
          >
            <RefreshCw className={clsx("w-3.5 h-3.5", loading && "animate-spin")} />
            Atualizar
          </Button>
          {rentalContracts.length > 0 && (
            <Button type="button" size="sm" onClick={openScheduleNew} className="gap-1.5">
              <Plus className="w-4 h-4" />
              Agendar Vistoria
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTERS.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              aria-pressed={statusFilter === status}
              className={clsx(
                "px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors",
                statusFilter === status
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-muted-foreground border-border hover:text-foreground",
              )}
            >
              {status}
            </button>
          ))}
        </div>

        <NativeSelect
          compact
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as (typeof TYPE_FILTERS)[number])}
          aria-label="Filtrar por tipo de vistoria"
          className="text-xs font-medium min-w-[160px]"
        >
          <option value="Todos">Todos os tipos</option>
          <option value="ENTRY">Vistoria de entrada</option>
          <option value="EXIT">Vistoria de saída</option>
          <option value="PERIODIC">Vistoria periódica</option>
        </NativeSelect>
      </div>

      {loading && inspections.length === 0 ? (
        <div className="p-8 flex items-center justify-center text-muted-foreground text-sm">
          <Loader2 className="w-5 h-5 animate-spin mr-2" /> Carregando vistorias...
        </div>
      ) : filteredInspections.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title={inspections.length === 0 ? "Nenhuma vistoria agendada nos contratos" : "Nenhuma vistoria corresponde aos filtros"}
          message={
            inspections.length === 0
              ? "Agende uma vistoria de entrada, periódica ou de saída para acompanhar aqui e na aba do contrato."
              : "Ajuste a busca ou os filtros de tipo e status."
          }
          action={
            inspections.length === 0 && rentalContracts.length > 0 ? (
              <Button type="button" onClick={openScheduleNew} size="sm" className="gap-1.5">
                <Plus className="w-4 h-4" /> Agendar Vistoria
              </Button>
            ) : undefined
          }
          className="border border-dashed border-border bg-muted/20"
        />
      ) : (
        <div className="divide-y divide-border rounded-xl border border-border bg-card overflow-hidden">
          {filteredInspections.map((insp) => {
            const prop = propertyMap.get(insp.property_id);
            const contract = insp.contract_id ? contractMap.get(insp.contract_id) : undefined;
            const clientName =
              contract?.client?.trim() ||
              (contract?.customer_id ? leadMap.get(contract.customer_id)?.name : undefined);
            const itemsTotal = insp.findings?.length || 0;
            const itemsAssessed = (insp.findings || []).filter((f) => f.condition && f.condition !== "").length;
            const photoCount = (insp.findings || []).reduce((acc, f) => acc + (f.photos?.length || 0), 0);
            const isFinal = insp.status === "Concluída" || insp.status === "Cancelada";
            const pair = insp.contract_id ? entryExitByContract.get(insp.contract_id) : undefined;
            const canCompare = Boolean(pair?.entry && pair?.exit && (pair.entry.id === insp.id || pair.exit.id === insp.id));

            return (
              <div key={insp.id} className="p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between hover:bg-muted/20 transition-colors">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div
                    className={clsx(
                      "p-2.5 rounded-xl shrink-0",
                      insp.status === "Concluída"
                        ? "bg-status-ok-soft text-status-ok"
                        : insp.status === "Cancelada"
                          ? "bg-muted text-muted-foreground"
                          : "bg-status-warning-soft text-status-warning",
                    )}
                  >
                    <ClipboardCheck className="w-5 h-5" />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-foreground">
                        {TYPE_LABELS[insp.type] || insp.type}
                      </span>
                      <span className="text-caption font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                        {insp.id.slice(0, 8)}
                      </span>
                      <span
                        className={clsx(
                          "text-caption font-bold px-2 py-0.5 rounded-full",
                          insp.status === "Concluída"
                            ? "bg-status-ok-soft text-status-ok"
                            : insp.status === "Cancelada"
                              ? "bg-muted text-muted-foreground"
                              : "bg-status-warning-soft text-status-warning",
                        )}
                      >
                        {insp.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1 text-foreground font-medium">
                        <Building2 className="w-3.5 h-3.5 text-muted-foreground" />
                        {prop ? (prop.displayId ? `${prop.displayId} - ${prop.title}` : prop.title) : "Imóvel vinculado"}
                      </span>
                      {contract && (
                        <span className="text-primary-600 font-semibold">
                          {contract.display_id || `#${contract.id.slice(0, 8)}`}
                          {clientName ? ` · ${clientName}` : ""}
                        </span>
                      )}
                      {insp.inspector_name && (
                        <span className="inline-flex items-center gap-1">
                          <User className="w-3.5 h-3.5" />
                          {insp.inspector_name}
                        </span>
                      )}
                      {insp.scheduled_date && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" />
                          {new Date(insp.scheduled_date).toLocaleString("pt-BR", {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-muted-foreground tabular-nums">
                      {itemsTotal > 0
                        ? `${itemsAssessed}/${itemsTotal} itens avaliados`
                        : "Checklist ainda não iniciado"}
                      {photoCount > 0 ? ` · ${photoCount} foto${photoCount === 1 ? "" : "s"}` : ""}
                      {insp.completed_date ? ` · Concluída em ${formatISODateBR(insp.completed_date)}` : ""}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setSelectedChecklist(insp)}
                    className="gap-1.5"
                  >
                    <ClipboardCheck className="w-4 h-4" />
                    {isFinal ? "Ver Laudo" : "Checklist"}
                  </Button>

                  {canCompare && pair?.entry && pair?.exit && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDiffOpen({ entryId: pair.entry!.id, exitId: pair.exit!.id })}
                      className="gap-1.5"
                    >
                      <GitCompare className="w-3.5 h-3.5" />
                      Comparar
                    </Button>
                  )}

                  {!isFinal && (
                    <>
                      <Button type="button" variant="outline" size="sm" onClick={() => openScheduleEdit(insp)}>
                        Reagendar
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          confirmAction(
                            "Cancelar esta vistoria e atualizar seu compromisso na agenda?",
                            async () => {
                              try {
                                await inspectionService.update(insp.id, { status: "Cancelada" });
                                toast.success("Vistoria cancelada.");
                                await syncAfterMutation();
                              } catch {
                                toast.error("Não foi possível cancelar a vistoria.");
                              }
                            },
                            { title: "Cancelar vistoria", confirmLabel: "Cancelar vistoria" },
                          )
                        }
                      >
                        Cancelar
                      </Button>
                    </>
                  )}

                  {insp.contract_id && (
                    <Button type="button" variant="ghost" size="sm" asChild className="gap-1 text-primary-600">
                      <Link to={`/locacao?contract=${encodeURIComponent(insp.contract_id)}&tab=vistorias`}>
                        Locação
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedChecklist && (
        <InspectionChecklistDialog
          inspection={selectedChecklist}
          open={true}
          onClose={() => setSelectedChecklist(null)}
          onSaved={(updated) => {
            setSelectedChecklist(null);
            void syncAfterMutation(updated);
          }}
        />
      )}

      {diffOpen && (
        <InspectionDiffDialog
          entryId={diffOpen.entryId}
          exitId={diffOpen.exitId}
          open={true}
          onClose={() => setDiffOpen(null)}
        />
      )}

      <ExpandableSidePanel
        open={schedulePanelOpen}
        onClose={() => setSchedulePanelOpen(false)}
        defaultSize="lg"
        expandedSize="2xl"
        zIndex={LAYER.panel}
        bgClass="bg-card"
        ariaLabel={editingInspection ? "Reagendar Vistoria" : "Agendar Vistoria"}
        renderHeader={({ expandButton, closeButton }) => (
          <div className="border-b border-border bg-card px-4 py-3 sm:px-6 sm:py-4 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-foreground truncate">
                {editingInspection ? "Reagendar Vistoria" : "Agendar Vistoria"}
              </h2>
              <p className="text-xs text-muted-foreground truncate">
                Sincroniza automaticamente com a agenda e o contrato de locação.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {expandButton}
              {closeButton}
            </div>
          </div>
        )}
      >
        <div className="flex-1 min-h-0 overflow-y-auto">
          {!editingInspection && rentalContracts.length > 0 && (
            <div className="px-5 pt-5 pb-2">
              <label htmlFor="schedule-contract-select" className="block text-label font-bold mb-1">Contrato de locação</label>
              <NativeSelect
                id="schedule-contract-select"
                value={scheduleContract?.id ?? ""}
                onChange={(e) => setScheduleContractId(e.target.value)}
                className="w-full"
              >
                {rentalContracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {describeContract(c)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}

          {scheduleContract ? (
            <InspectionScheduleForm
              key={`${editingInspection?.id ?? "new"}-${scheduleContract.id}`}
              inspection={editingInspection}
              contract={scheduleContract}
              onCancel={() => setSchedulePanelOpen(false)}
              onSaved={() => {
                setSchedulePanelOpen(false);
                void syncAfterMutation();
              }}
            />
          ) : (
            <div className="p-6 text-sm text-muted-foreground">
              Nenhum contrato de locação disponível para agendar vistoria.
            </div>
          )}
        </div>
      </ExpandableSidePanel>
    </div>
  );
}
