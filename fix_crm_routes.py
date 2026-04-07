import os
import re

filepath_handler = 'toca-crm/internal/api/handlers/lead_handler.go'
with open(filepath_handler, 'r') as f:
    content = f.read()

content = re.sub(
    r'type LeadHandler struct \{\s+leadService \*service\.LeadService\s+\}',
    'type LeadHandler struct {\n\tleadService *service.LeadService\n\trouletteService *service.LeadRouletteService\n\tslaService *service.LeadSLAService\n}',
    content
)

content = re.sub(
    r'func NewLeadHandler\(leadService \*service\.LeadService\) \*LeadHandler \{\s+return &LeadHandler\{\s+leadService:\s+leadService,\s+\}\s+\}',
    'func NewLeadHandler(leadService *service.LeadService, rouletteService *service.LeadRouletteService, slaService *service.LeadSLAService) *LeadHandler {\n\treturn &LeadHandler{\n\t\tleadService: leadService,\n\t\trouletteService: rouletteService,\n\t\tslaService: slaService,\n\t}\n}',
    content
)

with open(filepath_handler, 'w') as f:
    f.write(content)

print("CRM handler fixed")
