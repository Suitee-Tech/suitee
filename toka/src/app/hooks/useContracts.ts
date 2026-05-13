import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { contractService } from "../services/contract.service";
import { chargeService, type CreateChargeDTO, type MarkPaidDTO } from "../services/charge.service";
import { transferService, type CreateTransferDTO } from "../services/transfer.service";
import {
  contractsKeys,
  fetchContractCharges,
  fetchContractTransfers,
  fetchContractsList,
} from "../queries/contracts";
import { Contract } from "../types";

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

export function useMarkChargePaidMutation(contractId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ chargeId, data }: { chargeId: string; data: MarkPaidDTO }) =>
      chargeService.markPaid(chargeId, data),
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

export interface AdjustContractInput {
  value: number;
  adjust_index: string;
  next_adjustment: string;
}

export function useAdjustContractMutation() {
  const qc = useQueryClient();
  return useMutation<Contract, Error, { id: string; data: AdjustContractInput }>({
    mutationFn: ({ id, data }) =>
      contractService.update(id, {
        value: data.value,
        adjust_index: data.adjust_index,
        next_adjustment: data.next_adjustment,
      } as any),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: contractsKeys.list() });
      toast.success("Reajuste aplicado com sucesso");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message ?? "Não foi possível aplicar o reajuste");
    },
  });
}
