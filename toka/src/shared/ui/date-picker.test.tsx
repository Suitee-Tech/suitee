import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DatePicker } from "./date-picker";

describe("DatePicker", () => {
  it("renders ISO values as DD/MM/YYYY and supports masked typing", async () => {
    const onChange = vi.fn();
    render(<DatePicker id="data-inicio" value="2026-12-25" onChange={onChange} />);

    const input = screen.getByRole("textbox");
    expect(input).toHaveValue("25/12/2026");

    fireEvent.change(input, { target: { value: "15012027" } });
    expect(input).toHaveValue("15/01/2027");
    expect(onChange).toHaveBeenCalledWith("2027-01-15");
  });

  it("accepts pasted or programmatic ISO YYYY-MM-DD values", () => {
    const onChange = vi.fn();
    render(<DatePicker id="data-termino" value="" onChange={onChange} />);

    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "2029-03-15" } });
    expect(input).toHaveValue("15/03/2029");
    expect(onChange).toHaveBeenCalledWith("2029-03-15");
  });

  it("restores the last valid value on blur when input is incomplete or invalid", () => {
    const onChange = vi.fn();
    render(<DatePicker id="data-venc" value="2026-09-10" onChange={onChange} />);

    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "31/02/2026" } });
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.blur(input);
    expect(input).toHaveValue("10/09/2026");
  });

  it("opens the pt-BR calendar popover and selects a day without timezone shift", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DatePicker id="data-cal" value="2026-06-15" onChange={onChange} aria-label="Início da vigência" />);

    await user.click(screen.getByRole("button", { name: "Abrir calendário: Início da vigência" }));
    // Cabeçalhos dos dias em português (react-day-picker + date-fns ptBR).
    expect(await screen.findByText("dom")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hoje" })).toBeInTheDocument();

    const day20 = screen.getAllByRole("button").find((btn) => btn.textContent === "20" && !btn.hasAttribute("disabled"));
    expect(day20).toBeTruthy();
    await user.click(day20!);
    expect(onChange).toHaveBeenCalledWith("2026-06-20");
  });

  it("supports clearing optional dates when clearable is enabled", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DatePicker id="data-fim" value="2027-06-15" onChange={onChange} clearable />);

    await user.click(screen.getByRole("button", { name: "Limpar data" }));
    expect(onChange).toHaveBeenCalledWith("");
  });
});
