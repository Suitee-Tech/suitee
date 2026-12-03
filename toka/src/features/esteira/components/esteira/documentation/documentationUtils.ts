import { describeExtractionError, summarizeExtraction } from "../../../../../shared/components/review/review-utils";
import type { ChecklistTemplateId, DocumentChecklistItem } from "../../../../../shared/data";
import { PARTY_ROLE_LABELS } from "../../../../../shared/deals/partyLabels";
import type { ChecklistTemplateDTO, DealType, PartyDTO } from "../../../../../shared/services/deal.service";
import type { DocumentDTO } from "../../../../../shared/services/document.service";
import { formatISODateBR } from "../../../../../shared/utils/format";

export type DocStatusFilter = "all" | "pending" | "solicited" | "analysis" | "rejected" | "approved";
export type BatchRequestState = { partyId?: string; label: string; items: DocumentChecklistItem[] };

export type PendingReviewRisk = "divergence" | "low" | "review" | "failed" | "empty" | "form";
export type PendingReviewFilter = "all" | "divergence" | "low" | "failed" | "form";

export interface PendingReviewItem {
  key: string;
  kind: "ocr" | "form";
  partyId: string;
  partyName: string;
  partyRole?: string;
  party?: PartyDTO;
  title: string;
  risk: PendingReviewRisk;
  summary: string;
  technicalError?: string;
  age: string;
  document?: DocumentDTO;
  item?: DocumentChecklistItem;
}

export interface PendingReviewGroup {
  partyId: string;
  partyName: string;
  partyRole?: string;
  items: PendingReviewItem[];
}

export type ConfirmChecklistAction =
  | { kind: "replace"; partyId: string | null; templateId: ChecklistTemplateId }
  | { kind: "clear"; partyId: string | null }
  | { kind: "remove-item"; itemId: string; itemName: string };

export const PENDING_RISK_META: Record<
  PendingReviewRisk,
  { label: string; variant: "warning" | "critical" | "info" | "neutral" }
> = {
  divergence: { label: "Divergência", variant: "warning" },
  low: { label: "Baixa confiança", variant: "warning" },
  review: { label: "OCR", variant: "neutral" },
  failed: { label: "Falha de OCR", variant: "critical" },
  empty: { label: "Sem dados", variant: "warning" },
  form: { label: "Formulário", variant: "info" },
};

export const PENDING_RISK_ORDER: Record<PendingReviewRisk, number> = {
  divergence: 0,
  failed: 1,
  empty: 2,
  low: 3,
  form: 4,
  review: 5,
};

export const REJECTION_REASON_PRESETS: readonly string[] = [
  "Documento ilegível ou sem nitidez",
  "Foto cortada ou página incompleta",
  "Documento fora da validade",
  "Enviar frente e verso no mesmo arquivo",
  "Dados divergentes do cadastro da parte",
];

/** Ordena itens priorizando o que requer decisão imediata da equipe. */
export function checklistItemActionPriority(item: DocumentChecklistItem): number {
  if (item.status === "uploaded") return 0;
  if (item.status === "rejected") return 1;
  if (item.status === "pending" && !item.solicited) return 2;
  if (item.status === "pending") return 3;
  return 4;
}

export function sortChecklistItemsForReview(items: readonly DocumentChecklistItem[]): DocumentChecklistItem[] {
  return [...items].sort((a, b) => {
    const diff = checklistItemActionPriority(a) - checklistItemActionPriority(b);
    if (diff !== 0) return diff;
    if (a.required !== b.required) return a.required ? -1 : 1;
    return a.name.localeCompare(b.name, "pt-BR");
  });
}

export function formatReviewAge(value?: string): string {
  if (!value) return "";
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return `há ${days} d`;
}

export function checklistStatusDot(item: DocumentChecklistItem): string {
  if (item.status === "approved") return "bg-status-ok";
  if (item.status === "uploaded") return "bg-status-info";
  if (item.status === "rejected") return "bg-status-critical";
  return item.solicited ? "bg-status-pending" : "bg-status-warning";
}

export function checklistStatusLabel(item: DocumentChecklistItem): string {
  if (item.status === "approved") return "Aprovado";
  if (item.status === "uploaded") return "Em análise";
  if (item.status === "rejected") return "Rejeitado";
  return item.solicited ? "Solicitado" : "A solicitar";
}

export function canRequestChecklistItem(item: DocumentChecklistItem, hasParties = false): boolean {
  return (
    item.status === "pending" &&
    !item.solicited &&
    (item.requestMode !== "form" || !!item.partyId || hasParties)
  );
}

/** Indica se um pacote é recomendado para o tipo do negócio (`SALE` ou `RENT`). */
export function isTemplateRecommendedForDealType(templateId: string, dealType?: DealType): boolean {
  if (dealType === "SALE") return templateId.includes("compra");
  if (dealType === "RENT") return templateId.includes("locacao");
  return false;
}

export function sortTemplatesForDealType(
  templates: readonly ChecklistTemplateDTO[],
  dealType?: DealType,
): ChecklistTemplateDTO[] {
  return [...templates].sort((a, b) => {
    const aRec = isTemplateRecommendedForDealType(a.id, dealType) ? 0 : 1;
    const bRec = isTemplateRecommendedForDealType(b.id, dealType) ? 0 : 1;
    if (aRec !== bRec) return aRec - bRec;
    return 0;
  });
}

export function findLinkedDocumentIn(
  documents: readonly DocumentDTO[],
  item: DocumentChecklistItem,
): DocumentDTO | undefined {
  // O file_url do documento espelhado carrega o ID do item do checklist:
  // /api/v1/deals/:dealId/checklist/:itemId/download. É o vínculo mais estável
  // porque o nome do item ("Documento de Identidade") difere do arquivo ("RG.pdf").
  const byItemId = documents.find((doc) => doc.file_url?.includes(`/checklist/${item.id}/download`));
  if (byItemId) return byItemId;
  if (item.fileUrl) {
    const byUrl = documents.find((doc) => doc.file_url === item.fileUrl);
    if (byUrl) return byUrl;
  }
  if (item.fileName) {
    const byName = documents.find(
      (doc) => doc.name === item.fileName || doc.name.endsWith(item.fileName as string),
    );
    if (byName) return byName;
  }
  return documents.find((doc) => doc.name === item.name);
}

/** Constrói e agrupa a fila de revisões pendentes de OCR e formulários por parte. */
export function buildGroupedReviewQueue({
  allDocuments,
  checklist,
  parties,
}: {
  allDocuments: readonly DocumentDTO[];
  checklist: readonly DocumentChecklistItem[];
  parties: readonly PartyDTO[];
}): {
  items: PendingReviewItem[];
  groups: PendingReviewGroup[];
  counts: { all: number; divergence: number; low: number; failed: number; form: number };
} {
  const findLinked = (item: DocumentChecklistItem) => findLinkedDocumentIn(allDocuments, item);
  const resolveParty = (doc: DocumentDTO): PartyDTO | undefined =>
    parties.find((p) => p.id === doc.extraction?.applied_party_id) ??
    (parties.length === 1 ? parties[0] : undefined);

  const partyNameById = parties.reduce<Record<string, string>>((acc, p) => {
    acc[p.id] = p.name || p.email || p.lead_id || p.id;
    return acc;
  }, {});

  const approvedDocIds = new Set(
    checklist
      .filter((item) => item.status === "approved")
      .map((item) => findLinked(item)?.id)
      .filter((id): id is string => Boolean(id)),
  );
  const rejectedDocIds = new Set(
    checklist
      .filter((item) => item.status === "rejected")
      .map((item) => findLinked(item)?.id)
      .filter((id): id is string => Boolean(id)),
  );

  const reviewableDocs = allDocuments.filter(
    (doc) =>
      !approvedDocIds.has(doc.id) &&
      !rejectedDocIds.has(doc.id) &&
      !doc.extraction?.applied_party_id &&
      (doc.extraction_status === "completed" ||
        doc.extraction_status === "failed" ||
        doc.extraction_status === "empty"),
  );

  const formReviewItems = checklist.filter(
    (item) => item.requestMode === "form" && item.status === "uploaded" && !!item.partyId,
  );

  const items: PendingReviewItem[] = [
    ...reviewableDocs
      .map((doc) => ({
        doc,
        linkedItem: checklist.find((entry) => findLinked(entry)?.id === doc.id),
      }))
      .filter(
        (entry): entry is { doc: DocumentDTO; linkedItem: DocumentChecklistItem } => !!entry.linkedItem,
      )
      .map(({ doc, linkedItem }) => {
        const target =
          resolveParty(doc) ??
          (linkedItem.partyId ? parties.find((party) => party.id === linkedItem.partyId) : undefined);
        const summary = summarizeExtraction(doc.extraction, target ?? null);
        const confidence = Math.round((doc.extraction?.overall_confidence ?? 0) * 100);
        const errorInfo = describeExtractionError(doc.extraction_error ?? doc.extraction?.error);
        const risk: PendingReviewRisk =
          doc.extraction_status === "failed"
            ? "failed"
            : doc.extraction_status === "empty" || (doc.extraction?.fields?.length ?? 0) === 0
              ? "empty"
              : summary.divergences > 0
                ? "divergence"
                : summary.low > 0
                  ? "low"
                  : "review";
        const summaryText =
          risk === "failed"
            ? errorInfo.message
            : risk === "empty"
              ? "Sem valores identificados — revise ou preencha manualmente"
              : `OCR · ${summary.total} campos · ${summary.divergences} divergências · ${summary.low} baixa · ${confidence}%`;
        return {
          key: `ocr:${doc.id}`,
          kind: "ocr" as const,
          partyId: target?.id ?? "",
          partyName: target ? partyNameById[target.id] ?? target.name : "Parte não identificada",
          partyRole: target?.role,
          party: target,
          title: doc.name,
          risk,
          summary: summaryText,
          technicalError: risk === "failed" ? errorInfo.detail : undefined,
          age: formatReviewAge(doc.extraction?.extracted_at ?? doc.updated_at),
          document: doc,
          item: linkedItem,
        };
      }),
    ...formReviewItems.map((item) => {
      const target = parties.find((p) => p.id === item.partyId);
      const submittedAt = item.formSubmission?.submittedAt;
      const fieldCount =
        item.formSubmission?.requestedFields?.length ?? item.requestedFields?.length ?? 0;
      return {
        key: `form:${item.id}`,
        kind: "form" as const,
        partyId: item.partyId ?? "",
        partyName: target ? partyNameById[target.id] ?? target.name : "Parte não identificada",
        partyRole: target?.role,
        party: target,
        title: item.name,
        risk: "form" as const,
        summary: `Formulário · ${fieldCount} campos${
          submittedAt ? ` · enviado em ${formatISODateBR(submittedAt)}` : " · sem snapshot"
        }`,
        age: formatReviewAge(submittedAt),
        item,
      };
    }),
  ];

  const groups = Array.from(
    items
      .reduce((map, item) => {
        const key = item.partyId || "__unassigned__";
        const existing = map.get(key);
        if (existing) existing.items.push(item);
        else {
          map.set(key, {
            partyId: item.partyId,
            partyName: item.partyName,
            partyRole: item.partyRole,
            items: [item],
          });
        }
        return map;
      }, new Map<string, PendingReviewGroup>())
      .values(),
  )
    .map((group) => ({
      ...group,
      items: [...group.items].sort((a, b) => PENDING_RISK_ORDER[a.risk] - PENDING_RISK_ORDER[b.risk]),
    }))
    .sort(
      (a, b) => (a.partyId ? 0 : 1) - (b.partyId ? 0 : 1) || a.partyName.localeCompare(b.partyName),
    );

  const counts = {
    all: items.length,
    divergence: items.filter((item) => item.risk === "divergence").length,
    low: items.filter((item) => item.risk === "low").length,
    failed: items.filter((item) => item.risk === "failed" || item.risk === "empty").length,
    form: items.filter((item) => item.risk === "form").length,
  };

  return { items, groups, counts };
}

export function formatPartyDisplayLabel(party: PartyDTO, fallback = "Parte"): string {
  const roleLabel = PARTY_ROLE_LABELS[party.role] ?? party.role;
  const name = party.name || party.email || party.lead_id || fallback;
  return `${roleLabel} — ${name}`;
}
