import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { contractService } from "../services/contract.service";
import { chargeService, type CreateChargeDTO, type MarkPaidDTO } from "../services/charge.service";
import { transferService, type CreateTransferDTO } from "../services/transfer.service";
import { rentalChargeConfigService } from "../services/rentalChargeConfig.service";
import {
  utilityAccountService,
  type CreateUtilityAccountDTO,
  type UpdateUtilityAccountDTO,
} from "../services/utilityAccount.service";
import {
  reminderRuleService,
  type CreateReminderRuleDTO,
  type UpdateReminderRuleDTO,
} from "../services/reminderRule.service";
import {
  contractsKeys,
  fetchContractCharges,
  fetchContractTransfers,
  fetchContractsList,
} from "../contracts/queries";
import type { Contract } from "../contracts/types";
import type { CreateRentalChargeConfigDTO, UpdateRentalChargeConfigDTO } from "../rentals/types";

export function useContractsListQuery() {
  return useQuery({
    queryKey: contractsKeys.list(),
    queryFn: fetchContractsList,
    staleTime: 30_000,
  });
}

export function useContractChargesQuery(contractId: string | null | undefined) {
  return useQuery({
    queryKey: contractsKeys.charges(contractId ?? ""),
    queryFn: () => fetchContractCharges(contractId!),
    enabled: Boolean(contractId),
    staleTime: 30_000,
  });
}

export function useContractTransfersQuery(contractId: string | null | undefined) {
  return useQuery({
    queryKey: contractsKeys.transfers(contractId ?? ""),
    queryFn: () => fetchContractTransfers(contractId!),
    enabled: Boolean(contractId),
    staleTime: 30_000,
  });
}

export function useNotifyChargeMutation() {
  return useMutation({
    mutationFn: (chargeId: string) => chargeService.notify(chargeId),
    onSuccess: (res) => {
      const channels = res?.data?.channels_sent ?? [];
      const skipped = res?.data?.skipped ?? [];
      if (channels.length > 0) {
        toast.success(`Lembrete enviado (${channels.join(", ")})`);
      }
      if (skipped.length > 0) {
        toast.message("Algumas vias não foram usadas", { description: skipped.join("; ") });
      }
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível enviar o lembrete");
    },
  });
}

export function useMarkChargePaidMutation(contractId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ chargeId, data }: { chargeId: string; data: MarkPaidDTO }) => chargeService.markPaid(chargeId, data),
    onSuccess: () => {
      if (contractId) qc.invalidateQueries({ queryKey: contractsKeys.charges(contractId) });
      toast.success("Cobrança marcada como paga");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível dar baixa nesta cobrança");
    },
  });
}

export function useCreateChargeMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateChargeDTO) => chargeService.create(data),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: contractsKeys.charges(vars.contract_id) });
      toast.success("Cobrança criada com sucesso");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível criar a cobrança");
    },
  });
}

export function useCreateTransferMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateTransferDTO) => transferService.create(data),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: contractsKeys.transfers(vars.contract_id) });
      toast.success("Repasse gerado com sucesso");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível gerar o repasse");
    },
  });
}

export function useApproveTransferMutation(contractId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (transferId: string) => transferService.approve(transferId),
    onSuccess: () => {
      if (contractId) qc.invalidateQueries({ queryKey: contractsKeys.transfers(contractId) });
      toast.success("Repasse aprovado");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível aprovar o repasse");
    },
  });
}

export function useProcessTransferMutation(contractId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (transferId: string) => transferService.process(transferId),
    onSuccess: () => {
      if (contractId) qc.invalidateQueries({ queryKey: contractsKeys.transfers(contractId) });
      toast.success("Repasse processado");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível processar o repasse");
    },
  });
}

export const rentalChargeConfigKey = (contractId: string) => ["contracts", contractId, "rental-charge-config"] as const;

export function useRentalChargeConfigQuery(contractId: string | null | undefined) {
  return useQuery({
    queryKey: rentalChargeConfigKey(contractId ?? ""),
    queryFn: () => rentalChargeConfigService.getByContractId(contractId!),
    enabled: Boolean(contractId),
    staleTime: 30_000,
  });
}

export function useCreateRentalChargeConfigMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateRentalChargeConfigDTO) => rentalChargeConfigService.create(data),
    onSuccess: (res, vars) => {
      qc.invalidateQueries({ queryKey: rentalChargeConfigKey(vars.contract_id) });
      qc.invalidateQueries({ queryKey: contractsKeys.charges(vars.contract_id) });
      toast.success(`Configuração salva. ${res.charges_created} cobranças geradas.`);
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível salvar a configuração");
    },
  });
}

export function useUpdateRentalChargeConfigMutation(contractId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateRentalChargeConfigDTO }) => rentalChargeConfigService.update(id, data),
    onSuccess: () => {
      if (contractId) {
        qc.invalidateQueries({ queryKey: rentalChargeConfigKey(contractId) });
        qc.invalidateQueries({ queryKey: contractsKeys.charges(contractId) });
      }
      toast.success("Configuração atualizada");
    },
    onError: (error: any) => {
      const msg = error?.response?.data?.message;
      if (msg === "first charge already paid") {
        toast.error("Não é possível editar: a primeira cobrança já foi paga.");
        return;
      }
      toast.error(msg ?? "Não foi possível atualizar a configuração");
    },
  });
}

export function useGenerateRentalChargesMutation(contractId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (configId: string) => rentalChargeConfigService.generateCharges(configId),
    onSuccess: (res) => {
      if (contractId) qc.invalidateQueries({ queryKey: contractsKeys.charges(contractId) });
      toast.success(`${res.charges_created} cobranças geradas`);
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível gerar cobranças");
    },
  });
}

export const utilityAccountsKey = (contractId: string) => ["contracts", contractId, "utility-accounts"] as const;

export function useUtilityAccountsQuery(contractId: string | null | undefined) {
  return useQuery({
    queryKey: utilityAccountsKey(contractId ?? ""),
    queryFn: () => utilityAccountService.list(contractId!),
    enabled: Boolean(contractId),
    staleTime: 30_000,
  });
}

export function useCreateUtilityAccountMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateUtilityAccountDTO) => utilityAccountService.create(data),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: utilityAccountsKey(vars.contract_id) });
      toast.success("Conta vinculada com sucesso");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível vincular a conta");
    },
  });
}

export function useUpdateUtilityAccountMutation(contractId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateUtilityAccountDTO }) => utilityAccountService.update(id, data),
    onSuccess: () => {
      if (contractId) qc.invalidateQueries({ queryKey: utilityAccountsKey(contractId) });
      toast.success("Conta atualizada");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível atualizar a conta");
    },
  });
}

export function useDeleteUtilityAccountMutation(contractId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => utilityAccountService.remove(id),
    onSuccess: () => {
      if (contractId) qc.invalidateQueries({ queryKey: utilityAccountsKey(contractId) });
      toast.success("Conta removida");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível remover a conta");
    },
  });
}

export const reminderRulesKey = () => ["reminder-rules"] as const;

export function useReminderRulesQuery() {
  return useQuery({
    queryKey: reminderRulesKey(),
    queryFn: () => reminderRuleService.list(),
    staleTime: 30_000,
  });
}

export function useCreateReminderRuleMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateReminderRuleDTO) => reminderRuleService.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: reminderRulesKey() });
      toast.success("Regra criada");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível criar a regra");
    },
  });
}

export function useUpdateReminderRuleMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateReminderRuleDTO }) => reminderRuleService.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: reminderRulesKey() });
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível atualizar a regra");
    },
  });
}

export function useDeleteReminderRuleMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => reminderRuleService.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: reminderRulesKey() });
      toast.success("Regra removida");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível remover a regra");
    },
  });
}

export function useRunReminderRulesNowMutation() {
  return useMutation({
    mutationFn: () => reminderRuleService.runNow(),
    onSuccess: (res) => {
      toast.success(`Régua avaliada: ${res.notifies_sent} envios, ${res.notify_skipped} pulos`);
      if (res.errors && res.errors.length > 0) {
        toast.message("Erros durante a execução", { description: res.errors.slice(0, 3).join("; ") });
      }
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível executar a régua");
    },
  });
}

export function useTerminateContractMutation() {
  const qc = useQueryClient();
  return useMutation<Contract, Error, { id: string; reason?: string }>({
    mutationFn: ({ id }) => contractService.update(id, { status: "TERMINATED" } as any),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: contractsKeys.list() });
      toast.success("Contrato encerrado");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível encerrar o contrato");
    },
  });
}

export interface AdjustContractInput {
  value: number;
  adjust_index: string;
  next_adjustment: string;
}

export function useAdjustContractMutation() {
  const qc = useQueryClient();
  return useMutation<Contract, Error, { id: string; data: AdjustContractInput }>({
    mutationFn: ({ id, data }) =>
      contractService.update(
        id,
        {
          value: data.value,
          adjust_index: data.adjust_index,
          next_adjustment: data.next_adjustment,
        } as any,
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: contractsKeys.list() });
      toast.success("Reajuste aplicado com sucesso");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível aplicar o reajuste");
    },
  });
}

