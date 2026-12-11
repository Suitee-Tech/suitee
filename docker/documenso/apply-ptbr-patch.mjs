#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const APP_DIR = (process.env.DOCUMENSO_APP_DIR || "/app").replace(/\/+$/, "");
const require = createRequire(path.join(APP_DIR, "apps/remix/package.json"));

const modeArg = process.argv.find((arg) => arg === "--files-only" || arg === "--db-only");
const runFiles = modeArg !== "--db-only";
const runDb = modeArg !== "--files-only" && process.env.DOCUMENSO_SKIP_DB_PATCH !== "1";

function assertSafeSqlDefault(value, name) {
  if (!/^[A-Za-z0-9_./:+ -]{1,64}$/.test(value)) {
    throw new Error(`Invalid ${name}: ${value}`);
  }
  return value.replace(/'/g, "''");
}

const DEFAULT_LANG = (process.env.DOCUMENSO_DEFAULT_LANGUAGE || "pt-BR").trim() || "pt-BR";
const DEFAULT_TZ = (process.env.DOCUMENSO_DEFAULT_TIMEZONE || process.env.APP_TIMEZONE || "America/Sao_Paulo").trim() || "America/Sao_Paulo";
const DEFAULT_DATE_FORMAT = (process.env.DOCUMENSO_DEFAULT_DATE_FORMAT || "dd/MM/yyyy HH:mm").trim() || "dd/MM/yyyy HH:mm";

const PT_BR_TRANSLATIONS = {
  "+++t2o": ["Detalhes do Registro de Auditoria"],
  "+1o8Fo": ["Para aprovar este campo, você precisa estar conectado."],
  "+S1wVd": ["Por favor, insira um número"],
  "+edpHL": ["Reautorizar e tentar novamente"],
  "+mc1rx": ["O código de autenticação de dois fatores informado está incorreto."],
  "+qNqCg": ["Para aprovar este documento, você precisa estar conectado."],
  "/3nWY4": ["Seu navegador não oferece suporte a passkeys, que é obrigatório para visualizar este documento."],
  "/8gV1i": ["Algo deu errado ao preparar a assinatura remota. Tente novamente."],
  "/Ayfu5": ["Para visualizar este documento, você precisa estar conectado."],
  "/EYajH": ["Ocultar campos"],
  "/MIfVY": ["Adicione um motivo opcional para cancelar estes documentos"],
  "/b7tcH": ["Não foi possível enviar o e-mail. Tente novamente ou entre em contato com o suporte."],
  "/cy2iW": ["Documento já assinado"],
  "/epgbi": ["Status da Assinatura"],
  "/q61RE": ["Nenhum documento selecionado"],
  "/r3IHF": [["user"], " rejeitou o documento"],
  "/TGpqw": ["Você foi removido do documento \"", ["documentName"], "\" por um administrador, normalmente a pedido do remetente."],
  "00WPZ4": ["Digite o Texto"],
  "0G2cou": ["Você visualizou o documento"],
  "0P/wlz": ["Sua janela de assinatura para este documento expirou. Entre em contato com o remetente para receber um novo convite."],
  "0Xw+UZ": ["Desenhar assinatura"],
  "0b5y90": ["Signatários Cadastrados"],
  "0enyQt": ["Você precisa configurar uma passkey para auxiliar neste documento."],
  "0i0lIG": ["Enviar e-mail ao signatário se o documento ainda estiver pendente"],
  "0nj8mF": ["Ordem de Assinatura"],
  "0uyMca": ["Se você não esperava este e-mail ou acredita que seja spam, pode denunciar o remetente para análise."],
  "11PO1v": [["user"], " atualizou o documento"],
  "1POTeu": ["Seu navegador não oferece suporte a passkeys, que é obrigatório para assinar este campo."],
  "1P2uDy": ["O destinatário assinou o documento"],
  "1T7/8V": ["Você atualizou um destinatário"],
  "1VjGSZ": ["Você enviou o documento"],
  "1Xf78o": [["user"], " atualizou um destinatário"],
  "1amHVx": ["O documento foi rejeitado externamente por ", ["onBehalfOf"], " em nome do destinatário"],
  "1fxJW2": ["Job de selagem acionado"],
  "1tNsas": [["user"], " excluiu um item do envelope com título ", ["0"]],
  "1zBBaU": ["Seu link de assinatura expirou. Entre em contato com o remetente para solicitar um novo."],
  "20iABE": [["0", "plural", { one: ["Página ", ["1"], " de ", ["2"], " - ", "#", " destinatário encontrado"], other: ["Página ", ["3"], " de ", ["4"], " - ", "#", " destinatários encontrados"] }]],
  "20vrRz": ["Você atualizou o título do documento"],
  "26GPSi": ["Você removeu a assinatura de um campo"],
  "2KA9I0": ["Atualizar Documento"],
  "2KOXNS": [["user"], " removeu um destinatário como administrador"],
  "2Od+D4": ["Nenhuma ação adicional é necessária"],
  "2U3Ttt": [["user"], " removeu um campo"],
  "2Yi0sL": [["user"], " atualizou o ID externo do documento"],
  "2dLX4t": [["user"], " atualizou os requisitos de autenticação de assinatura do documento"],
  "2j0PcN": ["Você removeu um destinatário como administrador"],
  "2wxgft": ["Renomear"],
  "3A11D8": ["Você atualizou os requisitos de autenticação de acesso do documento"],
  "3iLYme": [["user"], " colocou em cópia no documento"],
  "3iXiHx": [["user"], " solicitou uma assinatura remota"],
  "3ppXDU": ["Status de Leitura"],
  "3rpjMQ": ["Você excluiu um item do envelope com título ", ["0"]],
  "4KD4Xs": ["Ocultar conteúdo"],
  "4ZaZrg": ["Falha ao baixar registros de auditoria. Tente novamente mais tarde."],
  "4hX4K0": ["Você precisa configurar uma passkey para marcar este documento como visualizado."],
  "4lJxUg": [["user"], " enviou um e-mail para ", ["0"]],
  "4oMw2I": [["user"], " reenviou um e-mail para ", ["0"]],
  "5/gxQY": ["E-mail enviado"],
  "5RmmV2": ["Nenhuma senha definida"],
  "5cJXlQ": ["Certificados"],
  "6h8Ych": ["Cc"],
  "6hqNMN": ["Para auxiliar neste campo, você precisa estar conectado."],
  "7i+dSI": ["Digite o Número"],
  "8mekIb": ["Exigir passkey"],
  "8xIt0K": ["Você precisa configurar 2FA para visualizar este campo."],
  "9Vnjc9": ["Inserir"],
  "9aRarV": ["Mostrar conteúdo"],
  "9fARhA": [["0"], " campo"],
  "9fU77r": ["Seu navegador não oferece suporte a passkeys, que é obrigatório para auxiliar neste campo."],
  "9mo7VM": ["Não foi possível iniciar o fluxo de assinatura"],
  "9uI/rE": ["Desfazer"],
  "AWOSPo": ["Aumentar zoom"],
  "B8r0lp": ["Seu navegador não oferece suporte a passkeys, que é obrigatório para aprovar este documento."],
  "BFfLi7": ["Preferências do certificado atualizadas"],
  "BNWPse": ["<0>Todos</0> - Visível para você e todos os membros da equipe."],
  "CPwo1n": ["Este documento já foi assinado e nenhuma ação adicional foi realizada."],
  "CRbTPr": ["Para assinar este campo, você precisa estar conectado como <0>", ["0"], "</0>"],
  "CYQFDX": ["Você precisa configurar 2FA para aprovar este documento."],
  "DJe1Mz": ["Nenhum (Sobrescreve configurações globais)"],
  "DOQ5a5": ["Você precisa configurar 2FA para auxiliar neste documento."],
  "DU2jWB": ["Algo deu errado ao aplicar sua assinatura. Tente novamente."],
  "E+aTiS": ["Suas preferências de certificado foram atualizadas"],
  "Ebi6/q": ["Autenticação por senha indisponível"],
  "F7RTIM": ["Você precisa configurar uma passkey para auxiliar neste campo."],
  "FGSN4s": ["Passkey"],
  "FIvn/O": ["Você precisa configurar 2FA para assinar este documento."],
  "FjkaiT": ["Diminuir zoom"],
  "FtYlSl": ["A imagem deve ser menor que 5MB."],
  "GgTkiO": ["Não foi possível enviar a imagem"],
  "H6L0ra": ["Não foi possível carregar a imagem. Tente novamente."],
  "IQmx0w": ["Enviar link de configuração"],
  "IagCbF": ["URL"],
  "IfDaE8": ["Para visualizar este campo, você precisa estar conectado."],
  "IoBmGn": ["Assine apenas se você conhecer e estiver esperando este remetente. <0>Denunciar remetente</0>"],
  "JQtwl2": ["Selecionar Opção"],
  "JWQdoT": ["Continue auxiliando no documento."],
  "K+AYNB": ["Ocultar campo"],
  "LSDq/B": ["Digite as Iniciais"],
  "M6m1Kf": ["O login com senha está desativado nesta instância. Entre em contato com o suporte."],
  "M9Q7DY": ["Voltar ao Início"],
  "METOzD": ["Você precisa configurar 2FA para aprovar este campo."],
  "MI6flp": ["Exigir senha"],
  "MtkqZc": ["Rádio"],
  "NIC9IF": ["Conta do Remetente Desativada"],
  "ONVstz": ["Para auxiliar neste campo, você precisa estar conectado como <0>", ["0"], "</0>"],
  "OPQmLJ": ["Assinar Documento — Suitee"],
  "ORNvzs": ["Algoritmo de assinatura não suportado"],
  "P3LK31": ["Token 2FA"],
  "PRRaD1": ["Erro ao carregar página"],
  "Pdq4/9": ["Enviar Nova Imagem"],
  "PeALvN": ["Digite o Nome"],
  "QMeoTR": ["Para assinar este documento, você precisa estar conectado como <0>", ["0"], "</0>"],
  "Qdhbu7": ["A assinatura deste campo exige uma senha, mas sua conta não possui uma. Podemos enviar um link por e-mail para definir uma. Depois disso, faça login novamente e retorne a este documento para continuar."],
  "SMBg7e": ["Seu certificado de assinatura é inválido, expirou ou está sem uma chave obrigatória. Entre em contato com seu administrador ou provedor de assinatura."],
  "SPs+/k": ["Seu navegador não oferece suporte a passkeys, que é obrigatório para assinar este documento."],
  "STd2bk": ["Selecionar Opções"],
  "SumPOp": ["Por favor, envie um arquivo de imagem válido."],
  "SVyf2o": ["Conteúdo"],
  "TDI15k": ["Por favor, digite suas iniciais"],
  "TgVmnQ": ["Você precisa configurar uma passkey para visualizar este campo."],
  "UJnlMt": ["Você precisa configurar 2FA para assinar este campo."],
  "V04HNh": ["CC"],
  "V96qJ4": ["Seu navegador não oferece suporte a passkeys, que é obrigatório para aprovar este campo."],
  "VsAS40": ["Você precisa configurar 2FA para visualizar este documento."],
  "WQfWUo": ["Esta imagem é inválida; envie um arquivo de imagem válido."],
  "XIYUEf": ["Você precisa configurar uma passkey para aprovar este campo."],
  "Y+pzUq": ["2FA"],
  "YSgYb3": ["Mostrar campos"],
  "a4U0oi": ["O provedor de assinatura não respondeu a tempo. Tente novamente."],
  "aWOmQT": ["Sua conta não possui senha e o login com senha está desativado. Entre em contato com o remetente para usar outro método de autenticação."],
  "arYgp2": ["Para aprovar este documento, você precisa estar conectado como <0>", ["0"], "</0>"],
  "b0MCOv": ["Nenhuma credencial de assinatura disponível"],
  "bYMMvN": ["Para auxiliar neste documento, você precisa estar conectado."],
  "cWuEV9": ["Para assinar este campo, você precisa estar conectado."],
  "eV5/bb": ["Para assinar este documento, você precisa estar conectado."],
  "g2UNkE": ["Desenvolvido por"],
  "gTdbtf": ["Você precisa configurar uma passkey para aprovar este documento."],
  "h/M1EH": ["Exigir conta"],
  "h3XSSB": ["Passkeys não puderam ser usadas aqui. Se este documento estiver incorporado em outro site, esse site precisa permitir passkeys na incorporação."],
  "h99y1O": ["Por favor, insira um valor"],
  "hFthoo": ["Exemplos"],
  "i1ibmE": ["Nenhum documento encontrado"],
  "iOx6gD": ["Seu navegador não oferece suporte a passkeys, que é obrigatório para auxiliar neste documento."],
  "jKibyt": ["Redefinir zoom"],
  "jY/IM9": ["Digite o E-mail"],
  "k+RCzi": ["<0>Somente administradores</0> - Visível para você e administradores da equipe."],
  "k4uHrf": ["Seu navegador não oferece suporte a passkeys, que é obrigatório para marcar este documento como visualizado."],
  "kZzhRe": [["0", "plural", { one: ["Página ", ["1"], " de ", ["2"], " - ", "#", " campo encontrado"], other: ["Página ", ["3"], " de ", ["4"], " - ", "#", " campos encontrados"] }]],
  "kzjCd1": ["Você precisa configurar uma passkey para assinar este campo."],
  "miNpY8": ["Algo deu errado ao renderizar o documento. Tente novamente ou entre em contato com o suporte."],
  "mkMLq4": ["Recolher barra lateral"],
  "n3shNf": ["Para visualizar este documento, você precisa estar conectado como <0>", ["0"], "</0>"],
  "nHNeUw": ["Seu navegador não oferece suporte a passkeys, que é obrigatório para visualizar este campo."],
  "nOnhAE": ["Enviamos um link para ", ["0"], ". Acesse-o para definir sua senha e entre novamente para continuar."],
  "nsZQVq": ["Para aprovar este campo, você precisa estar conectado como <0>", ["0"], "</0>"],
  "o4yZP5": ["Você precisa configurar uma passkey para visualizar este documento."],
  "oWVp8K": ["Aplicando sua assinatura..."],
  "pzY5XK": ["Por favor, insira seu endereço de e-mail"],
  "qGxNQj": ["Autorize sua assinatura com o provedor na janela pop-up"],
  "qisr+c": ["Você precisa configurar uma passkey para assinar este documento."],
  "rU5u6k": ["CC"],
  "rvnh8H": ["Exigir 2FA"],
  "sJFiwM": ["Você solicitou uma assinatura remota"],
  "sJNCLi": ["Você assinou um campo"],
  "tAWR5K": ["Sua autorização de assinatura expirou antes de ser aplicada. Reautorize para tentar novamente."],
  "tMu2Dt": ["Para auxiliar neste documento, você precisa estar conectado como <0>", ["0"], "</0>"],
  "trzfqs": ["Por favor, insira seu nome completo"],
  "tugdy6": ["Expandir barra lateral"],
  "uAQUqI": ["Status"],
  "uYuGGP": [["user"], " assinou o documento"],
  "uzon4T": ["Para visualizar este campo, você precisa estar conectado como <0>", ["0"], "</0>"],
  "v4fiSg": ["Verifique seu e-mail"],
  "v5fTBm": ["<0>Gerentes e acima</0> - Visível para você, gerentes e administradores da equipe."],
  "vCZPQF": ["Se acreditar que isso é um engano, entre em contato diretamente com o remetente."],
  "vpjA+R": ["Ainda não é a sua vez de assinar"],
  "vv7kpg": ["Cancelado"],
  "wDPfhI": ["Aqui você pode definir preferências de certificado e registro de auditoria da equipe."],
  "wQQdcH": ["Página ", ["pageNumber"], " de ", ["numPages"]],
  "wSzd9O": ["Destinatário autenticado com o provedor de assinatura"],
  "wdbTJa": ["Você precisa configurar 2FA para auxiliar neste campo."],
  "xMteVi": ["E-mail reenviado"],
  "xcF61e": [["user"], " removeu a assinatura de um campo"],
  "xnytS3": ["Seu provedor de assinatura não retornou credenciais utilizáveis para esta conta. Contate o administrador."],
  "xowcRf": ["Termos de Serviço"],
  "xtV/TQ": ["O certificado de assinatura é inválido"],
  "xxPhAL": ["Não foi possível atualizar suas preferências de certificado no momento. Tente novamente mais tarde."],
  "yLs0D4": ["Controla quais membros da equipe podem visualizar e acessar este documento. O proprietário e os destinatários atribuídos sempre têm acesso."],
  "yQudnN": ["Redefinir preferências do documento"],
  "ygCKqB": ["Parar"],
  "z3TtnE": ["O documento foi rejeitado externamente em nome do destinatário"],
  "z4M1Kw": ["Você atualizou um campo"],
  "z8JKIu": ["Obrigado por nos avisar. Marcamos este remetente para análise. Se tiver dúvidas, entre em contato com nossa <0>equipe de suporte</0>."],
  "zQRK7n": ["Este documento não está mais disponível para assinatura porque a conta remetente foi desativada."],
  "zgM2eX": ["Continue visualizando o documento."],
  "zwoL0C": ["Não foi possível cancelar este documento no momento. Tente novamente."]
};

function updateFile(filePath, transform, label) {
  if (!fs.existsSync(filePath)) return false;
  const original = fs.readFileSync(filePath, "utf8");
  const updated = transform(original);
  if (updated !== original) {
    fs.writeFileSync(filePath, updated, "utf8");
    console.log(`[pt-BR patch] ✅ ${label}: patched`);
    return true;
  }
  console.log(`[pt-BR patch] ✓ ${label}: already up to date`);
  return false;
}

function patchServerHonoAndSchema() {
  const honoBase = path.join(APP_DIR, "apps/remix/build/server/hono");
  updateFile(
    path.join(honoBase, "packages/lib/constants/locales.js"),
    (c) =>
      c
        .replace(/sourceLang:\s*'en'/g, `sourceLang: '${DEFAULT_LANG}'`)
        .replace(/defaultLocale:\s*'en-US'/g, `defaultLocale: '${DEFAULT_LANG}'`)
        .replace(/\.catch\('en'\)/g, `.catch('${DEFAULT_LANG}')`),
    "locales.js"
  );

  updateFile(
    path.join(honoBase, "packages/lib/constants/time-zones.js"),
    (c) =>
      c.replace(
        /DEFAULT_DOCUMENT_TIME_ZONE\s*=\s*'Etc\/UTC'/g,
        `DEFAULT_DOCUMENT_TIME_ZONE = '${DEFAULT_TZ}'`
      ),
    "time-zones.js"
  );

  updateFile(
    path.join(honoBase, "packages/lib/constants/date-formats.js"),
    (c) =>
      c.replace(
        /DEFAULT_DOCUMENT_DATE_FORMAT\s*=\s*'yyyy-MM-dd hh:mm a'/g,
        `DEFAULT_DOCUMENT_DATE_FORMAT = '${DEFAULT_DATE_FORMAT}'`
      ),
    "date-formats.js"
  );

  updateFile(
    path.join(honoBase, "packages/lib/utils/organisations.js"),
    (c) =>
      c
        .replace(/documentLanguage:\s*'en'/g, `documentLanguage: '${DEFAULT_LANG}'`)
        .replace(
          /(generateDefaultOrganisationSettings\s*=[\s\S]{0,400}?)documentTimezone:\s*null/,
          `$1documentTimezone: '${DEFAULT_TZ}'`
        ),
    "organisations.js"
  );

  updateFile(
    path.join(honoBase, "packages/lib/constants/app.js"),
    (c) =>
      c.replace(
        /const NEXT_PRIVATE_INTERNAL_WEBAPP_URL\s*=\s*\(\)\s*=>\s*env\('NEXT_PRIVATE_INTERNAL_WEBAPP_URL'\)\s*\?\?\s*NEXT_PUBLIC_WEBAPP_URL\(\);/,
        `const NEXT_PRIVATE_INTERNAL_WEBAPP_URL = () => env('NEXT_PRIVATE_INTERNAL_WEBAPP_URL') ?? 'http://localhost:3000';`
      ),
    "constants/app.js"
  );

  for (const pdfHelper of [
    path.join(honoBase, "packages/lib/server-only/pdf/render-certificate.js"),
    path.join(honoBase, "packages/lib/server-only/pdf/render-audit-logs.js"),
  ]) {
    updateFile(
      pdfHelper,
      (c) => c.replace(/\.toFormat\('yyyy-MM-dd hh:mm:ss a \(ZZZZ\)'\)/g, ".toFormat('dd/MM/yyyy HH:mm:ss (ZZZZ)')"),
      path.basename(pdfHelper)
    );
  }

  updateFile(
    path.join(honoBase, "server/middleware.js"),
    (c) => {
      if (c.includes("Reset lang=en cookie to force pt-BR default")) return c;
      return c.replace(
        /(\s*const redirectPath\s*=\s*handleRedirects\(c\);)/,
        `\n  // Reset lang=en cookie to force ${DEFAULT_LANG} default (Suitee is a Brazilian platform)\n  const rawCookies = req.header("cookie") ?? "";\n  if (rawCookies.includes("lang=ImVuIg")) {\n    setCookie(c, "lang", "", { path: "/", maxAge: 0, httpOnly: true });\n  }$1`
      );
    },
    "middleware.js"
  );

  updateFile(
    path.join(APP_DIR, "packages/prisma/schema.prisma"),
    (c) =>
      c
        .replace(/(timezone\s+String\?\s+@default\(")Etc\/UTC("\))/g, `$1${DEFAULT_TZ}$2`)
        .replace(/(dateFormat\s+String\?\s+@default\(")yyyy-MM-dd hh:mm a("\))/g, `$1${DEFAULT_DATE_FORMAT}$2`)
        .replace(/(documentDateFormat\s+String\s+@default\(")yyyy-MM-dd hh:mm a("\))/g, `$1${DEFAULT_DATE_FORMAT}$2`)
        .replace(/((?:language|documentLanguage)\s+String\s+@default\(")en("\))/g, `$1${DEFAULT_LANG}$2`),
    "schema.prisma"
  );
}

function patchServerBuild() {
  const serverAssetsDir = path.join(APP_DIR, "apps/remix/build/server/assets");
  if (!fs.existsSync(serverAssetsDir)) return;

  for (const file of fs.readdirSync(serverAssetsDir)) {
    if (/^server-build-.*\.js$/.test(file)) {
      const fullPath = path.join(serverAssetsDir, file);
      updateFile(
        fullPath,
        (c) => {
          let next = c
            .replace(/sourceLang:\s*"en"/g, `sourceLang: "${DEFAULT_LANG}"`)
            .replace(/defaultLocale:\s*"en-US"/g, `defaultLocale: "${DEFAULT_LANG}"`)
            .replace(/\.catch\("en"\)/g, `.catch("${DEFAULT_LANG}")`)
            .replace(/DEFAULT_DOCUMENT_TIME_ZONE\s*=\s*"Etc\/UTC"/g, `DEFAULT_DOCUMENT_TIME_ZONE = "${DEFAULT_TZ}"`)
            .replace(/DEFAULT_DOCUMENT_DATE_FORMAT\s*=\s*"yyyy-MM-dd hh:mm a"/g, `DEFAULT_DOCUMENT_DATE_FORMAT = "${DEFAULT_DATE_FORMAT}"`)
            .replace(/(generateDefaultOrganisationSettings\s*=\s*\(\)\s*=>\s*\{[\s\S]{0,400}?)documentLanguage:\s*"en"/g, `$1documentLanguage: "${DEFAULT_LANG}"`)
            .replace(/(generateDefaultOrganisationSettings\s*=\s*\(\)\s*=>\s*\{[\s\S]{0,400}?)documentTimezone:\s*null/g, `$1documentTimezone: "${DEFAULT_TZ}"`)
            .replace(/(documentMeta(?:\?)?\.language\s*\?\?\s*)"en"/g, `$1"${DEFAULT_LANG}"`)
            .replace(/\.toFormat\("yyyy-MM-dd hh:mm:ss a \(ZZZZ\)"\)/g, `.toFormat("dd/MM/yyyy HH:mm:ss (ZZZZ)")`);

          next = next.replace(
            /const parseLanguageFromLocale\s*=\s*\(locale\)\s*=>\s*\{\s*const \[language,\s*_country\]\s*=\s*locale\.split\("-"\);\s*const foundSupportedLanguage\s*=\s*APP_I18N_OPTIONS\.supportedLangs\.find\(\(lang\)\s*=>\s*lang\s*===\s*language\);\s*if\s*\(!foundSupportedLanguage\)\s*\{\s*return null;\s*\}\s*return foundSupportedLanguage;\s*\};/,
            `const parseLanguageFromLocale = (locale) => {\n  const normalized = locale.trim().split(";")[0].trim();\n  const exactMatch = APP_I18N_OPTIONS.supportedLangs.find((lang) => lang === normalized);\n  if (exactMatch) return exactMatch;\n  const [language, _country] = normalized.split("-");\n  const foundSupportedLanguage = APP_I18N_OPTIONS.supportedLangs.find((lang) => lang === language);\n  if (!foundSupportedLanguage) {\n    return null;\n  }\n  return foundSupportedLanguage;\n};`
          );

          next = next.replace(
            /if\s*\(!APP_I18N_OPTIONS\.supportedLangs\.includes\(language\)\)\s*\{\s*language\s*=\s*extractLocaleData\(\{\s*headers:\s*request\.headers\s*\}\)\.lang;\s*\}/g,
            `if (!APP_I18N_OPTIONS.supportedLangs.includes(language) || language === "en") {\n    language = "${DEFAULT_LANG}";\n  }`
          );

          next = next.replace(
            /if\s*\(!APP_I18N_OPTIONS\.supportedLangs\.includes\(lang\)\)\s*\{\s*lang\s*=\s*extractLocaleData\(\{\s*headers:\s*request\.headers\s*\}\)\.lang;\s*\}/g,
            `if (!APP_I18N_OPTIONS.supportedLangs.includes(lang) || lang === "en") {\n    lang = "${DEFAULT_LANG}";\n  }`
          );

          if (!next.includes(`language = "${DEFAULT_LANG}"`) || !next.includes(`lang = "${DEFAULT_LANG}"`)) {
            throw new Error(`Failed to patch SSR locale guard inside ${file}`);
          }
          return next;
        },
        file
      );
    }

    if (/\.js$/.test(file) && file.includes("seal-document.handler")) {
      updateFile(
        path.join(serverAssetsDir, file),
        (c) => c.replace(/\.toFormat\("yyyy-MM-dd hh:mm:ss a \(ZZZZ\)"\)/g, `.toFormat("dd/MM/yyyy HH:mm:ss (ZZZZ)")`),
        file
      );
    }
  }
}

function patchClientAssets() {
  const clientAssetsDir = path.join(APP_DIR, "apps/remix/build/client/assets");
  if (!fs.existsSync(clientAssetsDir)) return;

  for (const file of fs.readdirSync(clientAssetsDir)) {
    if (!file.endsWith(".js") || file.startsWith("web-")) continue;
    const fullPath = path.join(clientAssetsDir, file);

    if (/^locales-.*\.js$/.test(file)) {
      updateFile(
        fullPath,
        (c) =>
          c
            .replace(/sourceLang:\s*"en"/g, `sourceLang:"${DEFAULT_LANG}"`)
            .replace(/defaultLocale:\s*"en-US"/g, `defaultLocale:"${DEFAULT_LANG}"`)
            .replace(/\.catch\("en"\)/g, `.catch("${DEFAULT_LANG}")`),
        `client/${file}`
      );
    } else if (/^entry\.client-.*\.js$/.test(file)) {
      updateFile(
        fullPath,
        (c) => {
          const updated = c.replace(
            /([\w$]+)\(([\w$]+)\("lang"\)\)\|\|"en"/g,
            `(r=>!r||r==="en"?"${DEFAULT_LANG}":r)($1($2("lang")))`
          );
          if (!updated.includes(`"${DEFAULT_LANG}"`)) {
            throw new Error(`Failed to patch entry.client language fallback in ${file}`);
          }
          return updated;
        },
        `client/${file}`
      );
    } else if (/^time-zones-.*\.js$/.test(file)) {
      updateFile(
        fullPath,
        (c) => c.replace(/(=\s*)"Etc\/UTC"/g, `$1"${DEFAULT_TZ}"`),
        `client/${file}`
      );
    } else if (/^date-formats-.*\.js$/.test(file)) {
      updateFile(
        fullPath,
        (c) => c.replace(/(=\s*)"yyyy-MM-dd hh:mm a"/g, `$1"${DEFAULT_DATE_FORMAT}"`),
        `client/${file}`
      );
    } else if (/^organisations-.*\.js$/.test(file)) {
      updateFile(
        fullPath,
        (c) =>
          c.replace(
            /documentLanguage:"en",documentTimezone:null/g,
            `documentLanguage:"${DEFAULT_LANG}",documentTimezone:"${DEFAULT_TZ}"`
          ),
        `client/${file}`
      );
    } else if (/legacy_editor|envelope-editor-renderer/.test(file)) {
      updateFile(
        fullPath,
        (c) => c.replace(/language\?\?"en"/g, `language??"${DEFAULT_LANG}"`),
        `client/${file}`
      );
    }
  }
}

async function patchPtBrTranslationFile(filePath, label) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  if (!content.includes("Assinar Documento") || !content.includes("JSON.parse(")) return;

  let messages;
  try {
    const mod = await import(`${pathToFileURL(filePath).href}?v=${Date.now()}`);
    messages = mod.messages;
  } catch {
    messages = null;
  }

  const start = content.indexOf("JSON.parse(");
  const tailMarker = content.lastIndexOf(");");
  const endParen = tailMarker >= 0 ? tailMarker : content.lastIndexOf(")");
  if (start < 0 || endParen <= start) return;

  if (!messages) {
    const arg = content.slice(start + "JSON.parse(".length, endParen).trim();
    const rawJson = arg.startsWith('"') ? JSON.parse(arg) : arg;
    messages = JSON.parse(rawJson);
  }

  let modified = false;
  const nextMessages = { ...messages };
  for (const [key, translated] of Object.entries(PT_BR_TRANSLATIONS)) {
    if (JSON.stringify(nextMessages[key]) !== JSON.stringify(translated)) {
      nextMessages[key] = translated;
      modified = true;
    }
  }

  if (!modified) {
    console.log(`[pt-BR patch] ✓ ${label}: translations already up to date`);
    return;
  }

  const serializedArg = JSON.stringify(JSON.stringify(nextMessages));
  const updated =
    content.slice(0, start) + `JSON.parse(${serializedArg})` + content.slice(endParen + 1);
  fs.writeFileSync(filePath, updated, "utf8");
  console.log(`[pt-BR patch] ✅ ${label}: updated ${Object.keys(PT_BR_TRANSLATIONS).length} pt-BR overrides`);
}

async function patchTranslations() {
  const dirs = [
    ["client", path.join(APP_DIR, "apps/remix/build/client/assets")],
    ["server", path.join(APP_DIR, "apps/remix/build/server/assets")],
    ["lib", path.join(APP_DIR, "apps/remix/build/server/hono/packages/lib/translations/pt-BR")],
  ];
  for (const [tag, dir] of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if ((tag === "lib" && file === "web.mjs") || /^web-.*\.js$/.test(file)) {
        await patchPtBrTranslationFile(path.join(dir, file), `${tag}/${file}`);
      }
    }
  }
}

async function patchDatabase() {
  const dbUrl = (process.env.NEXT_PRIVATE_DATABASE_URL || process.env.NEXT_PRIVATE_DIRECT_DATABASE_URL || "").trim();
  if (!dbUrl) {
    console.log("[pt-BR patch] ℹ DATABASE_URL unset — skipping DB defaults/branding step");
    return;
  }

  const { Client } = require("pg");
  const client = new Client(dbUrl);
  try {
    await client.connect();

    const orgSettingsTable = await client.query(
      "SELECT to_regclass('\"OrganisationGlobalSettings\"') AS rel"
    );
    if (orgSettingsTable.rows[0]?.rel) {
      await client.query(`
        ALTER TABLE "OrganisationGlobalSettings"
          ALTER COLUMN "documentLanguage" SET DEFAULT '${assertSafeSqlDefault(DEFAULT_LANG, "DOCUMENSO_DEFAULT_LANGUAGE")}',
          ALTER COLUMN "documentTimezone" SET DEFAULT '${assertSafeSqlDefault(DEFAULT_TZ, "DOCUMENSO_DEFAULT_TIMEZONE")}',
          ALTER COLUMN "documentDateFormat" SET DEFAULT '${assertSafeSqlDefault(DEFAULT_DATE_FORMAT, "DOCUMENSO_DEFAULT_DATE_FORMAT")}'
      `);
      const orgLangRes = await client.query(
        'UPDATE "OrganisationGlobalSettings" SET "documentLanguage" = $1 WHERE "documentLanguage" = $2',
        [DEFAULT_LANG, "en"]
      );
      const orgTzRes = await client.query(
        'UPDATE "OrganisationGlobalSettings" SET "documentTimezone" = $1 WHERE "documentTimezone" IS NULL',
        [DEFAULT_TZ]
      );
      const orgFmtRes = await client.query(
        'UPDATE "OrganisationGlobalSettings" SET "documentDateFormat" = $1 WHERE "documentDateFormat" = $2',
        [DEFAULT_DATE_FORMAT, "yyyy-MM-dd hh:mm a"]
      );
      console.log(
        `[pt-BR patch] ✅ OrganisationGlobalSettings updated (lang=${orgLangRes.rowCount}, tz=${orgTzRes.rowCount}, fmt=${orgFmtRes.rowCount})`
      );
    }

    const docMetaTable = await client.query('SELECT to_regclass(\'"DocumentMeta"\') AS rel');
    if (docMetaTable.rows[0]?.rel) {
      await client.query(`
        ALTER TABLE "DocumentMeta"
          ALTER COLUMN "language" SET DEFAULT '${assertSafeSqlDefault(DEFAULT_LANG, "DOCUMENSO_DEFAULT_LANGUAGE")}',
          ALTER COLUMN "timezone" SET DEFAULT '${assertSafeSqlDefault(DEFAULT_TZ, "DOCUMENSO_DEFAULT_TIMEZONE")}',
          ALTER COLUMN "dateFormat" SET DEFAULT '${assertSafeSqlDefault(DEFAULT_DATE_FORMAT, "DOCUMENSO_DEFAULT_DATE_FORMAT")}'
      `);
      const dmLangRes = await client.query(
        'UPDATE "DocumentMeta" SET "language" = $1 WHERE "language" = $2',
        [DEFAULT_LANG, "en"]
      );
      const dmTzRes = await client.query(
        'UPDATE "DocumentMeta" SET "timezone" = $1 WHERE "timezone" = $2 OR "timezone" IS NULL',
        [DEFAULT_TZ, "Etc/UTC"]
      );
      const dmFmtRes = await client.query(
        'UPDATE "DocumentMeta" SET "dateFormat" = $1 WHERE "dateFormat" = $2 OR "dateFormat" IS NULL',
        [DEFAULT_DATE_FORMAT, "yyyy-MM-dd hh:mm a"]
      );
      console.log(
        `[pt-BR patch] ✅ DocumentMeta updated (lang=${dmLangRes.rowCount}, tz=${dmTzRes.rowCount}, fmt=${dmFmtRes.rowCount})`
      );
    }

    let logoSrc = "/data/suitee-logo.png";
    const builtLogoSrc = path.join(APP_DIR, "apps/remix/build/client/suitee-logo.png");
    if (!fs.existsSync(logoSrc) && fs.existsSync(builtLogoSrc)) {
      try {
        fs.copyFileSync(builtLogoSrc, logoSrc);
      } catch {
        logoSrc = builtLogoSrc;
      }
    }
    if (fs.existsSync(logoSrc)) {
      const logoB64 = fs.readFileSync(logoSrc).toString("base64");
      const payload = JSON.stringify({ type: "BYTES_64", data: logoB64 });
      const orgOverride = (process.env.DOCUMENSO_ORG_ID || "").trim();
      const teamOverride = (process.env.DOCUMENSO_TEAM_ID || "").trim();

      let orgRow = null;
      if (orgOverride) {
        const orgRes = await client.query(
          'SELECT id, "organisationGlobalSettingsId" FROM "Organisation" WHERE id = $1 LIMIT 1',
          [orgOverride]
        );
        orgRow = orgRes.rows[0] || null;
      } else {
        const orgRes = await client.query(
          "SELECT id, \"organisationGlobalSettingsId\" FROM \"Organisation\" ORDER BY CASE WHEN LOWER(name) LIKE '%suitee%' THEN 0 WHEN id = 'org_suitee_admin_1' THEN 1 ELSE 2 END, id ASC LIMIT 1"
        );
        orgRow = orgRes.rows[0] || null;
      }
      if (orgRow?.organisationGlobalSettingsId) {
        await client.query(
          'UPDATE "OrganisationGlobalSettings" SET "brandingEnabled"=true, "brandingLogo"=$1, "brandingUrl"=$2 WHERE id=$3',
          [payload, "https://suitee.com.br", orgRow.organisationGlobalSettingsId]
        );
        console.log("[branding patch] ✅ Organisation branding set (org=" + orgRow.id + ")");
      }

      let teamRow = null;
      if (teamOverride && /^\d+$/.test(teamOverride)) {
        const tRes = await client.query(
          'SELECT id, "teamGlobalSettingsId" FROM "Team" WHERE id = $1 LIMIT 1',
          [Number(teamOverride)]
        );
        teamRow = tRes.rows[0] || null;
      } else if (orgRow) {
        const tRes = await client.query(
          'SELECT id, "teamGlobalSettingsId" FROM "Team" WHERE "organisationId" = $1 OR LOWER(name) LIKE \'%suitee%\' ORDER BY CASE WHEN LOWER(name) LIKE \'%suitee%\' THEN 0 ELSE 1 END, id ASC LIMIT 1',
          [orgRow.id]
        );
        teamRow = tRes.rows[0] || null;
      } else {
        const tRes = await client.query(
          "SELECT id, \"teamGlobalSettingsId\" FROM \"Team\" ORDER BY CASE WHEN LOWER(name) LIKE '%suitee%' THEN 0 ELSE 1 END, id ASC LIMIT 1"
        );
        teamRow = tRes.rows[0] || null;
      }
      if (teamRow?.teamGlobalSettingsId) {
        await client.query(
          'UPDATE "TeamGlobalSettings" SET "brandingEnabled"=true, "brandingLogo"=$1, "brandingUrl"=$2 WHERE id=$3',
          [payload, "https://suitee.com.br", teamRow.teamGlobalSettingsId]
        );
        console.log("[branding patch] ✅ Team branding set (team=" + teamRow.id + ")");
      }
    } else {
      console.log("[pt-BR patch] ℹ suitee-logo.png not found — branding skipped.");
    }
  } finally {
    await client.end().catch(() => {});
  }
}

async function main() {
  if (runFiles) {
    console.log(`[pt-BR patch] Applying file patches (${DEFAULT_LANG}, ${DEFAULT_TZ}, ${DEFAULT_DATE_FORMAT})...`);
    patchServerHonoAndSchema();
    patchServerBuild();
    patchClientAssets();
    await patchTranslations();
  }
  if (runDb) {
    await patchDatabase();
  }
  console.log("[pt-BR patch] ✅ Done.");
}

main().catch((err) => {
  console.error("[pt-BR patch] ERROR:", err);
  process.exit(1);
});
