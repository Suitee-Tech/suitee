import os

folder = 'toka/src/features/financial/pages'
for filename in os.listdir(folder):
    if filename.endswith('.tsx'):
        filepath = os.path.join(folder, filename)
        with open(filepath, 'r') as f:
            content = f.read()
        
        # Fix imports: ../ -> ../../../app/
        # But wait, there are things like `../components/` which should be `../../../app/components/`
        # Let's replace `from "../` with `from "../../../app/`
        content = content.replace('from "../', 'from "../../../app/')
        
        with open(filepath, 'w') as f:
            f.write(content)
