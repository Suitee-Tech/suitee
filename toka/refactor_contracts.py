import re

with open('toka/src/app/context/CRMContext.tsx', 'r') as f:
    content = f.read()

import_statement = 'import { useContracts } from "../../features/contracts/api/useContracts";\n'
if 'useContracts' not in content:
    content = content.replace('import { useAppointments } from "../../features/calendar/api/useAppointments";', 
                              'import { useAppointments } from "../../features/calendar/api/useAppointments";\n' + import_statement)

use_contracts_hook = '  const { contracts, documents, createContract, createContractFromDeal, fetchDocumentsByContract, refetchContracts: refetchContractsData, refetchDocuments } = useContracts();\n'
if 'const { contracts' not in content:
    content = content.replace('const { appointments, addAppointment, updateAppointment, deleteAppointment, refetch: refetchAppointments } = useAppointments();', 
                              'const { appointments, addAppointment, updateAppointment, deleteAppointment, refetch: refetchAppointments } = useAppointments();\n' + use_contracts_hook)

content = re.sub(r'const \[contracts, setContracts\] = useState<Contract\[\]>\(\[\]\);\s*', '', content)
content = re.sub(r'const \[documents, setDocuments\] = useState<ContractDocument\[\]>\(\[\]\);\s*', '', content)

fetch_contracts_regex = r'const fetchContracts = async \(\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(fetch_contracts_regex, '', content)

create_contract_from_deal_regex = r'const createContractFromDeal = async \(dealId: string, data: any\) => \{[\s\S]*?toast\.success\("Contrato gerado com sucesso! Financeiro será gerado automaticamente ao assinar\."\);\s*\} catch \(error\) \{[\s\S]*?\}\s*};\s*'
content = re.sub(create_contract_from_deal_regex, '', content)

create_contract_regex = r'const createContract = async \(contractData: CreateContractRequest\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(create_contract_regex, '', content)

map_doc_dto_regex = r'const mapDocDTO = \(d: DocumentDTO\): ContractDocument => \(\{[\s\S]*?\}\);\s*'
content = re.sub(map_doc_dto_regex, '', content)

fetch_docs_by_contract_regex = r'const fetchDocumentsByContract = async \(contractId: string\): Promise<ContractDocument\[\]> => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(fetch_docs_by_contract_regex, '', content)

fetch_docs_regex = r'const fetchDocuments = async \(\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(fetch_docs_regex, '', content)

# Remove old load initial data calls
content = re.sub(r'await fetchContracts\(\);\s*', 'refetchContractsData();\n', content)
content = re.sub(r'await fetchDocuments\(\);\s*', 'refetchDocuments();\n', content)

# Clean setContracts/setDocuments defaults
content = re.sub(r'setContracts:\s*React\.Dispatch<React\.SetStateAction<Contract\[\]>>;\s*', '', content)
content = re.sub(r'setDocuments:\s*React\.Dispatch<React\.SetStateAction<ContractDocument\[\]>>;\s*', '', content)
content = re.sub(r'setContracts:\s*noop\s*as\s*any,\n?', '', content)
content = re.sub(r'setDocuments:\s*noop\s*as\s*any,\n?', '', content)
content = re.sub(r'setContracts\(\[\]\);\s*', '', content)
content = re.sub(r'setDocuments\(\[\]\);\s*', '', content)
content = re.sub(r'\bcontracts,\s*setContracts,\b', 'contracts,', content)
content = re.sub(r'\bdocuments,\s*setDocuments,\b', 'documents,', content)

with open('toka/src/app/context/CRMContext.tsx', 'w') as f:
    f.write(content)
