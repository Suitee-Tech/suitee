import os
import glob

# Procurar todos os arquivos routes.go
for filepath in glob.glob("toca-*/internal/api/v1/routes/routes.go", recursive=True):
    with open(filepath, 'r') as f:
        content = f.read()

    # Identificar o pacote de log
    if '"github.com/oginoino/toca/pkg/logger"' not in content:
        content = content.replace('"github.com/oginoino/toca/pkg/metrics"', '"github.com/oginoino/toca/pkg/logger"\n\t"github.com/oginoino/toca/pkg/metrics"')

    if "InitJWKS(" not in content:
        # Identificar qual o nome do pacote importado (auth, pkgauth, pkgAuth)
        auth_pkg = "auth"
        if "pkgAuth" in content:
            auth_pkg = "pkgAuth"
        elif "pkgauth" in content:
            auth_pkg = "pkgauth"
        
        replacement = f'''{{
\t// Initialize JWKS for Supabase JWT validation
\tif err := {auth_pkg}.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {{
\t\tlogger.Error("Failed to initialize JWKS", map[string]interface{{}}{{ "error": err.Error() }})
\t}}
'''
        content = content.replace("{\n\t_ = validation.InitGin()", replacement + "\n\t_ = validation.InitGin()")
        content = content.replace("{\n\tr := gin.New()", replacement + "\n\tr := gin.New()")

    with open(filepath, 'w') as f:
        f.write(content)
