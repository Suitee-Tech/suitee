
export interface ContractVariable {
  key: string;
  label: string;
  category: 'Pessoas' | 'Imóvel' | 'Negócio' | 'Data';
  description?: string;
}

export const CONTRACT_VARIABLES: ContractVariable[] = [
  // Pessoas - Comprador
  { key: 'buyer_name', label: 'Nome do Comprador', category: 'Pessoas' },
  { key: 'buyer_document', label: 'CPF/CNPJ do Comprador', category: 'Pessoas' },
  { key: 'buyer_email', label: 'Email do Comprador', category: 'Pessoas' },
  { key: 'buyer_phone', label: 'Telefone do Comprador', category: 'Pessoas' },
  { key: 'buyer_address', label: 'Endereço do Comprador', category: 'Pessoas' },
  
  // Pessoas - Vendedor
  { key: 'seller_name', label: 'Nome do Vendedor', category: 'Pessoas' },
  { key: 'seller_document', label: 'CPF/CNPJ do Vendedor', category: 'Pessoas' },
  { key: 'seller_email', label: 'Email do Vendedor', category: 'Pessoas' },
  { key: 'seller_phone', label: 'Telefone do Vendedor', category: 'Pessoas' },
  { key: 'seller_address', label: 'Endereço do Vendedor', category: 'Pessoas' },

  // Imóvel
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

  // Negócio
  { key: 'deal_value', label: 'Valor da Negociação', category: 'Negócio' },
  { key: 'deal_value_written', label: 'Valor por Extenso', category: 'Negócio' },
  { key: 'down_payment', label: 'Valor de Entrada', category: 'Negócio' },
  { key: 'installments', label: 'Número de Parcelas', category: 'Negócio' },
  { key: 'installment_value', label: 'Valor da Parcela', category: 'Negócio' },
  { key: 'commission_value', label: 'Valor da Comissão', category: 'Negócio' },
  { key: 'commission_pct', label: 'Porcentagem da Comissão', category: 'Negócio' },
  { key: 'payment_method', label: 'Forma de Pagamento', category: 'Negócio' },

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
