import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { type PropsWithChildren, useEffect, useState } from "react";
import { queryKeyMatchesResources, subscribeToDataChanges } from "../shared/lib/dataSync";

function QueryDataSync({ client }: { client: QueryClient }) {
  useEffect(() => {
    let timer: number | null = null;
    let resetCache = false;
    const resources = new Set<string>();

    const flush = () => {
      timer = null;
      const shouldReset = resetCache;
      const changedResources = [...resources];
      resetCache = false;
      resources.clear();

      if (shouldReset) {
        void client.resetQueries();
        return;
      }

      void client.invalidateQueries({
        predicate: (query) => queryKeyMatchesResources(query.queryKey, changedResources),
        refetchType: "active",
      });
    };

    const unsubscribe = subscribeToDataChanges((change) => {
      change.resources.forEach((resource) => resources.add(resource));
      resetCache ||= Boolean(change.resetCache);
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
            retry: 1,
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
