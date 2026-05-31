export type DealStage =
  | "Em Negociação"
  | "Proposta"
  | "Análise"
  | "Contrato"
  | "Concluído"
  | "Perdido";

export interface EsteiraDeal {
  id: string;
  displayId?: string;
  client: string;
  client_email?: string;
  client_phone?: string;
  client_doc?: string;
  clientId?: string;
  ownerId?: string;
  property: string;
  propertyId?: string;
  type: "Venda" | "Locação";
  value: number;
  stage: DealStage;
  date: string;
  created_at?: string;
  alerts?: string[];
  avatarUrl: string;
  brokerId?: string;
  hasCounterOffer?: boolean;
  latestCounterValue?: number;
  latestCounterProposalId?: string;
}

