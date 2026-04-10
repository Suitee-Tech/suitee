import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { transactionService, TransactionDTO, CreateTransactionDTO, UpdateTransactionDTO } from "../../../app/services/transaction.service";
import { chargeService, CreateChargeDTO, MarkPaidDTO } from "../../../app/services/charge.service";
import { transferService, CreateTransferDTO } from "../../../app/services/transfer.service";
import { collectionService, CreateCollectionDTO, UpdateCollectionDTO, AddActionDTO } from "../../../app/services/collection.service";
import { Transaction, Charge, OwnerTransfer, Collection } from "../../../app/data";
import { useAuth } from "../../../app/context/AuthContext";
import { toast } from "sonner";
import { unwrapApiData } from "../../../lib/axios";

export const mapTransactionDtoToTransaction = (dto: TransactionDTO): Transaction => ({
  id: dto.id,
  contractId: dto.contract_id,
  type: dto.type,
  description: dto.description,
  value: dto.value,
  date: dto.date,
  status: dto.status,
  dueDate: dto.due_date,
  paymentDate: dto.payment_date,
  paymentMethod: dto.payment_method,
  category: dto.category,
  month: dto.month,
  grossValue: dto.gross_value,
  adminFee: dto.admin_fee,
  maintenanceDeductions: dto.maintenance_deductions,
  utilityDeductions: dto.utility_deductions,
});

export const useFinancial = () => {
  const { currentCompany, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();

  const enabled = !!currentCompany?.id && isAuthenticated;

  // Transactions
  const transactionsQuery = useQuery({
    queryKey: ["transactions", currentCompany?.id],
    queryFn: async () => {
      const response = await transactionService.getAll();
      const data = unwrapApiData<TransactionDTO[]>(response);
      return Array.isArray(data) ? data.map(mapTransactionDtoToTransaction) : [];
    },
    enabled,
    staleTime: 1000 * 60 * 5,
  });

  const addTransactionMutation = useMutation({
    mutationFn: async (t: Transaction) => {
      const dto: CreateTransactionDTO = {
        contract_id: t.contractId,
        type: t.type,
        description: t.description,
        value: t.value,
        date: t.date,
        status: t.status,
        due_date: t.dueDate,
        payment_date: t.paymentDate,
        payment_method: t.paymentMethod,
        category: t.category,
        month: t.month,
        gross_value: t.grossValue,
        admin_fee: t.adminFee,
        maintenance_deductions: t.maintenanceDeductions,
        utility_deductions: t.utilityDeductions,
      };
      const response = await transactionService.create(dto);
      return mapTransactionDtoToTransaction(unwrapApiData<TransactionDTO>(response));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      toast.success("Transação criada com sucesso!");
    },
    onError: () => toast.error("Erro ao criar transação.")
  });

  const updateTransactionMutation = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<Transaction> }) => {
      const dto: UpdateTransactionDTO = {};
      if (updates.type !== undefined) dto.type = updates.type;
      if (updates.description !== undefined) dto.description = updates.description;
      if (updates.value !== undefined) dto.value = updates.value;
      if (updates.date !== undefined) dto.date = updates.date;
      if (updates.status !== undefined) dto.status = updates.status;
      if (updates.dueDate !== undefined) dto.due_date = updates.dueDate;
      if (updates.paymentDate !== undefined) dto.payment_date = updates.paymentDate;
      if (updates.paymentMethod !== undefined) dto.payment_method = updates.paymentMethod;
      if (updates.category !== undefined) dto.category = updates.category;

      const response = await transactionService.update(id, dto);
      return mapTransactionDtoToTransaction(unwrapApiData<TransactionDTO>(response));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      toast.success("Transação atualizada!");
    },
    onError: () => toast.error("Erro ao atualizar transação.")
  });

  const deleteTransactionMutation = useMutation({
    mutationFn: async (id: string) => {
      await transactionService.delete(id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      toast.success("Transação excluída.");
    },
    onError: () => toast.error("Erro ao excluir transação.")
  });

  // Charges
  const chargesQuery = useQuery({
    queryKey: ["charges", currentCompany?.id],
    queryFn: async () => {
      const response = await chargeService.getAll();
      const data = unwrapApiData<Charge[]>(response);
      return Array.isArray(data) ? data : [];
    },
    enabled,
    staleTime: 1000 * 60 * 5,
  });

  const overdueChargesQuery = useQuery({
    queryKey: ["overdueCharges", currentCompany?.id],
    queryFn: async () => {
      const response = await chargeService.getOverdue();
      const data = unwrapApiData<Charge[]>(response);
      return Array.isArray(data) ? data : [];
    },
    enabled,
    staleTime: 1000 * 60 * 5,
  });

  const addChargeMutation = useMutation({
    mutationFn: async (data: CreateChargeDTO) => {
      const response = await chargeService.create(data);
      return unwrapApiData<Charge>(response);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["charges"] });
      queryClient.invalidateQueries({ queryKey: ["overdueCharges"] });
      toast.success("Cobrança criada com sucesso!");
    },
    onError: () => toast.error("Erro ao criar cobrança.")
  });

  const markChargePaidMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: MarkPaidDTO }) => {
      const response = await chargeService.markPaid(id, data);
      return unwrapApiData<Charge>(response);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["charges"] });
      queryClient.invalidateQueries({ queryKey: ["overdueCharges"] });
      toast.success("Pagamento registrado!");
    },
    onError: () => toast.error("Erro ao registrar pagamento.")
  });

  // Transfers
  const transfersQuery = useQuery({
    queryKey: ["transfers", currentCompany?.id],
    queryFn: async () => {
      const response = await transferService.getAll();
      const data = unwrapApiData<OwnerTransfer[]>(response);
      return Array.isArray(data) ? data : [];
    },
    enabled,
    staleTime: 1000 * 60 * 5,
  });

  const addTransferMutation = useMutation({
    mutationFn: async (data: CreateTransferDTO) => {
      const response = await transferService.create(data);
      return unwrapApiData<OwnerTransfer>(response);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transfers"] });
      toast.success("Repasse criado com sucesso!");
    },
    onError: () => toast.error("Erro ao criar repasse.")
  });

  const approveTransferMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await transferService.approve(id);
      return unwrapApiData<OwnerTransfer>(response);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transfers"] });
      toast.success("Repasse aprovado!");
    },
    onError: () => toast.error("Erro ao aprovar repasse.")
  });

  const processTransferMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await transferService.process(id);
      return unwrapApiData<OwnerTransfer>(response);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transfers"] });
      toast.success("Repasse processado!");
    },
    onError: () => toast.error("Erro ao processar repasse.")
  });

  // Collections
  const collectionsQuery = useQuery({
    queryKey: ["collections", currentCompany?.id],
    queryFn: async () => {
      const response = await collectionService.getAll();
      const data = unwrapApiData<Collection[]>(response);
      return Array.isArray(data) ? data : [];
    },
    enabled,
    staleTime: 1000 * 60 * 5,
  });

  const addCollectionMutation = useMutation({
    mutationFn: async (data: CreateCollectionDTO) => {
      const response = await collectionService.create(data);
      return unwrapApiData<Collection>(response);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["collections"] });
      toast.success("Caso de inadimplência criado!");
    },
    onError: () => toast.error("Erro ao criar caso de inadimplência.")
  });

  const updateCollectionMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: UpdateCollectionDTO }) => {
      const response = await collectionService.update(id, data);
      return unwrapApiData<Collection>(response);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["collections"] });
      toast.success("Inadimplência atualizada!");
    },
    onError: () => toast.error("Erro ao atualizar inadimplência.")
  });

  const addCollectionActionMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: AddActionDTO }) => {
      const response = await collectionService.addAction(id, data);
      return unwrapApiData<Collection>(response);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["collections"] });
      toast.success("Ação registrada!");
    },
    onError: () => toast.error("Erro ao registrar ação na inadimplência.")
  });

  const processDelinquencyMutation = useMutation({
    mutationFn: async () => {
      const response = await collectionService.processDelinquency();
      return unwrapApiData<any>(response);
    },
    onSuccess: (result) => {
      if (result && (result.collections_created > 0 || result.collections_updated > 0)) {
        queryClient.invalidateQueries({ queryKey: ["collections"] });
      }
    },
    onError: () => toast.error("Erro ao processar inadimplências em lote.")
  });

  return {
    transactions: transactionsQuery.data || [],
    charges: chargesQuery.data || [],
    overdueCharges: overdueChargesQuery.data || [],
    transfers: transfersQuery.data || [],
    collections: collectionsQuery.data || [],

    isLoadingTransactions: transactionsQuery.isLoading,
    isLoadingCharges: chargesQuery.isLoading,
    isLoadingOverdueCharges: overdueChargesQuery.isLoading,
    isLoadingTransfers: transfersQuery.isLoading,
    isLoadingCollections: collectionsQuery.isLoading,

    addTransaction: async (t: Transaction) => { await addTransactionMutation.mutateAsync(t) },
    updateTransaction: async (id: string, updates: Partial<Transaction>) => { await updateTransactionMutation.mutateAsync({ id, updates }) },
    deleteTransaction: async (id: string) => { await deleteTransactionMutation.mutateAsync(id) },

    addCharge: async (data: CreateChargeDTO) => { await addChargeMutation.mutateAsync(data) },
    markChargePaid: async (id: string, data: MarkPaidDTO) => { await markChargePaidMutation.mutateAsync({ id, data }) },

    addTransfer: async (data: CreateTransferDTO) => { await addTransferMutation.mutateAsync(data) },
    approveTransfer: async (id: string) => { await approveTransferMutation.mutateAsync(id) },
    processTransfer: async (id: string) => { await processTransferMutation.mutateAsync(id) },

    addCollection: async (data: CreateCollectionDTO) => { await addCollectionMutation.mutateAsync(data) },
    updateCollection: async (id: string, data: UpdateCollectionDTO) => { await updateCollectionMutation.mutateAsync({ id, data }) },
    addCollectionAction: async (id: string, data: AddActionDTO) => { await addCollectionActionMutation.mutateAsync({ id, data }) },
    processDelinquency: async () => { return await processDelinquencyMutation.mutateAsync() },

    refetchTransactions: transactionsQuery.refetch,
    refetchCharges: chargesQuery.refetch,
    refetchOverdueCharges: overdueChargesQuery.refetch,
    refetchTransfers: transfersQuery.refetch,
    refetchCollections: collectionsQuery.refetch,
  };
};
