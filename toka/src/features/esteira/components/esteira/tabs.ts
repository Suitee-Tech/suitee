export type EsteiraTabId =
  | "proposta"
  | "partes"
  | "documentacao"
  | "analise"
  | "condicoes"
  | "contrato"
  | "financeiro";

export type CondicoesStepId = "garantia" | "comissao" | "financeiro";

export type NavigateEsteiraTab = (tab: EsteiraTabId, condicoesStep?: CondicoesStepId) => void;
