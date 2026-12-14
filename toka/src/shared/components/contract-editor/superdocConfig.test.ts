import { describe, expect, it } from "vitest";
import {
  localizeSuperDocUi,
  SUPERDOC_MEASUREMENT_UNIT,
  SUPERDOC_TOOLBAR_STRINGS_PT_BR,
  SUPERDOC_VIEWING_UI_CONFIG,
  translateSuperDocAriaLabel,
} from "./superdocConfig";

describe("superdocConfig", () => {
  it("usa centímetros como unidade padrão e expõe strings PT-BR também no modo visualização", () => {
    expect(SUPERDOC_MEASUREMENT_UNIT).toBe("cm");
    const uiConfig = typeof SUPERDOC_VIEWING_UI_CONFIG === "object" ? SUPERDOC_VIEWING_UI_CONFIG : null;
    const toolbar = uiConfig && typeof uiConfig.toolbar === "object" ? uiConfig.toolbar : null;
    expect(toolbar?.strings).toBe(SUPERDOC_TOOLBAR_STRINGS_PT_BR);
  });

  it("traduz rótulos ARIA nativos da barra e superfície do SuperDoc", () => {
    expect(translateSuperDocAriaLabel("Undo")).toBe("Desfazer");
    expect(translateSuperDocAriaLabel("Redo")).toBe("Refazer");
    expect(translateSuperDocAriaLabel("Measurement unit")).toBe("Unidade de medida");
    expect(translateSuperDocAriaLabel("SuperDoc body (v2)")).toBe("Corpo do documento");
    expect(translateSuperDocAriaLabel("Bold unset")).toBe("Negrito");
    expect(translateSuperDocAriaLabel("Bold selected")).toBe("Negrito (ativo)");
    expect(translateSuperDocAriaLabel("Marca d'água unset")).toBe("Marca d'água");
    expect(translateSuperDocAriaLabel("Bullet list options")).toBe("Opções de lista com marcadores");
    expect(translateSuperDocAriaLabel("Font family options")).toBe("Opções de fonte");
  });

  it("localiza container do SuperDoc e acompanha mutações de estado dos botões", async () => {
    const host = document.createElement("div");
    host.innerHTML = `
      <div role="toolbar" aria-label="Toolbar">
        <button aria-label="Undo"></button>
        <span aria-label="Bold unset"></span>
        <button aria-label="Measurement unit">cm</button>
      </div>
      <div aria-label="SuperDoc body (v2)"></div>
    `;
    document.body.appendChild(host);

    localizeSuperDocUi(host);

    const toolbar = host.querySelector('[role="toolbar"]');
    const undo = host.querySelectorAll("button")[0];
    const bold = host.querySelector("span");
    const unit = host.querySelectorAll("button")[1];
    const body = host.querySelectorAll("div")[1];

    expect(toolbar).toHaveAttribute("aria-label", "Barra de ferramentas");
    expect(undo).toHaveAttribute("aria-label", "Desfazer");
    expect(bold).toHaveAttribute("aria-label", "Negrito");
    expect(unit).toHaveAttribute("aria-label", "Unidade de medida");
    expect(body).toHaveAttribute("aria-label", "Corpo do documento");

    // Simula alternância de estado emitida pelo SuperDoc após um clique
    bold?.setAttribute("aria-label", "Bold selected");
    await Promise.resolve();
    expect(bold).toHaveAttribute("aria-label", "Negrito (ativo)");

    host.remove();
  });
});
