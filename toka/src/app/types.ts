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
 // Optional contact + identification used by the signature provider.
 phone_number?: string;
 documentation?: string; // CPF/CNPJ
 birthday?: string; // YYYY-MM-DD
 // External signature integration (Clicksign).
 clicksign_signer_key?: string;
 auth_methods?: SignerAuthMethod[];
 evidence_url?: string;
 // Clicksign signing-order group. 1-based; signers in the same group
 // sign in parallel, higher groups wait for lower ones to finish.
 // 0/undefined means "no ordering" (legacy parallel behavior).
 group?: number;
}

export interface ContractAdjustmentEntry {
 applied_at: string;
 previous_value: number;
 new_value: number;
 index_name?: string;
 index_value?: number;
 effective_from: string;
 triggered_by?: string;
 mode?: 'manual' | 'auto';
 note?: string;
}

export interface ContractTermination {
 terminated_at: string;
 reason?: string;
 early_termination_fee?: number;
 security_deposit_return?: number;
 security_deposit_deductions?: number;
 exit_inspection_id?: string;
 triggered_by?: string;
}

export interface ContractAmendmentEntry {
 new_contract_id: string;
 created_at: string;
 reason?: string;
 triggered_by?: string;
 superseded_at?: string;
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
 // Backend-side snake_case aliases. The Go domain exposes these names
 // directly (adjust_index, next_adjustment, auto_adjust), so callers
 // reading raw API payloads should prefer them.
 adjust_index?: string;
 auto_adjust?: boolean;
 next_adjustment?: string;
 // Per-contract financial rules. When unset, the global delinquency engine
 // defaults apply (typically 2% multa / 1% juros mês). commission_pct
 // (already declared above) represents the admin/management fee.
 late_fee_pct?: number;
 monthly_interest_pct?: number;
 // Rental lifecycle (Phase 1).
 security_deposit?: number;
 adjustments?: ContractAdjustmentEntry[];
 amendments?: ContractAmendmentEntry[];
 amends_contract_id?: string;
 termination?: ContractTermination;
 // EntryInspectionID is set when the ENTRY vistoria for this contract is
 // concluded with a laudo. Mirrors termination.exit_inspection_id — both
 // bracket the rental's operational window. Populated by the
 // inspection.completed subscriber in toca-deal (FASE 2).
 entry_inspection_id?: string;
 created_at: string;
 updated_at: string;
 tenant_id: string;
 // External signature integration.
 external_envelope_id?: string;
 signature_provider?: string;
 sent_for_signature_at?: string;
 signature_locked_at?: string;
 signed_document_url?: string;
}

// Signature envelope (Clicksign integration via toca-signature service).

export type SignerAuthMethod =
 | 'email'
 | 'whatsapp'
 | 'sms'
 | 'selfie'
 | 'icp_brasil'
 | 'selfie+document';

export type SignatureEnvelopeStatus =
 | 'PENDING'
 | 'DRAFT'
 | 'RUNNING'
 | 'PARTIALLY_SIGNED'
 | 'FINISHED'
 | 'REFUSED'
 | 'CANCELED'
 | 'EXPIRED'
 | 'ERROR';

export type SignatureSignerStatus = 'PENDING' | 'VIEWED' | 'SIGNED' | 'REFUSED';

export interface SignatureEnvelopeSigner {
 signer_id: string;
 clicksign_signer_key?: string;
 name: string;
 email: string;
 phone_number?: string;
 documentation?: string;
 birthday?: string;
 role: 'sign' | 'witness';
 auth: SignerAuthMethod[];
 status: SignatureSignerStatus;
 signed_at?: string;
 request_signature_key?: string;
 group?: number;
}

export interface SignatureEnvelopeDocument {
 clicksign_document_key?: string;
 sha256?: string;
 size_bytes?: number;
 filename?: string;
}

export interface SignatureEnvelope {
 id: string;
 tenant_id: string;
 contract_id: string;
 deal_id?: string;
 external_envelope_id?: string;
 environment: 'sandbox' | 'production';
 status: SignatureEnvelopeStatus;
 signers: SignatureEnvelopeSigner[];
 // Multi-doc envelopes: primary contract PDF lives at index 0;
 // subsequent entries are operator-attached anexos (procuracoes, RGs).
 documents?: SignatureEnvelopeDocument[];
 // Legacy singular field — backend now writes `documents` but old
 // envelopes still serialize this on read.
 document?: SignatureEnvelopeDocument;
 // URL of the fully-signed PDF returned by Clicksign after the last
 // signer signs. Populated only when status === 'finished'.
 signed_document_url?: string;
 last_error?: string;
 created_at: string;
 updated_at: string;
 finished_at?: string;
}

export interface SignatureInlineAttachment {
 filename: string;
 content_base64: string;
}

export interface SendForSignatureRequest {
 signer_auth: Record<string, SignerAuthMethod[]>;
 // Per-signer Clicksign group (1-based). Missing entries default to 0
 // (no ordering — all signers notified at activation).
 signer_groups?: Record<string, number>;
 // IDs of toca-deal Documents to attach to the envelope.
 attachment_document_ids?: string[];
 // Operator-uploaded PDFs (base64-encoded, no data: prefix required).
 inline_attachments?: SignatureInlineAttachment[];
 locale?: string;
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
