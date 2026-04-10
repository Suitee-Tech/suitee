import re

with open('toka/src/app/context/CRMContext.tsx', 'r') as f:
    content = f.read()

# Clean defaults
content = re.sub(r'transactions: \[\],\s*', '', content)
content = re.sub(r'addTransaction: async \(\) => \{ \},\s*', '', content)
content = re.sub(r'updateTransaction: async \(\) => \{ \},\s*', '', content)
content = re.sub(r'deleteTransaction: async \(\) => \{ \},\s*', '', content)

content = re.sub(r'charges: \[\],\s*', '', content)
content = re.sub(r'addCharge: async \(\) => \{ \},\s*', '', content)
content = re.sub(r'markChargePaid: async \(\) => \{ \},\s*', '', content)
content = re.sub(r'overdueCharges: \[\],\s*', '', content)

content = re.sub(r'transfers: \[\],\s*', '', content)
content = re.sub(r'addTransfer: async \(\) => \{ \},\s*', '', content)
content = re.sub(r'approveTransfer: async \(\) => \{ \},\s*', '', content)
content = re.sub(r'processTransfer: async \(\) => \{ \},\s*', '', content)

content = re.sub(r'collections: \[\],\s*', '', content)
content = re.sub(r'addCollection: async \(\) => \{ \},\s*', '', content)
content = re.sub(r'updateCollection: async \(\) => \{ \},\s*', '', content)
content = re.sub(r'addCollectionAction: async \(\) => \{ \},\s*', '', content)
content = re.sub(r'processDelinquency: async \(\) => \{ return \{\}; \},\s*', '', content)

content = re.sub(r'\btransactions,\s*addTransaction,\s*updateTransaction,\s*deleteTransaction,\b', 'transactions, addTransaction, updateTransaction, deleteTransaction,', content)
content = re.sub(r'\bcharges,\s*addCharge,\s*markChargePaid,\s*overdueCharges,\b', 'charges, addCharge, markChargePaid, overdueCharges,', content)
content = re.sub(r'\btransfers,\s*addTransfer,\s*approveTransfer,\s*processTransfer,\b', 'transfers, addTransfer, approveTransfer, processTransfer,', content)
content = re.sub(r'\bcollections,\s*addCollection,\s*updateCollection,\s*addCollectionAction,\s*processDelinquency,\b', 'collections, addCollection, updateCollection, addCollectionAction, processDelinquency,', content)

with open('toka/src/app/context/CRMContext.tsx', 'w') as f:
    f.write(content)
