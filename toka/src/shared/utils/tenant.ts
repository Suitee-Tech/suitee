import type { User } from "../services/auth.service";

/**
 * Resolves the active company id used as the tenant segment of the cache key.
 *
 * The write side (DealsContext.upsertDeal via `companyId`) and the read side
 * (`useDealQuery`/`useDealsQuery`, the deal side panel) must resolve this value
 * identically, otherwise the mutation response is written to a cache key that
 * the panel never observes and the UI stays stale until a full page refresh.
 *
 * `current_company_id` is authoritative; when it is not yet set (e.g. before a
 * company is selected) we fall back to the first available company id — the
 * same fallback used by DealsProvider/AdminProviders.
 */
export function getActiveCompanyId(user: User | null | undefined): string | undefined {
  return (user?.current_company_id as string | undefined) || user?.companies?.[0]?.id;
}
