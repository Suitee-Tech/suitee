#!/bin/sh
# Patch Documenso to use pt-BR as default language
# This runs at container startup before the main server

LOCALES_JS="/app/apps/remix/build/server/hono/packages/lib/constants/locales.js"
ORGS_JS="/app/apps/remix/build/server/hono/packages/lib/utils/organisations.js"

# Find server-build file (name may vary with hash)
SERVER_BUILD=$(find /app/apps/remix/build/server/assets -name "server-build-*.js" 2>/dev/null | head -1)

echo "[pt-BR patch] Starting language patch..."

# 1. Patch locales.js
if [ -f "$LOCALES_JS" ]; then
  if grep -q "defaultLocale: 'en-US'" "$LOCALES_JS"; then
    sed -i "s/sourceLang: 'en'/sourceLang: 'pt-BR'/g" "$LOCALES_JS"
    sed -i "s/defaultLocale: 'en-US'/defaultLocale: 'pt-BR'/g" "$LOCALES_JS"
    sed -i "s/\.catch('en')/\.catch('pt-BR')/g" "$LOCALES_JS"
    echo "[pt-BR patch] ✅ locales.js patched"
  else
    echo "[pt-BR patch] ✓ locales.js already patched"
  fi
fi

# 2. Patch documentLanguage default in organisations.js
if [ -f "$ORGS_JS" ]; then
  if grep -q "documentLanguage: 'en'" "$ORGS_JS"; then
    sed -i "s/documentLanguage: 'en'/documentLanguage: 'pt-BR'/g" "$ORGS_JS"
    echo "[pt-BR patch] ✅ organisations.js patched"
  else
    echo "[pt-BR patch] ✓ organisations.js already patched"
  fi
fi

# 3. Patch server-build (all in one node call)
if [ -n "$SERVER_BUILD" ] && [ -f "$SERVER_BUILD" ]; then
  node - "$SERVER_BUILD" << 'NODESCRIPT'
const fs = require('fs');
const path = process.argv[1];
let c = fs.readFileSync(path, 'utf8');
let changed = false;

// sourceLang/defaultLocale
if (c.includes('sourceLang: "en"')) {
  c = c.replace(/sourceLang: "en"/g, 'sourceLang: "pt-BR"')
       .replace(/defaultLocale: "en-US"/g, 'defaultLocale: "pt-BR"')
       .replace(/\.catch\("en"\)/g, '.catch("pt-BR")');
  changed = true;
}

// parseLanguageFromLocale - add exact match before split
const old = 'const parseLanguageFromLocale = (locale) => {\n  const [language, _country] = locale.split("-");\n  const foundSupportedLanguage = APP_I18N_OPTIONS.supportedLangs.find((lang) => lang === language);\n  if (!foundSupportedLanguage) {\n    return null;\n  }\n  return foundSupportedLanguage;\n};';
if (c.includes(old)) {
  const nuevo = 'const parseLanguageFromLocale = (locale) => {\n  const normalized = locale.trim().split(";")[0].trim();\n  const exactMatch = APP_I18N_OPTIONS.supportedLangs.find((lang) => lang === normalized);\n  if (exactMatch) return exactMatch;\n  const [language, _country] = normalized.split("-");\n  const foundSupportedLanguage = APP_I18N_OPTIONS.supportedLangs.find((lang) => lang === language);\n  if (!foundSupportedLanguage) {\n    return null;\n  }\n  return foundSupportedLanguage;\n};';
  c = c.replace(old, nuevo);
  changed = true;
}

if (changed) {
  fs.writeFileSync(path, c, 'utf8');
  console.log('[pt-BR patch] ✅ server-build patched');
} else {
  console.log('[pt-BR patch] ✓ server-build already patched');
}
NODESCRIPT
fi

echo "[pt-BR patch] ✅ Done."
