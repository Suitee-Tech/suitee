import os
import glob
import re

def patch_main_go():
    files = glob.glob("*/cmd/server/main.go")
    for filepath in files:
        service_name = filepath.split('/')[0]
        with open(filepath, 'r') as f:
            content = f.read()

        if "tracing.InitProvider" in content:
            continue

        # Add import
        content = re.sub(r'import \(\n', 'import (\n\t"github.com/oginoino/toca/pkg/tracing"\n', content)

        # Add init provider
        init_code = f"""
// Initialize OpenTelemetry
shutdown, err := tracing.InitProvider("{service_name}")
if err == nil {{
defer shutdown(context.Background())
}} else {{
logger.Error("Failed to initialize OpenTelemetry", "error", err)
}}
"""
        # Find where to insert, e.g., right after cfg := app.LoadAppConfig() or similar
        if "app.LoadAppConfig()" in content:
            content = content.replace("cfg := app.LoadAppConfig()\n", "cfg := app.LoadAppConfig()\n" + init_code)
        elif "func main() {" in content:
            content = content.replace("func main() {\n", "func main() {\n" + init_code)

        # Use the middleware
        # Since r := routes.SetupRouter(...) returns a gin.Engine, we can just do r.Use(tracing.Middleware)
        # We will add it right after r := routes.SetupRouter(...) or similar
        content = re.sub(r'(r := routes\.SetupRouter[^\n]*\n)', r'\1\tr.Use(tracing.Middleware("' + service_name + '"))\n', content)
        content = re.sub(r'(router := routes\.SetupRouter[^\n]*\n)', r'\1\trouter.Use(tracing.Middleware("' + service_name + '"))\n', content)

        with open(filepath, 'w') as f:
            f.write(content)
            
        print(f"Patched {filepath}")

patch_main_go()
