import re

with open('toka/src/app/context/CRMContext.tsx', 'r') as f:
    content = f.read()

import_statement = 'import { useFinancial } from "../../features/financial/api/useFinancial";\n'
if 'useFinancial' not in content:
    content = content.replace('import { useContracts } from "../../features/contracts/api/useContracts";', 
                              'import { useContracts } from "../../features/contracts/api/useContracts";\n' + import_statement)

use_financial_hook = '  const { transactions, charges, overdueCharges, transfers, collections, addTransaction, updateTransaction, deleteTransaction, addCharge, markChargePaid, addTransfer, approveTransfer, processTransfer, addCollection, updateCollection, addCollectionAction, processDelinquency, refetchTransactions, refetchCharges, refetchOverdueCharges, refetchTransfers, refetchCollections } = useFinancial();\n'

if 'const { transactions' not in content:
    content = content.replace('const { contracts, documents, createContract, createContractFromDeal, fetchDocumentsByContract, refetchContracts: refetchContractsData, refetchDocuments } = useContracts();', 
                              'const { contracts, documents, createContract, createContractFromDeal, fetchDocumentsByContract, refetchContracts: refetchContractsData, refetchDocuments } = useContracts();\n' + use_financial_hook)

# Remove local states
content = re.sub(r'const \[transactions, setTransactions\] = useState<Transaction\[\]>\(\[\]\);\s*', '', content)
content = re.sub(r'const \[charges, setCharges\] = useState<Charge\[\]>\(\[\]\);\s*', '', content)
content = re.sub(r'const \[overdueCharges, setOverdueCharges\] = useState<Charge\[\]>\(\[\]\);\s*', '', content)
content = re.sub(r'const \[transfers, setTransfers\] = useState<OwnerTransfer\[\]>\(\[\]\);\s*', '', content)
content = re.sub(r'const \[collections, setCollections\] = useState<Collection\[\]>\(\[\]\);\s*', '', content)

# Remove fetch functions
content = re.sub(r'const fetchTransactions = async \(\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)
content = re.sub(r'const fetchCharges = async \(\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)
content = re.sub(r'const fetchOverdueCharges = async \(\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)
content = re.sub(r'const fetchTransfers = async \(\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)
content = re.sub(r'const fetchCollections = async \(\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)

# Remove mappers
content = re.sub(r'const mapTransactionDtoToTransaction = \(dto: TransactionDTO\): Transaction => \(\{[\s\S]*?\}\);\s*', '', content)

# Remove mutators
content = re.sub(r'const addTransaction = async \(t: Transaction\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)
content = re.sub(r'const updateTransaction = async \(id: string, updates: Partial<Transaction>\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)
content = re.sub(r'const deleteTransaction = async \(id: string\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)

content = re.sub(r'const addCharge = async \(data: CreateChargeDTO\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)
content = re.sub(r'const markChargePaid = async \(id: string, data: MarkPaidDTO\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)

content = re.sub(r'const addTransfer = async \(data: CreateTransferDTO\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)
content = re.sub(r'const approveTransfer = async \(id: string\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)
content = re.sub(r'const processTransfer = async \(id: string\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)

content = re.sub(r'const addCollection = async \(data: CreateCollectionDTO\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)
content = re.sub(r'const updateCollectionFn = async \(id: string, data: UpdateCollectionDTO\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)
content = re.sub(r'const addCollectionAction = async \(id: string, data: AddActionDTO\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)
content = re.sub(r'const processDelinquency = async \(\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*', '', content)

# Fix aliased context variable 
content = content.replace('updateCollection: updateCollectionFn,', 'updateCollection,')

# Fix initial loaders
content = re.sub(r'await fetchTransactions\(\);\s*', 'refetchTransactions();\n', content)
content = re.sub(r'await fetchCharges\(\);\s*', 'refetchCharges();\n', content)
content = re.sub(r'await fetchOverdueCharges\(\);\s*', 'refetchOverdueCharges();\n', content)
content = re.sub(r'await fetchTransfers\(\);\s*', 'refetchTransfers();\n', content)
content = re.sub(r'await fetchCollections\(\);\s*', 'refetchCollections();\n', content)

with open('toka/src/app/context/CRMContext.tsx', 'w') as f:
    f.write(content)
