export interface Transaction {
  id: string;
  contractId: string;
  type: "receita" | "despesa" | "repasse" | "comissao";
  description: string;
  value: number;
  date: string;
  status: "Pendente" | "Pago" | "Em Atraso";
  dueDate?: string;
  paymentDate?: string | null;
  paymentMethod?: string | null;
  category?: string;
  month?: string;
  grossValue?: number;
  adminFee?: number;
  maintenanceDeductions?: number;
  utilityDeductions?: number;
  /** ID único para rastreabilidade e idempotência.
   *  Prefixo "contract.signed:" = gerado pelo pipeline de eventos
   *  UUID aleatório = gerado manualmente via Finance.tsx */
  sourceEventID?: string;
}

