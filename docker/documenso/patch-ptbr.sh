#!/bin/sh
# Patch Documenso to use pt-BR as forced default language
# This runs at container startup before the main server
#
# Strategy:
#   1. Force pt-BR as default locale in constants (locales.js, organisations.js)
#   2. Force pt-BR as default when no lang cookie exists in the root loader
#      and the SSR handleRequest — ignoring Accept-Language header entirely.
#      Users who want another language can change it in their profile settings
#      (which sets the lang cookie, taking priority over this default).

LOCALES_JS="/app/apps/remix/build/server/hono/packages/lib/constants/locales.js"
ORGS_JS="/app/apps/remix/build/server/hono/packages/lib/utils/organisations.js"

# Find server-build file (name may vary with hash on updates)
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
  node -e "
const fs = require('fs');
const path = process.argv[1];
let c = fs.readFileSync(path, 'utf8');
let changed = false;

// --- Basic constants ---
if (c.includes('sourceLang: \"en\"')) {
  c = c.replace(/sourceLang: \"en\"/g, 'sourceLang: \"pt-BR\"')
       .replace(/defaultLocale: \"en-US\"/g, 'defaultLocale: \"pt-BR\"')
       .replace(/\\.catch\\(\"en\"\\)/g, '.catch(\"pt-BR\")');
  changed = true;
}

// --- parseLanguageFromLocale: add exact match (pt-BR) before splitting ---
const oldParse = 'const parseLanguageFromLocale = (locale) => {\\\n  const [language, _country] = locale.split(\"-\");\\\n  const foundSupportedLanguage = APP_I18N_OPTIONS.supportedLangs.find((lang) => lang === language);\\\n  if (!foundSupportedLanguage) {\\\n    return null;\\\n  }\\\n  return foundSupportedLanguage;\\\n};';
if (c.includes(oldParse)) {
  const newParse = 'const parseLanguageFromLocale = (locale) => {\\\n  const normalized = locale.trim().split(\";\")[0].trim();\\\n  const exactMatch = APP_I18N_OPTIONS.supportedLangs.find((lang) => lang === normalized);\\\n  if (exactMatch) return exactMatch;\\\n  const [language, _country] = normalized.split(\"-\");\\\n  const foundSupportedLanguage = APP_I18N_OPTIONS.supportedLangs.find((lang) => lang === language);\\\n  if (!foundSupportedLanguage) {\\\n    return null;\\\n  }\\\n  return foundSupportedLanguage;\\\n};';
  c = c.replace(oldParse, newParse);
  changed = true;
}

// --- handleRequest: force pt-BR when no lang cookie (SSR streaming) ---
const oldHandle = '  if (!APP_I18N_OPTIONS.supportedLangs.includes(language)) {\\\n    language = extractLocaleData({\\\n      headers: request.headers\\\n    }).lang;\\\n  }';
if (c.includes(oldHandle)) {
  c = c.replace(oldHandle, '  if (!APP_I18N_OPTIONS.supportedLangs.includes(language)) {\\\n    language = \"pt-BR\";\\\n  }');
  changed = true;
}

// --- root loader: force pt-BR when no lang cookie ---
const oldLoader = '  if (!APP_I18N_OPTIONS.supportedLangs.includes(lang)) {\\\n    lang = extractLocaleData({\\\n      headers: request.headers\\\n    }).lang;\\\n  }';
if (c.includes(oldLoader)) {
  c = c.replace(oldLoader, '  if (!APP_I18N_OPTIONS.supportedLangs.includes(lang)) {\\\n    lang = \"pt-BR\";\\\n  }');
  changed = true;
}

if (changed) {
  fs.writeFileSync(path, c, 'utf8');
  console.log('[pt-BR patch] ✅ server-build patched');
} else {
  console.log('[pt-BR patch] ✓ server-build already up to date');
}
" "$SERVER_BUILD"
fi

echo "[pt-BR patch] ✅ Done."

# 6. Patch constants/app.js — fix LocalJobProvider internal URL
# Node listens on :3000 inside container; NEXT_PUBLIC_WEBAPP_URL points to :3010 (external only).
# Without this fix, all BackgroundJobs (seal-document, webhooks, emails) stay PENDING forever.
APP_CONSTANTS="/app/apps/remix/build/server/hono/packages/lib/constants/app.js"
if [ -f "$APP_CONSTANTS" ]; then
  node -e "
const fs = require('fs');
const p = process.argv[1];
let c = fs.readFileSync(p, 'utf8');
const old = \"const NEXT_PRIVATE_INTERNAL_WEBAPP_URL = () => env('NEXT_PRIVATE_INTERNAL_WEBAPP_URL') ?? NEXT_PUBLIC_WEBAPP_URL();\";
const nw  = \"const NEXT_PRIVATE_INTERNAL_WEBAPP_URL = () => env('NEXT_PRIVATE_INTERNAL_WEBAPP_URL') ?? 'http://localhost:3000';\";
if (c.includes(old)) {
  c = c.replace(old, nw);
  fs.writeFileSync(p, c, 'utf8');
  console.log('[pt-BR patch] ✅ constants/app.js: internal URL fixed to localhost:3000');
} else {
  console.log('[pt-BR patch] ✓ constants/app.js: internal URL already patched');
}
  " "$APP_CONSTANTS"
fi

# 4. Patch middleware.js — reset 'lang=en' cookie to force pt-BR on browsers with old cookie
# The Remix-serialized value of JSON.stringify('en') in base64 is 'ImVuIg=='
MIDDLEWARE_JS="/app/apps/remix/build/server/hono/server/middleware.js"
if [ -f "$MIDDLEWARE_JS" ]; then
  node -e "
const fs = require('fs');
const p = process.argv[1];
let c = fs.readFileSync(p, 'utf8');
const old = '  // PRE-HANDLER CODE: Place code here to execute BEFORE the route handler runs.\n  const redirectPath = handleRedirects(c);';
if (c.includes(old)) {
  const nuevo = '  // PRE-HANDLER CODE: Place code here to execute BEFORE the route handler runs.\n  // Reset lang=en cookie to force pt-BR default (Suitee is a Brazilian platform)\n  const rawCookies = req.header(\"cookie\") ?? \"\";\n  if (rawCookies.includes(\"lang=ImVuIg\")) {\n    setCookie(c, \"lang\", \"\", { path: \"/\", maxAge: 0, httpOnly: true });\n  }\n  const redirectPath = handleRedirects(c);';
  c = c.replace(old, nuevo);
  fs.writeFileSync(p, c, 'utf8');
  console.log('[pt-BR patch] ✅ middleware.js patched');
} else {
  console.log('[pt-BR patch] ✓ middleware.js already patched');
}
  " "$MIDDLEWARE_JS"
fi

# 5. Patch server-build: treat lang='en' as unset (en was old default, now pt-BR)
if [ -n "$SERVER_BUILD" ] && [ -f "$SERVER_BUILD" ]; then
  node -e "
const fs = require('fs');
const p = process.argv[1];
let c = fs.readFileSync(p, 'utf8');
let changed = false;

// root loader: also override lang=en
const r1old = '  let lang = await langCookie.parse(cookieHeader);\n  if (!APP_I18N_OPTIONS.supportedLangs.includes(lang)) {\n    lang = \"pt-BR\";\n  }';
const r1new = '  let lang = await langCookie.parse(cookieHeader);\n  if (!APP_I18N_OPTIONS.supportedLangs.includes(lang) || lang === \"en\") {\n    lang = \"pt-BR\";\n  }';
if (c.includes(r1old)) { c = c.replace(r1old, r1new); changed = true; }

// handleRequest: also override lang=en
const r2old = '  let language = await langCookie.parse(request.headers.get(\"cookie\") ?? \"\");\n  if (!APP_I18N_OPTIONS.supportedLangs.includes(language)) {\n    language = \"pt-BR\";\n  }';
const r2new = '  let language = await langCookie.parse(request.headers.get(\"cookie\") ?? \"\");\n  if (!APP_I18N_OPTIONS.supportedLangs.includes(language) || language === \"en\") {\n    language = \"pt-BR\";\n  }';
if (c.includes(r2old)) { c = c.replace(r2old, r2new); changed = true; }

if (changed) { fs.writeFileSync(p, c, 'utf8'); console.log('[pt-BR patch] ✅ server-build: lang=en override patched'); }
else { console.log('[pt-BR patch] ✓ server-build: lang=en override already patched'); }
  " "$SERVER_BUILD"
fi

# 7. Configure Suitee branding in Documenso DB
# Sets brandingEnabled=true and uploads the Suitee logo as BYTES_64 to OrganisationGlobalSettings
# and TeamGlobalSettings so the signing page shows the Suitee logo instead of the Documenso wordmark.
SUITEE_LOGO_SRC="/data/suitee-logo.png"
if [ ! -f "$SUITEE_LOGO_SRC" ]; then
  # Copy from the baked-in location inside the client build (placed by docker cp at deploy time)
  if [ -f "/app/apps/remix/build/client/suitee-logo.png" ]; then
    cp /app/apps/remix/build/client/suitee-logo.png "$SUITEE_LOGO_SRC"
  fi
fi

if [ -f "$SUITEE_LOGO_SRC" ]; then
  node -e "
const fs   = require('fs');
const { Client } = require('pg');

const logoB64 = fs.readFileSync(process.argv[1]).toString('base64');
const payload  = JSON.stringify({ type: 'BYTES_64', data: logoB64 });

const dbUrl = process.env.NEXT_PRIVATE_DATABASE_URL || process.env.NEXT_PRIVATE_DIRECT_DATABASE_URL;
const client = new Client(dbUrl);

(async () => {
  try {
    await client.connect();

    const orgOverride = (process.env.DOCUMENSO_ORG_ID || '').trim();
    const teamOverride = (process.env.DOCUMENSO_TEAM_ID || '').trim();

    let orgRow = null;
    if (orgOverride) {
      const orgRes = await client.query(
        'SELECT id, \"organisationGlobalSettingsId\" FROM \"Organisation\" WHERE id = \$1 LIMIT 1',
        [orgOverride]
      );
      orgRow = orgRes.rows[0] || null;
    } else {
      const orgRes = await client.query(
        'SELECT id, \"organisationGlobalSettingsId\" FROM \"Organisation\" ORDER BY CASE WHEN LOWER(name) LIKE \x27%suitee%\x27 THEN 0 WHEN id = \x27org_suitee_admin_1\x27 THEN 1 ELSE 2 END, id ASC LIMIT 1'
      );
      orgRow = orgRes.rows[0] || null;
    }

    if (orgRow && orgRow.organisationGlobalSettingsId) {
      await client.query(
        'UPDATE \"OrganisationGlobalSettings\" SET \"brandingEnabled\"=true, \"brandingLogo\"=\$1, \"brandingUrl\"=\$2 WHERE id=\$3',
        [payload, 'https://suitee.com.br', orgRow.organisationGlobalSettingsId]
      );
      console.log('[branding patch] ✅ Organisation branding set (org=' + orgRow.id + ')');
    }

    let teamRow = null;
    if (teamOverride && /^\d+$/.test(teamOverride)) {
      const tRes = await client.query(
        'SELECT id, \"teamGlobalSettingsId\" FROM \"Team\" WHERE id = \$1 LIMIT 1',
        [Number(teamOverride)]
      );
      teamRow = tRes.rows[0] || null;
    } else if (orgRow) {
      const tRes = await client.query(
        'SELECT id, \"teamGlobalSettingsId\" FROM \"Team\" WHERE \"organisationId\" = \$1 OR LOWER(name) LIKE \x27%suitee%\x27 ORDER BY CASE WHEN LOWER(name) LIKE \x27%suitee%\x27 THEN 0 ELSE 1 END, id ASC LIMIT 1',
        [orgRow.id]
      );
      teamRow = tRes.rows[0] || null;
    } else {
      const tRes = await client.query(
        'SELECT id, \"teamGlobalSettingsId\" FROM \"Team\" ORDER BY CASE WHEN LOWER(name) LIKE \x27%suitee%\x27 THEN 0 ELSE 1 END, id ASC LIMIT 1'
      );
      teamRow = tRes.rows[0] || null;
    }

    if (teamRow && teamRow.teamGlobalSettingsId) {
      await client.query(
        'UPDATE \"TeamGlobalSettings\" SET \"brandingEnabled\"=true, \"brandingLogo\"=\$1, \"brandingUrl\"=\$2 WHERE id=\$3',
        [payload, 'https://suitee.com.br', teamRow.teamGlobalSettingsId]
      );
      console.log('[branding patch] ✅ Team branding set (team=' + teamRow.id + ')');
    }
  } catch (e) {
    console.error('[branding patch] DB error:', e.message);
  } finally {
    await client.end().catch(() => {});
  }
})();
" "$SUITEE_LOGO_SRC"
  echo "[pt-BR patch] ✅ Suitee branding configured."
else
  echo "[pt-BR patch] ⚠ suitee-logo.png not found — branding skipped."
fi
