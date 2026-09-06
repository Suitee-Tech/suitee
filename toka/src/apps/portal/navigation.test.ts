import { describe, expect, it } from "vitest";

import { isPortalNavigationItemActive, PORTAL_BOTTOM_NAV_ITEMS } from "./navigation";

const item = (path: string) => PORTAL_BOTTOM_NAV_ITEMS.find((entry) => entry.path === path)!;

describe("portal navigation state", () => {
  it("keeps Início active while the client follows a deal", () => {
    expect(isPortalNavigationItemActive("/portal/deals/deal-1", item("/portal"))).toBe(true);
  });

  it("keeps Imóveis active in search and property details", () => {
    expect(isPortalNavigationItemActive("/portal/buscar", item("/portal/buscar"))).toBe(true);
    expect(isPortalNavigationItemActive("/portal/imoveis/property-1", item("/portal/buscar"))).toBe(true);
  });

  it("does not mark Início active for unrelated portal pages", () => {
    expect(isPortalNavigationItemActive("/portal/mensagens", item("/portal"))).toBe(false);
  });
});
