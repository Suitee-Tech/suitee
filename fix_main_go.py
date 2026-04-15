import os
import glob
import re

files = glob.glob("*/cmd/server/main.go")
for filepath in files:
    with open(filepath, 'r') as f:
        content = f.read()

    # Remove duplicated router.Use and r.Use
    content = re.sub(r'router\.Use\(tracing\.Middleware\("[^"]+"\)\)\n\tr\.Use\(tracing\.Middleware\("[^"]+"\)\)', 
                     lambda m: m.group(0).split('\n')[0], content)
                     
    # For toca-auth, it used logger.Error but maybe logger is not imported if it uses log
    # But wait, logger is imported in toca-auth/cmd/server/main.go: "github.com/oginoino/toca/pkg/logger"
    # Wait, in some files it might be log.Error if logger is not used, but actually they all import logger.
    
    with open(filepath, 'w') as f:
        f.write(content)
