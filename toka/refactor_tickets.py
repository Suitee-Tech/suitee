import re

with open('toka/src/app/context/CRMContext.tsx', 'r') as f:
    content = f.read()

import_statement = 'import { useTickets } from "../../features/maintenance/api/useTickets";\n'
if 'useTickets' not in content:
    content = content.replace('import { useDeals } from "../../features/deals/api/useDeals";', 
                              'import { useDeals } from "../../features/deals/api/useDeals";\n' + import_statement)

# Inject useTickets
use_tickets_hook = '  const { tickets, addTicket, updateTicket, refetch: refetchTickets } = useTickets();\n'
if 'const { tickets, addTicket' not in content:
    content = content.replace('const { leads, addLead, updateLeadStatus, updateLead, refetch: refetchLeads } = useLeads();', 
                              'const { leads, addLead, updateLeadStatus, updateLead, refetch: refetchLeads } = useLeads();\n' + use_tickets_hook)

content = re.sub(r'const \[tickets, setTickets\] = useState<MaintenanceTicket\[\]>\(\[\]\);\s*', '', content)

fetch_tickets_regex = r'const fetchTickets = async \(\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(fetch_tickets_regex, '', content)

# Tickets CRUD
add_ticket_regex = r'const addTicket = async \(ticket: Omit<MaintenanceTicket, \'id\' \| \'date\'>\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(add_ticket_regex, '', content)

update_ticket_regex = r'const updateTicket = async \(id: string, updates: Partial<MaintenanceTicket>\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(update_ticket_regex, '', content)

# Remove fetchTickets from loadInitialData
content = content.replace('await fetchTickets();', 'refetchTickets();')
content = re.sub(r'setTickets\(\[\]\);\s*', '', content)

with open('toka/src/app/context/CRMContext.tsx', 'w') as f:
    f.write(content)
