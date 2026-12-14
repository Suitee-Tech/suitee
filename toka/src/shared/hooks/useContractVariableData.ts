import { useEffect, useMemo, useRef, useState } from "react";

import {
  fetchContractOperationalData,
  type ContractOperationalData,
} from "../contracts/contractOperationalData";
import type { Contract } from "../contracts/types";
import { isRentalContractType } from "../contracts/contractSelection";
import type { ApiLead } from "../services/lead.service";
import type { BrokerDTO } from "../services/broker.service";
import type { DealDTO, Signer } from "../services/deal.service";
import type { PropertyDTO } from "../services/property.service";
import { useOptionalAuth } from "../context/AuthContext";
import { usePermissionsContext } from "../context/PermissionsContext";
import { dealService } from "../services/deal.service";
import { propertyService } from "../services/property.service";
import { leadService } from "../services/lead.service";
import { resolveBrokersByIds } from "../utils/brokerLookup";
import { saleBillingPlanService } from "../services/saleBillingPlan.service";
import { settingsService, type CompanySettings } from "../services/settings.service";
import {
  tenantFinancialSettingsService,
  type TenantFinancialSettings,
} from "../services/tenantFinancialSettings.service";
import {
  buildContractVariableData,
  type ContractSalePaymentPlan,
} from "../utils/contractVariableData";

/**
 * Monta os dados de variáveis do contrato a partir do próprio contrato.
 *
 * O editor da esteira digital já montava isso, mas a partir de estado que ele
 * carrega por conta própria (deal aberto, imóvel, leads das partes, corretores).
 * O editor de aditivo está numa tela de contrato, sem esse contexto — daí este
 * hook: parte dos IDs do contrato e carrega o mesmo conjunto.
 *
 * O objetivo é reusar `buildContractVariableData` (a mesma função da esteira) em
 * vez de recriar a montagem. Sem isso os dois editores divergiriam com o tempo,
 * que é exatamente o que o requisito de consistência pede para evitar.
 */
/**
 * Data em `YYYY-MM-DD`.
 *
 * O builder de variáveis monta `new Date(`${valor}T00:00:00Z`).toISOString()`
 * para contrato de locação; com valor vazio isso é `Invalid time value` e
 * derruba a tela inteira. Datas ausentes viram string vazia de forma explícita,
 * e quem consome já trata ausência.
 */
function dateOnly(value?: string | null): string {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
}

export interface ContractVariableOverrides {
  start_date?: string;
  end_date?: string;
  value?: number;
  adjust_index?: string;
  security_deposit?: number;
}

export function useContractVariableData(contract: Contract | null, overrides?: ContractVariableOverrides) {
  const auth = useOptionalAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();
  const authUserRef = useRef(auth?.user);
  authUserRef.current = auth?.user;
  const currentCompany = useMemo(
    () =>
      auth?.companies.find((company) => company.id === auth.user?.current_company_id) ??
      auth?.companies[0] ??
      null,
    [auth?.companies, auth?.user?.current_company_id],
  );
  const canReadFinancial = !permissionsLoading && (can("finance:read") || can("charges:read") || can("charges:write"));
  const canReadCharges = !permissionsLoading && can("charges:read");
  const canInspectRentals = !permissionsLoading && can("rentals:inspect");

  const [deal, setDeal] = useState<DealDTO | null>(null);
  const [property, setProperty] = useState<PropertyDTO | null>(null);
  const [buyerLead, setBuyerLead] = useState<ApiLead | null>(null);
  const [sellerLead, setSellerLead] = useState<ApiLead | null>(null);
  const [brokersById, setBrokersById] = useState<Record<string, BrokerDTO>>({});
  const [ownerLeadsById, setOwnerLeadsById] = useState<Record<string, ApiLead>>({});
  // Dia de vencimento padrão e parâmetros contratuais vêm das configurações da
  // imobiliária, não de números fixos no código.
  const [financialSettings, setFinancialSettings] = useState<TenantFinancialSettings | null>(null);
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);
  const [salePaymentPlan, setSalePaymentPlan] = useState<ContractSalePaymentPlan | null>(null);
  const [operationalData, setOperationalData] = useState<ContractOperationalData>({
    rentalChargeConfig: null,
    utilityAccounts: [],
    entryInspection: null,
    propertyKeys: undefined,
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    settingsService
      .getCompanySettings()
      .then((settings) => {
        if (!cancelled && settings) setCompanySettings(settings);
      })
      .catch(() => {
        if (!cancelled) setCompanySettings(null);
      });
    return () => {
      cancelled = true;
    };
  }, [currentCompany?.id]);

  useEffect(() => {
    let cancelled = false;
    if (!canReadFinancial) {
      setFinancialSettings(null);
      return () => {
        cancelled = true;
      };
    }
    // Falha aqui não pode impedir o preenchimento das outras variáveis: sem a
    // configuração o campo fica vazio, que é melhor do que um valor inventado.
    tenantFinancialSettingsService
      .get()
      .then((settings) => {
        if (cancelled) return;
        setFinancialSettings(settings ?? null);
      })
      .catch(() => {
        if (!cancelled) setFinancialSettings(null);
      });
    return () => {
      cancelled = true;
    };
  }, [canReadFinancial, currentCompany?.id]);

  const contractId = contract?.id ?? "";
  const contractDealId = contract?.deal_id ?? "";
  const contractPropertyId = contract?.property_id ?? "";
  const contractEntryInspectionId = contract?.entry_inspection_id ?? "";
  const contractType = contract?.type ?? "";

  useEffect(() => {
    let cancelled = false;
    const clearEntityData = () => {
      setDeal(null);
      setProperty(null);
      setBuyerLead(null);
      setSellerLead(null);
      setBrokersById({});
      setOwnerLeadsById({});
      setSalePaymentPlan(null);
      setOperationalData({
        rentalChargeConfig: null,
        utilityAccounts: [],
        entryInspection: null,
        propertyKeys: undefined,
      });
    };

    clearEntityData();
    if (!contractId) {
      return () => {
        cancelled = true;
      };
    }

    setLoading(true);
    (async () => {
      try {
        let loadedDeal: DealDTO | null = null;
        if (contractDealId) {
          const dealRes = await dealService.getById(contractDealId).catch(() => null);
          loadedDeal = (dealRes as { data?: { data?: DealDTO } })?.data?.data ?? null;
          if (!cancelled) setDeal(loadedDeal);

          // Os leads são referenciados por `lead_id`/`customer_id` do negócio.
          // Usar o id da PARTE aqui buscava um lead inexistente (404) e deixava
          // as variáveis de comprador/vendedor sem preenchimento.
          const customerLeadId = loadedDeal?.lead_id || loadedDeal?.customer_id;
          if (customerLeadId) {
            const lead = await leadService.getById(customerLeadId).catch(() => null);
            if (!cancelled && lead) setBuyerLead(lead);
          }
          const ownerLeadId = (loadedDeal as { owner_id?: string } | null)?.owner_id;
          let dealOwnerLead: ApiLead | null = null;
          if (ownerLeadId) {
            dealOwnerLead = await leadService.getById(ownerLeadId).catch(() => null);
            if (!cancelled && dealOwnerLead) {
              setSellerLead(dealOwnerLead);
              setOwnerLeadsById((current) => ({ ...current, [ownerLeadId]: dealOwnerLead! }));
            }
          }
        }

        const propertyId = contractPropertyId || loadedDeal?.property_id;
        let loadedProperty: PropertyDTO | null = null;
        if (propertyId) {
          const propRes = await propertyService.getById(propertyId).catch(() => null);
          loadedProperty = propRes?.data?.data ?? null;
          if (!cancelled && loadedProperty) setProperty(loadedProperty);
        }

        const dealOwnerId = (loadedDeal as { owner_id?: string } | null)?.owner_id;
        const propertyOwnerIds = Array.from(
          new Set(
            [
              ...(loadedProperty?.owners?.map((o) => o.id) ?? []),
              loadedProperty?.owner?.id,
            ].filter((id): id is string => Boolean(id && id !== dealOwnerId)),
          ),
        );
        if (propertyOwnerIds.length > 0) {
          const resolvedOwners = await Promise.all(
            propertyOwnerIds.map(async (id) => ({
              id,
              lead: await leadService.getById(id).catch(() => null),
            })),
          );
          if (!cancelled) {
            const nextOwnersMap: Record<string, ApiLead> = {};
            let firstResolvedOwner: ApiLead | null = null;
            for (const entry of resolvedOwners) {
              if (entry.lead) {
                nextOwnersMap[entry.id] = entry.lead;
                if (!firstResolvedOwner) firstResolvedOwner = entry.lead;
              }
            }
            if (Object.keys(nextOwnersMap).length > 0) {
              setOwnerLeadsById((current) => ({ ...current, ...nextOwnersMap }));
              if (!dealOwnerId && firstResolvedOwner) {
                setSellerLead((current) => current ?? firstResolvedOwner);
              }
            }
          }
        }

        const brokerIds = new Set<string>();
        if (loadedDeal?.broker_id) brokerIds.add(loadedDeal.broker_id);
        if (loadedProperty?.broker?.id) brokerIds.add(loadedProperty.broker.id);
        for (const participation of loadedDeal?.broker_participations ?? []) {
          if (participation?.broker_id) brokerIds.add(participation.broker_id);
        }
        for (const capBroker of loadedProperty?.capturing_brokers ?? []) {
          if (capBroker?.id) brokerIds.add(capBroker.id);
        }
        const loadedBrokers = await resolveBrokersByIds(brokerIds);
        const me = authUserRef.current;
        if (me?.id && brokerIds.has(me.id)) {
          const mePhone = ((me as { phone?: string } | null)?.phone ?? "").trim();
          const meEmail = (me.email ?? "").trim();
          const existingMe = loadedBrokers[me.id];
          loadedBrokers[me.id] = existingMe
            ? {
                ...existingMe,
                email: existingMe.email || meEmail || undefined,
                phone: existingMe.phone || mePhone || undefined,
              }
            : {
                id: me.id,
                name: me.fullname || me.email || "Você",
                role: me.role || "corretor",
                email: meEmail || undefined,
                phone: mePhone || undefined,
                avatar: me.avatar_url || "",
                active: true,
                tenant_id: "",
                created_at: "",
                updated_at: "",
              };
        }
        if (!cancelled) setBrokersById(loadedBrokers);

        const isSaleContract =
          loadedDeal?.type === "SALE" ||
          contractType === "SALE" ||
          contractType === "venda";
        if (isSaleContract && canReadFinancial) {
          const committedPlan = await saleBillingPlanService
            .getByContractId(contractId)
            .catch(() => null);
          const resolvedPlan =
            committedPlan ??
            (contractDealId
              ? await saleBillingPlanService.getDraft(contractDealId).catch(() => null)
              : null);
          if (!cancelled) setSalePaymentPlan(resolvedPlan);
        } else if (!cancelled) {
          setSalePaymentPlan(null);
        }

        const isRentalContract =
          isRentalContractType(loadedDeal?.type) ||
          isRentalContractType(contractType);
        const opData = await fetchContractOperationalData({
          contractId,
          entryInspectionId: contractEntryInspectionId,
          propertyId,
          isRentalDeal: isRentalContract,
          canReadCharges,
          canInspectRentals,
        });
        if (!cancelled) setOperationalData(opData);
      } catch {
        if (!cancelled) clearEntityData();
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    contractId,
    contractDealId,
    contractPropertyId,
    contractEntryInspectionId,
    contractType,
    canReadFinancial,
    canReadCharges,
    canInspectRentals,
  ]);

  const effectiveDefaultDueDay = financialSettings?.default_due_day
    ? Math.min(28, Math.max(1, financialSettings.default_due_day))
    : Number.NaN;

  const contractSigners = useMemo<Signer[]>(() => {
    if (deal?.signers?.length) return deal.signers;
    return (contract?.signatories ?? []).map((sig) => ({
      id: sig.id,
      name: sig.name,
      email: sig.email,
      role: sig.role,
      status: sig.signed_at ? "SIGNED" : "PENDING",
      signed_at: sig.signed_at,
      is_required: true,
    }));
  }, [deal?.signers, contract?.signatories]);

  const effectiveContract = useMemo<Contract | null>(() => {
    if (!contract) return null;
    if (!overrides) return contract;
    return {
      ...contract,
      ...(overrides.start_date ? { start_date: overrides.start_date } : {}),
      ...(overrides.end_date ? { end_date: overrides.end_date } : {}),
      ...(overrides.value && overrides.value > 0 ? { value: overrides.value } : {}),
      ...(overrides.adjust_index?.trim() ? { adjust_index: overrides.adjust_index.trim() } : {}),
      ...(overrides.security_deposit && overrides.security_deposit > 0
        ? { security_deposit: overrides.security_deposit }
        : {}),
    };
  }, [contract, overrides]);

  const variableData = useMemo(
    () =>
      buildContractVariableData({
        dealDetails: deal,
        property,
        signers: contractSigners,
        buyerLead,
        sellerLead,
        brokersById,
        ownerLeadsById,
        rentalStartDate:
          dateOnly(overrides?.start_date) ||
          dateOnly(operationalData.rentalChargeConfig?.start_date) ||
          dateOnly(effectiveContract?.start_date),
        rentalEndDate:
          dateOnly(overrides?.end_date) ||
          dateOnly(operationalData.rentalChargeConfig?.end_date) ||
          dateOnly(effectiveContract?.end_date),
        computedEndDate:
          dateOnly(overrides?.end_date) ||
          dateOnly(operationalData.rentalChargeConfig?.end_date) ||
          dateOnly(effectiveContract?.end_date),
        firstChargeDate:
          dateOnly(operationalData.rentalChargeConfig?.first_charge_date) ||
          dateOnly(effectiveContract?.start_date),
        firstChargeType: operationalData.rentalChargeConfig?.first_charge_type || "same_month_pro_rata",
        // NaN é tratado explicitamente como ausência de configuração para não
        // gerar vencimento fictício.
        defaultDueDay:
          operationalData.rentalChargeConfig?.default_due_day && operationalData.rentalChargeConfig.default_due_day > 0
            ? operationalData.rentalChargeConfig.default_due_day
            : effectiveDefaultDueDay,
        contract: effectiveContract,
        preferContractDates: true,
        company: currentCompany,
        companySettings,
        saleBillingDraft: salePaymentPlan,
        financialDefaults: financialSettings,
        defaultCommissionPct: effectiveContract?.commission_pct || undefined,
        rentalChargeConfig: operationalData.rentalChargeConfig,
        utilityAccounts: operationalData.utilityAccounts,
        entryInspection: operationalData.entryInspection,
        propertyKeys: operationalData.propertyKeys,
      }),
    [
      deal,
      property,
      contractSigners,
      buyerLead,
      sellerLead,
      brokersById,
      ownerLeadsById,
      effectiveContract,
      overrides?.start_date,
      overrides?.end_date,
      effectiveDefaultDueDay,
      currentCompany,
      companySettings,
      salePaymentPlan,
      financialSettings,
      operationalData,
    ],
  );

  return { data: variableData, loading, deal, property };
}
