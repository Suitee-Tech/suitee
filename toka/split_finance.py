import re
import os

with open('toka/src/app/pages/Finance.tsx', 'r') as f:
    content = f.read()

tabs = {
    'LancamentosTab': 'renderLancamentos',
    'CobrancasTab': 'renderCobrancas',
    'RepassesTab': 'renderRepasses',
    'ContasTab': 'renderContas',
    'ConciliacaoTab': 'renderConciliacao'
}

def extract_tab(tab_name, render_func):
    # Rename component
    tab_content = content.replace('export function Finance() {', f'export function {tab_name}() {{')
    
    # We want to replace the entire return (...) block of the main component with: return renderXXX();
    # The main return starts with: return (\n    <div className="flex flex-col h-full
    # We can use regex to find the main return.
    main_return_pattern = r'return \(\s*<div className="flex flex-col h-full bg-slate-50/50"[\s\S]*?(?=\nexport default Finance;|\Z)'
    
    # We also need to keep the modals if they are used. 
    # For now, let's just return the render function and the modals.
    
    new_return = f"""return (
    <>
      {{{render_func}()}}
      {{/* Modals and slide-overs can remain here for now, they are controlled by local state */}}
      {{selectedTransaction && (
        <AnimatePresence>
          {'{'}/* Slide-over Detail Modal for Cobranças */{'}'}
          {'{'}/* ... omitted for brevity in script, we will just use the original modals block ... */{'}'}
        </AnimatePresence>
      )}}
    </>
  );"""
    
    # Actually, the safest way to replace the main return:
    # Find "return (\n    <div className=\"flex flex-col h-full bg-slate-50/50\""
    # And replace the JSX with just the render function and modals.
    # Let's extract the modals block from the original content:
    modals_match = re.search(r'(<AnimatePresence>\s*\{selectedTransaction &&[\s\S]*?</ConfirmDialog>)', content)
    modals_jsx = modals_match.group(1) if modals_match else ""
    
    replacement = f"""return (
    <div className="h-full flex flex-col">
      {{{render_func}()}}
      {modals_jsx}
    </div>
  );
}}
"""
    # Replace the main return
    tab_content = re.sub(r'return \(\s*<div className="flex flex-col h-full bg-slate-50/50"[\s\S]*?(?=\nexport default Finance;|\Z)', replacement, tab_content)
    
    # Write out
    with open(f'toka/src/features/financial/pages/{tab_name}.tsx', 'w') as f:
        f.write(tab_content)

for tab_name, render_func in tabs.items():
    extract_tab(tab_name, render_func)

# Now create FinanceLayout.tsx
layout_content = content.replace('export function Finance() {', 'export function FinanceLayout() {')

# Remove the render functions from layout
for render_func in tabs.values():
    # Find the block from `const renderXXX = () => {` to the next `const renderYYY` or the main `return (`
    layout_content = re.sub(rf'const {render_func} = \(\) => \{{[\s\S]*?(?=\n  const render|\n  return \()', '', layout_content)

# Replace the main return in Layout to just render the tabs and top bar
main_return_replacement = """return (
    <div className="flex flex-col h-full bg-slate-50/50 overflow-hidden">
      <div className="flex-none bg-card border-b border-border z-10">
        <div className="px-6 py-4 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-foreground tracking-tight flex items-center gap-3">
              <Wallet className="w-7 h-7 text-primary-600" />
              Financeiro Inteligente
            </h1>
            <p className="text-sm text-muted-foreground mt-1 font-medium">
              Gestão de cobranças, repasses, conciliação e comissionamento.
            </p>
          </div>
          
          <div className="flex bg-muted/50 p-1.5 rounded-xl border border-border/50">
            {[
              { id: 'cobrancas', label: 'Cobranças e Faturas' },
              { id: 'repasses', label: 'Repasses a Proprietários' },
              { id: 'contas', label: 'Contas a Pagar/Receber' },
              { id: 'conciliacao', label: 'Conciliação Bancária' },
              { id: 'lancamentos', label: 'Lançamentos e Comissões' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveModule(tab.id as any)}
                className={clsx(
                  "px-5 py-2 text-sm font-bold rounded-lg transition-all whitespace-nowrap",
                  activeModule === tab.id
                    ? "bg-card text-primary-700 shadow-sm"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeModule}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
            className="h-full"
          >
            {activeModule === 'lancamentos' && <LancamentosTab />}
            {activeModule === 'cobrancas' && <CobrancasTab />}
            {activeModule === 'repasses' && <RepassesTab />}
            {activeModule === 'contas' && <ContasTab />}
            {activeModule === 'conciliacao' && <ConciliacaoTab />}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
"""
layout_content = re.sub(r'return \(\s*<div className="flex flex-col h-full bg-slate-50/50"[\s\S]*?(?=\nexport default Finance;|\Z)', main_return_replacement, layout_content)

# Add imports for tabs at the top
tab_imports = "\n".join([f'import {{ {tab} }} from "./{tab}";' for tab in tabs.keys()])
layout_content = layout_content.replace('import { useCRM', f'{tab_imports}\nimport {{ useCRM')

with open('toka/src/features/financial/pages/FinanceLayout.tsx', 'w') as f:
    f.write(layout_content)

