import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GuaranteePolicySection } from "./GuaranteePolicySection";
import type { GuaranteePolicy } from "../../services/guarantee.service";

function makePolicy(overrides: Partial<GuaranteePolicy> = {}): GuaranteePolicy {
  return {
    revision: 1,
    enabled_types: ["SEGURO_FIANCA", "FIADOR"],
    default_income_multiple: 3,
    ocr_confidence_threshold: 0.85,
    doc_max_age_days: 90,
    matricula_max_age_days: 30,
    renewal_alert_days: [60, 30],
    block_signature_without_guarantee: true,
    require_active_for_keys: true,
    allow_pending_post_sign_types: ["SEGURO_FIANCA"],
    include_commission_in_royalties: false,
    ...overrides,
  };
}

describe("GuaranteePolicySection", () => {
  it("prevents disabling the last enabled guarantee modality", () => {
    const onChange = vi.fn();
    render(<GuaranteePolicySection policy={makePolicy({ enabled_types: ["SEGURO_FIANCA"] })} onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Seguro-fiança" }));
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Fiador" }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ enabled_types: ["SEGURO_FIANCA", "FIADOR"] }),
    );
  });

  it("clamps default_income_multiple between 1 and 10", () => {
    const onChange = vi.fn();
    render(<GuaranteePolicySection policy={makePolicy()} onChange={onChange} />);

    const input = screen.getByLabelText("Múltiplo de renda mínimo padrão");
    fireEvent.change(input, { target: { value: "25" } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ default_income_multiple: 10 }),
    );

    fireEvent.change(input, { target: { value: "0" } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ default_income_multiple: 3 }),
    );
  });

  it("clamps guaranteed_payout_trigger_days between 1 and 90", () => {
    const onChange = vi.fn();
    render(<GuaranteePolicySection policy={makePolicy()} onChange={onChange} />);

    const input = screen.getByLabelText("Gatilho de repasse garantido (dias de atraso)");
    expect(input).toHaveValue(15);

    fireEvent.change(input, { target: { value: "120" } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ guaranteed_payout_trigger_days: 90 }),
    );

    fireEvent.change(input, { target: { value: "30" } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ guaranteed_payout_trigger_days: 30 }),
    );
  });
});
