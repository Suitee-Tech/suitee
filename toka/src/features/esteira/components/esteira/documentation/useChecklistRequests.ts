import { useState } from "react";
import { toast } from "sonner";
import type { DocumentChecklistItem } from "../../../../../shared/data";
import type { ChecklistRequestedFieldDTO, PartyDTO } from "../../../../../shared/services/deal.service";
import { PARTY_ROLE_LABELS } from "../../../../../shared/deals/partyLabels";
import type { RequestedBaseFields } from "./ChecklistSolicitDialogs";
import { canRequestChecklistItem, type BatchRequestState } from "./documentationUtils";

const EMPTY_BASE_FIELDS: RequestedBaseFields = {
  full_name: { enabled: false, required: true },
  cpf: { enabled: false, required: true },
  birth_date: { enabled: false, required: true },
  phone: { enabled: false, required: true },
};

interface UseChecklistRequestsParams {
  dealId: string;
  checklist: DocumentChecklistItem[];
  parties: PartyDTO[];
  partyNameById: Record<string, string>;
  partyRoleById: Record<string, string>;
  solicitChecklistItem: (
    dealId: string,
    itemId: string,
    partyId?: string,
    requestedFields?: ChecklistRequestedFieldDTO[],
    requestMode?: "upload" | "form",
  ) => Promise<void>;
  solicitItemForParties: (
    dealId: string,
    itemId: string,
    partyIds: string[],
    requestedFields?: ChecklistRequestedFieldDTO[],
    requestMode?: "upload" | "form",
  ) => Promise<void>;
  solicitAllPending: (
    dealId: string,
    partyId?: string,
    itemIds?: string[],
    distributeGeneralToPartyIds?: string[],
  ) => Promise<void>;
  updateChecklistItemStatus: (
    dealId: string,
    itemId: string,
    status: DocumentChecklistItem["status"],
    rejectionReason?: string,
  ) => Promise<void>;
}

/** Gerencia estados e submissões dos diálogos de solicitação individual, lote e reprovação. */
export function useChecklistRequests({
  dealId,
  checklist,
  parties,
  partyNameById,
  partyRoleById,
  solicitChecklistItem,
  solicitItemForParties,
  solicitAllPending,
  updateChecklistItemStatus,
}: UseChecklistRequestsParams) {
  const [requesting, setRequesting] = useState<{
    itemId: string;
    itemName: string;
    partyId?: string;
    sourceIsGeneral: boolean;
  } | null>(null);
  const [solicitTargetMode, setSolicitTargetMode] = useState<"single" | "all">("single");
  const [solicitTargetPartyIds, setSolicitTargetPartyIds] = useState<string[]>([]);
  const [solicitSubmitting, setSolicitSubmitting] = useState(false);
  const [requestedBase, setRequestedBase] = useState<RequestedBaseFields>(EMPTY_BASE_FIELDS);
  const [requestedMode, setRequestedMode] = useState<"upload" | "form">("upload");
  const [requestedCustom, setRequestedCustom] = useState<ChecklistRequestedFieldDTO[]>([]);
  const [showAdvancedKey, setShowAdvancedKey] = useState(false);
  const [batchRequest, setBatchRequest] = useState<BatchRequestState | null>(null);
  const [rejectingItem, setRejectingItem] = useState<{
    id: string;
    name: string;
    partyLabel: string | null;
  } | null>(null);
  const [rejectingBusy, setRejectingBusy] = useState(false);

  const hasParties = parties.length > 0;

  const openSolicitDialog = (item: DocumentChecklistItem) => {
    const base: RequestedBaseFields = {
      full_name: { enabled: false, required: true },
      cpf: { enabled: false, required: true },
      birth_date: { enabled: false, required: true },
      phone: { enabled: false, required: true },
    };
    const custom: ChecklistRequestedFieldDTO[] = [];
    for (const f of item.requestedFields ?? []) {
      const k = (f?.key ?? "").trim();
      if (k === "full_name") base.full_name = { enabled: true, required: !!f.required };
      else if (k === "cpf") base.cpf = { enabled: true, required: !!f.required };
      else if (k === "birth_date") base.birth_date = { enabled: true, required: !!f.required };
      else if (k === "phone") base.phone = { enabled: true, required: !!f.required };
      else if (k) {
        custom.push({
          key: k,
          label: (f.label ?? k).trim() || k,
          type: (f.type ?? "text").trim() || "text",
          required: !!f.required,
        });
      }
    }
    setRequestedBase(base);
    setRequestedCustom(custom);
    setRequestedMode(item.requestMode ?? "upload");
    const sourceIsGeneral = !item.partyId;
    setSolicitTargetMode(sourceIsGeneral && parties.length > 0 ? "all" : "single");
    setSolicitTargetPartyIds(parties.map((p) => p.id));
    setRequesting({
      itemId: item.id,
      itemName: item.name,
      partyId: item.partyId,
      sourceIsGeneral,
    });
  };

  const confirmSolicit = async () => {
    if (!dealId || !requesting) return;
    const isAllMode = requesting.sourceIsGeneral && solicitTargetMode === "all" && parties.length > 0;
    if (isAllMode && solicitTargetPartyIds.length === 0) {
      toast.error("Selecione ao menos uma parte para enviar a solicitação.");
      return;
    }
    if (!isAllMode && requestedMode === "form" && !requesting.partyId) {
      toast.error("Solicitações de apenas preenchimento exigem uma parte-alvo do negócio.");
      return;
    }
    const slug = (v: string) =>
      v.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    const fields: ChecklistRequestedFieldDTO[] = [];
    if (isAllMode || requesting.partyId) {
      if (requestedBase.full_name.enabled)
        fields.push({ key: "full_name", label: "Nome completo", type: "text", required: requestedBase.full_name.required });
      if (requestedBase.cpf.enabled)
        fields.push({ key: "cpf", label: "CPF", type: "text", required: requestedBase.cpf.required });
      if (requestedBase.birth_date.enabled)
        fields.push({ key: "birth_date", label: "Data de nascimento", type: "date", required: requestedBase.birth_date.required });
      if (requestedBase.phone.enabled)
        fields.push({ key: "phone", label: "Telefone/WhatsApp", type: "text", required: requestedBase.phone.required });
      for (const f of requestedCustom) {
        const label = (f.label ?? "").trim();
        const key = (f.key ?? "").trim() || slug(label);
        if (!label || !key) continue;
        fields.push({ key, label, type: (f.type ?? "text").trim() || "text", required: !!f.required });
      }
    }
    setSolicitSubmitting(true);
    try {
      if (isAllMode) {
        await solicitItemForParties(
          dealId,
          requesting.itemId,
          solicitTargetPartyIds,
          fields.length ? fields : undefined,
          requestedMode,
        );
      } else {
        await solicitChecklistItem(
          dealId,
          requesting.itemId,
          requesting.partyId || undefined,
          fields.length ? fields : undefined,
          requestedMode,
        );
      }
      setRequesting(null);
    } catch {
      // Erro já notificado pelo contexto.
    } finally {
      setSolicitSubmitting(false);
    }
  };

  const openBatchRequest = (partyId?: string) => {
    const scoped = checklist.filter((item) => {
      if (!canRequestChecklistItem(item, hasParties)) return false;
      if (partyId === undefined) return true;
      if (partyId === "") return !item.partyId;
      return item.partyId === partyId;
    });
    if (scoped.length === 0) {
      toast.info("Não há documentos pendentes para solicitar neste escopo.");
      return;
    }
    setBatchRequest({
      partyId,
      label:
        partyId === undefined
          ? "todas as partes"
          : partyId === ""
            ? "Geral"
            : `${PARTY_ROLE_LABELS[partyRoleById[partyId] as PartyDTO["role"]] ?? partyRoleById[partyId]} — ${partyNameById[partyId] ?? partyId}`,
      items: scoped,
    });
  };

  const confirmBatchRequest = async (selectedIds: string[], distributeGeneralToPartyIds?: string[]) => {
    if (!batchRequest || !dealId) return;
    if (distributeGeneralToPartyIds && distributeGeneralToPartyIds.length > 0) {
      await solicitAllPending(dealId, batchRequest.partyId, selectedIds, distributeGeneralToPartyIds);
    } else {
      await solicitAllPending(dealId, batchRequest.partyId, selectedIds);
    }
    setBatchRequest(null);
  };

  const handleRejectConfirm = async (reason: string) => {
    if (!rejectingItem || !dealId) return;
    setRejectingBusy(true);
    try {
      await updateChecklistItemStatus(dealId, rejectingItem.id, "rejected", reason);
      toast.success("Documento rejeitado e devolvido para correção.");
      setRejectingItem(null);
    } catch {
      // Erro já notificado pelo contexto.
    } finally {
      setRejectingBusy(false);
    }
  };

  return {
    requesting,
    setRequesting,
    solicitTargetMode,
    setSolicitTargetMode,
    solicitTargetPartyIds,
    setSolicitTargetPartyIds,
    solicitSubmitting,
    requestedBase,
    setRequestedBase,
    requestedMode,
    setRequestedMode,
    requestedCustom,
    setRequestedCustom,
    showAdvancedKey,
    setShowAdvancedKey,
    openSolicitDialog,
    confirmSolicit,
    batchRequest,
    setBatchRequest,
    openBatchRequest,
    confirmBatchRequest,
    rejectingItem,
    setRejectingItem,
    rejectingBusy,
    handleRejectConfirm,
  };
}
