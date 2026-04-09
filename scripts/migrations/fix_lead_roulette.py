import os
import re

filepath = 'toca-crm/internal/service/lead_roulette_service.go'

with open(filepath, 'r') as f:
    content = f.read()

# Fix AddBrokerToRoulette since we know the actual RouletteConfig structure now
content = re.sub(
    r'func \(s \*LeadRouletteService\) AddBrokerToRoulette.*?return s\.rouletteRepo\.UpdateConfig\(ctx, cfg\)\n\}',
    '''func (s *LeadRouletteService) AddBrokerToRoulette(ctx context.Context, tenantID, brokerID string, weight int) error {
cfg, err := s.rouletteRepo.GetConfig(ctx, tenantID)
if err != nil {
return err
}

// Add broker to ActiveBrokers if not already present
found := false
for _, b := range cfg.ActiveBrokers {
if b == brokerID {
found = true
break
}
}

if !found {
cfg.ActiveBrokers = append(cfg.ActiveBrokers, brokerID)
}

return s.rouletteRepo.UpdateConfig(ctx, cfg)
}''',
    content, flags=re.DOTALL
)

with open(filepath, 'w') as f:
    f.write(content)

print("Lead Roulette service fixed")
