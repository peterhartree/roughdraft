import { type RefObject, useEffect } from "react";

/*
 * On a wide window the document column stops growing at a comfortable width
 * (style.css, `--review-main-max`), so the comment rail and the outline sit
 * beside the text instead of at the window's edges. Content that needs more
 * room than the text widens the column: images that break out (up to their
 * outset), diagrams wider than the text, and tables. A table whose columns all
 * have set widths gets that width; any other fills whatever width it gets, so
 * it gets TABLE_ROOM, substantially more than the text.
 */

/** The width, in rem, given to a table without set column widths. */
const TABLE_ROOM = 72;

/** The selectors whose natural width can widen the document column. */
const WIDE_SELECTOR = [
  ".document-rich-text-layout .tiptap > img[data-breakout]",
  ".document-rich-text-layout .tiptap > .mermaid-block[data-breakout]",
  ".document-rich-text-layout .tiptap > .tableWrapper > table",
  ".document-rich-text-layout .tiptap > blockquote > .tableWrapper > table",
].join(", ");

/**
 * The widest natural width, in CSS pixels, of the given blocks (0 if none).
 * Images count only up to `imageMax`, the furthest they may break out, and
 * tables without set column widths count as `tableRoom`.
 */
export function widestNaturalWidth(
  blocks: Iterable<HTMLElement>,
  imageMax: number,
  tableRoom: number,
): number {
  let widest = 0;
  for (const block of blocks) {
    const width =
      block instanceof HTMLImageElement
        ? Math.min(block.naturalWidth, imageMax)
        : block.tagName === "TABLE"
          ? Number.parseFloat(block.style.width) || tableRoom
          : Number.parseFloat(
              block.style.getPropertyValue("--mermaid-frame-width"),
            );
    if (Number.isFinite(width)) widest = Math.max(widest, width);
  }
  return widest;
}

function remInPixels(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
}

/** How wide a breaking-out image may be, from the editor's own CSS. */
function imageMaxWidth(scroller: HTMLElement): number {
  const editor = scroller.querySelector<HTMLElement>(
    ".document-rich-text-layout .tiptap",
  );
  if (!editor) return 0;
  const style = getComputedStyle(editor);
  const rem = remInPixels();
  const measure = Number.parseFloat(
    style.getPropertyValue("--rich-text-measure"),
  );
  // The outset is set in rem and not registered, so it reads as written.
  const outset = Number.parseFloat(
    style.getPropertyValue("--rich-text-image-outset"),
  );
  return measure + 2 * outset * rem;
}

/**
 * Publishes the widest block's natural width on the scroll container as
 * `--review-wide-content`, which the column's cap takes into account.
 */
export function useWideContentWidth(
  scrollContainerRef: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;
    let frame = 0;
    let current = "";
    const measure = () => {
      frame = 0;
      const widest = widestNaturalWidth(
        scroller.querySelectorAll<HTMLElement>(WIDE_SELECTOR),
        imageMaxWidth(scroller),
        TABLE_ROOM * remInPixels(),
      );
      const next = widest > 0 ? `${Math.ceil(widest)}px` : "";
      if (next === current) return;
      current = next;
      if (next) scroller.style.setProperty("--review-wide-content", next);
      else scroller.style.removeProperty("--review-wide-content");
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    const observer = new MutationObserver(schedule);
    observer.observe(scroller, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "data-breakout"],
    });
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      scroller.style.removeProperty("--review-wide-content");
    };
  }, [scrollContainerRef]);
}
