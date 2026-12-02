/**
 * Helpers for mapping DOM drag/drop coordinates onto exact character positions
 * inside a SuperDoc v2 document and projecting a live visual drop caret.
 */

export type SuperDocStoryLocator =
  | { kind: "story"; storyType: "headerFooterPart"; refId: string }
  | { kind: "story"; storyType: "footnote"; noteId: string }
  | { kind: "story"; storyType: "endnote"; noteId: string }
  | { kind: "story"; storyType: "textbox"; textboxId: string };

export interface SuperDocSelectionTarget {
  kind: "selection";
  start: { kind: "text"; blockId: string; offset: number; story?: SuperDocStoryLocator };
  end: { kind: "text"; blockId: string; offset: number; story?: SuperDocStoryLocator };
  story?: SuperDocStoryLocator;
}

export interface DropCaretRect {
  left: number;
  top: number;
  height: number;
}

export interface DropTextContext {
  blockId: string | null;
  story?: SuperDocStoryLocator;
  beforeBlockText: string;
  afterBlockText: string;
  domBlockOffset: number;
  beforeAnchor: string;
  afterAnchor: string;
  anchorText: string;
  splitOffset: number;
  occurrenceIndex: number;
  blockOccurrenceIndex: number;
}

export type ResolvedDomDropPoint =
  | {
      kind: "text";
      range: Range;
      textNode: Text;
      offset: number;
      blockId: string | null;
      story?: SuperDocStoryLocator;
    }
  | {
      kind: "empty-block";
      blockEl: Element;
      blockId: string;
      story?: SuperDocStoryLocator;
      rect: { left: number; top: number; height: number };
    };

const BLOCK_SELECTOR = "[data-source-node-id], [data-layout-block-ref]";
const IGNORED_CARET_ANCESTOR_SELECTOR =
  ".superdoc-toolbar-container, [data-drop-caret='true'], [aria-hidden='true']";
const ANCHOR_RADIUS = 32;

export function parseLayoutStoryLocator(
  rawStoryKey?: string | null,
  rawLayoutStory?: string | null,
): SuperDocStoryLocator | undefined {
  if (rawStoryKey && rawStoryKey !== "body") {
    if (rawStoryKey.startsWith("hf:part:")) {
      const refId = rawStoryKey.slice(8);
      if (refId) return { kind: "story", storyType: "headerFooterPart", refId };
    }
    if (rawStoryKey.startsWith("fn:")) {
      const noteId = rawStoryKey.slice(3);
      if (noteId) return { kind: "story", storyType: "footnote", noteId };
    }
    if (rawStoryKey.startsWith("en:")) {
      const noteId = rawStoryKey.slice(3);
      if (noteId) return { kind: "story", storyType: "endnote", noteId };
    }
  }

  if (!rawLayoutStory || rawLayoutStory === "body") return undefined;
  const colonIdx = rawLayoutStory.indexOf(":");
  if (colonIdx <= 0) return undefined;
  const kind = rawLayoutStory.slice(0, colonIdx);
  const id = rawLayoutStory.slice(colonIdx + 1);
  if (!id) return undefined;

  switch (kind) {
    case "header":
    case "footer":
      return { kind: "story", storyType: "headerFooterPart", refId: id };
    case "footnote":
      return { kind: "story", storyType: "footnote", noteId: id };
    case "endnote":
      return { kind: "story", storyType: "endnote", noteId: id };
    case "textbox":
      return { kind: "story", storyType: "textbox", textboxId: id };
    default:
      return undefined;
  }
}

export function buildCollapsedSelectionTarget(
  blockId: string,
  offset: number,
  story?: SuperDocStoryLocator,
): SuperDocSelectionTarget {
  const safeOffset = Math.max(0, Math.floor(offset));
  const point = {
    kind: "text" as const,
    blockId,
    offset: safeOffset,
    ...(story ? { story } : {}),
  };
  return {
    kind: "selection",
    start: point,
    end: { ...point },
    ...(story ? { story } : {}),
  };
}

function findBlockMetadata(node: Node | null): {
  blockEl: Element | null;
  blockId: string | null;
  story?: SuperDocStoryLocator;
} {
  const el =
    node && node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement ?? null;
  if (!el) return { blockEl: null, blockId: null };

  const blockEl = el.closest(BLOCK_SELECTOR);
  const storyKeyEl = el.closest("[data-story-key]");
  const storyLayoutEl = el.closest("[data-layout-story]");
  const blockId =
    blockEl?.getAttribute("data-source-node-id") ||
    blockEl?.getAttribute("data-layout-block-ref") ||
    null;
  const story = parseLayoutStoryLocator(
    storyKeyEl?.getAttribute("data-story-key"),
    storyLayoutEl?.getAttribute("data-layout-story"),
  );

  return { blockEl, blockId, story };
}

function collectTextNodes(container: Element): Text[] {
  const ownerDoc = container.ownerDocument;
  const walker = ownerDoc.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (parent?.closest(IGNORED_CARET_ANCESTOR_SELECTOR)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  return nodes;
}

function escapeCssAttrValue(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, "\\$&");
}

function getBlockFragments(root: Element, blockEl: Element | null, blockId: string | null): Element[] {
  if (blockId) {
    const escaped = escapeCssAttrValue(blockId);
    const bySource = Array.from(root.querySelectorAll(`[data-source-node-id="${escaped}"]`));
    const matches =
      bySource.length > 0
        ? bySource
        : Array.from(root.querySelectorAll(`[data-layout-block-ref="${escaped}"]`));
    // Filter nested duplicates so only outermost fragments for that block are traversed once.
    const topMatches = matches.filter(
      (candidate) => !matches.some((other) => other !== candidate && other.contains(candidate)),
    );
    if (topMatches.length > 0) return topMatches;
  }
  return blockEl ? [blockEl] : [];
}

function countOccurrencesBefore(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    count++;
    idx = haystack.indexOf(needle, idx + needle.length);
  }
  return count;
}

function getSingleCharRect(doc: Document, textNode: Text, offset: number): DOMRect | null {
  const text = textNode.textContent || "";
  if (text.length === 0) {
    return textNode.parentElement?.getBoundingClientRect() ?? null;
  }
  try {
    const range = doc.createRange();
    const clamped = Math.max(0, Math.min(offset, text.length));
    range.setStart(textNode, clamped);
    range.collapse(true);
    const collapsedRect = range.getBoundingClientRect();
    if (collapsedRect && collapsedRect.height > 0) {
      return collapsedRect;
    }

    // Collapsed ranges at line/span boundaries can report zero dimensions in some browsers;
    // sample an adjacent character and project the edge matching `clamped`.
    const sampleStart = clamped < text.length ? clamped : clamped - 1;
    range.setStart(textNode, sampleStart);
    range.setEnd(textNode, sampleStart + 1);
    const charRect = range.getBoundingClientRect();
    if (!charRect || charRect.height <= 0) {
      return textNode.parentElement?.getBoundingClientRect() ?? null;
    }
    const x = clamped <= sampleStart ? charRect.left : charRect.right;
    return new DOMRect(x, charRect.top, 0, charRect.height);
  } catch {
    return null;
  }
}

function distanceSquaredToRect(x: number, y: number, rect: DOMRect): number {
  const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
  const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
  return dx * dx + dy * dy;
}

function findNearestOffsetInTextNode(
  doc: Document,
  textNode: Text,
  clientX: number,
  clientY: number,
): { offset: number; distSq: number } {
  const len = (textNode.textContent || "").length;
  let bestOffset = 0;
  let bestDist = Number.POSITIVE_INFINITY;

  for (let i = 0; i <= len; i++) {
    const rect = getSingleCharRect(doc, textNode, i);
    if (!rect) continue;
    const dx = clientX - rect.left;
    const dy = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
    const distSq = dx * dx + dy * dy * 4;
    if (distSq < bestDist) {
      bestDist = distSq;
      bestOffset = i;
    }
  }
  return { offset: bestOffset, distSq: bestDist };
}

function snapElementHitToTextNode(
  doc: Document,
  element: Element,
  clientX: number,
  clientY: number,
): { textNode: Text; offset: number } | null {
  const { blockEl } = findBlockMetadata(element);
  const scope =
    blockEl ??
    element.closest(".superdoc-page, [data-page-index], .superdoc-layout");
  if (!scope) return null;
  const textNodes = collectTextNodes(scope).filter((node) => (node.textContent?.length ?? 0) > 0);
  if (textNodes.length === 0) return null;

  const candidates: Array<{ node: Text; distSq: number }> = [];
  for (const node of textNodes) {
    try {
      const r = doc.createRange();
      r.selectNodeContents(node);
      const rects = Array.from(r.getClientRects());
      const minDist =
        rects.length > 0
          ? Math.min(...rects.map((rect) => distanceSquaredToRect(clientX, clientY, rect)))
          : Number.POSITIVE_INFINITY;
      candidates.push({ node, distSq: minDist });
    } catch {
      // Ignore detached nodes.
    }
  }

  candidates.sort((a, b) => a.distSq - b.distSq);
  const nearest = candidates[0];
  if (!nearest) return null;

  const { offset } = findNearestOffsetInTextNode(doc, nearest.node, clientX, clientY);
  return { textNode: nearest.node, offset };
}

function readRawRangeAtPoint(doc: Document, clientX: number, clientY: number): Range | null {
  const anyDoc = doc as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };

  if (typeof anyDoc.caretPositionFromPoint === "function") {
    const pos = anyDoc.caretPositionFromPoint(clientX, clientY);
    if (pos?.offsetNode) {
      const range = doc.createRange();
      range.setStart(pos.offsetNode, pos.offset);
      range.collapse(true);
      return range;
    }
  }

  if (typeof anyDoc.caretRangeFromPoint === "function") {
    return anyDoc.caretRangeFromPoint(clientX, clientY);
  }

  return null;
}

export function resolveCaretPointAtCoordinates(
  doc: Document,
  editorRoot: Element,
  clientX: number,
  clientY: number,
): ResolvedDomDropPoint | null {
  try {
    const rawRange = readRawRangeAtPoint(doc, clientX, clientY);
    const rawElement =
      rawRange?.startContainer.nodeType === Node.ELEMENT_NODE
        ? (rawRange.startContainer as Element)
        : rawRange?.startContainer.parentElement ?? null;

    const hitEl =
      rawElement && editorRoot.contains(rawElement)
        ? rawElement
        : (() => {
            const atPoint = doc.elementFromPoint?.(clientX, clientY) ?? null;
            return atPoint && editorRoot.contains(atPoint) ? atPoint : null;
          })();

    if (!hitEl || hitEl.closest(IGNORED_CARET_ANCESTOR_SELECTOR)) {
      return null;
    }

    if (rawRange && rawRange.startContainer.nodeType === Node.TEXT_NODE && editorRoot.contains(rawRange.startContainer)) {
      const textNode = rawRange.startContainer as Text;
      const meta = findBlockMetadata(textNode);
      return {
        kind: "text",
        range: rawRange,
        textNode,
        offset: rawRange.startOffset,
        blockId: meta.blockId,
        story: meta.story,
      };
    }

    const snapped = snapElementHitToTextNode(doc, hitEl, clientX, clientY);
    if (snapped) {
      const range = doc.createRange();
      range.setStart(snapped.textNode, snapped.offset);
      range.collapse(true);
      const meta = findBlockMetadata(snapped.textNode);
      return {
        kind: "text",
        range,
        textNode: snapped.textNode,
        offset: snapped.offset,
        blockId: meta.blockId,
        story: meta.story,
      };
    }

    const meta = findBlockMetadata(hitEl);
    if (meta.blockEl && meta.blockId) {
      const rect = meta.blockEl.getBoundingClientRect();
      return {
        kind: "empty-block",
        blockEl: meta.blockEl,
        blockId: meta.blockId,
        story: meta.story,
        rect: {
          left: rect.left + 2,
          top: rect.top,
          height: rect.height || 18,
        },
      };
    }

    return null;
  } catch {
    return null;
  }
}

export function computeDropCaretRect(
  point: ResolvedDomDropPoint,
  container: HTMLElement,
  editorViewport?: Element | null,
): DropCaretRect | null {
  const containerRect = container.getBoundingClientRect();
  let viewportRect: { left: number; top: number; height: number } | null = null;

  if (point.kind === "empty-block") {
    viewportRect = point.rect;
  } else {
    const measured = getSingleCharRect(
      container.ownerDocument,
      point.textNode,
      point.offset,
    );
    if (measured) {
      viewportRect = {
        left: measured.left,
        top: measured.top,
        height: measured.height || 16,
      };
    }
  }

  if (!viewportRect) return null;

  if (editorViewport) {
    const vpRect = editorViewport.getBoundingClientRect();
    if (
      viewportRect.top + viewportRect.height < vpRect.top ||
      viewportRect.top > vpRect.bottom ||
      viewportRect.left < vpRect.left ||
      viewportRect.left > vpRect.right
    ) {
      return null;
    }
  }

  return {
    left: viewportRect.left - containerRect.left + container.scrollLeft,
    top: viewportRect.top - containerRect.top + container.scrollTop,
    height: Math.max(Math.min(viewportRect.height, 44), 14),
  };
}

function sanitizeDomText(value: string): string {
  return value.replace(/\u00a0/g, " ").replace(/[\u200b-\u200d\ufeff]/g, "");
}

export function extractDropTextContext(range: Range, editorRoot: Element): DropTextContext {
  const textNode = range.startContainer as Text;
  const offset = range.startOffset;
  const meta = findBlockMetadata(textNode);
  const fragments = getBlockFragments(
    editorRoot,
    meta.blockEl ?? textNode.parentElement,
    meta.blockId,
  );

  let beforeBlockText = "";
  let afterBlockText = "";
  let reachedTarget = false;

  for (const fragment of fragments) {
    const nodes = collectTextNodes(fragment);
    for (const node of nodes) {
      const content = node.textContent || "";
      if (node === textNode) {
        beforeBlockText += sanitizeDomText(content.slice(0, offset));
        afterBlockText += sanitizeDomText(content.slice(offset));
        reachedTarget = true;
      } else if (!reachedTarget) {
        beforeBlockText += sanitizeDomText(content);
      } else {
        afterBlockText += sanitizeDomText(content);
      }
    }
  }

  if (!reachedTarget) {
    const content = textNode.textContent || "";
    beforeBlockText = sanitizeDomText(content.slice(0, offset));
    afterBlockText = sanitizeDomText(content.slice(offset));
  }

  const domBlockOffset = beforeBlockText.length;
  const beforeAnchor = beforeBlockText.slice(-ANCHOR_RADIUS);
  const afterAnchor = afterBlockText.slice(0, ANCHOR_RADIUS);
  const anchorText = beforeAnchor + afterAnchor;
  const splitOffset = beforeAnchor.length;

  let textBeforePointInDoc = "";
  const docNodes = collectTextNodes(editorRoot);
  for (const node of docNodes) {
    const content = node.textContent || "";
    if (node === textNode) {
      textBeforePointInDoc += sanitizeDomText(content.slice(0, offset));
      break;
    }
    textBeforePointInDoc += sanitizeDomText(content);
  }

  // Count how many copies of `anchorText` exist strictly before this anchor start.
  const precedingDocText =
    beforeAnchor.length > 0
      ? textBeforePointInDoc.slice(0, Math.max(0, textBeforePointInDoc.length - beforeAnchor.length))
      : textBeforePointInDoc;
  const precedingBlockText = beforeBlockText.slice(0, Math.max(0, domBlockOffset - beforeAnchor.length));

  return {
    blockId: meta.blockId,
    story: meta.story,
    beforeBlockText,
    afterBlockText,
    domBlockOffset,
    beforeAnchor,
    afterAnchor,
    anchorText,
    splitOffset,
    occurrenceIndex: countOccurrencesBefore(precedingDocText + anchorText.slice(0, -1), anchorText),
    blockOccurrenceIndex: countOccurrencesBefore(precedingBlockText + anchorText.slice(0, -1), anchorText),
  };
}

export function alignDropOffsetInBlockText(
  blockText: string,
  context: Pick<DropTextContext, "beforeBlockText" | "afterBlockText" | "domBlockOffset" | "beforeAnchor" | "afterAnchor">,
): number {
  const domFull = context.beforeBlockText + context.afterBlockText;
  if (blockText === domFull) {
    return Math.min(Math.max(0, context.domBlockOffset), blockText.length);
  }

  const combined = context.beforeAnchor + context.afterAnchor;
  if (combined.length > 0) {
    let bestIdx = -1;
    let bestDelta = Number.POSITIVE_INFINITY;
    let searchFrom = 0;
    while (searchFrom <= blockText.length) {
      const idx = blockText.indexOf(combined, searchFrom);
      if (idx === -1) break;
      const candidateOffset = idx + context.beforeAnchor.length;
      const delta = Math.abs(candidateOffset - context.domBlockOffset);
      if (delta < bestDelta) {
        bestDelta = delta;
        bestIdx = candidateOffset;
      }
      searchFrom = idx + 1;
    }
    if (bestIdx !== -1) return bestIdx;
  }

  if (context.beforeAnchor.length >= 2) {
    let bestIdx = -1;
    let bestDelta = Number.POSITIVE_INFINITY;
    let searchFrom = 0;
    while (searchFrom <= blockText.length) {
      const idx = blockText.indexOf(context.beforeAnchor, searchFrom);
      if (idx === -1) break;
      const candidateOffset = idx + context.beforeAnchor.length;
      const delta = Math.abs(candidateOffset - context.domBlockOffset);
      if (delta < bestDelta) {
        bestDelta = delta;
        bestIdx = candidateOffset;
      }
      searchFrom = idx + 1;
    }
    if (bestIdx !== -1) return bestIdx;
  }

  if (context.afterAnchor.length >= 2) {
    let bestIdx = -1;
    let bestDelta = Number.POSITIVE_INFINITY;
    let searchFrom = 0;
    while (searchFrom <= blockText.length) {
      const idx = blockText.indexOf(context.afterAnchor, searchFrom);
      if (idx === -1) break;
      const delta = Math.abs(idx - context.domBlockOffset);
      if (delta < bestDelta) {
        bestDelta = delta;
        bestIdx = idx;
      }
      searchFrom = idx + 1;
    }
    if (bestIdx !== -1) return bestIdx;
  }

  return Math.min(Math.max(0, context.domBlockOffset), blockText.length);
}

export interface QueryMatchItemLike {
  nodeId?: string;
  target?: {
    kind?: string;
    start?: { kind?: string; blockId?: string; offset?: number; story?: SuperDocStoryLocator };
    end?: { kind?: string; blockId?: string; offset?: number; story?: SuperDocStoryLocator };
    story?: SuperDocStoryLocator;
  };
}

export function pickMatchedQueryItem<T extends QueryMatchItemLike>(
  items: T[],
  options: { blockId?: string | null; occurrenceIndex?: number; blockOccurrenceIndex?: number },
): T | null {
  if (!Array.isArray(items) || items.length === 0) return null;

  if (options.blockId) {
    const sameBlockItems = items.filter(
      (item) => item.target?.start?.blockId === options.blockId || item.nodeId === options.blockId,
    );
    if (sameBlockItems.length > 0) {
      const blockOcc = Math.max(0, options.blockOccurrenceIndex ?? 0);
      return sameBlockItems[blockOcc] ?? sameBlockItems[sameBlockItems.length - 1];
    }
  }

  const docOcc = Math.max(0, options.occurrenceIndex ?? 0);
  return items[docOcc] ?? items[0];
}

export function computeCollapsedTargetFromMatch(
  target: QueryMatchItemLike["target"],
  splitOffset: number,
  matchedLength: number,
): SuperDocSelectionTarget | null {
  if (
    !target ||
    target.kind !== "selection" ||
    target.start?.kind !== "text" ||
    !target.start.blockId ||
    typeof target.start.offset !== "number"
  ) {
    return null;
  }

  const clampedSplit = Math.max(0, Math.min(splitOffset, matchedLength));
  const insertOffset = target.start.offset + clampedSplit;
  return buildCollapsedSelectionTarget(
    target.start.blockId,
    insertOffset,
    target.start.story ?? target.story,
  );
}

export interface SuperDocDropEditorLike {
  doc?: {
    blocks?: {
      list?: (input: {
        nodeIds?: string[];
        includeText?: boolean;
        in?: SuperDocStoryLocator;
      }) => Promise<{ blocks?: Array<{ nodeId?: string; text?: string | null }> }> | {
        blocks?: Array<{ nodeId?: string; text?: string | null }>;
      };
    };
    query?: {
      match?: (input: {
        select: { type: "text"; pattern: string };
      }) => Promise<{ items?: QueryMatchItemLike[] }> | { items?: QueryMatchItemLike[] };
    };
    insert?: (input: {
      target: unknown;
      value: string;
      type: "text";
    }) => Promise<{ ok?: boolean; success?: boolean } | null | undefined>;
    replace?: (input: {
      target: unknown;
      text: string;
    }) => Promise<{ ok?: boolean; success?: boolean } | null | undefined>;
    selection?: {
      current?: (input: {
        includeText: boolean;
      }) => Promise<{ selectionTarget?: unknown; target?: unknown } | null | undefined>;
    };
  };
  authoring?: {
    setSelectionTarget?: (input: {
      target: SuperDocSelectionTarget;
      collapse?: "start" | "end" | null;
      focus?: boolean;
    }) => Promise<unknown> | unknown;
  };
}

function receiptSucceeded(receipt: { ok?: boolean; success?: boolean } | null | undefined): boolean {
  return Boolean(receipt) && receipt?.ok !== false && receipt?.success !== false;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildQueryCandidates(context: DropTextContext): Array<{
  queryText: string;
  splitOffset: number;
}> {
  const candidates: Array<{ queryText: string; splitOffset: number }> = [];
  if (context.anchorText.length > 0) {
    candidates.push({
      queryText: context.anchorText,
      splitOffset: context.splitOffset,
    });
  }
  const leadingTrimmed = context.beforeAnchor.replace(/^\s+/, "");
  const trailingTrimmed = context.afterAnchor.replace(/\s+$/, "");
  const trimmedCombined = leadingTrimmed + trailingTrimmed;
  if (trimmedCombined.length > 0 && trimmedCombined !== context.anchorText) {
    candidates.push({
      queryText: trimmedCombined,
      splitOffset: leadingTrimmed.length,
    });
  }
  return candidates;
}

async function moveCursorAfterInsert(
  editor: SuperDocDropEditorLike,
  target: SuperDocSelectionTarget,
  insertedLength: number,
): Promise<void> {
  if (typeof editor.authoring?.setSelectionTarget !== "function") return;
  try {
    const endTarget = buildCollapsedSelectionTarget(
      target.start.blockId,
      target.start.offset + insertedLength,
      target.start.story ?? target.story,
    );
    await editor.authoring.setSelectionTarget({
      target: endTarget,
      collapse: "end",
      focus: true,
    });
  } catch {
    // Cursor repositioning is best-effort after insertion succeeds.
  }
}

/**
 * Executes an exact variable drop into a SuperDoc editor using a progressive strategy:
 * 1) Direct collapsed SelectionTarget on the resolved blockId + aligned UTF-16 offset
 * 2) Exact query.match disambiguated by blockId / occurrenceIndex, inserting at `splitOffset`
 * 3) Current editor selection fallback
 */
export async function executeVariableDropInsert(
  editor: SuperDocDropEditorLike | null | undefined,
  token: string,
  point: ResolvedDomDropPoint | null,
  editorRoot: Element,
): Promise<boolean> {
  if (!editor?.doc) return false;

  if (point?.kind === "empty-block" && point.blockId && typeof editor.doc.insert === "function") {
    const target = buildCollapsedSelectionTarget(point.blockId, 0, point.story);
    const receipt = await editor.doc.insert({ target, value: token, type: "text" });
    if (receiptSucceeded(receipt)) {
      await moveCursorAfterInsert(editor, target, token.length);
      return true;
    }
  }

  if (point?.kind === "text") {
    const context = extractDropTextContext(point.range, editorRoot);

    if (
      context.blockId &&
      typeof editor.doc.blocks?.list === "function" &&
      typeof editor.doc.insert === "function"
    ) {
      try {
        const listed = await editor.doc.blocks.list({
          nodeIds: [context.blockId],
          includeText: true,
          ...(context.story ? { in: context.story } : {}),
        });
        const matchedBlock = listed?.blocks?.find(
          (block) => block.nodeId === context.blockId && typeof block.text === "string",
        );
        if (matchedBlock && typeof matchedBlock.text === "string") {
          const exactOffset = alignDropOffsetInBlockText(matchedBlock.text, context);
          const target = buildCollapsedSelectionTarget(
            context.blockId,
            exactOffset,
            context.story,
          );
          const receipt = await editor.doc.insert({ target, value: token, type: "text" });
          if (receiptSucceeded(receipt)) {
            await moveCursorAfterInsert(editor, target, token.length);
            return true;
          }
        }
      } catch {
        // Nested cells/stories can throw or omit from top-level blocks.list; fall through cleanly.
      }
    }

    if (typeof editor.doc.query?.match === "function") {
      for (const candidate of buildQueryCandidates(context)) {
        const result = await editor.doc.query.match({
          select: { type: "text", pattern: escapeRegExp(candidate.queryText) },
        });
        const matchedItem = pickMatchedQueryItem(result?.items ?? [], {
          blockId: context.blockId,
          occurrenceIndex: context.occurrenceIndex,
          blockOccurrenceIndex: context.blockOccurrenceIndex,
        });
        if (!matchedItem?.target) continue;

        const collapsed = computeCollapsedTargetFromMatch(
          matchedItem.target,
          candidate.splitOffset,
          candidate.queryText.length,
        );
        if (collapsed && typeof editor.doc.insert === "function") {
          const receipt = await editor.doc.insert({ target: collapsed, value: token, type: "text" });
          if (receiptSucceeded(receipt)) {
            await moveCursorAfterInsert(editor, collapsed, token.length);
            return true;
          }
        }

        if (typeof editor.doc.replace === "function") {
          const nextText =
            candidate.queryText.slice(0, candidate.splitOffset) +
            token +
            candidate.queryText.slice(candidate.splitOffset);
          const receipt = await editor.doc.replace({
            target: matchedItem.target,
            text: nextText,
          });
          if (receiptSucceeded(receipt)) return true;
        }
      }
    }
  }

  if (typeof editor.doc.selection?.current === "function") {
    const sel = await editor.doc.selection.current({ includeText: false });
    const writeTarget = sel?.selectionTarget ?? sel?.target;
    if (writeTarget) {
      if (typeof editor.doc.insert === "function") {
        const receipt = await editor.doc.insert({ target: writeTarget, value: token, type: "text" });
        if (receiptSucceeded(receipt)) return true;
      }
      if (typeof editor.doc.replace === "function") {
        const receipt = await editor.doc.replace({ target: writeTarget, text: token });
        if (receiptSucceeded(receipt)) return true;
      }
    }
  }

  return false;
}

export interface RelativeViewportRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Computes clamped `(left, top)` coordinates for a floating selection quick-action
 * pill inside the editor container, preferring placement above the selection.
 */
export function computeFloatingSelectionPosition(
  rects: readonly RelativeViewportRect[],
  bounds: { width: number; minTop: number; maxBottom: number },
  pillSize: { width: number; height: number } = { width: 196, height: 34 },
): { left: number; top: number } | null {
  const edge = 8;
  const gap = 8;
  const visible = rects.find(
    (rect) =>
      rect.bottom >= bounds.minTop &&
      rect.top <= bounds.maxBottom &&
      rect.right >= 0 &&
      rect.left <= bounds.width &&
      rect.width > 0,
  );
  if (!visible) return null;

  const centeredLeft = visible.left + visible.width / 2 - pillSize.width / 2;
  const maxLeft = Math.max(edge, bounds.width - pillSize.width - edge);
  const left = Math.max(edge, Math.min(centeredLeft, maxLeft));

  const above = visible.top - pillSize.height - gap;
  const below = visible.bottom + gap;
  const minTop = bounds.minTop + edge;
  const maxTop = Math.max(minTop, bounds.maxBottom - pillSize.height - edge);
  const top = above >= minTop ? above : Math.min(below, maxTop);

  return { left: Math.round(left), top: Math.round(top) };
}
