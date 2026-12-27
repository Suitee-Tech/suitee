import type {
  DealGuarantee,
  GuaranteeBillingChannel,
  GuaranteeLegalCategory,
  GuaranteeSubtype,
  GuaranteeType,
} from "../services/guarantee.service";
import type { ContractGuaranteeSnapshot } from "../contracts/types";
import type { ChecklistItemCategory } from "../data";
import { formatCurrencyBRL, formatISODateBR } from "../utils/format";

export interface GuaranteeCatalogItem {
  type: GuaranteeType;
  label: string;
  shortLabel: string;
  legalLabel: string;
  legalCategory: GuaranteeLegalCategory;
  defaultPayout: "GUARANTEED_PAYOUT" | "OWN_PORTFOLIO";
  approvalSpeed: string;
  riskProfile: string;
  reimbursable: boolean;
  defaultBillingChannel: GuaranteeBillingChannel;
  supportsMonthlyInstallment: boolean;
  commissionEligible: boolean;
  summary: string;
}

export const GUARANTEE_CATALOG: GuaranteeCatalogItem[] = [
  {
    type: "GARANTIA_DIGITAL",
    label: "Garantia digital (fiança onerosa)",
    shortLabel: "Garantia digital",
    legalLabel: "Fiança (Art. 37, II)",
    legalCategory: "FIANCA",
    defaultPayout: "GUARANTEED_PAYOUT",
    approvalSpeed: "Minutos a horas",
    riskProfile: "Risco muito baixo",
    reimbursable: false,
    defaultBillingChannel: "EXTERNAL_CARD",
    supportsMonthlyInstallment: true,
    commissionEligible: true,
    summary: "Análise automatizada e repasse garantido pela garantidora (cartão 12×/20× ou mensalidade).",
  },
  {
    type: "SEGURO_FIANCA",
    label: "Seguro-fiança locatícia",
    shortLabel: "Seguro-fiança",
    legalLabel: "Seguro de fiança locatícia (Art. 37, III)",
    legalCategory: "SEGURO_FIANCA",
    defaultPayout: "GUARANTEED_PAYOUT",
    approvalSpeed: "1 a 3 dias úteis",
    riskProfile: "Risco baixo",
    reimbursable: false,
    defaultBillingChannel: "BOLETO",
    supportsMonthlyInstallment: true,
    commissionEligible: true,
    summary: "Regulado pela SUSEP; cobre aluguel e encargos. Prêmio não reembolsável.",
  },
  {
    type: "TITULO_CAPITALIZACAO",
    label: "Título de capitalização",
    shortLabel: "Capitalização",
    legalLabel: "Caução (Art. 37, I · Res. CNSP 384/2020)",
    legalCategory: "CAUCAO",
    defaultPayout: "OWN_PORTFOLIO",
    approvalSpeed: "2 a 5 dias úteis",
    riskProfile: "Risco médio",
    reimbursable: true,
    defaultBillingChannel: "NONE",
    supportsMonthlyInstallment: false,
    commissionEligible: true,
    summary: "Valor único resgatável ao término sem débitos (geralmente 6× a 12× o pacote).",
  },
  {
    type: "CAUCAO",
    label: "Caução",
    shortLabel: "Caução",
    legalLabel: "Caução (Art. 37, I · Art. 38)",
    legalCategory: "CAUCAO",
    defaultPayout: "OWN_PORTFOLIO",
    approvalSpeed: "Imediata (dinheiro)",
    riskProfile: "Risco alto",
    reimbursable: true,
    defaultBillingChannel: "NONE",
    supportsMonthlyInstallment: false,
    commissionEligible: false,
    summary: "Dinheiro (máx. 3× aluguel puro em poupança vinculada), imóvel, bem móvel ou títulos/CDB.",
  },
  {
    type: "FIADOR",
    label: "Fiador",
    shortLabel: "Fiador",
    legalLabel: "Fiança (Art. 37, II)",
    legalCategory: "FIANCA",
    defaultPayout: "OWN_PORTFOLIO",
    approvalSpeed: "5 a 15 dias úteis",
    riskProfile: "Risco alto",
    reimbursable: true,
    defaultBillingChannel: "NONE",
    supportsMonthlyInstallment: false,
    commissionEligible: false,
    summary: "Exige signatário fiador no contrato e assinatura do cônjuge quando aplicável (Súmula 332 STJ).",
  },
  {
    type: "CARTA_FIANCA_BANCARIA",
    label: "Carta fiança bancária",
    shortLabel: "Carta fiança",
    legalLabel: "Fiança (Art. 37, II)",
    legalCategory: "FIANCA",
    defaultPayout: "GUARANTEED_PAYOUT",
    approvalSpeed: "3 a 10 dias úteis",
    riskProfile: "Risco baixo",
    reimbursable: false,
    defaultBillingChannel: "BANK_DIRECT",
    supportsMonthlyInstallment: true,
    commissionEligible: false,
    summary: "Garantia emitida por instituição financeira, comum em locações corporativas.",
  },
  {
    type: "CESSAO_FIDUCIARIA",
    label: "Cessão fiduciária de quotas de fundo",
    shortLabel: "Cessão fiduciária",
    legalLabel: "Cessão fiduciária (Art. 37, IV · Res. CVM 175/2022)",
    legalCategory: "CESSAO_FIDUCIARIA_FUNDO",
    defaultPayout: "OWN_PORTFOLIO",
    approvalSpeed: "3 a 7 dias úteis",
    riskProfile: "Risco médio",
    reimbursable: true,
    defaultBillingChannel: "NONE",
    supportsMonthlyInstallment: false,
    commissionEligible: false,
    summary: "Quotas de fundo de investimento vinculadas ao contrato de locação.",
  },
  {
    type: "SEM_GARANTIA",
    label: "Sem garantia (Art. 42)",
    shortLabel: "Sem garantia",
    legalLabel: "Sem garantia (Art. 42 / Art. 59 §1º IX)",
    legalCategory: "SEM_GARANTIA",
    defaultPayout: "OWN_PORTFOLIO",
    approvalSpeed: "Imediata",
    riskProfile: "Risco muito alto",
    reimbursable: true,
    defaultBillingChannel: "NONE",
    supportsMonthlyInstallment: false,
    commissionEligible: false,
    summary: "Sem garantia vinculada; permite aluguel antecipado até o 6º dia útil e despejo liminar (caução judicial do locador).",
  },
];

export function getGuaranteeCatalogItem(type?: string | null): GuaranteeCatalogItem | undefined {
  return GUARANTEE_CATALOG.find((item) => item.type === type);
}

const GUARANTEE_DEPOSIT_HINTS: Record<GuaranteeType, string> = {
  GARANTIA_DIGITAL: "Custo não reembolsável",
  SEGURO_FIANCA: "Custo não reembolsável",
  CARTA_FIANCA_BANCARIA: "Custo não reembolsável",
  TITULO_CAPITALIZACAO: "Resgatável ao fim sem débitos",
  CAUCAO: "Devolvida ao fim sem débitos",
  CESSAO_FIDUCIARIA: "Quotas liberadas ao fim",
  FIADOR: "Sem desembolso inicial",
  SEM_GARANTIA: "Sem garantia vinculada",
};

export function getGuaranteeDepositHint(type: GuaranteeType): string {
  return GUARANTEE_DEPOSIT_HINTS[type];
}

export const GUARANTEE_SUBTYPE_OPTIONS: Array<{ value: GuaranteeSubtype; label: string }> = [
  { value: "DINHEIRO", label: "Dinheiro (máx. 3× aluguel)" },
  { value: "IMOVEL", label: "Imóvel (averbação RI)" },
  { value: "MOVEL", label: "Bem móvel (RTD)" },
  { value: "TITULOS_CDB", label: "Títulos / CDB" },
];

export const GUARANTEE_BILLING_CHANNEL_OPTIONS: Array<{ value: GuaranteeBillingChannel; label: string }> = [
  { value: "BOLETO", label: "No boleto mensal" },
  { value: "EXTERNAL_CARD", label: "Cartão (à parte)" },
  { value: "INSURER_DIRECT", label: "Direto à seguradora" },
  { value: "BANK_DIRECT", label: "Direto ao banco" },
];

export type GuaranteeEstimateSource = "QUOTED" | "REFERENCE_ESTIMATE" | "LEGAL_CAP";

export interface PackagePriceSimulation {
  baseRentCents: number;
  condominiumCents: number;
  iptuMonthlyCents: number;
  fireInsuranceCents: number;
  packageCents: number;
  boletoGuaranteeMonthlyCents: number;
  externalGuaranteeMonthlyCents: number;
  tenantTotalMonthlyCents: number;
  moveInCents: number;
  moveInReimbursable: boolean;
  moveInRangeMinCents: number;
  moveInRangeMaxCents: number;
  monthlyGuaranteeMinCents: number;
  monthlyGuaranteeMaxCents: number;
  estimateSource: GuaranteeEstimateSource;
  estimateLabel: string;
  estimateExplanation: string;
  minIncomeCents: number;
  estimated12mCostCents: number;
  depositCapCents: number;
  exceedsDepositCap: boolean;
}

export function simulateGuaranteePricing(args: {
  type: GuaranteeType;
  subtype?: GuaranteeSubtype;
  baseRentCents: number;
  condominiumCents: number;
  iptuMonthlyCents: number;
  fireInsuranceCents: number;
  totalAmountCents?: number;
  installmentCents?: number;
  installments?: number;
  billingChannel?: GuaranteeBillingChannel;
  chargeMonthly?: boolean;
  incomeMultiple?: number;
}): PackagePriceSimulation {
  const baseRentCents = Math.max(0, Math.round(args.baseRentCents || 0));
  const condominiumCents = Math.max(0, Math.round(args.condominiumCents || 0));
  const iptuMonthlyCents = Math.max(0, Math.round(args.iptuMonthlyCents || 0));
  const fireInsuranceCents = Math.max(0, Math.round(args.fireInsuranceCents || 0));
  const packageCents = baseRentCents + condominiumCents + iptuMonthlyCents;
  const multiple =
    typeof args.incomeMultiple === "number" && Number.isFinite(args.incomeMultiple) && args.incomeMultiple > 0
      ? args.incomeMultiple
      : 3.0;
  const minIncomeCents = Math.round(packageCents * multiple);
  const depositCapCents = baseRentCents * 3;

  const catalog = getGuaranteeCatalogItem(args.type);
  const channel = args.billingChannel ?? catalog?.defaultBillingChannel ?? "NONE";
  const explicitTotal = Math.max(0, Math.round(Number.isFinite(args.totalAmountCents) ? args.totalAmountCents! : 0));
  const explicitInstallment = Math.max(0, Math.round(Number.isFinite(args.installmentCents) ? args.installmentCents! : 0));

  // Quando o operador ainda não preencheu o valor exato na simulação lado a
  // lado, usamos estimativas referenciais de mercado apenas para comparação.
  // Se informar apenas o total anual/contratual sem parcela, derivamos a
  // parcela mensal a partir do total dividido pelo nº de parcelas.
  const rawInstallments = typeof args.installments === "number" && Number.isFinite(args.installments) ? Math.round(args.installments) : 12;
  const installmentCount = Math.min(60, Math.max(1, rawInstallments || 12));
  let monthlyGuaranteeCents = explicitInstallment;
  let monthlyGuaranteeMinCents = explicitInstallment;
  let monthlyGuaranteeMaxCents = explicitInstallment;
  let usedReferenceMonthly = false;
  let derivedFromTotal = false;
  if (monthlyGuaranteeCents === 0 && catalog?.supportsMonthlyInstallment) {
    if (explicitTotal > 0) {
      monthlyGuaranteeCents = Math.round(explicitTotal / installmentCount);
      monthlyGuaranteeMinCents = monthlyGuaranteeCents;
      monthlyGuaranteeMaxCents = monthlyGuaranteeCents;
      derivedFromTotal = true;
    } else {
      usedReferenceMonthly = true;
      if (args.type === "SEGURO_FIANCA") {
        monthlyGuaranteeMinCents = Math.round(packageCents * 0.06);
        monthlyGuaranteeCents = Math.round(packageCents * 0.08);
        monthlyGuaranteeMaxCents = Math.round(packageCents * 0.15);
      } else if (args.type === "GARANTIA_DIGITAL") {
        monthlyGuaranteeMinCents = Math.round(packageCents * 0.08);
        monthlyGuaranteeCents = Math.round(packageCents * 0.1);
        monthlyGuaranteeMaxCents = Math.round(packageCents * 0.15);
      } else if (args.type === "CARTA_FIANCA_BANCARIA") {
        monthlyGuaranteeMinCents = Math.round(packageCents * 0.03);
        monthlyGuaranteeCents = Math.round(packageCents * 0.05);
        monthlyGuaranteeMaxCents = Math.round(packageCents * 0.06);
      }
    }
  }

  const billedInSlip = channel === "BOLETO" && (args.chargeMonthly !== false);
  const boletoGuaranteeMonthlyCents = catalog?.supportsMonthlyInstallment && billedInSlip ? monthlyGuaranteeCents : 0;
  const externalGuaranteeMonthlyCents = catalog?.supportsMonthlyInstallment && !billedInSlip ? monthlyGuaranteeCents : 0;

  const tenantTotalMonthlyCents = packageCents + fireInsuranceCents + boletoGuaranteeMonthlyCents;

  let moveInCents = 0;
  let moveInRangeMinCents = 0;
  let moveInRangeMaxCents = 0;
  let moveInReimbursable = catalog?.reimbursable ?? true;
  let estimated12mCostCents = 0;
  let estimateSource: GuaranteeEstimateSource = "QUOTED";
  let estimateLabel = "Definido no formulário";
  let estimateExplanation = "Valor baseado no que foi informado no formulário. A efetivação só ocorre após aprovação, assinatura e confirmação de pagamento/emissão.";

  switch (args.type) {
    case "CAUCAO":
      if ((args.subtype ?? "DINHEIRO") === "DINHEIRO") {
        moveInReimbursable = true;
        if (explicitTotal > 0) {
          moveInCents = explicitTotal;
          moveInRangeMinCents = explicitTotal;
          moveInRangeMaxCents = explicitTotal;
          estimateSource = "QUOTED";
          estimateLabel = "Definido no formulário";
          estimateExplanation = `Valor de caução definido manualmente no formulário (respeitando o teto legal de até 3× o aluguel puro: ${formatCurrencyBRL(depositCapCents / 100)}, Art. 38 §2º).`;
        } else {
          moveInCents = depositCapCents;
          moveInRangeMinCents = 0;
          moveInRangeMaxCents = depositCapCents;
          estimateSource = "LEGAL_CAP";
          estimateLabel = "Teto legal (faixa)";
          estimateExplanation = `A Lei do Inquilinato (Art. 38 §2º) permite até 3× o aluguel puro (${formatCurrencyBRL(depositCapCents / 100)}), mas as partes podem negociar um valor menor (ex.: 1× ou 2×). Informe o valor negociado no formulário.`;
        }
      } else {
        estimateLabel = "Sem desembolso inicial";
        estimateExplanation = explicitTotal > 0
          ? `Valor do bem/título informado: ${formatCurrencyBRL(explicitTotal / 100)}. Nesta modalidade não há depósito inicial obrigatório em dinheiro; eventuais custos de cartório/registro são à parte.`
          : "Nesta modalidade não há depósito inicial obrigatório em dinheiro; eventuais custos de cartório/registro são à parte.";
      }
      break;
    case "TITULO_CAPITALIZACAO":
      moveInReimbursable = true;
      if (explicitTotal > 0) {
        moveInCents = explicitTotal;
        moveInRangeMinCents = explicitTotal;
        moveInRangeMaxCents = explicitTotal;
        estimateSource = "QUOTED";
      } else {
        moveInCents = packageCents * 6;
        moveInRangeMinCents = packageCents * 6;
        moveInRangeMaxCents = packageCents * 12;
        estimateSource = "REFERENCE_ESTIMATE";
        estimateLabel = "Estimativa (6×–12×)";
        estimateExplanation = `Sem cotação formal: no mercado, títulos de capitalização costumam variar entre 6× e 12× o pacote mensal (${formatCurrencyBRL(moveInRangeMinCents / 100)} a ${formatCurrencyBRL(moveInRangeMaxCents / 100)}). O valor real depende da proposta da seguradora/banco.`;
      }
      break;
    case "CESSAO_FIDUCIARIA":
      moveInReimbursable = true;
      if (explicitTotal > 0) {
        moveInCents = explicitTotal;
        moveInRangeMinCents = explicitTotal;
        moveInRangeMaxCents = explicitTotal;
        estimateSource = "QUOTED";
      } else {
        moveInCents = packageCents * 6;
        moveInRangeMinCents = packageCents * 6;
        moveInRangeMaxCents = packageCents * 12;
        estimateSource = "REFERENCE_ESTIMATE";
        estimateLabel = "Estimativa (6×–12×)";
        estimateExplanation = `Sem cotação formal: fundos costumam exigir entre 6× e 12× o pacote mensal em quotas (${formatCurrencyBRL(moveInRangeMinCents / 100)} a ${formatCurrencyBRL(moveInRangeMaxCents / 100)}).`;
      }
      break;
    case "SEGURO_FIANCA":
    case "GARANTIA_DIGITAL":
    case "CARTA_FIANCA_BANCARIA":
      moveInCents = monthlyGuaranteeCents;
      moveInRangeMinCents = monthlyGuaranteeMinCents;
      moveInRangeMaxCents = monthlyGuaranteeMaxCents;
      moveInReimbursable = false;
      estimated12mCostCents = explicitTotal > 0 ? explicitTotal : monthlyGuaranteeCents * 12;
      if (usedReferenceMonthly) {
        estimateSource = "REFERENCE_ESTIMATE";
        estimateLabel = "Estimativa referencial";
        const pctLabel =
          args.type === "SEGURO_FIANCA"
            ? "6% a 15%"
            : args.type === "GARANTIA_DIGITAL"
              ? "8% a 15%"
              : "3% a 6%";
        estimateExplanation = `Sem cotação formal: estimativa referencial de mercado (${pctLabel} do pacote mensal: ${formatCurrencyBRL(monthlyGuaranteeMinCents / 100)} a ${formatCurrencyBRL(monthlyGuaranteeMaxCents / 100)}/mês). O valor final depende da análise de crédito e coberturas da parceira. Preencha "Valor da parcela mensal" para simular com valor real.`;
      } else if (derivedFromTotal) {
        estimateSource = "QUOTED";
        estimateLabel = "Derivado do total";
        estimateExplanation = `Parcela mensal calculada a partir do valor total informado (${formatCurrencyBRL(explicitTotal / 100)} ÷ ${installmentCount} = ${formatCurrencyBRL(monthlyGuaranteeCents / 100)}/mês). Registro/simulação — não efetiva a apólice nem cobre o contrato até aprovação e emissão.`;
      } else {
        estimateSource = "QUOTED";
        estimateLabel = "Definido no formulário";
        estimateExplanation = `Parcela definida no formulário (${formatCurrencyBRL(explicitInstallment / 100)}/mês). Isso é apenas o registro/simulação — não efetiva a apólice nem cobre o contrato até aprovação e emissão.`;
      }
      break;
    case "SEM_GARANTIA":
      moveInCents = baseRentCents; // Art. 42 — aluguel antecipado
      moveInRangeMinCents = 0;
      moveInRangeMaxCents = baseRentCents;
      moveInReimbursable = true;
      estimateSource = "LEGAL_CAP";
      estimateLabel = "Limite legal (Art. 42)";
      estimateExplanation = `Sem garantia, a Lei do Inquilinato (Art. 42) permite cobrar até 1 aluguel antecipado (${formatCurrencyBRL(baseRentCents / 100)}) até o 6º dia útil — opcional conforme negociação.`;
      break;
    default:
      moveInCents = 0;
      moveInRangeMinCents = 0;
      moveInRangeMaxCents = 0;
      moveInReimbursable = true;
      estimateSource = "QUOTED";
      estimateLabel = "Sem taxa inicial";
      estimateExplanation = "Modalidade sem taxa de entrada da garantia. Custos eventuais de certidões ou cartório são à parte.";
  }

  const exceedsDepositCap =
    args.type === "CAUCAO" &&
    (args.subtype ?? "DINHEIRO") === "DINHEIRO" &&
    explicitTotal > depositCapCents &&
    depositCapCents > 0;

  return {
    baseRentCents,
    condominiumCents,
    iptuMonthlyCents,
    fireInsuranceCents,
    packageCents,
    boletoGuaranteeMonthlyCents,
    externalGuaranteeMonthlyCents,
    tenantTotalMonthlyCents,
    moveInCents,
    moveInReimbursable,
    moveInRangeMinCents,
    moveInRangeMaxCents,
    monthlyGuaranteeMinCents,
    monthlyGuaranteeMaxCents,
    estimateSource,
    estimateLabel,
    estimateExplanation,
    minIncomeCents,
    estimated12mCostCents,
    depositCapCents,
    exceedsDepositCap,
  };
}

export interface GuaranteeChecklistSuggestion {
  name: string;
  category: ChecklistItemCategory;
  required: boolean;
  description: string;
  forGuarantor?: boolean;
}

export function checklistItemsForGuarantee(
  type: GuaranteeType,
  subtype?: GuaranteeSubtype,
): GuaranteeChecklistSuggestion[] {
  switch (type) {
    case "FIADOR":
      return [
        {
          name: "Documento de identidade (RG/CNH) e CPF do fiador",
          category: "pessoal",
          required: true,
          description: "Exigido para qualificação e conferência de identidade.",
          forGuarantor: true,
        },
        {
          name: "Comprovante de renda do fiador (3 últimos holerites ou IRPF)",
          category: "financeiro",
          required: true,
          description: "Valida capacidade financeira compatível com o pacote.",
          forGuarantor: true,
        },
        {
          name: "Matrícula atualizada do imóvel do fiador (até 30 dias)",
          category: "imovel",
          required: true,
          description: "Conferir propriedade livre e desimpedida.",
          forGuarantor: true,
        },
        {
          name: "Certidão de casamento / regime de bens (outorga conjugal)",
          category: "pessoal",
          required: true,
          description: "Apenas separação convencional dispensa assinatura do cônjuge (Súmula 332 STJ).",
          forGuarantor: true,
        },
      ];
    case "CAUCAO":
      if (subtype === "IMOVEL") {
        return [
          {
            name: "Matrícula atualizada do imóvel caucionado (até 30 dias)",
            category: "imovel",
            required: true,
            description: "Necessária para averbação da caução e checagem de ônus/bem de família.",
          },
          {
            name: "Comprovante de averbação da caução no Cartório de RI",
            category: "juridico",
            required: true,
            description: "Formaliza a eficácia real perante terceiros (Art. 38, § 1º).",
          },
        ];
      }
      if (subtype === "MOVEL") {
        return [
          {
            name: "Documento/propriedade do bem móvel caucionado",
            category: "imovel",
            required: true,
            description: "Comprova propriedade e inexistência de alienação fiduciária.",
          },
          {
            name: "Registro da caução no RTD",
            category: "juridico",
            required: true,
            description: "Exigência legal para caução de bens móveis (Art. 38, § 1º).",
          },
        ];
      }
      if (subtype === "TITULOS_CDB") {
        return [
          {
            name: "Extrato/comprovante de titularidade dos títulos ou CDB",
            category: "financeiro",
            required: true,
            description: "Confirma saldo e liquidez para vinculação.",
          },
        ];
      }
      return [
        {
          name: "Comprovante de depósito da caução em poupança vinculada",
          category: "financeiro",
          required: true,
          description: "Limitada a 3× o aluguel puro (Art. 38, § 2º da Lei 8.245/91).",
        },
      ];
    case "SEGURO_FIANCA":
      return [
        {
          name: "Proposta / Apólice de seguro-fiança",
          category: "juridico",
          required: true,
          description: "Número da apólice, coberturas e vigência aprovadas pela seguradora.",
        },
        {
          name: "Comprovante da 1ª parcela / adesão do seguro-fiança",
          category: "financeiro",
          required: true,
          description: "Necessário para ativação e liberação das chaves.",
        },
      ];
    case "GARANTIA_DIGITAL":
      return [
        {
          name: "Termo de aprovação da garantidora digital",
          category: "juridico",
          required: true,
          description: "Confirma limite, condições e modalidade de cobrança (boleto ou cartão).",
        },
        {
          name: "Comprovante de pagamento da adesão / 1ª parcela",
          category: "financeiro",
          required: true,
          description: "Confirma ativação junto à garantidora.",
        },
      ];
    case "TITULO_CAPITALIZACAO":
      return [
        {
          name: "Proposta e boleto quitado do título de capitalização",
          category: "financeiro",
          required: true,
          description: "Enquadrado como caução (Res. CNSP 384/2020).",
        },
        {
          name: "Termo de cessão / vinculação ao contrato",
          category: "juridico",
          required: true,
          description: "Vincula o resgate ao término regular da locação.",
        },
      ];
    case "CARTA_FIANCA_BANCARIA":
      return [
        {
          name: "Carta fiança emitida pela instituição financeira",
          category: "juridico",
          required: true,
          description: "Original/PDF assinado com vigência e limite de cobertura.",
        },
      ];
    case "CESSAO_FIDUCIARIA":
      return [
        {
          name: "Instrumento de cessão fiduciária de quotas de fundo",
          category: "juridico",
          required: true,
          description: "Res. CVM 175/2022 — confirmar bloqueio junto ao administrador do fundo.",
        },
      ];
    default:
      return [];
  }
}

export function buildGuaranteeClauseText(
  guarantee: ContractGuaranteeSnapshot | DealGuarantee | null | undefined,
  legacyDeposit?: number,
): string {
  if (!guarantee) {
    if (legacyDeposit && legacyDeposit > 0) {
      return `Nos termos dos arts. 37, I, e 38, § 2º, da Lei nº 8.245/1991, o LOCATÁRIO presta garantia mediante caução em dinheiro no valor de ${formatCurrencyBRL(legacyDeposit)}, a ser mantida em caderneta de poupança vinculada.`;
    }
    return "";
  }
  const amount =
    (guarantee.total_amount_cents ?? 0) > 0
      ? formatCurrencyBRL((guarantee.total_amount_cents ?? 0) / 100)
      : "";
  const providerName =
    "provider_name" in guarantee && guarantee.provider_name
      ? guarantee.provider_name
      : typeof guarantee.details?.provider_name === "string"
        ? guarantee.details.provider_name
        : "";
  const validRange =
    guarantee.valid_from && guarantee.valid_until
      ? `, com vigência de ${formatISODateBR(guarantee.valid_from)} até ${formatISODateBR(guarantee.valid_until)}`
      : guarantee.valid_until
        ? `, com vigência até ${formatISODateBR(guarantee.valid_until)}`
        : guarantee.valid_from
          ? `, com início de vigência em ${formatISODateBR(guarantee.valid_from)}`
          : "";
  const installmentInfo =
    (guarantee.installments ?? 0) > 0 && (guarantee.installment_cents ?? 0) > 0
      ? ` (${guarantee.installments}× de ${formatCurrencyBRL((guarantee.installment_cents ?? 0) / 100)})`
      : "";
  switch (guarantee.type) {
    case "CAUCAO":
      if (guarantee.subtype === "IMOVEL") {
        const reg = typeof guarantee.details?.registration_number === "string" ? guarantee.details.registration_number : "";
        const notary = typeof guarantee.details?.notary_office === "string" ? guarantee.details.notary_office : "";
        return `Nos termos dos arts. 37, I, e 38, § 1º, da Lei nº 8.245/1991, presta-se garantia mediante caução de imóvel${reg ? `, matrícula ${reg}` : ""}${notary ? ` (${notary})` : ""}, a ser averbada à margem do registro imobiliário.`;
      }
      if (guarantee.subtype === "MOVEL") {
        return `Nos termos dos arts. 37, I, e 38, § 1º, da Lei nº 8.245/1991, presta-se garantia mediante caução de bem móvel, a ser registrada no Registro de Títulos e Documentos (RTD).`;
      }
      if (guarantee.subtype === "TITULOS_CDB") {
        return `Nos termos do art. 37, I, da Lei nº 8.245/1991, presta-se garantia mediante caução de títulos/CDB${amount ? ` no valor de ${amount}` : ""}.`;
      }
      {
        const savings = typeof guarantee.details?.savings_account_summary === "string" ? guarantee.details.savings_account_summary : "";
        return `Nos termos dos arts. 37, I, e 38, § 2º, da Lei nº 8.245/1991, presta-se garantia mediante caução em dinheiro${amount ? ` no valor de ${amount}` : ""}, depositada em caderneta de poupança vinculada${savings ? ` (${savings})` : ""} e limitada a 3 (três) meses de aluguel puro.`;
      }
    case "FIADOR":
      return `Nos termos do art. 37, II, da Lei nº 8.245/1991, o(s) FIADOR(ES) qualificado(s) neste instrumento responsabiliza(m)-se solidariamente pelas obrigações locatícias até a efetiva devolução das chaves.`;
    case "SEGURO_FIANCA":
      return `Nos termos do art. 37, III, da Lei nº 8.245/1991, a presente locação é garantida por seguro-fiança locatícia${providerName ? ` contratado junto à ${providerName}` : ""}${guarantee.policy_or_ref ? ` (apólice/proposta ${guarantee.policy_or_ref})` : ""}${installmentInfo}${validRange}.`;
    case "GARANTIA_DIGITAL":
      return `Nos termos do art. 37, II, da Lei nº 8.245/1991, a presente locação é garantida por fiança onerosa/garantia digital${providerName ? ` prestada por ${providerName}` : ""}${guarantee.policy_or_ref ? ` (ref. ${guarantee.policy_or_ref})` : ""}${installmentInfo}${validRange}.`;
    case "TITULO_CAPITALIZACAO":
      return `Nos termos do art. 37, I, da Lei nº 8.245/1991 e da Res. CNSP nº 384/2020, presta-se garantia mediante título de capitalização${providerName ? ` junto à ${providerName}` : ""}${guarantee.policy_or_ref ? ` (ref. ${guarantee.policy_or_ref})` : ""}${amount ? ` no valor de ${amount}` : ""}${validRange}, vinculada ao contrato até a regular devolução do imóvel.`;
    case "CARTA_FIANCA_BANCARIA":
      return `Nos termos do art. 37, II, da Lei nº 8.245/1991, a presente locação é garantida por carta fiança bancária${providerName ? ` emitida por ${providerName}` : ""}${guarantee.policy_or_ref ? ` (nº ${guarantee.policy_or_ref})` : ""}${installmentInfo}${validRange}.`;
    case "CESSAO_FIDUCIARIA":
      return `Nos termos do art. 37, IV, da Lei nº 8.245/1991 e da Res. CVM nº 175/2022, presta-se garantia mediante cessão fiduciária de quotas de fundo de investimento${providerName ? ` administrado por ${providerName}` : ""}${guarantee.policy_or_ref ? ` (ref. ${guarantee.policy_or_ref})` : ""}${amount ? ` no valor de ${amount}` : ""}${validRange}.`;
    case "SEM_GARANTIA":
      return `Nos termos do art. 42 da Lei nº 8.245/1991, a presente locação é celebrada sem garantia locatícia, ficando facultada a cobrança antecipada do aluguel e encargos até o 6º dia útil do mês vincendo.`;
    default:
      return "";
  }
}
