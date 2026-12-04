import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NativeSelect } from "./native-select";

describe("NativeSelect consistency", () => {
  it("renders a single chevron icon and centers text via full inner-box line-height on fixed h-9", () => {
    const { container } = render(
      <NativeSelect aria-label="Tipo">
        <option value="a">A</option>
      </NativeSelect>,
    );
    const select = screen.getByLabelText("Tipo");
    expect(select).toHaveAttribute("data-slot", "native-select");
    expect(select.className).toContain("h-9");
    expect(select.className).toContain("py-0");
    expect(select.className).toContain("leading-[calc(var(--spacing)*9-2px)]");
    expect(select.className).toContain("appearance-none");
    expect(container.querySelectorAll("svg")).toHaveLength(1);
  });

  it("releases h-9 to h-auto when callers customize padding without an explicit height", () => {
    render(
      <NativeSelect aria-label="Cargo" className="px-4 py-3 rounded-xl">
        <option value="admin">Administrador</option>
      </NativeSelect>,
    );
    const select = screen.getByLabelText("Cargo");
    expect(select.className).toContain("h-auto");
    expect(select.className).not.toContain("h-9");
    expect(select.className).toContain("py-3");
    expect(select.className).toContain("leading-5");
  });

  it("preserves explicit height classes, adapts line-height, and lifts vertical margins onto the wrapper", () => {
    const { container, rerender } = render(
      <NativeSelect aria-label="Status" className="mt-1 h-11">
        <option value="open">Aberto</option>
      </NativeSelect>,
    );
    const wrapper = container.querySelector('[data-slot="native-select-wrapper"]');
    const select = screen.getByLabelText("Status");
    expect(wrapper?.className).toContain("mt-1");
    expect(select.className).not.toContain("mt-1");
    expect(select.className).toContain("h-11");
    expect(select.className).toContain("leading-[calc(var(--spacing)*11-2px)]");
    expect(select.className).not.toContain("h-9");
    expect(select.className).not.toContain("h-auto");

    rerender(
      <NativeSelect aria-label="Status" className="text-sm font-medium">
        <option value="open">Aberto</option>
      </NativeSelect>,
    );
    expect(screen.getByLabelText("Status").className).toContain("leading-[calc(var(--spacing)*9-2px)]");

    rerender(
      <NativeSelect aria-label="Status" compact>
        <option value="open">Aberto</option>
      </NativeSelect>,
    );
    expect(screen.getByLabelText("Status").className).toContain("h-8");
    expect(screen.getByLabelText("Status").className).toContain("leading-[calc(var(--spacing)*8-2px)]");
  });
});
