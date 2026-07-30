import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { type PropsWithChildren, useEffect, useState } from "react";
import { queryKeyMatchesResources, subscribeToDataChanges } from "../shared/lib/dataSync";

export function resetQueriesForTenant(client: QueryClient) {
  return client.resetQueries(undefined, { cancelRefetch: true });
}

// Resources that should be skipped during QueryDataSync invalidation.
// Used to prevent stale-data refetches during optimistic drag-and-drop.
const invalidationResourceLocks = new Map<string, number>();

export function blockInvalidationResource(resource: string) {
  invalidationResourceLocks.set(resource, (invalidationResourceLocks.get(resource) ?? 0) + 1);
}

export function unblockInvalidationResource(resource: string) {
  const remaining = (invalidationResourceLocks.get(resource) ?? 0) - 1;
  if (remaining > 0) {
    invalidationResourceLocks.set(resource, remaining);
  } else {
    invalidationResourceLocks.delete(resource);
  }
}

export function isInvalidationResourceBlocked(resource: string) {
  return invalidationResourceLocks.has(resource);
}

export function shouldRetryQuery(failureCount: number, error: unknown) {
  if (failureCount >= 1) return false;
  const status = (error as { response?: { status?: number } } | undefined)?.response?.status;
  if (status === 401 || status === 403 || status === 404 || status === 503 || status === 504) {
    return false;
  }
  return status == null || status === 429 || status >= 500;
}

function QueryDataSync({ client }: { client: QueryClient }) {
  useEffect(() => {
    let timer: number | null = null;
    const resources = new Set<string>();

    const flush = () => {
      timer = null;
      const changedResources = [...resources].filter((r) => !isInvalidationResourceBlocked(r));
      resources.clear();
      if (changedResources.length === 0) return;

      void client.invalidateQueries({
        predicate: (query) => queryKeyMatchesResources(query.queryKey, changedResources),
        refetchType: "active",
      });
    };

    const unsubscribe = subscribeToDataChanges((change) => {
      if (change.resetCache) {
        if (timer != null) {
          window.clearTimeout(timer);
          timer = null;
        }
        resources.clear();
        void resetQueriesForTenant(client);
        return;
      }

      change.resources.forEach((resource) => resources.add(resource));
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(flush, 60);
    });

    return () => {
      unsubscribe();
      if (timer != null) window.clearTimeout(timer);
    };
  }, [client]);

  return null;
}

export function ReactQueryProvider({ children }: PropsWithChildren) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            gcTime: 10 * 60_000,
            retry: shouldRetryQuery,
            refetchOnWindowFocus: true,
            refetchOnReconnect: "always",
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={client}>
      <QueryDataSync client={client} />
      {children}
      {import.meta.env.DEV ? <ReactQueryDevtools initialIsOpen={false} /> : null}
    </QueryClientProvider>
  );
}
