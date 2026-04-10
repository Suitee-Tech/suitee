import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { contractService, CreateContractRequest, Contract } from "../../../app/services/contract.service";
import { documentService, DocumentDTO, ContractDocument, DocumentCategory, DocumentStatus } from "../../../app/services/document.service";
import { useAuth } from "../../../app/context/AuthContext";
import { toast } from "sonner";
import { unwrapApiData } from "../../../lib/axios";
import { useDeals } from "../../deals/api/useDeals";
import { useProperties } from "../../properties/api/useProperties";
import { dealService } from "../../../app/services/deal.service";

export const mapDocDTO = (d: DocumentDTO): ContractDocument => ({
  id: d.id,
  contractId: d.contract_id || '',
  name: d.name,
  category: d.category as DocumentCategory,
  fileType: d.file_type,
  fileSize: d.file_size,
  uploadDate: d.upload_date,
  uploadedBy: d.uploaded_by,
  status: (d.status === 'pendente' ? 'pendente_assinatura' : d.status) as DocumentStatus,
  signers: (d.signers || []).map(s => ({ ...s, signedAt: s.signed_at })),
  expiresAt: d.expires_at,
  notes: d.notes,
});

export const useContracts = () => {
  const { currentCompany, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const { moveDeal } = useDeals();
  const { updatePropertyStatus } = useProperties();

  const contractsQuery = useQuery({
    queryKey: ["contracts", currentCompany?.id],
    queryFn: async () => {
      const response = await contractService.getAll();
      return Array.isArray(response) ? response : [];
    },
    enabled: !!currentCompany?.id && isAuthenticated,
    staleTime: 1000 * 60 * 5,
  });

  const documentsQuery = useQuery({
    queryKey: ["documents", currentCompany?.id],
    queryFn: async () => {
      const res = await documentService.getAll();
      const raw = unwrapApiData<DocumentDTO[]>(res);
      return Array.isArray(raw) ? raw.map(mapDocDTO) : [];
    },
    enabled: !!currentCompany?.id && isAuthenticated,
    staleTime: 1000 * 60 * 5,
  });

  const addContractMutation = useMutation({
    mutationFn: async (contractData: CreateContractRequest) => {
      const newApiContract = await contractService.create(contractData);
      
      if (contractData.property_id) {
        try {
          await updatePropertyStatus(
            contractData.property_id,
            contractData.type === 'venda' || contractData.type === 'SALE' ? 'Vendido' : 'Alugado'
          );
        } catch (e) {
          console.error("Failed to update property status via addContractMutation");
        }
      }
      return newApiContract;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      toast.success("Contrato criado com sucesso!");
    },
    onError: () => toast.error("Erro ao criar contrato.")
  });

  const createContractFromDealMutation = useMutation({
    mutationFn: async ({ dealId, data }: { dealId: string; data?: any }) => {
      const response = await dealService.getById(dealId);
      const deal = unwrapApiData<any>(response);
      if (!deal) throw new Error("Deal not found");

      const signers = deal.signers || [];
      const commissionPct = deal.commission || 6;
      const dealValue = deal.value || 0;
      const propertyId = deal.property_id;
      const clientId = deal.customer_id;

      const contractData = data || {
        deal_id: dealId,
        property_id: propertyId,
        client: clientId,
        value: dealValue,
        type: deal.type === 'SALE' ? 'venda' : 'locacao',
        signatories: signers.map((s: any) => ({
          id: s.id,
          name: s.name,
          email: s.email,
          role: s.role.toLowerCase(),
          status: 'PENDING'
        })),
        content: `Contrato de ${deal.type === 'SALE' ? 'Venda e Compra' : 'Locação'} referente ao imóvel...`,
        start_date: new Date().toISOString(),
        commission_pct: commissionPct,
        status: 'ACTIVE'
      };

      const newApiContract = await contractService.create(contractData as any);
      
      try {
        await moveDeal(dealId, 'Concluído');
      } catch (e) {
        console.error("Failed to move deal via createContractFromDealMutation");
      }

      if (deal.property_id) {
        try {
          await updatePropertyStatus(
            deal.property_id,
            deal.type === 'SALE' ? 'Vendido' : 'Alugado'
          );
        } catch (e) {
          console.error("Failed to update property via createContractFromDealMutation");
        }
      }

      return newApiContract;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      toast.success("Contrato gerado com sucesso! Financeiro será gerado automaticamente ao assinar.");
    },
    onError: () => toast.error("Erro ao gerar contrato a partir do negócio.")
  });

  const fetchDocumentsByContract = async (contractId: string): Promise<ContractDocument[]> => {
    try {
      const res = await documentService.getByContract(contractId);
      const raw = unwrapApiData<DocumentDTO[]>(res) ?? [];
      const mapped = raw.map(mapDocDTO);
      
      // Update cache
      queryClient.setQueryData(["documents", currentCompany?.id], (old: ContractDocument[] | undefined) => {
        if (!old) return mapped;
        const otherDocs = old.filter(d => d.contractId !== contractId);
        return [...otherDocs, ...mapped];
      });
      
      return mapped;
    } catch (error) {
      console.error("Erro ao buscar documentos:", error);
      return [];
    }
  };

  return {
    contracts: contractsQuery.data || [],
    documents: documentsQuery.data || [],
    isLoadingContracts: contractsQuery.isLoading,
    isLoadingDocuments: documentsQuery.isLoading,
    isErrorContracts: contractsQuery.isError,
    createContract: async (contractData: CreateContractRequest) => { await addContractMutation.mutateAsync(contractData) },
    createContractFromDeal: async (dealId: string, data?: any) => { await createContractFromDealMutation.mutateAsync({ dealId, data }) },
    fetchDocumentsByContract,
    refetchContracts: contractsQuery.refetch,
    refetchDocuments: documentsQuery.refetch,
  };
};
