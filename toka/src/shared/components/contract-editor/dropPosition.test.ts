import { describe, expect, it, vi } from "vitest";
import {
  alignDropOffsetInBlockText,
  buildCollapsedSelectionTarget,
  computeCollapsedTargetFromMatch,
  computeFloatingSelectionPosition,
  executeVariableDropInsert,
  extractDropTextContext,
  parseLayoutStoryLocator,
  pickMatchedQueryItem,
  resolveCaretPointAtCoordinates,
} from "./dropPosition";

describe("dropPosition helpers", () => {
  it("extracts exact before/after split offset and block occurrence within repeated text", () => {
    document.body.innerHTML = `
      <div id="root">
        <p data-source-node-id="p-1" data-layout-story="body">VENDEDOR(A): <span>Joao</span>, CPF/CNPJ .</p>
        <p data-source-node-id="p-2" data-layout-story="body">COMPRADOR(A): <span></span>, CPF/CNPJ .</p>
        <p data-source-node-id="p-3" data-layout-story="header:rId5">CABECALHO: </p>
      </div>
    `;
    const root = document.getElementById("root")!;
    const p2 = root.querySelector('[data-source-node-id="p-2"]')!;
    const textNode = p2.childNodes[2] as Text; // ", CPF/CNPJ ."
    const range = document.createRange();
    // Point right between "COMPRADOR(A): " (0..14 across child 0) and ", CPF/CNPJ ." -> offset 0 of textNode!
    range.setStart(textNode, 0);
    range.collapse(true);

    const ctx = extractDropTextContext(range, root);

    expect(ctx.blockId).toBe("p-2");
    expect(ctx.story).toBeUndefined();
    expect(ctx.domBlockOffset).toBe("COMPRADOR(A): ".length);
    expect(ctx.beforeAnchor).toBe("COMPRADOR(A): ");
    expect(ctx.afterAnchor).toBe(", CPF/CNPJ .");
    expect(ctx.anchorText).toBe("COMPRADOR(A): , CPF/CNPJ .");
    expect(ctx.splitOffset).toBe("COMPRADOR(A): ".length);
  });

  it("tracks occurrenceIndex when identical anchor text appears multiple times", () => {
    document.body.innerHTML = `
      <div id="root">
        <p data-source-node-id="p-1">Parte: , CPF/CNPJ</p>
        <p data-source-node-id="p-2">Parte: , CPF/CNPJ</p>
      </div>
    `;
    const root = document.getElementById("root")!;
    const p2 = root.querySelector('[data-source-node-id="p-2"]')!;
    const textNode = p2.firstChild as Text;
    const range = document.createRange();
    range.setStart(textNode, "Parte: ".length);
    range.collapse(true);

    const ctx = extractDropTextContext(range, root);

    expect(ctx.anchorText).toBe("Parte: , CPF/CNPJ");
    expect(ctx.splitOffset).toBe("Parte: ".length);
    expect(ctx.occurrenceIndex).toBe(1);

    const picked = pickMatchedQueryItem(
      [
        { target: { kind: "selection", start: { kind: "text", blockId: "p-other", offset: 0 } } },
        { target: { kind: "selection", start: { kind: "text", blockId: "p-other-2", offset: 0 } } },
      ],
      { blockId: null, occurrenceIndex: ctx.occurrenceIndex },
    );
    expect(picked?.target?.start?.blockId).toBe("p-other-2");
  });

  it("prefers matching blockId over document occurrence index", () => {
    const items = [
      { target: { kind: "selection", start: { kind: "text", blockId: "p-1", offset: 5 } } },
      { target: { kind: "selection", start: { kind: "text", blockId: "p-2", offset: 12 } } },
    ];

    const picked = pickMatchedQueryItem(items, { blockId: "p-2", occurrenceIndex: 0 });
    expect(picked?.target?.start?.blockId).toBe("p-2");

    const collapsed = computeCollapsedTargetFromMatch(picked?.target, 7, 17);
    expect(collapsed).toEqual({
      kind: "selection",
      start: { kind: "text", blockId: "p-2", offset: 19 },
      end: { kind: "text", blockId: "p-2", offset: 19 },
    });
  });

  it("aligns DOM offset against model block text even when whitespace or tabs differ", () => {
    const blockText = "CLAUSULA\t2 - PRECO: R$  (sinal).";
    const offset = alignDropOffsetInBlockText(blockText, {
      beforeBlockText: "CLAUSULA 2 - PRECO: R$ ",
      afterBlockText: "(sinal).",
      domBlockOffset: 23,
      beforeAnchor: "PRECO: R$  ",
      afterAnchor: "(sinal).",
    });
    expect(blockText.slice(0, offset)).toBe("CLAUSULA\t2 - PRECO: R$  ");
    expect(blockText.slice(offset)).toBe("(sinal).");
  });

  it("decodes header/footer/footnote story locators accurately", () => {
    expect(parseLayoutStoryLocator("body", "body")).toBeUndefined();
    expect(parseLayoutStoryLocator("hf:part:rId9", "header:rId9")).toEqual({
      kind: "story",
      storyType: "headerFooterPart",
      refId: "rId9",
    });
    expect(parseLayoutStoryLocator(null, "footnote:12")).toEqual({
      kind: "story",
      storyType: "footnote",
      noteId: "12",
    });
  });

  it("returns empty-block drop point when dropping onto a paragraph without text", () => {
    document.body.innerHTML = `<div id="root"><p data-source-node-id="p-empty" data-layout-story="footer:rId3"></p></div>`;
    const root = document.getElementById("root")!;
    const emptyP = root.querySelector("p")!;
    (document as unknown as { caretRangeFromPoint?: () => Range }).caretRangeFromPoint = () => {
      const r = document.createRange();
      r.selectNodeContents(emptyP);
      r.collapse(true);
      return r;
    };

    const point = resolveCaretPointAtCoordinates(document, root, 40, 40);
    expect(point?.kind).toBe("empty-block");
    if (point?.kind === "empty-block") {
      expect(point.blockId).toBe("p-empty");
      expect(buildCollapsedSelectionTarget(point.blockId, 0, point.story)).toEqual({
        kind: "selection",
        start: {
          kind: "text",
          blockId: "p-empty",
          offset: 0,
          story: { kind: "story", storyType: "headerFooterPart", refId: "rId3" },
        },
        end: {
          kind: "text",
          blockId: "p-empty",
          offset: 0,
          story: { kind: "story", storyType: "headerFooterPart", refId: "rId3" },
        },
        story: { kind: "story", storyType: "headerFooterPart", refId: "rId3" },
      });
    }
  });

  it("executeVariableDropInsert inserts via blocks.list at exact character offset and repositions cursor", async () => {
    document.body.innerHTML = `<div id="root"><p data-source-node-id="p-seller">VENDEDOR(A): , CPF/CNPJ</p></div>`;
    const root = document.getElementById("root")!;
    const p = root.querySelector("p")!;
    const textNode = p.firstChild as Text;
    const range = document.createRange();
    range.setStart(textNode, "VENDEDOR(A): ".length);
    range.collapse(true);

    const insert = vi.fn(async () => ({ ok: true }));
    const setSelectionTarget = vi.fn();

    const ok = await executeVariableDropInsert(
      {
        doc: {
          blocks: {
            list: async () => ({
              blocks: [{ nodeId: "p-seller", text: "VENDEDOR(A): , CPF/CNPJ" }],
            }),
          },
          insert,
        },
        authoring: { setSelectionTarget },
      },
      "{{seller_name}}",
      {
        kind: "text",
        range,
        textNode,
        offset: "VENDEDOR(A): ".length,
        blockId: "p-seller",
      },
      root,
    );

    expect(ok).toBe(true);
    expect(insert).toHaveBeenCalledWith({
      target: {
        kind: "selection",
        start: { kind: "text", blockId: "p-seller", offset: 13 },
        end: { kind: "text", blockId: "p-seller", offset: 13 },
      },
      value: "{{seller_name}}",
      type: "text",
    });
    expect(setSelectionTarget).toHaveBeenCalledWith({
      target: {
        kind: "selection",
        start: { kind: "text", blockId: "p-seller", offset: 13 + "{{seller_name}}".length },
        end: { kind: "text", blockId: "p-seller", offset: 13 + "{{seller_name}}".length },
      },
      collapse: "end",
      focus: true,
    });
  });

  it("executeVariableDropInsert splits text at exact caret in replace fallback instead of appending at end", async () => {
    document.body.innerHTML = `<div id="root"><p data-source-node-id="p-cell">Valor: R$ (reais)</p></div>`;
    const root = document.getElementById("root")!;
    const p = root.querySelector("p")!;
    const textNode = p.firstChild as Text;
    const range = document.createRange();
    range.setStart(textNode, "Valor: R$ ".length);
    range.collapse(true);

    const replace = vi.fn(async () => ({ ok: true }));

    const ok = await executeVariableDropInsert(
      {
        doc: {
          blocks: { list: async () => ({ blocks: [] }) },
          query: {
            match: async () => ({
              items: [{ target: { from: 10, to: 27 } as never }],
            }),
          },
          replace,
        },
      },
      "{{deal_value}}",
      {
        kind: "text",
        range,
        textNode,
        offset: "Valor: R$ ".length,
        blockId: "p-cell",
      },
      root,
    );

    expect(ok).toBe(true);
    expect(replace).toHaveBeenCalledWith({
      target: { from: 10, to: 27 },
      text: "Valor: R$ {{deal_value}}(reais)",
    });
  });

  it("computeFloatingSelectionPosition places pill above selection and flips below near toolbar", () => {
    const abovePos = computeFloatingSelectionPosition(
      [{ left: 200, top: 180, right: 320, bottom: 200, width: 120, height: 20 }],
      { width: 800, minTop: 48, maxBottom: 600 },
    );
    expect(abovePos).toEqual({ left: 162, top: 138 });

    const nearTopPos = computeFloatingSelectionPosition(
      [{ left: 4, top: 52, right: 90, bottom: 70, width: 86, height: 18 }],
      { width: 800, minTop: 48, maxBottom: 600 },
    );
    expect(nearTopPos).toEqual({ left: 8, top: 78 });
  });
});
