import re

with open('toka/src/app/context/CRMContext.tsx', 'r') as f:
    content = f.read()

import_statement = 'import { useDeals } from "../../features/deals/api/useDeals";\n'
if 'useDeals' not in content:
    content = content.replace('import { useProperties } from "../../features/properties/api/useProperties";', 
                              'import { useProperties } from "../../features/properties/api/useProperties";\n' + import_statement)

# Inject useDeals
use_deals_hook = '  const { deals, dealChecklists, addDeal, updateDeal, deleteDeal, moveDeal, addProposal, updateDueDiligence, addSigner, updateSignerStatus, initDealChecklist, addChecklistItem, removeChecklistItem, updateChecklistItemStatus, solicitChecklistItem, solicitAllPending: solicitAllPendingChecklistItems, updateChecklistFromDeal, refetch: refetchDeals } = useDeals();\n'
if 'const { deals, dealChecklists' not in content:
    content = content.replace('const { properties, addProperty, updateProperty, updatePropertyStatus, refetch: refetchProperties } = useProperties();', 
                              'const { properties, addProperty, updateProperty, updatePropertyStatus, refetch: refetchProperties } = useProperties();\n' + use_deals_hook)


content = re.sub(r'const \[deals, setDeals\] = useState<EsteiraDeal\[\]>\(\[\]\);\s*', '', content)
content = re.sub(r'const \[dealChecklists, setDealChecklists\] = useState<Record<string, DocumentChecklistItem\[\]>>\(\{\}\);\s*', '', content)

content = re.sub(r'const mapDealToEsteiraDeal = \(deal: any, properties: Property\[\], leads: Lead\[\]\): EsteiraDeal => \{[\s\S]*?\}\s*;\s*', '', content)
content = re.sub(r'const mapChecklistDtoToLocal = \(dto: ChecklistItemDTO\): DocumentChecklistItem => \(\{[\s\S]*?\}\s*\);\s*', '', content)

fetch_deals_regex = r'const fetchDeals = async \(\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(fetch_deals_regex, '', content)

fetch_deals_effect_regex = r'// Re-map deals when properties or leads change\s*useEffect\(\(\) => \{\s*if \(isAuthenticated && \(properties\.length > 0 \|\| leads\.length > 0\)\) \{\s*fetchDeals\(\);\s*\}\s*\}, \[properties\.length, leads\.length\]\); // Simple dependency check\s*'
content = re.sub(fetch_deals_effect_regex, '', content)

update_checklist_from_deal_regex = r'const updateChecklistFromDeal = \(dealId: string, dealData: any\) => \{[\s\S]*?\}\s*;\s*'
content = re.sub(update_checklist_from_deal_regex, '', content)

# Deals CRUD
add_deal_regex = r'const addDeal = async \(deal: Omit<EsteiraDeal, \'id\' \| \'date\'>\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(add_deal_regex, '', content)

update_deal_regex = r'const updateDeal = async \(id: string, updates: Partial<EsteiraDeal>\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(update_deal_regex, '', content)

delete_deal_regex = r'const deleteDeal = async \(id: string\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(delete_deal_regex, '', content)

move_deal_regex = r'const moveDeal = async \(id: string, toStage: DealStage\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(move_deal_regex, '', content)

# Deal details
add_proposal_regex = r'const addProposal = async \(dealId: string, proposal: AddProposalDTO\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(add_proposal_regex, '', content)

update_due_diligence_regex = r'const updateDueDiligence = async \(dealId: string, data: UpdateDueDiligenceDTO\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(update_due_diligence_regex, '', content)

add_signer_regex = r'const addSigner = async \(dealId: string, signer: AddSignerDTO\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(add_signer_regex, '', content)

update_signer_status_regex = r'const updateSignerStatus = async \(dealId: string, signerId: string, status: \'PENDING\' \| \'SIGNED\' \| \'REJECTED\'\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(update_signer_status_regex, '', content)

# Checklists
init_deal_checklist_regex = r'const initDealChecklist = async \(dealId: string, templateId: ChecklistTemplateId\) => \{[\s\S]*?\}\s*\}\s*;\s*'
content = re.sub(init_deal_checklist_regex, '', content)

add_checklist_item_regex = r'const addChecklistItem = async \(dealId: string, item: \{ name: string; category: DocumentChecklistItem\[\'category\'\]; required: boolean; description\?: string \}\) => \{[\s\S]*?\}\s*;\s*'
content = re.sub(add_checklist_item_regex, '', content)

remove_checklist_item_regex = r'const removeChecklistItem = async \(dealId: string, itemId: string\) => \{[\s\S]*?\}\s*;\s*'
content = re.sub(remove_checklist_item_regex, '', content)

update_checklist_item_status_regex = r'const updateChecklistItemStatus = async \(dealId: string, itemId: string, status: ChecklistItemStatus, reason\?: string\) => \{[\s\S]*?\}\s*;\s*'
content = re.sub(update_checklist_item_status_regex, '', content)

solicit_checklist_item_regex = r'const solicitChecklistItem = async \(dealId: string, itemId: string\) => \{[\s\S]*?\}\s*;\s*'
content = re.sub(solicit_checklist_item_regex, '', content)

solicit_all_pending_regex = r'const solicitAllPendingChecklistItems = async \(dealId: string\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(solicit_all_pending_regex, '', content)


# In createContractFromDeal, update the fetchDeals() call to refetchDeals()
content = content.replace('fetchDeals();', 'refetchDeals();')

# Remove fetchDeals from loadInitialData
content = re.sub(r'fetchDeals\(\);\s*', '', content)

# Also rename solicitAllPendingChecklistItems to solicitAllPending in provider context value
content = content.replace('solicitAllPendingChecklistItems,', 'solicitAllPending: solicitAllPendingChecklistItems,')
content = content.replace('solicitAllPending: solicitAllPendingChecklistItems, updateChecklistFromDeal', 'solicitAllPending: solicitAllPendingChecklistItems, updateChecklistFromDeal')

# Clean setDeals from provider defaults
content = re.sub(r'setDeals\(\[\]\);\s*', '', content)
content = re.sub(r'setDealChecklists\(\{\}\);\s*', '', content)

# Clean maps
content = re.sub(r'const dealStatusReverseMap: Record<string, DealStage> = \{[\s\S]*?\};\s*', '', content)
content = re.sub(r'const dealStatusMap: Record<string, DealStatus> = \{[\s\S]*?\};\s*', '', content)

with open('toka/src/app/context/CRMContext.tsx', 'w') as f:
    f.write(content)
