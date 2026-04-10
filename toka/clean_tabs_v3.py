import os

tabs = {
    'LancamentosTab': 'renderLancamentos',
    'CobrancasTab': 'renderCobrancas',
    'RepassesTab': 'renderRepasses',
    'ContasTab': 'renderContas',
    'ConciliacaoTab': 'renderConciliacao'
}

def remove_function(content, func_name):
    search_str = f"const {func_name} = () => {{"
    start_idx = content.find(search_str)
    if start_idx == -1:
        return content
    
    # Start counting braces from the `{` at the end of the search string
    brace_start = start_idx + len(search_str) - 1
    brace_count = 0
    end_idx = -1
    
    for i in range(brace_start, len(content)):
        if content[i] == '{':
            brace_count += 1
        elif content[i] == '}':
            brace_count -= 1
            
        if brace_count == 0:
            end_idx = i
            break
            
    if end_idx != -1:
        return content[:start_idx] + content[end_idx+1:]
    return content

for current_tab, keep_render in tabs.items():
    filepath = f'toka/src/features/financial/pages/{current_tab}.tsx'
    with open(filepath, 'r') as f:
        content = f.read()
    
    for other_tab, remove_render in tabs.items():
        if other_tab != current_tab:
            content = remove_function(content, remove_render)
            
    with open(filepath, 'w') as f:
        f.write(content)
