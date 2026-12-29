import { describe, expect, it } from "vitest";
import {
  badgeVariantForTicketStatus,
  ticketPriorityLabel,
  ticketStatusLabel,
} from "./presentation";

describe("tickets presentation labels", () => {
  it("maps awaiting_info status to Portuguese label and secondary badge", () => {
    expect(ticketStatusLabel("awaiting_info")).toBe("Aguardando informações");
    expect(ticketStatusLabel("AWAITING_INFO")).toBe("Aguardando informações");
    expect(badgeVariantForTicketStatus("awaiting_info")).toBe("secondary");
  });

  it("maps normal priority to capitalized Portuguese label", () => {
    expect(ticketPriorityLabel("normal")).toBe("Normal");
    expect(ticketPriorityLabel("NORMAL")).toBe("Normal");
  });
});
