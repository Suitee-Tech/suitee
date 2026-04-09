import os
import re

for root, dirs, files in os.walk('.'):
    if 'main.go' in files and 'cmd/server' in root:
        filepath = os.path.join(root, 'main.go')
        with open(filepath, 'r') as f:
            content = f.read()
        
        # Replace NewMongoDB(cfg.Database.URI, cfg.Database.Name) 
        # with NewMongoDB(cfg.Database.URI, cfg.Database.Name, cfg.Database.MaxPoolSize, cfg.Database.MinPoolSize)
        new_content = re.sub(r'database\.NewMongoDB\((cfg\.Database\.URI.*?),\s*(cfg\.Database\.Name.*?)\)', 
                             r'database.NewMongoDB(\1, \2, cfg.Database.MaxPoolSize, cfg.Database.MinPoolSize)', content)
        
        if new_content != content:
            with open(filepath, 'w') as f:
                f.write(new_content)
            print(f"Updated {filepath}")
