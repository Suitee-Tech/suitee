import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { resetQueriesForTenant } from "./reactQuery";

describe("resetQueriesForTenant", () => {
  it("removes the previous tenant snapshot synchronously", async () => {
    const client = new QueryClient();
    client.setQueryData(["documents", "list"], [{ id: "tenant-a-document" }]);

    const reset = resetQueriesForTenant(client);

    expect(client.getQueryData(["documents", "list"])).toBeUndefined();
    await reset;
  });
});
