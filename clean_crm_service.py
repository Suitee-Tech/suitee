import os
import re

filepath = 'toca-crm/internal/service/lead_service.go'

with open(filepath, 'r') as f:
    content = f.read()

def extract_and_remove_methods(code, method_names):
    lines = code.split('\n')
    new_lines = []
    i = 0
    in_method_to_remove = False
    brace_count = 0
    
    while i < len(lines):
        line = lines[i]
        
        if not in_method_to_remove:
            matched = False
            for m in method_names:
                if re.search(r'^func\s+\(s\s+\*LeadService\)\s+' + m + r'\(', line):
                    in_method_to_remove = True
                    matched = True
                    brace_count = line.count('{') - line.count('}')
                    break
            
            if matched:
                i += 1
                continue
                
            new_lines.append(line)
        else:
            brace_count += line.count('{') - line.count('}')
            if brace_count <= 0:
                in_method_to_remove = False
        i += 1
        
    return '\n'.join(new_lines)

methods = [
    'AssignLeadToNextBroker', 'GetRoulette', 'AddBrokerToRoulette', 'CheckSLAViolations',
    'GetRouletteConfig', 'UpdateRouletteConfig', 'SimulateRoulette', 'poolForStage', 'currentIndex',
    'pickBroker', 'HandleLeadCreatedAssign', 'assignByRoulette', 'BootstrapUnassignedLeads', 'RunSLAWorker'
]

new_content = extract_and_remove_methods(content, methods)

with open(filepath, 'w') as f:
    f.write(new_content)

print("CRM Service cleaned up successfully.")
