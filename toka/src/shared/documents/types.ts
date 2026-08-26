export type DocumentCategory =
  | "contrato"
  | "aditivo"
  | "laudo"
  | "vistoria"
  | "procuracao"
  | "recibo"
  | "notificacao"
  | "financeiro"
  | "juridico"
  | "fiscal"
  | "identidade"
  | "comprovante"
  | "foto"
  | "outros";

export type DocumentStatus =
  | "rascunho"
  | "pendente"
  | "pendente_assinatura"
  | "parcialmente_assinado"
  | "assinado"
  | "expirado"
  | "cancelado";

export type SignerStatus = "pendente" | "assinado" | "recusado";

export type EntityType =
  | "contract"
  | "deal"
  | "property"
  | "lead"
  | "inspection"
  | "fiscal"
  | "checklist"
  | "analysis"
  | "general";

export type DocumentSource =
  | "toca-deal"
  | "toca-core"
  | "toca-financial"
  | "toca-ops"
  | "toca-comm"
  | "portal"
  | "manual";

export type DocumentPersistenceStatus = "pending" | "stored" | "failed";

export const DOCUMENT_CATEGORIES: readonly DocumentCategory[] = [
  "contrato",
  "aditivo",
  "laudo",
  "vistoria",
  "procuracao",
  "recibo",
  "notificacao",
  "financeiro",
  "juridico",
  "fiscal",
  "identidade",
  "comprovante",
  "foto",
  "outros",
] as const;

export const DOCUMENT_STATUSES: readonly DocumentStatus[] = [
  "rascunho",
  "pendente",
  "pendente_assinatura",
  "parcialmente_assinado",
  "assinado",
  "expirado",
  "cancelado",
] as const;
