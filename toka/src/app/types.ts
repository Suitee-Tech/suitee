export * from "../shared/contracts/types";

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
