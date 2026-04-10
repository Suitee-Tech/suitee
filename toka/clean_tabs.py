import re
import os

tabs = {
    'LancamentosTab': 'renderLancamentos',
    'CobrancasTab': 'renderCobrancas',
    'RepassesTab': 'renderRepasses',
    'ContasTab': 'renderContas',
    'ConciliacaoTab': 'renderConciliacao'
}

for current_tab, keep_render in tabs.items():
    filepath = f'toka/src/features/financial/pages/{current_tab}.tsx'
    with open(filepath, 'r') as f:
        content = f.read()
    
    for other_tab, remove_render in tabs.items():
        if other_tab != current_tab:
            # Find the function and remove it completely
            # The function starts with `const renderXXX = () => {`
            # and ends before the next `const renderYYY = () => {` or `return (`
            pattern = rf'const {remove_render} = \(\) => \{{[\s\S]*?(?=\n  const render|\n  return \()'
            content = re.sub(pattern, '', content)
            
    with open(filepath, 'w') as f:
        f.write(content)
