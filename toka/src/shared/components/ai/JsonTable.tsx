import { useNavigate } from "react-router";
import { UserAvatar } from "../UserAvatar";

interface JsonTableProps {
  content: string;
}

/**
 * Extrai o tipo amigável de entidade a partir de um path.
 * Ex: /leads/uuid → "Lead", /brokers/uuid → "Corretor", /imoveis/uuid → "Imóvel"
 */
function friendlyEntity(path: string): string {
  if (path.startsWith("/leads/")) return "Lead";
  if (path.startsWith("/brokers/")) return "Corretor";
  if (path.startsWith("/imoveis/") || path.startsWith("/properties/")) return "Imóvel";
  if (path.startsWith("/esteira/deals/")) return "Negócio";
  if (path.startsWith("/agenda/")) return "Compromisso";
  return path;
}

/**
 * Detecta se um valor de string parece um caminho interno da aplicação.
 */
function isAppPath(value: string): boolean {
  return /^\/(leads|brokers|imoveis|properties|esteira|agenda|mensagens|messages)\/[a-f0-9-]+/i.test(value);
}

/**
 * Detecta se uma chave parece ser de imagem.
 */
function isImageKey(key: string): boolean {
  const k = key.toLowerCase();
  return k === "image" || k === "avatar" || k === "avatar_url" || k === "photo" || k === "picture" || k === "img" || k === "icon";
}

/**
 * Detecta se uma chave parece ser um ID (UUID ou similar).
 */
function isIdKey(key: string): boolean {
  const k = key.toLowerCase();
  return k === "id" || k.endsWith("_id") || k === "uuid" || k === "guid";
}

export function JsonTable({ content }: JsonTableProps) {
  const navigate = useNavigate();

  // Tenta parsear JSON
  let parsed: any;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null; // Não é JSON válido → renderiza como code block normal
  }

  // Precisa ser um array de objetos
  if (!Array.isArray(parsed) || parsed.length === 0 || typeof parsed[0] !== "object" || parsed[0] === null) {
    return null;
  }

  const items = parsed as Record<string, any>[];

  // Coleta todas as chaves únicas, priorizando as mais comuns primeiro
  const allKeys = new Set<string>();
  for (const item of items) {
    for (const key of Object.keys(item)) {
      allKeys.add(key);
    }
  }

  // Ordena chaves: title primeiro, subtitle depois, path por último, imagens por último
  const priorityKeys = ["title", "name", "nome", "subtitle", "description", "descricao"];
  const keys = Array.from(allKeys).sort((a, b) => {
    const aImg = isImageKey(a);
    const bImg = isImageKey(b);
    if (aImg && !bImg) return 1;
    if (!aImg && bImg) return -1;

    const aIdx = priorityKeys.indexOf(a);
    const bIdx = priorityKeys.indexOf(b);
    if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
    if (aIdx !== -1) return -1;
    if (bIdx !== -1) return 1;
    return a.localeCompare(b);
  });

  // Filtra colunas de imagem da tabela (serão mostradas como avatar inline)
  const imageKeys = keys.filter(isImageKey);
  const tableKeys = keys.filter((k) => !imageKeys.includes(k));

  // Pega a primeira imagem disponível como avatar da linha
  const getImage = (item: Record<string, any>): string | undefined => {
    for (const k of imageKeys) {
      const v = item[k];
      if (typeof v === "string" && v.startsWith("http")) return v;
    }
    return undefined;
  };

  const getTitle = (item: Record<string, any>): string => {
    return item["title"] || item["name"] || item["nome"] || "";
  };

  return (
    <div className="my-3 overflow-x-auto rounded-lg border border-border/60">
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="bg-muted/50">
            {imageKeys.length > 0 && <th className="text-left px-3 py-2 font-semibold text-muted-foreground w-8" />}
            {tableKeys.map((key) => (
              <th
                key={key}
                className="text-left px-3 py-2 font-semibold text-muted-foreground whitespace-nowrap first:min-w-[140px]"
              >
                {key === "path" ? "" : key.replace(/_/g, " ")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => {
            const img = getImage(item);
            const title = getTitle(item);
            return (
              <tr key={i} className="border-t border-border/40 hover:bg-muted/20 transition-colors">
                {imageKeys.length > 0 && (
                  <td className="px-3 py-2">
                    {img ? (
                      <UserAvatar
                        name={title}
                        avatarUrl={img}
                        className="h-6 w-6"
                        fallbackClassName="bg-secondary text-secondary-foreground text-caption"
                      />
                    ) : (
                      <div className="h-6 w-6" />
                    )}
                  </td>
                )}
                {tableKeys.map((key) => {
                  const value = item[key];
                  return (
                    <td key={key} className="px-3 py-2 text-foreground whitespace-nowrap">
                      <CellValue value={value} navigate={navigate} />
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="px-3 py-1.5 text-caption text-muted-foreground/60 border-t border-border/40 bg-muted/20">
        {items.length} {items.length === 1 ? "registro" : "registros"}
      </div>
    </div>
  );
}

function CellValue({
  value,
  navigate,
}: {
  value: any;
  navigate: ReturnType<typeof useNavigate>;
}) {
  if (value === null || value === undefined) {
    return <span className="text-muted-foreground/40">—</span>;
  }

  if (typeof value === "boolean") {
    return <span className={value ? "text-emerald-600" : "text-muted-foreground"}>{value ? "Sim" : "Não"}</span>;
  }

  if (typeof value === "number") {
    // Se parece com timestamp em segundos (10 dígitos) ou ms (13 dígitos)
    if ((value > 1_000_000_000 && value < 2_000_000_000) || (value > 1_000_000_000_000 && value < 2_000_000_000_000)) {
      try {
        const d = new Date(value > 1_000_000_000_000 ? value : value * 1000);
        if (!isNaN(d.getTime())) {
          return <span>{d.toLocaleDateString("pt-BR")}</span>;
        }
      } catch {}
    }
    return <span>{value.toLocaleString("pt-BR")}</span>;
  }

  if (typeof value === "string") {
    // Paths internos viram links com nome amigável
    if (isAppPath(value)) {
      return (
        <button
          type="button"
          className="text-primary hover:underline font-medium cursor-pointer bg-transparent border-0 p-0 text-xs"
          onClick={() => navigate(value)}
        >
          {friendlyEntity(value)}
        </button>
      );
    }

    // UUIDs soltos mostram só os primeiros 8 caracteres
    if (/^[a-f0-9-]{32,}$/i.test(value.trim())) {
      return (
        <span className="text-muted-foreground font-mono" title={value}>
          {value.slice(0, 8)}…
        </span>
      );
    }

    // URLs externas
    if (value.startsWith("http://") || value.startsWith("https://")) {
      return (
        <a href={value} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
          {value.length > 50 ? value.slice(0, 47) + "…" : value}
        </a>
      );
    }

    return <span>{value}</span>;
  }

  // Objetos e arrays aninhados → mostra como JSON compacto
  try {
    return <span className="text-muted-foreground font-mono text-[11px]">{JSON.stringify(value)}</span>;
  } catch {
    return <span className="text-muted-foreground">—</span>;
  }
}
