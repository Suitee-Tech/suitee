import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FieldProvenanceBadge, FieldProvenanceIndicator } from "./FieldWithProvenance";
import { TooltipProvider } from "./tooltip";

describe("FieldWithProvenance", () => {
  it("renders distinct badges and labels for website, client portal, manual, ai, and validated without leaking UUIDs", () => {
    render(
      <TooltipProvider>
        <div>
          <FieldProvenanceBadge provenance={{ source: "website" }} />
          <FieldProvenanceBadge provenance={{ source: "client" }} />
          <FieldProvenanceBadge provenance={{ source: "manual" }} />
          <FieldProvenanceBadge provenance={{ source: "ai", confidence: 0.95 }} />
          <FieldProvenanceIndicator
            provenance={{
              source: "validated",
              validated_by: "16859fc1-acfa-4be3-8133-28cf193bf571",
              validated_at: "2026-12-10T10:00:00Z",
            }}
          />
          <FieldProvenanceIndicator
            provenance={{
              source: "validated",
              validated_by: "Bruno Cariri",
            }}
          />
        </div>
      </TooltipProvider>,
    );

    expect(screen.getByText("Site")).toBeInTheDocument();
    expect(screen.getByLabelText("Preenchido pelo cliente no site da imobiliária")).toBeInTheDocument();

    expect(screen.getByText("Portal")).toBeInTheDocument();
    expect(screen.getByLabelText("Preenchido pela parte no Portal do Cliente")).toBeInTheDocument();

    expect(screen.getByText("Manual")).toBeInTheDocument();
    expect(screen.getByLabelText("Preenchido manualmente no painel")).toBeInTheDocument();

    expect(screen.getByText("IA 95%")).toBeInTheDocument();
    expect(screen.getByLabelText(/Validado ·/)).not.toHaveAttribute(
      "aria-label",
      expect.stringContaining("16859fc1-acfa-4be3-8133-28cf193bf571"),
    );
    expect(screen.getByLabelText("Validado por Bruno Cariri")).toBeInTheDocument();
  });
});
