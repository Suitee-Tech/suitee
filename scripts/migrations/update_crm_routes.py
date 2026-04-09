import os

filepath = 'toca-crm/internal/api/routes/routes.go'
with open(filepath, 'r') as f:
    content = f.read()

content = content.replace(
    'leadService := service.NewLeadService(leadRepo, rouletteRepo, historyRepo, brokerRepo, eventBus)',
    """leadService := service.NewLeadService(leadRepo, rouletteRepo, historyRepo, brokerRepo, eventBus)
rouletteService := service.NewLeadRouletteService(rouletteRepo, brokerRepo)
slaService := service.NewLeadSLAService(leadRepo, eventBus)"""
)

# Avoid duplication
if 'slaService' not in content:
    with open(filepath, 'w') as f:
        f.write(content)
