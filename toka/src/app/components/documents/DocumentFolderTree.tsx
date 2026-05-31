import { useMemo } from "react";
import { clsx } from "clsx";
import {
  FolderOpen,
  FileSignature,
  ClipboardList,
  ClipboardCheck,
  Receipt,
  ShieldCheck,
  Folders,
  Sparkles,
  Clock,
  AlertCircle,
  Star,
  StarOff,
  Tag,
  Files,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ContractDocument, DocumentCategory } from "../../types/contractDocument";

export type FolderKey =
  | { kind: "all" }
  | { kind: "category"; category: DocumentCategory }
  | { kind: "smart"; id: SmartFolderId }
  | { kind: "tag"; tag: string };

export type SmartFolderId = "rascunho" | "waiting" | "recent";

export interface FolderItem {
  key: FolderKey;
  label: string;
  icon: LucideIcon;
  count: number;
  /** Whether the user has pinned this folder to the top of the sidebar. */
  pinned?: boolean;
}

const CATEGORY_DEFINITIONS: { category: DocumentCategory; label: string; icon: LucideIcon }[] = [
  { category: "contrato", label: "Contratos", icon: FileSignature },
  { category: "aditivo", label: "Aditivos", icon: ClipboardList },
  { category: "vistoria", label: "Vistorias", icon: ClipboardCheck },
  { category: "laudo", label: "Laudos", icon: ShieldCheck },
  { category: "procuracao", label: "Procurações", icon: ShieldCheck },
  { category: "recibo", label: "Recibos", icon: Receipt },
  { category: "outros", label: "Outros", icon: Folders },
];

const RECENT_DAYS = 7;

function isWithinDays(iso: string, days: number): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts <= days * 24 * 60 * 60 * 1000;
}

function folderKeyToString(key: FolderKey): string {
  switch (key.kind) {
    case "all":
      return "all";
    case "category":
      return `cat:${key.category}`;
    case "smart":
      return `smart:${key.id}`;
    case "tag":
      return `tag:${key.tag}`;
  }
}

interface Props {
  documents: ContractDocument[];
  knownTags: string[];
  activeKey: FolderKey;
  onSelect: (key: FolderKey) => void;
  pinnedKeys: string[];
  onTogglePin: (key: FolderKey) => void;
  /** Hide the pin column entirely (e.g. for read-only contexts). */
  hidePinning?: boolean;
}

/**
 * Left-side navigation for the Central de Documentos. Renders three sections
 * (top to bottom):
 *
 *   1. Pinned — folders the operator explicitly starred to the top.
 *   2. Smart folders — generated from the document list (recent, rascunho,
 *      waiting for signature). Counts update reactively.
 *   3. Categories — fixed list of Document.category values, with the rough
 *      taxonomy used by the existing filter chips.
 *   4. Tags — every distinct tag in the tenant, top 5 by usage; selecting
 *      one filters the list.
 *
 * Selection state is owned by the parent (Documents.tsx) so the sidebar can
 * coexist with category-chip filters without duplicating UI state.
 */
export function DocumentFolderTree({
  documents,
  knownTags,
  activeKey,
  onSelect,
  pinnedKeys,
  onTogglePin,
  hidePinning,
}: Props) {
  const countsByCategory = useMemo(() => {
    const map = new Map<DocumentCategory, number>();
    for (const d of documents) {
      map.set(d.category, (map.get(d.category) ?? 0) + 1);
    }
    return map;
  }, [documents]);

  const smartCounts = useMemo(() => {
    let rascunho = 0;
    let waiting = 0;
    let recent = 0;
    for (const d of documents) {
      if (d.status === "rascunho") rascunho++;
      if (d.status === "pendente_assinatura" || d.status === "parcialmente_assinado") waiting++;
      if (isWithinDays(d.uploadDate, RECENT_DAYS)) recent++;
    }
    return { rascunho, waiting, recent };
  }, [documents]);

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of documents) {
      for (const t of d.tags ?? []) {
        if (!t) continue;
        map.set(t, (map.get(t) ?? 0) + 1);
      }
    }
    return map;
  }, [documents]);

  const tagFolders = useMemo<FolderItem[]>(() => {
    // Prefer tags actually present in the current list (with counts > 0);
    // fall back to known-tags from the server when the visible list has
    // few/none of them, so the picker can still surface them. Cap at 8 to
    // keep the sidebar scannable.
    const present = Array.from(tagCounts.entries())
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const used = new Set(present.map(([t]) => t));
    const fallback = knownTags
      .filter((t) => !used.has(t))
      .sort((a, b) => a.localeCompare(b))
      .map<[string, number]>((t) => [t, 0]);
    return [...present, ...fallback].slice(0, 8).map(([tag, count]) => ({
      key: { kind: "tag", tag } as FolderKey,
      label: tag,
      icon: Tag,
      count,
    }));
  }, [tagCounts, knownTags]);

  const baseFolders: FolderItem[] = useMemo(() => {
    const items: FolderItem[] = [
      {
        key: { kind: "all" },
        label: "Todos",
        icon: FolderOpen,
        count: documents.length,
      },
      {
        key: { kind: "smart", id: "waiting" },
        label: "Aguardando assinatura",
        icon: AlertCircle,
        count: smartCounts.waiting,
      },
      {
        key: { kind: "smart", id: "rascunho" },
        label: "Sem assinatura",
        icon: Files,
        count: smartCounts.rascunho,
      },
      {
        key: { kind: "smart", id: "recent" },
        label: "Adicionados recentemente",
        icon: Clock,
        count: smartCounts.recent,
      },
      ...CATEGORY_DEFINITIONS.map(({ category, label, icon }) => ({
        key: { kind: "category", category } as FolderKey,
        label,
        icon,
        count: countsByCategory.get(category) ?? 0,
      })),
    ];
    return items;
  }, [documents.length, smartCounts, countsByCategory]);

  const pinnedSet = useMemo(() => new Set(pinnedKeys), [pinnedKeys]);

  const allFolders = useMemo(() => [...baseFolders, ...tagFolders], [baseFolders, tagFolders]);

  const pinnedFolders = useMemo(
    () =>
      allFolders
        .filter((f) => pinnedSet.has(folderKeyToString(f.key)))
        .map((f) => ({ ...f, pinned: true })),
    [allFolders, pinnedSet],
  );

  const renderItem = (item: FolderItem) => {
    const keyStr = folderKeyToString(item.key);
    const activeStr = folderKeyToString(activeKey);
    const isActive = keyStr === activeStr;
    const isPinned = pinnedSet.has(keyStr);
    const Icon = item.icon;
    return (
      <button
        key={keyStr}
        onClick={() => onSelect(item.key)}
        className={clsx(
          "w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-colors group",
          isActive ? "bg-primary-50 text-primary-700 font-bold" : "text-foreground hover:bg-muted",
        )}
      >
        <Icon className={clsx("w-4 h-4 shrink-0", isActive ? "text-primary-600" : "text-muted-foreground")} />
        <span className="flex-1 text-left truncate">{item.label}</span>
        <span
          className={clsx(
            "text-xs tabular-nums",
            isActive ? "text-primary-600" : "text-muted-foreground",
          )}
        >
          {item.count}
        </span>
        {!hidePinning && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin(item.key);
            }}
            title={isPinned ? "Desafixar pasta" : "Fixar pasta"}
            className={clsx(
              "p-1 rounded transition-opacity",
              isPinned ? "opacity-100 text-status-warning" : "opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground",
            )}
            type="button"
          >
            {isPinned ? <Star className="w-3.5 h-3.5 fill-current" /> : <StarOff className="w-3.5 h-3.5" />}
          </button>
        )}
      </button>
    );
  };

  return (
    <nav className="flex flex-col gap-1 p-2 text-sm">
      {pinnedFolders.length > 0 && (
        <>
          <div className="flex items-center gap-1.5 px-3 pt-2 pb-1 text-micro font-bold uppercase text-muted-foreground tracking-wider">
            <Sparkles className="w-3 h-3" /> Pastas fixadas
          </div>
          {pinnedFolders.map(renderItem)}
          <div className="my-1 border-t border-border" />
        </>
      )}

      <div className="px-3 pt-1 pb-1 text-micro font-bold uppercase text-muted-foreground tracking-wider">
        Coleções
      </div>
      {baseFolders.map(renderItem)}

      {tagFolders.length > 0 && (
        <>
          <div className="my-1 border-t border-border" />
          <div className="px-3 pt-1 pb-1 text-micro font-bold uppercase text-muted-foreground tracking-wider">
            Tags
          </div>
          {tagFolders.map(renderItem)}
        </>
      )}
    </nav>
  );
}

export { folderKeyToString };
