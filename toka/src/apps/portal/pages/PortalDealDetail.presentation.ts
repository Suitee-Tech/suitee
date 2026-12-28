import { format as formatDateFns } from "date-fns";
import type { ChecklistItemDTO, DealDTO, DealStatus, DealType, DealHistory, PartyDTO, Proposal } from "../../../shared/services/deal.service";
import type { PortalVisitCopy } from "../lib/portalPersona";
import { getProposalAcceptanceSummary } from "../lib/proposalAcceptance";
import type { PortalAppointment, PortalSignatureView } from "../services/portal.service";

export const PORTAL_DEAL_STAGES: ReadonlyArray<{ key: DealStatus; label: string }> = [
  { key: "NEGOTIATION", label: "Negociação" },
  { key: "PROPOSAL", label: "Proposta" },
  { key: "ANALYSIS", label: "Análise" },
  { key: "CONTRACT", label: "Contrato" },
  { key: "CONVERTED", label: "Concluído" },
];

export type PortalDealTone = "neutral" | "info" | "warning" | "success" | "critical";

export interface PortalDealNextAction {
  title: string;
  description: string;
  label?: string;
  stage?: DealStatus;
  action?: "stage" | "schedule";
  tone: PortalDealTone;
}

const APPOINTMENT_STATUS: Record<string, { label: string; tone: PortalDealTone }> = {
  AGENDADO: { label: "Agendada", tone: "neutral" },
  AGENDADA: { label: "Agendada", tone: "neutral" },
  CONFIRMADO: { label: "Confirmada", tone: "success" },
  CONFIRMADA: { label: "Confirmada", tone: "success" },
  CONCLUIDO: { label: "Concluída", tone: "info" },
  CONCLUIDA: { label: "Concluída", tone: "info" },
  CANCELADO: { label: "Cancelada", tone: "critical" },
  CANCELADA: { label: "Cancelada", tone: "critical" },
  REAGENDADO: { label: "Reagendada", tone: "warning" },
  REAGENDADA: { label: "Reagendada", tone: "warning" },
  PENDENTE: { label: "Aguardando confirmação", tone: "warning" },
};

function normalizeStatus(value?: string): string {
  return (value ?? "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
}

export function formatPortalDateTime(value?: string): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(parsed)
    .replace(",", " às");
}

export function formatAppointmentDate(date?: string, time?: string, endTime?: string): string {
  if (!date) return "Data a confirmar";
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return [date, time].filter(Boolean).join(" · ");
  const dateLabel = new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  })
    .format(new Date(year, month - 1, day, 12))
    .replace(/\./g, "");
  const start = time?.slice(0, 5);
  const end = endTime?.slice(0, 5);
  if (!start) return dateLabel;
  return `${dateLabel}, ${start}${end ? `–${end}` : ""}`;
}

export function stageTimestamp(
  stage: DealStatus,
  history: DealHistory[] | undefined,
  createdAt: string,
): string | null {
  if (history && history.length > 0) {
    const entry = [...history].reverse().find((h) => h.status === stage);
    if (entry) return formatPortalDateTime(entry.timestamp);
  }
  if (stage === "NEGOTIATION") return formatPortalDateTime(createdAt);
  return null;
}

export function formatDate(date: string | Date | undefined): string {
  if (!date) return "";
  try {
    return formatDateFns(new Date(date), "dd/MM/yyyy");
  } catch {
    return String(date);
  }
}

export function getAppointmentStatusMeta(status?: string) {
  const normalized = normalizeStatus(status);
  return APPOINTMENT_STATUS[normalized] ?? {
    label: status?.trim() || "Status não informado",
    tone: "neutral" as const,
  };
}

export function sortAppointments(appointments: PortalAppointment[]): PortalAppointment[] {
  return appointments.slice().sort((a, b) => {
    const aDate = `${a.date || "9999-12-31"}T${a.time || "23:59"}`;
    const bDate = `${b.date || "9999-12-31"}T${b.time || "23:59"}`;
    return aDate.localeCompare(bDate);
  });
}

export function sortProposalsNewestFirst(proposals: Proposal[]): Proposal[] {
  return proposals.slice().sort((a, b) => {
    const aTime = new Date(a.created_at).getTime();
    const bTime = new Date(b.created_at).getTime();
    if (Number.isNaN(aTime) && Number.isNaN(bTime)) return 0;
    if (Number.isNaN(aTime)) return 1;
    if (Number.isNaN(bTime)) return -1;
    return bTime - aTime;
  });
}

export type PortalAnalysisTrackingPhase =
  | "correction_needed"
  | "awaiting_client"
  | "under_review"
  | "completed";

export interface PortalAnalysisTrackingSummary {
  total: number;
  required: number;
  approved: number;
  uploaded: number;
  rejected: number;
  pending: number;
  percent: number;
  dueDiligenceStatus: string;
  phase: PortalAnalysisTrackingPhase;
}

/** Retorna os IDs de parte cujo checklist o chamador pode ver/enviar (própria + representadas). */
export function getAccessibleChecklistPartyIds(
  deal: Pick<DealDTO, "my_party_id" | "parties">,
): Set<string> {
  const allowed = new Set<string>();
  const myPartyId = deal.my_party_id;
  if (!myPartyId) return allowed;
  allowed.add(myPartyId);
  for (const party of deal.parties ?? []) {
    if (party.representation?.representative_party_id === myPartyId && party.id) {
      allowed.add(party.id);
    }
  }
  return allowed;
}

/** Resume o andamento da etapa de documentação e análise no Portal do Cliente sem expor notas internas. */
export function getPortalAnalysisTrackingSummary(
  deal: Pick<DealDTO, "status" | "my_party_id" | "due_diligence" | "parties">,
  checklist: readonly ChecklistItemDTO[],
): PortalAnalysisTrackingSummary {
  const myPartyId = deal.my_party_id;
  const accessiblePartyIds = getAccessibleChecklistPartyIds(deal);
  const mine = checklist.filter((c) => !c.party_id || !myPartyId || accessiblePartyIds.has(c.party_id));
  const total = mine.length;
  const required = mine.filter((c) => c.required).length;
  const approved = mine.filter((c) => c.status === "APPROVED").length;
  const uploaded = mine.filter((c) => c.status === "UPLOADED").length;
  const rejected = mine.filter((c) => c.status === "REJECTED").length;
  const pending = mine.filter((c) => c.status === "PENDING").length;
  const dueDiligenceStatus = (deal.due_diligence?.status ?? "PENDING").toUpperCase();
  const doneOrInReview = approved + uploaded;
  const percent = total === 0 ? 0 : Math.round((doneOrInReview / total) * 100);

  let phase: PortalAnalysisTrackingPhase;
  if (rejected > 0) {
    phase = "correction_needed";
  } else if (pending > 0) {
    phase = "awaiting_client";
  } else if (
    dueDiligenceStatus === "APPROVED" ||
    deal.status === "CONTRACT" ||
    deal.status === "CONVERTED"
  ) {
    phase = "completed";
  } else {
    phase = "under_review";
  }

  return {
    total,
    required,
    approved,
    uploaded,
    rejected,
    pending,
    percent,
    dueDiligenceStatus,
    phase,
  };
}

export function getChecklistProgress(
  items: ChecklistItemDTO[],
  deal?: Pick<DealDTO, "my_party_id" | "parties">,
) {
  const myPartyId = deal?.my_party_id;
  const accessiblePartyIds = deal ? getAccessibleChecklistPartyIds(deal) : null;
  const scoped = accessiblePartyIds && myPartyId
    ? items.filter((item) => !item.party_id || accessiblePartyIds.has(item.party_id))
    : items;
  const requiredItems = scoped.filter((item) => item.required);
  const basis = requiredItems.length > 0 ? requiredItems : scoped;
  const approved = basis.filter((item) => item.status === "APPROVED").length;
  const awaitingReview = basis.filter((item) => item.status === "UPLOADED").length;
  const needsAction = basis.filter((item) => item.status === "PENDING" || item.status === "REJECTED").length;
  return {
    total: basis.length,
    approved,
    awaitingReview,
    needsAction,
    percent: basis.length === 0 ? 0 : Math.round(((approved + awaitingReview) / basis.length) * 100),
  };
}

export function getPortalDealStatus(status: DealStatus): { label: string; tone: PortalDealTone } {
  if (status === "CONVERTED") return { label: "Concluído", tone: "success" };
  if (status === "CANCELLED") return { label: "Encerrado", tone: "critical" };
  return { label: "Em andamento", tone: "success" };
}

export function getPortalDealNextAction({
  status,
  checklist = [],
  proposals = [],
  appointments = [],
  signature,
  visits,
  parties = [],
  myPartyId,
  dealType = "SALE",
}: {
  status: DealStatus;
  checklist?: ChecklistItemDTO[];
  proposals?: Proposal[];
  appointments?: PortalAppointment[];
  signature?: PortalSignatureView | null;
  /** Vocabulário de visitas da persona; ausente ⇒ texto padrão de quem visita. */
  visits?: PortalVisitCopy;
  parties?: PartyDTO[];
  myPartyId?: string;
  dealType?: DealType;
}): PortalDealNextAction {
  if (status === "CANCELLED") {
    return {
      title: "Negociação encerrada",
      description: "Este processo foi encerrado. Se precisar de esclarecimentos, fale com a imobiliária.",
      tone: "critical",
    };
  }

  if (status === "CONVERTED") {
    return {
      title: "Jornada concluída",
      description: "O negócio foi concluído. Seus documentos e informações continuam disponíveis nesta página.",
      tone: "success",
    };
  }

  if (status === "CONTRACT") {
    const isAmendment = Boolean(signature?.is_amendment);
    const myStatus = normalizeStatus(signature?.my_signer?.status);
    const pendingOthers = (signature?.other_signers ?? []).filter((signer) => normalizeStatus(signer.status) !== "SIGNED");
    if (myStatus === "SIGNED") {
      return {
        title: pendingOthers.length > 0 ? "Aguardando as outras assinaturas" : isAmendment ? "Aditivo assinado" : "Contrato assinado",
        description:
          pendingOthers.length > 0
            ? `Sua parte está concluída. Ainda ${pendingOthers.length === 1 ? "falta 1 assinatura" : `faltam ${pendingOthers.length} assinaturas`}.`
            : "Todas as assinaturas foram concluídas.",
        stage: "CONTRACT",
        label: "Ver assinaturas",
        action: "stage",
        tone: "success",
      };
    }
    return {
      title: signature?.has_envelope
        ? isAmendment ? "Seu aditivo está pronto" : "Seu contrato está pronto"
        : isAmendment ? "Aditivo em preparação" : "Contrato em preparação",
      description: signature?.has_envelope
        ? "Revise e assine digitalmente para concluir sua participação."
        : isAmendment
          ? "A imobiliária está preparando o aditivo contratual. Você será avisado quando puder assinar."
          : "A imobiliária está preparando o contrato. Você será avisado quando puder assinar.",
      stage: "CONTRACT",
      label: signature?.has_envelope
        ? isAmendment ? "Assinar aditivo" : "Assinar contrato"
        : isAmendment ? "Acompanhar aditivo" : "Acompanhar contrato",
      action: "stage",
      tone: signature?.has_envelope ? "warning" : "info",
    };
  }

  if (status === "ANALYSIS") {
    const progress = getChecklistProgress(checklist);
    if (progress.needsAction > 0) {
      return {
        title: "Documentos aguardando você",
        description: `${progress.needsAction} ${progress.needsAction === 1 ? "item precisa" : "itens precisam"} ser enviado ou corrigido para a análise continuar.`,
        stage: "ANALYSIS",
        label: progress.needsAction === 1 ? "Resolver pendência" : "Resolver pendências",
        action: "stage",
        tone: "warning",
      };
    }
    return {
      title: progress.awaitingReview > 0 ? "Documentos em análise" : "Análise em andamento",
      description:
        progress.awaitingReview > 0
          ? "A imobiliária recebeu seus documentos e fará a conferência."
          : "Nenhuma ação é necessária agora. Acompanhe a atualização desta etapa.",
      stage: "ANALYSIS",
      label: "Acompanhar análise",
      action: "stage",
      tone: "info",
    };
  }

  if (status === "PROPOSAL") {
    const latest = sortProposalsNewestFirst(proposals)[0];
    const acceptance = getProposalAcceptanceSummary(latest, {
      type: dealType,
      parties,
      my_party_id: myPartyId,
    });
    if (latest && (acceptance.allAccepted || latest.status === "ACCEPTED")) {
      return {
        title: "Proposta aceita por todas as partes",
        description:
          "Valores e condições foram aprovados. Em seguida, a equipe libera a etapa de documentos.",
        stage: "PROPOSAL",
        label: "Ver proposta aceita",
        action: "stage",
        tone: "success",
      };
    }
    if (
      latest &&
      acceptance.myAccepted &&
      (latest.status === "SENT" || latest.status === "COUNTER_OFFER")
    ) {
      return {
        title: "Seu aceite foi registrado",
        description:
          acceptance.pendingNames.length > 0
            ? `Aguardando a confirmação de ${acceptance.pendingNames.join(", ")} para concluir a proposta.`
            : "Você já aprovou esta proposta. Aguardando a resposta das demais partes.",
        stage: "PROPOSAL",
        label: "Acompanhar aceites",
        action: "stage",
        tone: "success",
      };
    }
    const needsResponse = latest?.status === "SENT" || latest?.status === "COUNTER_OFFER";
    return {
      title: needsResponse ? "Proposta aguardando sua resposta" : "Proposta em andamento",
      description: needsResponse
        ? "Confira valores e condições antes de aceitar ou enviar uma contraproposta."
        : latest
          ? "Acompanhe o histórico e o retorno da imobiliária."
          : "A imobiliária ainda não enviou uma proposta para sua avaliação.",
      stage: "PROPOSAL",
      label: needsResponse ? "Analisar proposta" : "Acompanhar proposta",
      action: "stage",
      tone: needsResponse ? "warning" : "info",
    };
  }

  const activeAppointments = appointments.filter((appointment) => {
    const statusValue = normalizeStatus(appointment.status);
    return statusValue !== "CANCELADO" && statusValue !== "CANCELADA" && statusValue !== "CONCLUIDO" && statusValue !== "CONCLUIDA";
  });
  if (activeAppointments.length > 0) {
    const scheduled = visits?.scheduled;
    return {
      title: scheduled?.title ?? "Acompanhe sua visita",
      description: scheduled?.description ?? "Confira o horário e a confirmação da imobiliária. Você também pode solicitar outro horário.",
      stage: "NEGOTIATION",
      label: scheduled?.label ?? "Ver agendamento",
      action: "stage",
      tone: "info",
    };
  }
  // Quem anuncia não agenda visita ao próprio imóvel: o card aponta para o
  // acompanhamento, nunca para "Agendar visita".
  if (visits && !visits.canSchedule) {
    return {
      title: visits.notScheduled.title,
      description: visits.notScheduled.description,
      stage: "NEGOTIATION",
      label: visits.notScheduled.label,
      action: "stage",
      tone: "info",
    };
  }
  const notScheduled = visits?.notScheduled;
  return {
    title: notScheduled?.title ?? "Conheça o imóvel de perto",
    description: notScheduled?.description ?? "Solicite uma data e um horário. A imobiliária confirmará a disponibilidade.",
    stage: "NEGOTIATION",
    label: notScheduled?.label ?? "Agendar visita",
    action: "schedule",
    tone: "neutral",
  };
}
