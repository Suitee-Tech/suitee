// inspectionTemplates.ts — Configuração default do checklist de
// vistoria. Issue #432 — versão 1 carrega um template fixo (5 cômodos
// padrão com 3-5 itens cada); evolução natural é deixar configurável
// por tenant (settings) ou por tipo de imóvel (apt vs casa vs comercial).
//
// Cada item entra como `Finding` na inspection. O backend trata Findings
// como linhas livres (sem schema rígido); o template aqui só facilita a
// vida do inspetor que entra com a estrutura pronta.

export interface ChecklistItemTemplate {
  /** Nome do item visível pro inspetor — vira `Finding.description`. */
  description: string;
}

export interface RoomTemplate {
  /** Rótulo do cômodo — vira `Finding.room` em cada item. */
  name: string;
  items: ChecklistItemTemplate[];
}

// Estados aceitos pelo backend (toca-ops domain inspection.ConditionXxx).
// Esses três + dois extras pra cobrir os casos do issue ("Ótimo" e
// "Danificado"). O backend hoje só valida pelo nome no campo string, sem
// enum estrito — adicionamos os 5 valores na UI e o servidor aceita.
export const CONDITION_VALUES = ["Ótimo", "Bom", "Regular", "Ruim", "Danificado"] as const;
export type ConditionValue = (typeof CONDITION_VALUES)[number];

// Default template para imóveis residenciais. Inspetor pode adicionar
// cômodos e itens livremente; este é só o ponto de partida pra evitar
// a tela em branco.
export const DEFAULT_RESIDENTIAL_TEMPLATE: RoomTemplate[] = [
  {
    name: "Sala",
    items: [
      { description: "Piso" },
      { description: "Paredes / Pintura" },
      { description: "Teto" },
      { description: "Janelas e esquadrias" },
      { description: "Tomadas e interruptores" },
    ],
  },
  {
    name: "Cozinha",
    items: [
      { description: "Pia e bancada" },
      { description: "Armários" },
      { description: "Azulejos" },
      { description: "Ralo e encanamento" },
      { description: "Exaustor / coifa" },
    ],
  },
  {
    name: "Quarto",
    items: [
      { description: "Piso" },
      { description: "Paredes / Pintura" },
      { description: "Janelas e esquadrias" },
      { description: "Closet / armários embutidos" },
    ],
  },
  {
    name: "Banheiro",
    items: [
      { description: "Pia e box" },
      { description: "Vaso sanitário" },
      { description: "Azulejos" },
      { description: "Chuveiro e torneiras" },
      { description: "Ralos e encanamento" },
    ],
  },
  {
    name: "Área Externa",
    items: [
      { description: "Varanda / sacada" },
      { description: "Piso externo" },
      { description: "Iluminação externa" },
    ],
  },
];

// Helpers ----------------------------------------------------------------

/** Cria uma lista plana de Findings vazias a partir do template. */
export function buildFindingsFromTemplate(template: RoomTemplate[]): Array<{
  id: string;
  room: string;
  description: string;
  condition: string;
  notes: string;
  photos: string[];
}> {
  const out: Array<{ id: string; room: string; description: string; condition: string; notes: string; photos: string[] }> = [];
  for (const room of template) {
    for (const item of room.items) {
      out.push({
        id: makeFindingId(),
        room: room.name,
        description: item.description,
        condition: "",
        notes: "",
        photos: [],
      });
    }
  }
  return out;
}

/**
 * Gera UUID para Finding.id. Usa `crypto.randomUUID()` quando
 * disponível (browsers modernos + HTTPS); fallback pra timestamp+rand
 * em contextos onde `crypto` não está presente (cenário improvável
 * fora de tests).
 */
export function makeFindingId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `f-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
