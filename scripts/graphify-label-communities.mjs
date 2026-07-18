#!/usr/bin/env node

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const graphDir = resolve(process.argv[2] || "graphify-out");
const graphPath = resolve(graphDir, "graph.json");
const labelsPath = resolve(graphDir, ".graphify_labels.json");
const reportPath = resolve(graphDir, "GRAPH_REPORT.md");

const graph = JSON.parse(readFileSync(graphPath, "utf8"));
const existing = JSON.parse(readFileSync(labelsPath, "utf8"));

const domainNames = new Map([
  ["toka", "Frontend"],
  ["gateway", "API Gateway"],
  ["pkg", "Plataforma compartilhada"],
  ["toca-auth", "Autenticação e tenants"],
  ["toca-core", "Imóveis e captação"],
  ["toca-crm", "CRM e leads"],
  ["toca-deal", "Deals e contratos"],
  ["toca-financial", "Financeiro"],
  ["toca-comm", "Comunicações"],
  ["toca-signature", "Assinaturas"],
  ["toca-ops", "Operações"],
  ["toca-calendar", "Agenda"],
  ["toca-portal", "Portal do cliente"],
  ["toca-ai", "IA"],
  ["toca-mcp", "MCP"],
  ["toca-ocr", "OCR"],
  ["supabase", "Banco e RLS"],
  ["docs", "Documentação"],
  ["scripts", "Automação e CI"],
]);

const topicNames = new Map([
  ["approval", "aprovação"], ["audit", "auditoria"], ["auth", "autenticação"],
  ["billing", "faturamento"], ["calendar", "agenda"], ["captacao", "captação"],
  ["charge", "cobranças"], ["checklist", "checklists"], ["clicksign", "Clicksign"],
  ["client", "clientes"], ["collection", "cobrança e inadimplência"],
  ["commission", "comissões"], ["company", "empresas"], ["contract", "contratos"],
  ["deal", "deals"], ["document", "documentos"], ["email", "e-mail"],
  ["event", "eventos"], ["extraction", "extração"], ["financial", "financeiro"],
  ["fiscal", "fiscal"], ["group", "grupos"], ["health", "saúde"],
  ["inspection", "vistorias"], ["invitation", "convites"], ["lead", "leads"],
  ["lgpd", "LGPD"], ["maintenance", "manutenção"], ["message", "mensagens"],
  ["metric", "métricas"], ["notification", "notificações"], ["ocr", "OCR"],
  ["outbox", "outbox"], ["partner", "parcerias"], ["payment", "pagamentos"],
  ["permission", "permissões"], ["portal", "portal"], ["property", "imóveis"],
  ["proposal", "propostas"], ["rabbitmq", "RabbitMQ"], ["rental", "locações"],
  ["report", "relatórios"], ["rls", "RLS"], ["role", "perfis"],
  ["roulette", "roleta"], ["search", "busca"], ["security", "segurança"],
  ["signature", "assinaturas"], ["storage", "arquivos"], ["tenant", "tenants"],
  ["ticket", "chamados"], ["transaction", "transações"], ["transfer", "repasses"],
  ["webhook", "webhooks"], ["whatsapp", "WhatsApp"], ["workflow", "fluxos"],
]);

const stopWords = new Set([
  "api", "app", "args", "base", "bool", "builder", "button", "cmd", "component",
  "components", "config", "context", "create", "data", "default", "delete", "domain",
  "dto", "error", "false", "field", "fields", "file", "form", "func", "function",
  "get", "go", "handler", "handlers", "hook", "hooks", "http", "id", "impl", "index",
  "input", "internal", "json", "list", "main", "map", "middleware", "mock", "model",
  "models", "new", "object", "options", "output", "page", "pages", "params", "postgres",
  "provider", "query", "repository", "request", "response", "result", "route", "routes",
  "schema", "service", "services", "set", "shared", "string", "struct", "test", "tests",
  "toca", "toka", "tsx", "type", "types", "ui", "update", "use", "utils", "value",
]);

function words(value) {
  return String(value || "")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9à-ÿ]+/u)
    .filter((word) => word.length >= 3 && !stopWords.has(word) && !/^\d+$/.test(word));
}

function rootOf(sourceFile) {
  const root = String(sourceFile || "").split("/")[0];
  return domainNames.has(root) ? root : "";
}

const byCommunity = new Map();
for (const node of graph.nodes || []) {
  const id = String(node.community);
  if (!byCommunity.has(id)) byCommunity.set(id, []);
  byCommunity.get(id).push(node);
}

const labels = { ...existing };
for (const [id, nodes] of byCommunity) {
  const current = labels[id];
  if (current && !/^Community \d+$/.test(current)) continue;

  const roots = new Map();
  const topics = new Map();
  for (const node of nodes) {
    const root = rootOf(node.source_file);
    if (root) roots.set(root, (roots.get(root) || 0) + 1);
    for (const token of [...words(node.source_file), ...words(node.label)]) {
      if (!topicNames.has(token)) continue;
      topics.set(token, (topics.get(token) || 0) + 1);
    }
  }

  const rankedRoots = [...roots.entries()].sort((a, b) => b[1] - a[1]);
  const totalRooted = rankedRoots.reduce((sum, [, count]) => sum + count, 0);
  let domain = "Código transversal";
  if (rankedRoots.length > 0) {
    const [root, count] = rankedRoots[0];
    domain = count / Math.max(totalRooted, 1) >= 0.55
      ? domainNames.get(root)
      : `Integração ${rankedRoots.slice(0, 2).map(([key]) => domainNames.get(key)).join(" + ")}`;
  }

  const rankedTopics = [...topics.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 2)
    .map(([token]) => topicNames.get(token));
  const topic = rankedTopics.length > 0 ? rankedTopics.join(" e ") : "componentes auxiliares";
  labels[id] = `${domain} — ${topic} [C${id}]`;
}

const orderedLabels = Object.fromEntries(
  Object.entries(labels).sort(([a], [b]) => Number(a) - Number(b)),
);
for (const node of graph.nodes || []) {
  node.community_name = orderedLabels[String(node.community)] || `Community ${node.community}`;
}

writeFileSync(labelsPath, `${JSON.stringify(orderedLabels, null, 2)}\n`);
writeFileSync(graphPath, `${JSON.stringify(graph, null, 2)}\n`);

try {
  let report = readFileSync(reportPath, "utf8");
  report = report.replace(/\bCommunity (\d+)\b/g, (match, id) => orderedLabels[id] || match);
  writeFileSync(reportPath, report);
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

const placeholderCount = Object.values(orderedLabels).filter((label) => /^Community \d+$/.test(label)).length;
console.log(`Graphify labels: ${Object.keys(orderedLabels).length} total; ${placeholderCount} placeholders.`);
