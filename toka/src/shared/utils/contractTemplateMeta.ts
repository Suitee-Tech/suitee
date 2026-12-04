export type TemplateCategory = "SALE" | "RENT" | "GENERAL";

export interface TemplateLike {
  name?: string;
  type?: string;
  description?: string;
}

export function classifyContractTemplate(template: TemplateLike): {
  category: TemplateCategory;
  label: string;
} {
  const haystack = `${template.type || ""} ${template.name || ""}`;
  if (/venda|sale|compra/i.test(haystack)) {
    return { category: "SALE", label: "Venda" };
  }
  if (/loca|rent|aluguel/i.test(haystack)) {
    return { category: "RENT", label: "Locação" };
  }
  return { category: "GENERAL", label: "" };
}

export function sortTemplatesByPriority<T extends TemplateLike>(
  templates: T[],
  preferredType?: "SALE" | "RENT" | string,
): T[] {
  const order: Record<TemplateCategory, number> =
    preferredType === "SALE"
      ? { SALE: 0, RENT: 1, GENERAL: 2 }
      : preferredType === "RENT"
        ? { RENT: 0, SALE: 1, GENERAL: 2 }
        : { SALE: 0, RENT: 1, GENERAL: 2 };

  return [...templates].sort((a, b) => {
    const aCat = classifyContractTemplate(a).category;
    const bCat = classifyContractTemplate(b).category;
    return order[aCat] - order[bCat];
  });
}
