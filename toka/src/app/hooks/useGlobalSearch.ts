import { useQueries } from "@tanstack/react-query";
import { useDebouncedValue } from "./useDebouncedValue";
import {
  searchLeads,
  searchProperties,
  searchBrokers,
  searchDeals,
  type SearchResult,
} from "../api/search";

export type GlobalSearchGroups = {
  leads: SearchResult[];
  properties: SearchResult[];
  brokers: SearchResult[];
  deals: SearchResult[];
};

export type UseGlobalSearchResult = {
  /** Term currently being queried (post-debounce). */
  debouncedTerm: string;
  /** Whether `debouncedTerm` is long enough to trigger a fetch. */
  enabled: boolean;
  /** True while at least one underlying query is in flight. */
  isFetching: boolean;
  /** All four groups, always defined (empty arrays before/after fetch). */
  groups: GlobalSearchGroups;
  /** True after a fetch returned **zero** results across all entities. */
  isEmpty: boolean;
};

const MIN_TERM_LENGTH = 2;
const DEBOUNCE_MS = 250;
const STALE_TIME_MS = 30_000;

/**
 * Frontend fan-out global search. Wires `term` through a debouncer, then
 * runs 4 react-query searches in parallel (leads/properties/brokers/deals).
 * Each search returns a normalized `SearchResult[]` — see `api/search.ts`.
 *
 * Design notes:
 * - `enabled: term.length >= 2` prevents single-character spam.
 * - `staleTime: 30s` lets the cache survive open/close round-trips and
 *   neighboring keystrokes that produce the same debounced term.
 * - `queryFn` receives the AbortSignal from react-query, which is propagated
 *   into axios via `{ signal }`. Outdated requests are cancelled when a
 *   newer term takes over the same query key.
 * - Per-entity errors (403/404) are swallowed inside `api/search.ts` and
 *   surface here as `data: []`, so missing permissions don't blow up the
 *   palette — they just hide that group.
 */
export function useGlobalSearch(term: string): UseGlobalSearchResult {
  const debouncedTerm = useDebouncedValue(term.trim(), DEBOUNCE_MS);
  const enabled = debouncedTerm.length >= MIN_TERM_LENGTH;

  const queries = useQueries({
    queries: [
      {
        queryKey: ["search", "leads", debouncedTerm] as const,
        queryFn: ({ signal }: { signal?: AbortSignal }) => searchLeads(debouncedTerm, signal),
        enabled,
        staleTime: STALE_TIME_MS,
      },
      {
        queryKey: ["search", "properties", debouncedTerm] as const,
        queryFn: ({ signal }: { signal?: AbortSignal }) => searchProperties(debouncedTerm, signal),
        enabled,
        staleTime: STALE_TIME_MS,
      },
      {
        queryKey: ["search", "brokers", debouncedTerm] as const,
        queryFn: ({ signal }: { signal?: AbortSignal }) => searchBrokers(debouncedTerm, signal),
        enabled,
        staleTime: STALE_TIME_MS,
      },
      {
        queryKey: ["search", "deals", debouncedTerm] as const,
        queryFn: ({ signal }: { signal?: AbortSignal }) => searchDeals(debouncedTerm, signal),
        enabled,
        staleTime: STALE_TIME_MS,
      },
    ],
  });

  const [leadsQ, propertiesQ, brokersQ, dealsQ] = queries;

  const groups: GlobalSearchGroups = {
    leads: leadsQ.data ?? [],
    properties: propertiesQ.data ?? [],
    brokers: brokersQ.data ?? [],
    deals: dealsQ.data ?? [],
  };

  const isFetching = queries.some((q) => q.isFetching);
  const allDoneAndEmpty =
    enabled &&
    !isFetching &&
    queries.every((q) => q.fetchStatus !== "fetching" && (q.data ?? []).length === 0);

  return {
    debouncedTerm,
    enabled,
    isFetching,
    groups,
    isEmpty: allDoneAndEmpty,
  };
}
