
export interface ContractVariable {
 key: string;
 label: string;
 category: 'Pessoas' | 'Imóvel' | 'Negócio' | 'Negociação' | 'Financeiro' | 'Contrato' | 'Data';
 description?: string;
}

export const CONTRACT_VARIABLES: ContractVariable[] = [
 // Pessoas - Comprador
 { key: 'buyer_name', label: 'Nome do Comprador', category: 'Pessoas' },
 { key: 'buyer_document', label: 'CPF/CNPJ do Comprador', category: 'Pessoas' },
 { key: 'buyer_email', label: 'Email do Comprador', category: 'Pessoas' },
 { key: 'buyer_phone', label: 'Telefone do Comprador', category: 'Pessoas' },
 { key: 'buyer_address', label: 'Endereço do Comprador', category: 'Pessoas' },

 { key: 'tenant_name', label: 'Nome do Inquilino', category: 'Pessoas' },
 { key: 'tenant_document', label: 'CPF/CNPJ do Inquilino', category: 'Pessoas' },
 { key: 'tenant_email', label: 'Email do Inquilino', category: 'Pessoas' },
 { key: 'tenant_phone', label: 'Telefone do Inquilino', category: 'Pessoas' },
 { key: 'tenant_address', label: 'Endereço do Inquilino', category: 'Pessoas' },
 
 // Pessoas - Vendedor
 { key: 'seller_name', label: 'Nome do Vendedor', category: 'Pessoas' },
 { key: 'seller_document', label: 'CPF/CNPJ do Vendedor', category: 'Pessoas' },
 { key: 'seller_email', label: 'Email do Vendedor', category: 'Pessoas' },
 { key: 'seller_phone', label: 'Telefone do Vendedor', category: 'Pessoas' },
 { key: 'seller_address', label: 'Endereço do Vendedor', category: 'Pessoas' },

 { key: 'landlord_name', label: 'Nome do Proprietário (Locador)', category: 'Pessoas' },
 { key: 'landlord_document', label: 'CPF/CNPJ do Proprietário (Locador)', category: 'Pessoas' },
 { key: 'landlord_email', label: 'Email do Proprietário (Locador)', category: 'Pessoas' },
 { key: 'landlord_phone', label: 'Telefone do Proprietário (Locador)', category: 'Pessoas' },
 { key: 'landlord_address', label: 'Endereço do Proprietário (Locador)', category: 'Pessoas' },

 // Imóvel
 { key: 'property_title', label: 'Título do Imóvel', category: 'Imóvel' },
 { key: 'property_display_id', label: 'Código do Imóvel', category: 'Imóvel' },
 { key: 'property_address', label: 'Endereço Completo do Imóvel', category: 'Imóvel' },
 { key: 'property_street', label: 'Rua do Imóvel', category: 'Imóvel' },
 { key: 'property_number', label: 'Número do Imóvel', category: 'Imóvel' },
 { key: 'property_complement', label: 'Complemento do Imóvel', category: 'Imóvel' },
 { key: 'property_neighborhood', label: 'Bairro do Imóvel', category: 'Imóvel' },
 { key: 'property_city', label: 'Cidade do Imóvel', category: 'Imóvel' },
 { key: 'property_state', label: 'Estado do Imóvel', category: 'Imóvel' },
 { key: 'property_zip', label: 'CEP do Imóvel', category: 'Imóvel' },
 { key: 'property_registration', label: 'Matrícula do Imóvel', category: 'Imóvel' },
 { key: 'property_area', label: 'Área Total', category: 'Imóvel' },
 { key: 'property_rooms', label: 'Número de Quartos', category: 'Imóvel' },
 { key: 'property_type', label: 'Tipo do Imóvel', category: 'Imóvel' },
 { key: 'property_listing_type', label: 'Tipo de Anúncio (Venda/Locação)', category: 'Imóvel' },
 { key: 'property_sale_price', label: 'Preço de Venda do Imóvel', category: 'Imóvel' },
 { key: 'property_rent_price', label: 'Preço de Locação do Imóvel', category: 'Imóvel' },
 { key: 'property_condominium_fee', label: 'Condomínio (Referência)', category: 'Imóvel' },
 { key: 'property_property_tax', label: 'IPTU (Referência)', category: 'Imóvel' },
 { key: 'property_owners_count', label: 'Quantidade de Proprietários', category: 'Imóvel' },
 { key: 'property_owner_ids', label: 'IDs dos Proprietários', category: 'Imóvel' },
 { key: 'property_owner_names', label: 'Nomes dos Proprietários', category: 'Imóvel' },
 { key: 'property_capturing_brokers_count', label: 'Quantidade de Corretores (Captação)', category: 'Imóvel' },
 { key: 'property_capturing_brokers_summary', label: 'Corretores de Captação (Resumo)', category: 'Imóvel' },

 // Negócio
 { key: 'deal_value', label: 'Valor da Negociação', category: 'Negócio' },
 { key: 'deal_value_written', label: 'Valor por Extenso', category: 'Negócio' },
 { key: 'down_payment', label: 'Valor de Entrada', category: 'Negócio' },
 { key: 'installments', label: 'Número de Parcelas', category: 'Negócio' },
 { key: 'installment_value', label: 'Valor da Parcela', category: 'Negócio' },
 { key: 'commission_value', label: 'Valor da Comissão', category: 'Negócio' },
 { key: 'commission_pct', label: 'Porcentagem da Comissão', category: 'Negócio' },
 { key: 'payment_method', label: 'Forma de Pagamento', category: 'Negócio' },

 // Negociação
 { key: 'deal_id', label: 'ID da Negociação', category: 'Negociação' },
 { key: 'deal_display_id', label: 'Código da Negociação', category: 'Negociação' },
 { key: 'deal_type', label: 'Tipo da Negociação (SALE/RENT)', category: 'Negociação' },
 { key: 'deal_type_label', label: 'Tipo do Negócio (Venda/Locação)', category: 'Negociação' },
 { key: 'deal_status', label: 'Status da Negociação', category: 'Negociação' },
 { key: 'proposal_value', label: 'Valor da Proposta', category: 'Negociação' },
 { key: 'proposal_payment_method', label: 'Forma de Pagamento (Proposta)', category: 'Negociação' },
 { key: 'proposal_installments', label: 'Parcelas (Proposta)', category: 'Negociação' },
 { key: 'proposal_down_payment', label: 'Entrada (Proposta)', category: 'Negociação' },
 { key: 'signers_count', label: 'Quantidade de Signatários', category: 'Negociação' },
 { key: 'signers_list', label: 'Signatários (Lista)', category: 'Negociação' },
 { key: 'broker_primary_id', label: 'Corretor Responsável (ID)', category: 'Negociação' },
 { key: 'broker_primary_name', label: 'Corretor Responsável (Nome)', category: 'Negociação' },
 { key: 'broker_primary_email', label: 'Corretor Responsável (Email)', category: 'Negociação' },
 { key: 'broker_participations_count', label: 'Participações de Corretores (Qtd)', category: 'Negociação' },
 { key: 'broker_participations_summary', label: 'Participações de Corretores (Resumo)', category: 'Negociação' },
 { key: 'broker_captador_name', label: 'Corretor Captador (Nome)', category: 'Negociação' },
 { key: 'broker_visitador_name', label: 'Corretor Visitador (Nome)', category: 'Negociação' },
 { key: 'broker_fechamento_name', label: 'Corretor Fechamento (Nome)', category: 'Negociação' },
 { key: 'due_diligence_status', label: 'Análise (Status)', category: 'Negociação' },
 { key: 'due_diligence_score_serasa', label: 'Análise (Score Serasa)', category: 'Negociação' },
 { key: 'due_diligence_cnd_status', label: 'Certidões (Status)', category: 'Negociação' },
 { key: 'due_diligence_legal_opinion', label: 'Parecer Jurídico', category: 'Negociação' },
 { key: 'due_diligence_updated_at', label: 'Análise (Atualizada em)', category: 'Negociação' },
 { key: 'checklist_total', label: 'Checklist (Total)', category: 'Negociação' },
 { key: 'checklist_pending', label: 'Checklist (Pendentes)', category: 'Negociação' },
 { key: 'checklist_approved', label: 'Checklist (Aprovados)', category: 'Negociação' },
 { key: 'checklist_rejected', label: 'Checklist (Rejeitados)', category: 'Negociação' },
 { key: 'checklist_pending_required', label: 'Checklist (Pendentes Obrigatórios)', category: 'Negociação' },

 // Financeiro
 { key: 'financed_value', label: 'Valor Financiado', category: 'Financeiro' },
 { key: 'financed_value_written', label: 'Valor Financiado por Extenso', category: 'Financeiro' },
 { key: 'rent_monthly_amount', label: 'Aluguel Mensal', category: 'Financeiro' },
 { key: 'rent_monthly_amount_written', label: 'Aluguel Mensal por Extenso', category: 'Financeiro' },
 { key: 'rent_default_due_day', label: 'Vencimento Padrão (Dia)', category: 'Financeiro' },
 { key: 'rent_first_charge_date', label: 'Data do Primeiro Aluguel', category: 'Financeiro' },
 { key: 'rent_first_charge_type', label: 'Tipo do Primeiro Aluguel', category: 'Financeiro' },
 { key: 'rent_first_charge_type_label', label: 'Tipo do Primeiro Aluguel (Texto)', category: 'Financeiro' },
 { key: 'rent_standard_due_date', label: 'Próximo Vencimento Padrão (Data)', category: 'Financeiro' },

 // Contrato
 { key: 'contract_id', label: 'ID do Contrato', category: 'Contrato' },
 { key: 'contract_display_id', label: 'Código do Contrato', category: 'Contrato' },
 { key: 'contract_status', label: 'Status do Contrato', category: 'Contrato' },
 { key: 'contract_value', label: 'Valor do Contrato', category: 'Contrato' },
 { key: 'contract_commission_pct', label: 'Comissão do Contrato (%)', category: 'Contrato' },
 { key: 'contract_adjust_index', label: 'Índice de Reajuste', category: 'Contrato' },
 { key: 'contract_auto_adjust', label: 'Reajuste Automático', category: 'Contrato' },
 { key: 'contract_next_adjustment', label: 'Próximo Reajuste', category: 'Contrato' },
 { key: 'contract_start_date', label: 'Data de Início do Contrato', category: 'Contrato' },
 { key: 'contract_end_date', label: 'Data de Término do Contrato', category: 'Contrato' },
 { key: 'contract_start_date_iso', label: 'Data Início (ISO)', category: 'Contrato' },
 { key: 'contract_end_date_iso', label: 'Data Término (ISO)', category: 'Contrato' },
 { key: 'contract_term_months', label: 'Prazo do Contrato (Meses)', category: 'Contrato' },

 // Datas
 { key: 'current_date', label: 'Data Atual (DD/MM/AAAA)', category: 'Data' },
 { key: 'current_day', label: 'Dia Atual', category: 'Data' },
 { key: 'current_month', label: 'Mês Atual', category: 'Data' },
 { key: 'current_year', label: 'Ano Atual', category: 'Data' },
 { key: 'city_date', label: 'Cidade, Data', category: 'Data' },
];

export const getVariableByKey = (key: string) => CONTRACT_VARIABLES.find(v => v.key === key);

export const isSystemVariable = (key: string): boolean => CONTRACT_VARIABLES.some(v => v.key === key);

export const slugifyVariableName = (text: string): string => {
 return text
 .toLowerCase()
 .normalize("NFD")
 .replace(/[\u0300-\u036f]/g, "")
 .replace(/[^a-z0-9\s_]/g, "")
 .trim()
 .replace(/\s+/g, "_")
 .slice(0, 40);
};
