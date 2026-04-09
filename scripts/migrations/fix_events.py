import os
import glob

def process_file(filepath):
    with open(filepath, 'r') as f:
        content = f.read()

    import re
    # Find all "func (e Type) Name() string"
    pattern = re.compile(r'func\s+\(\w+\s+(\*?\w+)\)\s+Name\(\)\s+string\s+{')
    matches = pattern.findall(content)
    
    if not matches:
        return
    
    # Check if EventID is already there
    if 'EventID() string' in content and filepath != 'pkg/events/events.go':
        pass # Might need more checks, but let's just append if not exists
    
    new_content = content
    for match in set(matches):
        # e.g. match is "ContractSignedEvent" or "*SimpleEvent"
        type_name = match.replace('*', '')
        # Check if we already have EventID for this type
        if f'func (e {match}) EventID() string' in new_content or f'func (e *{type_name}) EventID() string' in new_content:
            continue
        
        # Add the method
        # We need the receiver variable name. Let's find the exact match again to get the receiver name
        recv_pattern = re.compile(r'func\s+\((\w+)\s+' + re.escape(match) + r'\)\s+Name\(\)\s+string\s+{')
        recv_match = recv_pattern.search(content)
        if recv_match:
            recv = recv_match.group(1)
            method_str = f'\nfunc ({recv} {match}) EventID() string {{\n\treturn ""\n}}\n'
            new_content += method_str
            
    if new_content != content:
        with open(filepath, 'w') as f:
            f.write(new_content)
        print(f"Updated {filepath}")

for root, dirs, files in os.walk('.'):
    for file in files:
        if file.endswith('.go'):
            process_file(os.path.join(root, file))

