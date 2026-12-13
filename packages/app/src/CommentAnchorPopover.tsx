import type { Editor } from "@tiptap/react";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { parseCommentIds } from "./document-comments";
import { cn } from "./lib/utils";

const GAP = 8;
const MAX_WIDTH = 416;
/** Room the sticky document header takes at the top of the viewport. */
const TOP_CLEARANCE = 56;

export interface PopoverPlacement {
  top: number;
  left: number;
  width: number;
  side: "above" | "below";
}

interface Rect {
  top: number;
  bottom: number;
  left: number;
}

/** Where to put the popover: above the commented text's first line when the viewport has room
 *  for it there, otherwise below its last line. Coordinates are relative to the container. */
export function computePopoverPlacement({
  container,
  firstLine,
  lastLine,
  popoverHeight,
}: {
  container: { top: number; left: number; width: number };
  firstLine: Rect;
  lastLine: Rect;
  popoverHeight: number;
}): PopoverPlacement {
  const width = Math.min(container.width, MAX_WIDTH);
  const left = Math.max(
    0,
    Math.min(firstLine.left - container.left, container.width - width),
  );
  const fitsAbove = firstLine.top - GAP - popoverHeight >= TOP_CLEARANCE;
  return fitsAbove
    ? {
        top: firstLine.top - container.top - GAP - popoverHeight,
        left,
        width,
        side: "above",
      }
    : {
        top: lastLine.bottom - container.top + GAP,
        left,
        width,
        side: "below",
      };
}

function findAnchors(editor: Editor, commentIds: string[]): HTMLElement[] {
  let root: HTMLElement;
  try {
    root = editor.view.dom as HTMLElement;
  } catch {
    return [];
  }
  return [
    ...root.querySelectorAll<HTMLElement>(".comment-anchor[data-comment-ids]"),
  ].filter((anchor) =>
    parseCommentIds(anchor.dataset.commentIds).some((id) =>
      commentIds.includes(id),
    ),
  );
}

/** Floats the active comment thread beside its highlighted text, for windows too narrow for the
 *  comment rail. The container must be positioned (relative). */
export function CommentAnchorPopover({
  editor,
  commentIds,
  containerRef,
  className,
  children,
}: {
  editor: Editor | null;
  commentIds: string[];
  containerRef: RefObject<HTMLElement | null>;
  className?: string;
  children: ReactNode;
}) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<PopoverPlacement | null>(null);
  const idsKey = commentIds.join(",");

  const measure = useCallback(() => {
    const container = containerRef.current;
    const popover = popoverRef.current;
    if (!editor || !container || !popover) return;
    const anchors = findAnchors(editor, idsKey.split(","));
    const allLines = anchors.flatMap((anchor) => [...anchor.getClientRects()]);
    // For a highlight running past the viewport, place against the lines still on screen.
    const onScreen = allLines.filter(
      (line) => line.bottom > 0 && line.top < window.innerHeight,
    );
    const lines = onScreen.length > 0 ? onScreen : allLines;
    if (lines.length === 0) {
      setPlacement(null);
      return;
    }
    const next = computePopoverPlacement({
      container: container.getBoundingClientRect(),
      firstLine: lines[0],
      lastLine: lines[lines.length - 1],
      popoverHeight: popover.offsetHeight,
    });
    setPlacement((current) =>
      current &&
      current.top === next.top &&
      current.left === next.left &&
      current.width === next.width &&
      current.side === next.side
        ? current
        : next,
    );
  }, [editor, containerRef, idsKey]);

  useLayoutEffect(() => {
    measure();
    if (!editor) return;
    const observer = new ResizeObserver(measure);
    if (popoverRef.current) observer.observe(popoverRef.current);
    if (containerRef.current) observer.observe(containerRef.current);
    editor.on("update", measure);
    window.addEventListener("resize", measure);
    // Capture, so scrolling the document's own scroll container re-decides above or below.
    window.addEventListener("scroll", measure, {
      capture: true,
      passive: true,
    });
    return () => {
      observer.disconnect();
      editor.off("update", measure);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, { capture: true });
    };
  }, [editor, containerRef, measure]);

  return (
    <div
      ref={popoverRef}
      data-testid="document-comment-popover"
      data-side={placement?.side}
      className={cn(
        "absolute z-30 max-h-[60vh] overflow-y-auto rounded-xl border border-[#DFDFDC] bg-white shadow-[0_20px_48px_rgba(57,47,38,0.14)] dark:border-slate-600 dark:bg-card dark:shadow-[0_20px_48px_rgba(0,0,0,0.4)]",
        className,
      )}
      style={
        placement
          ? { top: placement.top, left: placement.left, width: placement.width }
          : // Transparent, not hidden, until placed: a new comment's box must accept focus at once.
            {
              top: 0,
              left: 0,
              width: MAX_WIDTH,
              opacity: 0,
              pointerEvents: "none",
            }
      }
    >
      {children}
    </div>
  );
}
