/**
 * PT-BR dictionary. Seeded with the document subsystem (Phase 4/C7
 * minimal scope) — adding new pages should add their keys here. Group
 * by feature with a dotted-key convention (`<feature>.<group>.<thing>`)
 * so future migration to react-intl / i18next maps cleanly onto the
 * folder-per-feature pattern those libraries default to.
 *
 * Keep values in sync with backend-emitted labels where the FE only
 * mirrors them — e.g. `documents.status.*` mirrors the wire enum from
 * toca-deal/internal/domain/document/document.go. When a backend value
 * lands without a corresponding key here, `t()` falls back to the key
 * itself; the missing-key warning surfaces in dev consoles.
 */
const ptBR: Record<string, string> = {
  // ── Documents: categories ──
  "documents.category.contrato": "Contrato",
  "documents.category.aditivo": "Aditivo",
  "documents.category.laudo": "Laudo",
  "documents.category.vistoria": "Vistoria",
  "documents.category.procuracao": "Procuração",
  "documents.category.recibo": "Recibo",
  "documents.category.notificacao": "Notificação",
  "documents.category.financeiro": "Financeiro",
  "documents.category.juridico": "Jurídico",
  "documents.category.fiscal": "Fiscal",
  "documents.category.identidade": "Identidade",
  "documents.category.comprovante": "Comprovante",
  "documents.category.foto": "Foto",
  "documents.category.outros": "Outros",

  // ── Documents: statuses ──
  "documents.status.rascunho": "Rascunho",
  "documents.status.pendente": "Pendente",
  "documents.status.pendente_assinatura": "Aguardando Assinatura",
  "documents.status.parcialmente_assinado": "Parcialmente Assinado",
  "documents.status.assinado": "Assinado",
  "documents.status.expirado": "Expirado",
  "documents.status.cancelado": "Cancelado",

  // ── Documents: persistence (Phase 3/S1) ──
  "documents.persistence.pending": "Aguardando arquivo",
  "documents.persistence.failed": "Falha no download",
  "documents.persistence.stored": "Disponível",
};

export default ptBR;
