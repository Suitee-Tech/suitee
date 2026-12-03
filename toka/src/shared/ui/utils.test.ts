import { describe, expect, it } from "vitest";
import { cn } from "./utils";
import { buttonVariants } from "./button";

describe("cn (tailwind-merge theme scale)", () => {
  it("preserves text-primary-foreground when overriding font size with custom tokens", () => {
    const classes = cn(buttonVariants({ variant: "default", size: "sm" }), "h-7 px-2.5 text-micro font-bold");
    expect(classes).toContain("bg-primary");
    expect(classes).toContain("text-primary-foreground");
    expect(classes).toContain("text-micro");
    expect(classes).not.toContain("text-sm");
  });

  it("replaces earlier custom typography classes without dropping status foreground colors", () => {
    const classes = cn("bg-status-ok text-status-ok-foreground text-label", "text-caption font-semibold");
    expect(classes).toContain("text-status-ok-foreground");
    expect(classes).toContain("text-caption");
    expect(classes).not.toContain("text-label");
  });

  it("still overrides text colors properly when another color class is passed", () => {
    const classes = cn("text-primary-foreground text-caption", "text-foreground");
    expect(classes).toContain("text-caption");
    expect(classes).toContain("text-foreground");
    expect(classes).not.toContain("text-primary-foreground");
  });
});
