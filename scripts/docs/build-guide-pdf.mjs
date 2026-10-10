#!/usr/bin/env node
/**
 * Gera o PDF do Guia do Projeto a partir de `docs/GUIA-DO-PROJETO.md`.
 *
 * Por que um gerador próprio: o repositório não tem pandoc/LaTeX/weasyprint
 * disponíveis, mas já tem Chromium (via Playwright, usado nos testes E2E) e
 * pypdf (via .venv, para validação). Este script converte um subconjunto
 * conhecido de Markdown para HTML com CSS de impressão e imprime com o
 * Chromium — sem adicionar dependência ao projeto.
 *
 * Uso:
 *   node scripts/docs/build-guide-pdf.mjs            # gera docs/GUIA-DO-PROJETO.pdf
 *   node scripts/docs/build-guide-pdf.mjs --html     # também grava o HTML intermediário
 *   node scripts/docs/build-guide-pdf.mjs --png      # também grava prévias das páginas
 */
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const fonte = join(raiz, "docs/GUIA-DO-PROJETO.md");
const destino = join(raiz, "docs/GUIA-DO-PROJETO.pdf");
const buildDir = join(raiz, "docs/.build");

// Playwright mora no node_modules do frontend; resolver a partir de lá evita
// dependência nova na raiz. O pacote instalado é `@playwright/test`, que
// reexporta `chromium`.
const require = createRequire(join(raiz, "toka/package.json"));
const { chromium } = require("@playwright/test");

const gerarHtml = process.argv.includes("--html");
const gerarPng = process.argv.includes("--png");

// ---------------------------------------------------------------- markdown --

const escapar = (t) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const slug = (t) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");

/** Inline: código, negrito, itálico, links e imagens. */
function inline(texto) {
  let t = escapar(texto);
  const guardados = [];
  const guardar = (html) => {
    guardados.push(html);
    return `\u0000${guardados.length - 1}\u0000`;
  };

  // imagens antes de links (mesma sintaxe base)
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) =>
    guardar(`<img src="${src}" alt="${alt}" />`),
  );
  // link com destino: vira texto + destino discreto (no PDF o path importa)
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, rotulo, href) => {
    const externo = /^https?:/i.test(href);
    if (externo) return guardar(`<a href="${href}">${rotulo}</a>`);
    if (href.startsWith("#")) return guardar(`<a href="${href}">${rotulo}</a>`);
    return guardar(`<a class="ref" href="${href}">${rotulo}</a>`);
  });
  t = t.replace(/`([^`]+)`/g, (_, c) => guardar(`<code>${c}</code>`));
  t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  t = t.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  t = t.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  t = t.replace(/\u0000(\d+)\u0000/g, (_, i) => guardados[Number(i)]);
  return t;
}

/** Divide uma linha de tabela em células, respeitando `\|` escapado. */
function celulas(linha) {
  const limpa = linha.trim().replace(/^\|/, "").replace(/\|$/, "");
  const saida = [];
  let atual = "";
  for (let i = 0; i < limpa.length; i += 1) {
    const c = limpa[i];
    if (c === "\\" && limpa[i + 1] === "|") {
      atual += "|";
      i += 1;
      continue;
    }
    if (c === "|") {
      saida.push(atual.trim());
      atual = "";
      continue;
    }
    atual += c;
  }
  saida.push(atual.trim());
  return saida;
}

function markdownParaHtml(md) {
  const linhas = md.split("\n");
  const html = [];
  const indice = [];
  let i = 0;
  let dentroLista = null; // "ul" | "ol"

  const fecharLista = () => {
    if (dentroLista) {
      html.push(`</${dentroLista}>`);
      dentroLista = null;
    }
  };

  while (i < linhas.length) {
    const linha = linhas[i];

    // cerca de código
    const cerca = linha.match(/^```\s*([a-zA-Z0-9+#-]*)\s*$/);
    if (cerca) {
      fecharLista();
      const linguagem = cerca[1];
      const corpo = [];
      i += 1;
      while (i < linhas.length && !/^```\s*$/.test(linhas[i])) {
        corpo.push(linhas[i]);
        i += 1;
      }
      i += 1;
      const rotulo = linguagem ? `<span class="lang">${linguagem}</span>` : "";
      html.push(
        `<figure class="code">${rotulo}<pre><code>${escapar(corpo.join("\n"))}</code></pre></figure>`,
      );
      continue;
    }

    // tabela
    if (/^\|/.test(linha) && /^\|[\s:|-]+\|?\s*$/.test(linhas[i + 1] ?? "")) {
      fecharLista();
      const cabecalho = celulas(linha);
      const alinhamentos = celulas(linhas[i + 1]).map((c) => {
        if (/^:-+:$/.test(c)) return "center";
        if (/^-+:$/.test(c)) return "right";
        return "left";
      });
      i += 2;
      const corpoLinhas = [];
      while (i < linhas.length && /^\|/.test(linhas[i])) {
        corpoLinhas.push(celulas(linhas[i]));
        i += 1;
      }
      const th = cabecalho
        .map((c, n) => `<th class="${alinhamentos[n] ?? "left"}">${inline(c)}</th>`)
        .join("");
      const tb = corpoLinhas
        .map(
          (linha2) =>
            `<tr>${linha2
              .map((c, n) => `<td class="${alinhamentos[n] ?? "left"}">${inline(c)}</td>`)
              .join("")}</tr>`,
        )
        .join("");
      html.push(`<table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table>`);
      continue;
    }

    // títulos
    const titulo = linha.match(/^(#{1,4})\s+(.*)$/);
    if (titulo) {
      fecharLista();
      const nivel = titulo[1].length;
      const texto = titulo[2].trim();
      const id = slug(texto);
      if (nivel === 1) {
        html.push(`<h1 id="${id}">${inline(texto)}</h1>`);
      } else {
        // o título "Sumário" é gerado pelo modelo, não entra na própria lista
        if (nivel <= 3 && id !== "sumario") indice.push({ nivel, texto, id });
        html.push(`<h${nivel} id="${id}">${inline(texto)}</h${nivel}>`);
      }
      i += 1;
      continue;
    }

    // régua
    if (/^---+\s*$/.test(linha)) {
      fecharLista();
      html.push('<hr class="sep" />');
      i += 1;
      continue;
    }

    // citação
    if (/^>\s?/.test(linha)) {
      fecharLista();
      const corpo = [];
      while (i < linhas.length && /^>\s?/.test(linhas[i])) {
        corpo.push(linhas[i].replace(/^>\s?/, ""));
        i += 1;
      }
      // a recursão devolve { html, indice }: usar só o html (sem isto a citação
      // imprime "[object Object]")
      const citacao = markdownParaHtml(corpo.join("\n"));
      html.push(`<blockquote>${citacao.html}</blockquote>`);
      continue;
    }

    // listas
    const itemUl = linha.match(/^(\s*)[-*]\s+(.*)$/);
    const itemOl = linha.match(/^(\s*)\d+[.)]\s+(.*)$/);
    if (itemUl || itemOl) {
      const tipo = itemOl ? "ol" : "ul";
      const recuo = (itemOl ?? itemUl)[1].length;
      const conteudo = (itemOl ?? itemUl)[2];
      if (dentroLista !== tipo) {
        fecharLista();
        html.push(`<${tipo}>`);
        dentroLista = tipo;
      }
      const aninhado = recuo >= 2 ? ' class="nested"' : "";
      html.push(`<li${aninhado}>${inline(conteudo)}</li>`);
      i += 1;
      continue;
    }

    // parágrafo (ou linha vazia)
    if (/^\s*$/.test(linha)) {
      fecharLista();
      i += 1;
      continue;
    }

    fecharLista();
    const paragrafo = [linha];
    i += 1;
    while (
      i < linhas.length &&
      !/^\s*$/.test(linhas[i]) &&
      !/^(#{1,4}\s|>\s?|\||```|---+\s*$)/.test(linhas[i]) &&
      !/^(\s*)[-*]\s+/.test(linhas[i]) &&
      !/^(\s*)\d+[.)]\s+/.test(linhas[i])
    ) {
      paragrafo.push(linhas[i]);
      i += 1;
    }
    html.push(`<p>${inline(paragrafo.join(" "))}</p>`);
  }
  fecharLista();

  return { html: html.join("\n"), indice };
}

// ------------------------------------------------------------------ modelo --

const css = `
  @page { size: A4; }
  * { box-sizing: border-box; }
  html { font-size: 10.5pt; }
  body {
    font-family: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
    color: #1b1b1f; line-height: 1.62; margin: 0;
  }
  code, pre, .lang { font-family: "SF Mono", ui-monospace, Menlo, Consolas, monospace; }
  h1, h2, h3, h4, .capa, table, figcaption {
    font-family: "Avenir Next", "Helvetica Neue", Helvetica, Arial, sans-serif;
  }
  h1 { font-size: 1.9rem; line-height: 1.2; margin: 0 0 .6rem; color: #14243a; }
  h2 {
    font-size: 1.32rem; margin: 2.1rem 0 .7rem; color: #14243a;
    border-bottom: 2px solid #d8dee8; padding-bottom: .28rem;
    break-after: avoid; page-break-after: avoid;
  }
  h3 {
    font-size: 1.06rem; margin: 1.5rem 0 .45rem; color: #24374f;
    break-after: avoid; page-break-after: avoid;
  }
  h4 { font-size: .98rem; margin: 1.1rem 0 .35rem; color: #33465e; }
  p { margin: 0 0 .62rem; text-align: justify; hyphens: auto; }
  ul, ol { margin: .2rem 0 .8rem; padding-left: 1.25rem; }
  li { margin: .16rem 0; }
  li.nested { margin-left: 1rem; }
  strong { color: #10202f; }
  a { color: #1b4f8a; text-decoration: none; }
  a.ref { color: #33465e; border-bottom: .5px dotted #9aa7b8; }
  code {
    background: #f2f4f8; border: 1px solid #e0e5ee; border-radius: 3px;
    padding: .06em .3em; font-size: .87em; white-space: nowrap;
  }
  figure.code {
    margin: .7rem 0 1rem; background: #f7f8fb; border: 1px solid #dde3ec;
    border-radius: 6px; padding: .55rem .75rem .65rem; position: relative;
    break-inside: avoid; page-break-inside: avoid;
  }
  figure.code .lang {
    position: absolute; top: .3rem; right: .5rem; font-size: .62rem;
    letter-spacing: .08em; text-transform: uppercase; color: #7d8899;
  }
  figure.code pre { margin: 0; white-space: pre-wrap; word-break: break-word; }
  figure.code code {
    background: none; border: 0; padding: 0; font-size: .82rem;
    white-space: pre-wrap; line-height: 1.45;
  }
  table {
    width: 100%; border-collapse: collapse; margin: .6rem 0 1.1rem;
    font-size: .82rem; break-inside: avoid; page-break-inside: avoid;
  }
  thead { background: #eef1f6; }
  th, td {
    border: 1px solid #d5dbe5; padding: .34rem .45rem; vertical-align: top;
    text-align: left;
  }
  th { font-size: .8rem; color: #24374f; }
  td code, th code { background: none; border: 0; padding: 0; font-size: .95em; white-space: normal; }
  .center { text-align: center; } .right { text-align: right; }
  blockquote {
    margin: .7rem 0 1rem; padding: .6rem .85rem; background: #f4f7fb;
    border-left: 3px solid #7fa3cc; border-radius: 0 4px 4px 0;
    break-inside: avoid; page-break-inside: avoid;
  }
  blockquote p:last-child { margin-bottom: 0; }
  blockquote strong { color: #14243a; }
  hr.sep { border: 0; border-top: 1px solid #dfe4ec; margin: 1.6rem 0; }
  .capa {
    height: 247mm; display: flex; flex-direction: column; justify-content: center;
    break-after: page; page-break-after: always; text-align: left;
  }
  .capa .marca {
    font-size: .72rem; letter-spacing: .22em; text-transform: uppercase;
    color: #6b7a90; margin-bottom: 1.1rem;
  }
  .capa h1 { font-size: 2.7rem; line-height: 1.08; margin: 0 0 .5rem; }
  .capa .sub { font-size: 1.05rem; color: #33465e; margin: 0 0 2.2rem; max-width: 34rem; }
  .capa .ficha {
    border-top: 2px solid #14243a; padding-top: .8rem; font-size: .84rem; color: #3c4a5e;
  }
  .capa .ficha b { color: #14243a; }
  .capa .destaque {
    margin-top: 1.6rem; padding: .8rem 1rem; background: #f4f7fb;
    border: 1px solid #dde3ec; border-radius: 6px; font-size: .86rem; color: #24374f;
  }
  .sumario { break-after: page; page-break-after: always; }
  .sumario ol { list-style: none; padding: 0; columns: 1; }
  .sumario li { margin: .22rem 0; font-size: .92rem; }
  .sumario li.n3 { margin-left: 1.1rem; font-size: .85rem; color: #3c4a5e; }
`;

function montarHtml(corpo, sumario) {
  const itens = sumario
    .filter((x) => x.nivel === 2)
    .map((x) => `<li><a href="#${x.id}">${inline(x.texto)}</a></li>`)
    .join("\n");
  const data = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long" }).format(new Date());
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8" />
<title>Guia do Projeto Suitee (toca)</title>
<style>${css}</style></head>
<body>
  <section class="capa">
    <div class="marca">Suitee · plataforma de gestão imobiliária</div>
    <h1>Guia do Projeto<br /><span style="font-size:1.5rem">compêndio e trilha de leitura do código</span></h1>
    <p class="sub">Como o monorepo <code>toca</code> se organiza: arquitetura, relacionamento entre as
    partes, mecanismos transversais, catálogo dos serviços e o caminho de leitura recomendado.</p>
    <div class="ficha">
      <p><b>Fonte:</b> docs/GUIA-DO-PROJETO.md<br />
      <b>Gerado em:</b> ${data}<br />
      <b>Escopo:</b> 14 serviços Go, gateway, frontend <code>toka</code>, 101 migrations, 655 rotas, 150 vínculos de evento</p>
    </div>
    <div class="destaque">
      Documento de orientação — não é manual de usuário nem especificação de produto. Onde este guia e
      o código divergirem, <b>o código é a verdade</b>. Documentos canônicos por tema estão listados na
      seção de referências cruzadas.
    </div>
  </section>

  <section class="sumario">
    <h2 style="margin-top:0">Sumário</h2>
    <ol>${itens}</ol>
  </section>

  ${corpo}
</body></html>`;
}

// -------------------------------------------------------------------- build --

async function main() {
  const md = readFileSync(fonte, "utf8");
  // remove o título de nível 1 do corpo (ele vive na capa)
  const corpoMd = md.replace(/^#\s+.*\n/, "");
  const { html: corpo, indice } = markdownParaHtml(corpoMd);
  const documento = montarHtml(corpo, indice);

  mkdirSync(buildDir, { recursive: true });
  const htmlPath = join(buildDir, "guia-do-projeto.html");
  writeFileSync(htmlPath, documento, "utf8");

  const navegador = await chromium.launch();
  const pagina = await navegador.newPage();
  await pagina.setContent(documento, { waitUntil: "load" });

  await pagina.pdf({
    path: destino,
    format: "A4",
    printBackground: true,
    margin: { top: "16mm", bottom: "18mm", left: "16mm", right: "16mm" },
    displayHeaderFooter: true,
    headerTemplate: `<div style="font:9px 'Helvetica Neue',Arial;color:#8b96a6;width:100%;padding:0 16mm">
      <span>Guia do Projeto Suitee (<code>toca</code>)</span></div>`,
    footerTemplate: `<div style="font:9px 'Helvetica Neue',Arial;color:#8b96a6;width:100%;padding:0 16mm;display:flex;justify-content:space-between">
      <span>docs/GUIA-DO-PROJETO.md</span>
      <span>pág. <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`,
  });

  if (gerarPng) {
    for (const [nome, seletor] of [
      ["previa-capa", ".capa"],
      ["previa-sumario", ".sumario"],
    ]) {
      await pagina.locator(seletor).first().screenshot({ path: join(buildDir, `${nome}.png`) });
    }
  }

  await navegador.close();

  const secoes = indice.filter((x) => x.nivel === 2).length;
  console.log(`PDF gerado: ${destino}`);
  console.log(`Seções de nível 2 no sumário: ${secoes}`);
  if (gerarHtml) console.log(`HTML intermediário: ${htmlPath}`);
  if (gerarPng) console.log(`Prévias PNG em: ${buildDir}`);
}

main().catch((erro) => {
  console.error("Falha ao gerar o PDF:", erro);
  process.exit(1);
});
