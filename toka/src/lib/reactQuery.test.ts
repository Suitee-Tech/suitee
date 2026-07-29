import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import {
  blockInvalidationResource,
  isInvalidationResourceBlocked,
  resetQueriesForTenant,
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
