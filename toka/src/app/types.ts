// Contract Types
export enum ContractStatus {
 DRAFT = "DRAFT",
 PENDING_SIGNATURE = "PENDING_SIGNATURE",
 SIGNED = "SIGNED",
 ACTIVE = "ACTIVE",
 EXPIRED = "EXPIRED",
 TERMINATED = "TERMINATED"
}

export interface Signatory {
 id: string;
 name: string;
 email: string;
 role: string;
 signed_at?: string;
 signature?: string;
}

export interface Contract {
 id: string;
 display_id?: string;
 deal_id?: string;
 status: ContractStatus;
 content: string;
 signatories: Signatory[];
 start_date: string;
 end_date?: string;
 type?: string;
 property_id?: string;
 property_title?: string;
 client?: string;
 value?: number;
 commission_pct?: number;
 customer_id?: string;
 index?: string;
 autoIndex?: boolean;
 nextAdjustment?: string;
 created_at: string;
 updated_at: string;
 tenant_id: string;
}

export interface CreateContractRequest {
 deal_id: string;
 content: string;
 signatories: Signatory[];
 start_date: string;
 end_date?: string;
 type?: string;
 property_id?: string;
 property_title?: string;
 client?: string;
 value?: number;
 commission_pct?: number;
}

export interface SignContractRequest {
 signatory_id: string;
 signature: string;
}

// Invoice Types
export enum InvoiceStatus {
 DRAFT = "DRAFT",
 ISSUED = "ISSUED",
 PAID = "PAID",
 OVERDUE = "OVERDUE",
 CANCELLED = "CANCELLED"
}

export enum InvoiceType {
 RENT = "RENT",
 SALE = "SALE",
 FEE = "FEE",
 OTHER = "OTHER"
}

export interface Invoice {
 id: string;
 reference_id: string;
 payer_id: string;
 amount: number;
 currency: string;
 due_date: string;
 status: InvoiceStatus;
 type: InvoiceType;
 created_at: string;
 updated_at: string;
 paid_at?: string;
 tenant_id: string;
}

export type FirstChargeType = "same_month_pro_rata" | "next_month_accumulated";

export interface RentalChargeConfig {
  id: string;
  contract_id: string;
  tenant_id: string;
  property_id: string;
  tenant_party_id: string;
  owner_id: string;
  start_date: string;
  end_date: string;
  first_charge_date: string;
  first_charge_type: FirstChargeType;
  default_due_day: number;
  monthly_amount: number;
  first_charge_paid: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateRentalChargeConfigDTO {
  contract_id: string;
  tenant_party_id: string;
  owner_id: string;
  property_id: string;
  start_date: string;
  end_date: string;
  first_charge_date: string;
  first_charge_type: FirstChargeType;
  default_due_day: number;
  monthly_amount: number;
}

export interface UpdateRentalChargeConfigDTO {
  first_charge_date: string;
  default_due_day: number;
}
