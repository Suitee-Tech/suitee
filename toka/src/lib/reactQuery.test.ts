import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import {
  blockInvalidationResource,
  isInvalidationResourceBlocked,
  resetQueriesForTenant,
  shouldRetryQuery,
  unblockInvalidationResource,
} from "./reactQuery";

describe("resetQueriesForTenant", () => {
  it("removes the previous tenant snapshot synchronously", async () => {
    const client = new QueryClient();
    client.setQueryData(["documents", "list"], [{ id: "tenant-a-document" }]);

    const reset = resetQueriesForTenant(client);

    expect(client.getQueryData(["documents", "list"])).toBeUndefined();
    await reset;
  });
});

describe("shouldRetryQuery", () => {
  it.each([401, 403, 404, 503, 504])("does not retry HTTP %s", (status) => {
    expect(shouldRetryQuery(0, { response: { status } })).toBe(false);
  });

  it("retries one transient server failure only once", () => {
    const error = { response: { status: 500 } };
    expect(shouldRetryQuery(0, error)).toBe(true);
    expect(shouldRetryQuery(1, error)).toBe(false);
  });
});

describe("invalidation resource locks", () => {
  it("keeps a resource blocked until every concurrent mutation releases it", () => {
    blockInvalidationResource("deals");
    blockInvalidationResource("deals");

    unblockInvalidationResource("deals");
    expect(isInvalidationResourceBlocked("deals")).toBe(true);

    unblockInvalidationResource("deals");
    expect(isInvalidationResourceBlocked("deals")).toBe(false);
  });
});
