import type { Contract } from "../contracts/types";
import type { FirstChargeType } from "../rentals/types";
import type { ApiLead } from "../services/lead.service";
import type { BrokerDTO } from "../services/broker.service";
import type { DealDTO, Proposal, Signer } from "../services/deal.service";
import type { PropertyDTO } from "../services/property.service";
import { buildRoleLegacy as buildRoleLegacyUtil, toPartyLoopItem as toPartyLoopItemUtil } from "../utils/contractParties";
import { capitalizeFirst, currencyToWordsBRL, formatCurrencyBRL, formatISODateBR } from "../utils/format";

interface ContractVariableDataArgs {
  dealDetails: DealDTO | null;
  property: PropertyDTO | null;
  signers: Signer[];
  buyerLead: ApiLead | null;
  sellerLead: ApiLead | null;
  brokersById: Record<string, BrokerDTO>;
  ownerLeadsById: Record<string, ApiLead>;
  rentalStartDate: string;
  rentalEndDate: string;
  computedEndDate: string;
  firstChargeDate: string;
  firstChargeType: FirstChargeType;
  defaultDueDay: number;
  contract: Contract | null;
}

export function buildContractVariableData({
  dealDetails,
  property,
  signers,
  buyerLead,
  sellerLead,
  brokersById,
  ownerLeadsById,
  rentalStartDate,
  rentalEndDate,
  computedEndDate,
  firstChargeDate,
  firstChargeType,
  defaultDueDay,
  contract,
}: ContractVariableDataArgs): Record<string, any> {
  if (!dealDetails) return {};

  const PLACEHOLDER = "______________________";
  const isRentalDeal = dealDetails.type === "RENT";

  let formattedAddress = "N/A";
  if (property?.address) {
    const { street, number, complement, neighborhood, city, state } = property.address;
    const postal = (property.address as any).postalCode ?? (property.address as any).postal_code ?? "";
    formattedAddress = `${street}, ${number}${complement ? " - " + complement : ""}, ${neighborhood}, ${city} - ${state}, CEP ${postal}`;
  }

  const parties = dealDetails.parties || [];
  const tenants = parties.filter((p) => p.role === "tenant");
  const buyers = parties.filter((p) => p.role === "buyer");
  const owners = parties.filter((p) => p.role === "owner");
  const guarantors = parties.filter((p) => p.role === "guarantor");
  const witnesses = parties.filter((p) => p.role === "witness");
  const spouses = parties.filter((p) => p.role === "spouse");
  const attorneys = parties.filter((p) => p.role === "attorney");
  const legalReps = parties.filter((p) => p.role === "legal_representative");
  const guardians = parties.filter((p) => p.role === "guardian");
  const curators = parties.filter((p) => p.role === "curator");

  const primaryTenant = tenants.find((p) => p.is_primary) || tenants[0];
  const primaryBuyer = buyers.find((p) => p.is_primary) || buyers[0];
  const primaryOwner = owners.find((p) => p.is_primary) || owners[0];

  const buyerSigner = signers.find((s) => s.role.toLowerCase() === "comprador" || s.role.toLowerCase() === "inquilino");
  const sellerSigner = signers.find((s) => s.role.toLowerCase() === "vendedor" || s.role.toLowerCase() === "proprietario");

  const buyerParty = isRentalDeal ? primaryTenant : primaryBuyer;
  const sellerParty = primaryOwner;

  const buyerName = buyerParty?.name || buyerSigner?.name || buyerLead?.name || PLACEHOLDER;
  const buyerEmail = buyerParty?.email || buyerSigner?.email || buyerLead?.email || PLACEHOLDER;
  const buyerPhone = buyerParty?.phone || buyerLead?.phone || PLACEHOLDER;
  const buyerDocument = buyerParty?.document || buyerLead?.document || PLACEHOLDER;

  const sellerName = sellerParty?.name || sellerSigner?.name || sellerLead?.name || PLACEHOLDER;
  const sellerEmail = sellerParty?.email || sellerSigner?.email || sellerLead?.email || PLACEHOLDER;
  const sellerPhone = sellerParty?.phone || sellerLead?.phone || PLACEHOLDER;
  const sellerDocument = sellerParty?.document || sellerLead?.document || PLACEHOLDER;

  const proposal: Proposal | undefined = dealDetails.proposals?.[0];
  const dealValue = dealDetails.value || 0;
  const downPayment = proposal?.down_payment || 0;
  const installments = proposal?.installments || 1;
  const financedValue = Math.max(dealValue - downPayment, 0);
  const installmentValue = installments > 0 ? financedValue / installments : 0;

  const commissionPct = dealDetails.commission || 0;
  const commissionValue = (dealValue * commissionPct) / 100;

  const firstChargeTypeLabel = firstChargeType === "same_month_pro_rata" ? "Mesmo mês (pro rata)" : "Próximo mês (acumulado)";

  const rentalEndBase = rentalEndDate || computedEndDate;

  /**
   * ISO de uma data `YYYY-MM-DD`, ou vazio quando não há data.
   *
   * `new Date("T00:00:00Z")` é uma data inválida e `.toISOString()` lança
   * `RangeError: Invalid time value` — que derrubava a página inteira do
   * contrato quando qualquer uma dessas datas chegava vazia (contrato de locação
   * sem data de primeira cobrança, por exemplo). Sem data, a variável fica
   * vazia em vez de a tela quebrar.
   */
  const safeIso = (value?: string | null): string => {
    if (!value) return "";
    const parsed = new Date(`${value}T00:00:00Z`);
    return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
  };

  const contractStartIso = isRentalDeal ? safeIso(rentalStartDate) : new Date().toISOString();
  const contractEndIso = isRentalDeal ? safeIso(rentalEndBase) : "";

  const firstChargeIso = isRentalDeal ? safeIso(firstChargeDate) : "";

  const computeNextDueDate = (baseDate: string, dueDay: number): string => {
    const base = new Date(baseDate);
    if (Number.isNaN(base.getTime())) return "";
    // Dia fora de 1..31 não é dia de vencimento. `setUTCDate` aceita 0 e valores
    // negativos e transborda para o mês anterior — gerava uma data plausível e
    // errada (0 → dia 1º do mês seguinte, -1 → último dia do mês anterior) em
    // vez de ficar em branco. Sem dia válido não há data a afirmar.
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) return "";
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), 1));
    d.setUTCDate(dueDay);
    if (d <= base) d.setUTCMonth(d.getUTCMonth() + 1);
    return d.toISOString();
  };

  const standardDueIso = isRentalDeal && firstChargeIso ? computeNextDueDate(firstChargeIso, defaultDueDay) : "";

  const propertyTypeLabel =
    property?.property_type === "apartment"
      ? "Apartamento"
      : property?.property_type === "house"
        ? "Casa"
        : property?.property_type === "commercial"
          ? "Comercial"
          : property?.property_type === "land"
            ? "Terreno"
            : "";

  const listingTypeLabel =
    property?.listing_type === "sale" ? "Venda" : property?.listing_type === "rent" ? "Locação" : property?.listing_type === "exchange" ? "Permuta" : "";

  const propertySalePrice = property?.pricing?.sale_price?.current_amount ?? null;
  const propertyRentPrice = property?.pricing?.rent_price?.current_amount ?? null;
  const propertyCondoFee = property?.pricing?.condominium_fee?.current_amount ?? null;
  const propertyPropertyTax = property?.pricing?.property_tax?.current_amount ?? null;

  const dd = dealDetails.due_diligence;
  const checklist = dealDetails.checklist || [];
  const checklistPending = checklist.filter((i) => i.status === "PENDING" || i.status === "UPLOADED").length;
  const checklistApproved = checklist.filter((i) => i.status === "APPROVED").length;
  const checklistRejected = checklist.filter((i) => i.status === "REJECTED").length;
  const checklistPendingRequired = checklist.filter((i) => i.required && (i.status === "PENDING" || i.status === "UPLOADED")).length;

  const primaryBroker = dealDetails.broker_id ? brokersById[dealDetails.broker_id] : undefined;
  const participations = dealDetails.broker_participations || [];
  const captador = participations.find((p) => p.role === "captador");
  const visitador = participations.find((p) => p.role === "visitador");
  const fechamento = participations.find((p) => p.role === "fechamento");

  const participationToText = (p: typeof captador) => {
    if (!p) return "";
    const b = brokersById[p.broker_id];
    const name = b?.name || p.broker_id;
    const pct = typeof p.percentage === "number" ? `${p.percentage}%` : typeof p.commission === "number" ? `${p.commission}%` : "";
    return pct ? `${name} (${pct})` : name;
  };

  const brokerParticipationsSummary =
    [captador ? `captador: ${participationToText(captador)}` : "", visitador ? `visitador: ${participationToText(visitador)}` : "", fechamento ? `fechamento: ${participationToText(fechamento)}` : ""]
      .filter(Boolean)
      .join(" | ") || PLACEHOLDER;

  const propertyOwners = property?.owners || [];
  const propertyOwnerIds = propertyOwners.map((o) => o.id).filter(Boolean);
  const propertyOwnerNames =
    propertyOwners
      .map((o) => {
        const lead = ownerLeadsById[o.id];
        const name = lead?.name || o.id;
        const pct = typeof o.percentage === "number" ? ` (${o.percentage}%)` : "";
        return `${name}${pct}`;
      })
      .filter(Boolean)
      .join("; ") || PLACEHOLDER;

  const capturing = property?.capturing_brokers || [];
  const capturingSummary =
    capturing
      .map((c) => {
        const b = brokersById[c.id];
        const name = b?.name || c.id;
        return `${c.role}: ${name}`;
      })
      .join(" | ") || PLACEHOLDER;

  const buyerObj = {
    id: buyerParty?.id || "",
    name: buyerName,
    email: buyerEmail,
    phone: buyerPhone,
    document: buyerDocument,
    address: PLACEHOLDER,
  };

  const sellerObj = {
    id: sellerParty?.id || "",
    name: sellerName,
    email: sellerEmail,
    phone: sellerPhone,
    document: sellerDocument,
    address: PLACEHOLDER,
  };

  const tenantObj = isRentalDeal ? buyerObj : { id: "", name: PLACEHOLDER, email: PLACEHOLDER, phone: PLACEHOLDER, document: PLACEHOLDER, address: PLACEHOLDER };
  const landlordObj = isRentalDeal ? sellerObj : { id: "", name: PLACEHOLDER, email: PLACEHOLDER, phone: PLACEHOLDER, document: PLACEHOLDER, address: PLACEHOLDER };

  const partiesArray = parties.map((p) => ({
    id: p.id,
    lead_id: p.lead_id,
    account_id: p.account_id,
    name: p.name,
    email: p.email,
    phone: p.phone,
    document: p.document,
    role: p.role,
    is_primary: p.is_primary,
    share_pct: p.share_pct,
  }));

  const toPartyLoopItem = (p: any) => toPartyLoopItemUtil(p, PLACEHOLDER);
  const buildRoleLegacy = (singular: string, plural: string, arr: any[], primary: any) =>
    buildRoleLegacyUtil(singular, plural, arr, primary, PLACEHOLDER);

  const tenantsLegacy = buildRoleLegacy("tenant", "tenants", tenants, primaryTenant);
  const buyersLegacy = buildRoleLegacy("buyer", "buyers", buyers, primaryBuyer);
  const ownersLegacy = buildRoleLegacy("owner", "owners", owners, primaryOwner);
  const guarantorsLegacy = buildRoleLegacy("guarantor", "guarantors", guarantors, guarantors.find((p) => p.is_primary) || guarantors[0]);
  const witnessesLegacy = buildRoleLegacy("witness", "witnesses", witnesses, witnesses.find((p) => p.is_primary) || witnesses[0]);
  const spousesLegacy = buildRoleLegacy("spouse", "spouses", spouses, spouses.find((p) => p.is_primary) || spouses[0]);
  const attorneysLegacy = buildRoleLegacy("attorney", "attorneys", attorneys, attorneys.find((p) => p.is_primary) || attorneys[0]);
  const legalRepsLegacy = buildRoleLegacy("legal_representative", "legal_representatives", legalReps, legalReps.find((p) => p.is_primary) || legalReps[0]);
  const guardiansLegacy = buildRoleLegacy("guardian", "guardians", guardians, guardians.find((p) => p.is_primary) || guardians[0]);
  const curatorsLegacy = buildRoleLegacy("curator", "curators", curators, curators.find((p) => p.is_primary) || curators[0]);

  return {
    buyer_name: buyerName,
    buyer_email: buyerEmail,
    buyer_document: buyerDocument,
    buyer_phone: buyerPhone,
    buyer_address: PLACEHOLDER,

    tenant_name: isRentalDeal ? buyerName : PLACEHOLDER,
    tenant_email: isRentalDeal ? buyerEmail : PLACEHOLDER,
    tenant_document: isRentalDeal ? buyerDocument : PLACEHOLDER,
    tenant_phone: isRentalDeal ? buyerPhone : PLACEHOLDER,
    tenant_address: PLACEHOLDER,

    seller_name: sellerName,
    seller_email: sellerEmail,
    seller_document: sellerDocument,
    seller_phone: sellerPhone,
    seller_address: PLACEHOLDER,

    landlord_name: isRentalDeal ? sellerName : PLACEHOLDER,
    landlord_email: isRentalDeal ? sellerEmail : PLACEHOLDER,
    landlord_document: isRentalDeal ? sellerDocument : PLACEHOLDER,
    landlord_phone: isRentalDeal ? sellerPhone : PLACEHOLDER,
    landlord_address: PLACEHOLDER,

    buyer: buyerObj,
    seller: sellerObj,
    tenant: tenantObj,
    landlord: landlordObj,
    parties: partiesArray,
    buyers: buyers.map(toPartyLoopItem),
    tenants: tenants.map(toPartyLoopItem),
    owners: owners.map(toPartyLoopItem),
    guarantors: guarantors.map(toPartyLoopItem),
    witnesses: witnesses.map(toPartyLoopItem),
    spouses: spouses.map(toPartyLoopItem),
    attorneys: attorneys.map(toPartyLoopItem),
    legal_representatives: legalReps.map(toPartyLoopItem),
    guardians: guardians.map(toPartyLoopItem),
    curators: curators.map(toPartyLoopItem),

    ...tenantsLegacy,
    ...buyersLegacy,
    ...ownersLegacy,
    ...guarantorsLegacy,
    ...witnessesLegacy,
    ...spousesLegacy,
    ...attorneysLegacy,
    ...legalRepsLegacy,
    ...guardiansLegacy,
    ...curatorsLegacy,

    property_title: property?.title || "",
    property_display_id: property?.display_id || "",
    property_address: formattedAddress,
    property_street: property?.address?.street || "",
    property_number: property?.address?.number || "",
    property_complement: property?.address?.complement || "",
    property_neighborhood: property?.address?.neighborhood || "",
    property_city: property?.address?.city || "",
    property_state: property?.address?.state || "",
    property_zip: (property?.address as any)?.postalCode || (property?.address as any)?.postal_code || "",
    property_registration: PLACEHOLDER,
    property_area: property?.areas?.total_area_m2?.toString() || "",
    property_rooms: property?.features?.bedrooms?.toString() || "",
    property_type: propertyTypeLabel,
    property_listing_type: listingTypeLabel,
    property_sale_price: propertySalePrice !== null ? formatCurrencyBRL(propertySalePrice) : PLACEHOLDER,
    property_rent_price: propertyRentPrice !== null ? formatCurrencyBRL(propertyRentPrice) : PLACEHOLDER,
    property_condominium_fee: propertyCondoFee !== null ? formatCurrencyBRL(propertyCondoFee) : PLACEHOLDER,
    property_property_tax: propertyPropertyTax !== null ? formatCurrencyBRL(propertyPropertyTax) : PLACEHOLDER,
    property_owners_count: String(propertyOwnerIds.length),
    property_owner_ids: propertyOwnerIds.join(", ") || PLACEHOLDER,
    property_owner_names: propertyOwnerNames,
    property_capturing_brokers_count: String(capturing.length),
    property_capturing_brokers_summary: capturingSummary,

    deal_value: formatCurrencyBRL(dealValue),
    deal_value_written: currencyToWordsBRL(dealValue),
    down_payment: formatCurrencyBRL(downPayment),
    installments: String(installments),
    installment_value: formatCurrencyBRL(installmentValue),
    financed_value: formatCurrencyBRL(financedValue),
    financed_value_written: currencyToWordsBRL(financedValue),
    commission_value: formatCurrencyBRL(commissionValue),
    commission_pct: String(commissionPct),
    payment_method: proposal?.payment_method || "À Vista",

    deal_id: dealDetails.id,
    deal_display_id: dealDetails.display_id || "",
    deal_type: dealDetails.type,
    deal_type_label: dealDetails.type === "SALE" ? "Venda" : "Locação",
    deal_status: dealDetails.status,
    proposal_value: formatCurrencyBRL(proposal?.value || dealValue),
    proposal_payment_method: proposal?.payment_method || "",
    proposal_installments: proposal?.installments ? String(proposal.installments) : "",
    proposal_down_payment: formatCurrencyBRL(proposal?.down_payment || 0),
    signers_count: String(signers.length),
    signers_list: signers.map((s) => `${s.name} (${s.role})`).join("; ") || PLACEHOLDER,
    broker_primary_id: dealDetails.broker_id || PLACEHOLDER,
    broker_primary_name: primaryBroker?.name || PLACEHOLDER,
    broker_primary_email: primaryBroker?.email || PLACEHOLDER,
    broker_participations_count: String(participations.length),
    broker_participations_summary: brokerParticipationsSummary,
    broker_captador_name: captador ? brokersById[captador.broker_id]?.name || captador.broker_id : PLACEHOLDER,
    broker_visitador_name: visitador ? brokersById[visitador.broker_id]?.name || visitador.broker_id : PLACEHOLDER,
    broker_fechamento_name: fechamento ? brokersById[fechamento.broker_id]?.name || fechamento.broker_id : PLACEHOLDER,
    due_diligence_status: dd?.status || PLACEHOLDER,
    due_diligence_score_serasa: typeof dd?.score_serasa === "number" ? String(dd.score_serasa) : PLACEHOLDER,
    due_diligence_cnd_status: dd?.cnd_status || PLACEHOLDER,
    due_diligence_legal_opinion: dd?.legal_opinion || PLACEHOLDER,
    due_diligence_updated_at: dd?.updated_at ? formatISODateBR(dd.updated_at) : PLACEHOLDER,
    checklist_total: String(checklist.length),
    checklist_pending: String(checklistPending),
    checklist_approved: String(checklistApproved),
    checklist_rejected: String(checklistRejected),
    checklist_pending_required: String(checklistPendingRequired),

    rent_monthly_amount: isRentalDeal ? formatCurrencyBRL(dealValue) : PLACEHOLDER,
    rent_monthly_amount_written: isRentalDeal ? currencyToWordsBRL(dealValue) : PLACEHOLDER,
    rent_default_due_day: isRentalDeal ? String(defaultDueDay) : PLACEHOLDER,
    rent_first_charge_date: isRentalDeal ? formatISODateBR(firstChargeIso) : PLACEHOLDER,
    rent_first_charge_type: isRentalDeal ? firstChargeType : PLACEHOLDER,
    rent_first_charge_type_label: isRentalDeal ? firstChargeTypeLabel : PLACEHOLDER,
    rent_standard_due_date: isRentalDeal ? formatISODateBR(standardDueIso) : PLACEHOLDER,

    contract_id: contract?.id || PLACEHOLDER,
    contract_display_id: contract?.display_id || PLACEHOLDER,
    contract_status: contract?.status || PLACEHOLDER,
    contract_value: contract?.value !== undefined ? formatCurrencyBRL(contract.value) : PLACEHOLDER,
    contract_commission_pct: contract?.commission_pct !== undefined ? String(contract.commission_pct) : PLACEHOLDER,
    contract_adjust_index: contract?.index || PLACEHOLDER,
    contract_auto_adjust: contract?.autoIndex !== undefined ? (contract.autoIndex ? "Sim" : "Não") : PLACEHOLDER,
    contract_next_adjustment: contract?.nextAdjustment ? formatISODateBR(contract.nextAdjustment) : PLACEHOLDER,
    contract_start_date: formatISODateBR(contractStartIso),
    contract_end_date: contractEndIso ? formatISODateBR(contractEndIso) : PLACEHOLDER,
    contract_start_date_iso: contractStartIso,
    contract_end_date_iso: contractEndIso || PLACEHOLDER,
    contract_term_months: isRentalDeal ? "30" : "",

    current_date: new Date().toLocaleDateString("pt-BR"),
    current_day: new Date().getDate().toString(),
    current_month: capitalizeFirst(new Date().toLocaleString("pt-BR", { month: "long" })),
    current_year: new Date().getFullYear().toString(),
    city_date: property?.address?.city ? `${property.address.city}, ${new Date().toLocaleDateString("pt-BR")}` : new Date().toLocaleDateString("pt-BR"),
  };
}

