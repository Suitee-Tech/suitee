import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contractsKeys } from "./queries";

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
      continue;
    }
    if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.|\.spec\./.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("tenant-scoped React Query keys", () => {
  it("scopes all contractsKeys by tenantId", () => {
    expect(contractsKeys.list("tenant-a")).toEqual(["contracts", "tenant-a", "list"]);
    expect(contractsKeys.list("tenant-b")).toEqual(["contracts", "tenant-b", "list"]);
    expect(contractsKeys.list("tenant-a")).not.toEqual(contractsKeys.list("tenant-b"));
    expect(contractsKeys.list(undefined)).toEqual(["contracts", "no-tenant", "list"]);
  });

  it("ensures every non-portal useQuery key uses a tenant-scoped identifier", () => {
    const srcRoot = path.resolve(process.cwd(), "src");
    const files = collectSourceFiles(srcRoot).filter(
      (file) => !file.includes(`${path.sep}apps${path.sep}portal${path.sep}`),
    );
    const unscopedHits: string[] = [];

    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const lines = content.split("\n");
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (!/\bqueryKey:\s*\[/.test(line)) continue;
        // Skip cleanup calls (removeQueries/invalidateQueries/cancelQueries/setQueriesData)
        const prevWindow = lines.slice(Math.max(0, i - 3), i + 2).join(" ");
        if (/\.(removeQueries|invalidateQueries|cancelQueries|setQueriesData)\b/.test(prevWindow)) {
          continue;
        }
        const keyWindow = lines.slice(i, Math.min(lines.length, i + 8)).join(" ");
        const hasTenantVar =
          /(tenantId|TenantId|companyId|currentCompanyId|current_company_id|SUPPLIER_QUERY_KEY|utilityAccountsKey|reminderRulesKey|contractsKeys|dealQueryKey|dealAuditLogQueryKey|allDealsQueryKey|dealsScopeQueryKey|propertiesListQueryKey|propertyFallbackQueryKey|propertyEntityDocumentsQueryKey|rentalsListQueryKey|ROULETTE_)/i.test(
            keyWindow,
          );
        if (!hasTenantVar) {
          unscopedHits.push(`${path.relative(srcRoot, file)}:${i + 1}: ${line.trim()}`);
        }
      }
    }

    expect(unscopedHits).toEqual([]);
  });
});
