import type { NavigateFunction } from "react-router";
import { toast } from "sonner";
import type { Contract } from "../types";
import type { Property } from "../data";

// Each ContractIssue describes a single missing pre-condition that blocks
// billing/transfer creation, paired with the navigation that takes the
// operator to the screen where it can be fixed.
export type ContractIssueRef = "property" | "owner" | "tenant";

export interface ContractIssue {
 ref: ContractIssueRef;
 message: string;
 ctaLabel: string;
 onCtaClick: () => void;
}

// buildContractIssues collects the pre-condition gaps for a given contract +
// resolved property. Order matters: the property-missing case shadows the
// owner-missing case because there's nothing to open until a property is
// linked.
export function buildContractIssues(
 contract: Contract,
 property: Property | undefined,
 navigate: NavigateFunction,
): ContractIssue[] {
 const propertyId = contract.property_id ?? "";
 const ownerId = property?.ownerId ?? property?.owners?.[0]?.id ?? "";
 const tenantId = contract.customer_id ?? "";

 const issues: ContractIssue[] = [];

 if (!propertyId) {
 issues.push({
 ref: "property",
 message: "Contrato sem imóvel vinculado",
 ctaLabel: "Abrir contrato",
 onCtaClick: () => navigate(`/contratos/${contract.id}?focus=property`),
 });
 } else if (!ownerId) {
 issues.push({
 ref: "owner",
 message: "Imóvel sem proprietário cadastrado",
 ctaLabel: "Abrir imóvel",
 onCtaClick: () => navigate(`/imoveis/${propertyId}?focus=owner`),
 });
 }
 if (!tenantId) {
 issues.push({
 ref: "tenant",
 message: "Contrato sem inquilino vinculado",
 ctaLabel: "Abrir contrato",
 onCtaClick: () => navigate(`/contratos/${contract.id}?focus=tenant`),
 });
 }

 return issues;
}

// showContractIssueToasts fires one toast.error per issue so each missing
// pre-condition gets its own actionable CTA (sonner supports a single action
// per toast).
export function showContractIssueToasts(issues: ContractIssue[]): void {
 issues.forEach((issue) => {
 toast.error(issue.message, {
 action: {
 label: issue.ctaLabel,
 onClick: issue.onCtaClick,
 },
 });
 });
}
