import type { SimulationDealScenario } from "../../contracts/sampleContractPreview";

export interface TemplateChecklistItem {
  id: string;
  label: string;
  description: string;
  acceptedKeys: readonly string[];
  suggestedKey: string;
  presentKeys: string[];
  covered: boolean;
}

export interface TemplateChecklistReport {
  scenario: SimulationDealScenario;
  coveredCount: number;
  totalCount: number;
  items: TemplateChecklistItem[];
}

interface ChecklistRule {
  id: string;
  label: string;
  description: string;
  acceptedKeys: readonly string[];
  suggestedKey: string;
}

const COMMON_RULES_AFTER_PARTIES: readonly ChecklistRule[] = [
  {
    id: "property",
    label: "Imóvel e Matrícula",
    description: "Endereço completo e número de registro no cartório.",
    acceptedKeys: [
      "property_address",
      "property_title",
      "property_registration",
      "property_registry_number",
    ],
    suggestedKey: "property_address",
  },
  {
    id: "registry",
    label: "Registro / Cartório",
    description: "Matrícula e ofício do cartório do imóvel.",
    acceptedKeys: [
      "property_registration",
      "property_notary_office",
      "property_registry_number",
      "property_cartorio_name",
    ],
    suggestedKey: "property_registration",
  },
  {
    id: "dates",
    label: "Data / Assinatura",
    description: "Data da lavratura ou datas de vigência do contrato.",
    acceptedKeys: [
      "current_date",
      "current_date_written",
      "contract_start_date",
      "contract_start_date_written",
      "contract_end_date",
    ],
    suggestedKey: "current_date_written",
  },
  {
    id: "witnesses",
    label: "Signatários / Testemunhas",
    description: "Lista de partes assinantes ou testemunhas instrumentárias.",
    acceptedKeys: ["signers", "witnesses", "parties", "company_name"],
    suggestedKey: "witnesses",
  },
];

const SCENARIO_RULES: Record<SimulationDealScenario, readonly ChecklistRule[]> = {
  SALE: [
    {
      id: "buyer",
      label: "Comprador(a)",
      description: "Nome e qualificação da parte compradora.",
      acceptedKeys: ["buyer_name", "buyer", "buyers", "buyers_names_list"],
      suggestedKey: "buyer_name",
    },
    {
      id: "buyer-doc",
      label: "Documento do Comprador",
      description: "CPF ou CNPJ da parte compradora.",
      acceptedKeys: ["buyer_document", "buyers_documents_list", "buyers"],
      suggestedKey: "buyer_document",
    },
    {
      id: "seller",
      label: "Vendedor(a)",
      description: "Nome e qualificação da parte vendedora.",
      acceptedKeys: ["seller_name", "seller", "owners", "owner_name"],
      suggestedKey: "seller_name",
    },
    {
      id: "price",
      label: "Preço e Pagamento",
      description: "Valor do negócio e condições (sinal, entrada, financiamento).",
      acceptedKeys: [
        "deal_value",
        "deal_value_written",
        "payment_method",
        "down_payment",
        "financed_value",
        "deal_value_words",
        "down_payment_amount",
        "financed_amount",
      ],
      suggestedKey: "deal_value",
    },
    ...COMMON_RULES_AFTER_PARTIES,
  ],
  RENT: [
    {
      id: "tenant",
      label: "Inquilino / Locatário",
      description: "Nome e qualificação do locatário.",
      acceptedKeys: ["tenant_name", "tenant", "tenants", "tenants_names_list"],
      suggestedKey: "tenant_name",
    },
    {
      id: "landlord",
      label: "Locador / Proprietário",
      description: "Nome e qualificação do proprietário.",
      acceptedKeys: ["landlord_name", "landlord", "owners", "owner_name"],
      suggestedKey: "landlord_name",
    },
    {
      id: "rent-amount",
      label: "Aluguel e Vencimento",
      description: "Valor mensal do aluguel e dia padrão de vencimento.",
      acceptedKeys: [
        "rent_monthly_amount",
        "deal_value",
        "rent_default_due_day",
        "rent_standard_due_date",
      ],
      suggestedKey: "rent_monthly_amount",
    },
    {
      id: "lease-term",
      label: "Vigência e Reajuste",
      description: "Prazo de locação, início/término e garantia locatícia.",
      acceptedKeys: [
        "contract_start_date",
        "contract_end_date",
        "contract_term_months",
        "contract_duration_months",
        "guarantors",
      ],
      suggestedKey: "contract_start_date",
    },
    ...COMMON_RULES_AFTER_PARTIES,
  ],
};

export function evaluateTemplateChecklist(
  foundKeys: readonly string[],
  scenario: SimulationDealScenario,
): TemplateChecklistReport {
  const keySet = new Set(foundKeys);
  const rules = SCENARIO_RULES[scenario];
  const items: TemplateChecklistItem[] = rules.map((rule) => {
    const presentKeys = rule.acceptedKeys.filter(
      (candidate) =>
        keySet.has(candidate) ||
        foundKeys.some((found) => found.startsWith(`${candidate}.`)),
    );
    return {
      ...rule,
      presentKeys,
      covered: presentKeys.length > 0,
    };
  });

  const coveredCount = items.filter((item) => item.covered).length;
  return {
    scenario,
    coveredCount,
    totalCount: items.length,
    items,
  };
}

export interface TemplateAuditSurfaceController {
  getFoundKeys: () => string[];
  subscribe: (listener: () => void) => () => void;
  onInsertVariable: (key: string) => void;
  onLocateVariable: (key: string) => void;
}

/**
 * Renders the non-modal floating clause checklist mounted through
 * `superdoc.openSurface({ mode: "floating", ... })`. Uses direct DOM helpers
 * cleanly and disposes subscriptions inside `destroy()`.
 */
export function renderTemplateAuditSurface(
  container: HTMLElement,
  controller: TemplateAuditSurfaceController,
): { destroy: () => void } {
  let activeScenario: SimulationDealScenario = "SALE";

  const root = document.createElement("div");
  root.className = "flex flex-col gap-3 text-xs text-foreground";
  container.appendChild(root);

  const renderContent = () => {
    root.innerHTML = "";
    const report = evaluateTemplateChecklist(controller.getFoundKeys(), activeScenario);

    const topBar = document.createElement("div");
    topBar.className = "flex items-center justify-between gap-2";

    const progress = document.createElement("span");
    progress.className = "font-semibold text-foreground";
    progress.textContent = `${report.coveredCount}/${report.totalCount} itens cobertos`;

    const tabs = document.createElement("div");
    tabs.className = "inline-flex rounded-md border border-border bg-muted p-0.5";
    for (const option of [
      { id: "SALE" as const, label: "Venda" },
      { id: "RENT" as const, label: "Locação" },
    ]) {
      const tabBtn = document.createElement("button");
      tabBtn.type = "button";
      tabBtn.textContent = option.label;
      tabBtn.className =
        activeScenario === option.id
          ? "rounded px-2 py-0.5 text-xs font-semibold bg-card text-foreground shadow-xs"
          : "rounded px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground";
      tabBtn.addEventListener("click", () => {
        activeScenario = option.id;
        renderContent();
      });
      tabs.appendChild(tabBtn);
    }

    topBar.append(progress, tabs);
    root.appendChild(topBar);

    const list = document.createElement("div");
    list.className = "flex flex-col gap-2 max-h-[300px] overflow-y-auto pr-1";

    for (const item of report.items) {
      const card = document.createElement("div");
      card.className = item.covered
        ? "flex items-start justify-between gap-2 rounded-lg border border-status-ok/30 bg-status-ok-soft/40 p-2"
        : "flex items-start justify-between gap-2 rounded-lg border border-status-warning/30 bg-status-warning-soft/40 p-2";

      const info = document.createElement("div");
      info.className = "min-w-0 flex-1";

      const title = document.createElement("div");
      title.className = "font-semibold leading-tight text-foreground";
      title.textContent = `${item.covered ? "✓" : "!"} ${item.label}`;

      const desc = document.createElement("div");
      desc.className = "mt-0.5 text-xs text-muted-foreground leading-snug";
      desc.textContent = item.covered
        ? `Presente: ${item.presentKeys.map((k) => `{{${k}}}`).join(", ")}`
        : item.description;

      info.append(title, desc);

      const actionBtn = document.createElement("button");
      actionBtn.type = "button";
      actionBtn.className = item.covered
        ? "shrink-0 rounded border border-border bg-card px-2 py-1 text-xs font-medium text-foreground hover:bg-muted"
        : "shrink-0 rounded bg-primary px-2 py-1 text-xs font-medium text-primary-foreground hover:opacity-90";
      actionBtn.textContent = item.covered ? "Localizar" : `+ {{${item.suggestedKey}}}`;
      actionBtn.addEventListener("click", () => {
        if (item.covered && item.presentKeys[0]) {
          controller.onLocateVariable(item.presentKeys[0]);
        } else {
          controller.onInsertVariable(item.suggestedKey);
        }
      });

      card.append(info, actionBtn);
      list.appendChild(card);
    }

    root.appendChild(list);
  };

  renderContent();
  const unsubscribe = controller.subscribe(renderContent);

  return {
    destroy: () => {
      unsubscribe();
      root.remove();
    },
  };
}
