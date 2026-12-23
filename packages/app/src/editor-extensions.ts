import {
  type Editor,
  Extension,
  Mark,
  mergeAttributes,
  Node,
} from "@tiptap/core";
import Code from "@tiptap/extension-code";
import CodeBlock from "@tiptap/extension-code-block";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { Table } from "@tiptap/extension-table";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import { TableRow } from "@tiptap/extension-table-row";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import { closeHistory } from "@tiptap/pm/history";
import type {
  Mark as ProseMirrorMark,
  Node as ProseMirrorNode,
} from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import {
  type DocumentFindDirection,
  type DocumentFindRange,
  type DocumentFindResult,
  findTextRanges,
  getDocumentFindActiveIndex,
} from "./document-find";
import {
  codeInfoAttribute,
  type MarkdownOptions,
  rawMarkdownBlockAttribute,
  renderRawMarkdownBlockPreview,
  softBreakAttribute,
  thematicBreakAttribute,
} from "./markdown";
import {
  isLiveHtmlCodeBlock,
  LiveHtmlCodeBlockView,
} from "./live-html-code-block";
import { MarkdownAlerts } from "./markdown-alerts";
import { MermaidCodeBlockView } from "./mermaid-code-block";
import { reviewAuthorFromBy, reviewAuthorToBy } from "./review-author";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    commentRef: {
      setCommentRef: (attributes: { commentIds: string[] }) => ReturnType;
      removeCommentId: (commentId: string) => ReturnType;
      unsetCommentRef: () => ReturnType;
    };
    criticChange: {
      setCriticChange: (attributes: CriticChangeAttrs) => ReturnType;
      unsetCriticChange: () => ReturnType;
      acceptCriticChange: (changeId: string) => ReturnType;
      rejectCriticChange: (changeId: string) => ReturnType;
    };
  }
}

export type CriticChangeKind =
  | "addition"
  | "deletion"
  | "substitution-old"
  | "substitution-new";

export interface CriticChangeAttrs {
  kind: CriticChangeKind;
  changeId: string;
  authorType?: "user" | "ai";
  authorId?: string | null;
  createdAt: string;
}

export const SUGGESTED_PARAGRAPH_SENTINEL = "\u2060";

const CommentRef = Mark.create({
  name: "commentRef",
  priority: 1100,
  inclusive: false,
  spanning: true,

  addAttributes() {
    return {
      commentIds: {
        default: [],
        parseHTML: (element) => {
          const ids = element.getAttribute("data-comment-ids");

          if (!ids) return [];

          try {
            return JSON.parse(ids);
          } catch {
            return [];
          }
        },
        renderHTML: (attributes) =>
          attributes.commentIds?.length
            ? { "data-comment-ids": JSON.stringify(attributes.commentIds) }
            : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-comment-ids]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        class: "comment-anchor",
      }),
      0,
    ];
  },

  addCommands() {
    return {
      setCommentRef:
        (attributes) =>
        ({ commands }) =>
          commands.setMark(this.name, attributes),
      removeCommentId:
        (commentId) =>
        ({ tr, state, dispatch }) => {
          const markType = state.schema.marks.commentRef;

          if (!markType) return false;

          let found = false;

          state.doc.descendants((node, pos) => {
            if (!node.isText) return;

            const mark = node.marks.find(
              (candidate) =>
                candidate.type === markType &&
                Array.isArray(candidate.attrs.commentIds) &&
                candidate.attrs.commentIds.includes(commentId),
            );

            if (!mark) return;

            found = true;

            const from = pos;
            const to = pos + node.nodeSize;
            const nextIds = (mark.attrs.commentIds as string[]).filter(
              (id) => id !== commentId,
            );

            tr.removeMark(from, to, markType);

            if (nextIds.length > 0) {
              tr.addMark(from, to, markType.create({ commentIds: nextIds }));
            }
          });

          if (found && dispatch) {
            dispatch(tr);
          }

          return found;
        },
      unsetCommentRef:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },
});

function isCriticChangeKind(value: unknown): value is CriticChangeKind {
  return (
    value === "addition" ||
    value === "deletion" ||
    value === "substitution-old" ||
    value === "substitution-new"
  );
}

function readCriticChangeAttrs(element: HTMLElement): CriticChangeAttrs | null {
  const kind = element.getAttribute("data-critic-change-kind");
  const changeId = element.getAttribute("data-critic-change-id");
  const createdAt = element.getAttribute("data-critic-change-at");

  if (!isCriticChangeKind(kind) || !changeId || !createdAt) {
    return null;
  }

  const { authorType, authorId } = reviewAuthorFromBy(
    element.getAttribute("data-critic-change-by"),
  );

  return {
    kind,
    changeId,
    authorType,
    authorId,
    createdAt,
  };
}

function collectCriticChangeRanges(doc: ProseMirrorNode, changeId: string) {
  const markType = doc.type.schema.marks.criticChange;
  const ranges: Array<{
    from: number;
    to: number;
    kind: CriticChangeKind;
    mark: ProseMirrorMark;
  }> = [];

  if (!markType) return ranges;

  doc.descendants((node, pos) => {
    if (!node.isText) return;

    const mark = node.marks.find(
      (candidate) =>
        candidate.type === markType &&
        candidate.attrs.changeId === changeId &&
        isCriticChangeKind(candidate.attrs.kind),
    );

    if (!mark) return;

    const kind = mark.attrs.kind as CriticChangeKind;
    const previous = ranges[ranges.length - 1];

    if (
      previous &&
      previous.to === pos &&
      previous.kind === kind &&
      previous.mark.eq(mark)
    ) {
      previous.to = pos + node.nodeSize;
      return;
    }

    ranges.push({
      from: pos,
      to: pos + node.nodeSize,
      kind,
      mark,
    });
  });

  return ranges;
}

function findSuggestedParagraphSentinels(
  doc: ProseMirrorNode,
  from: number,
  to: number,
) {
  const positions: number[] = [];

  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText || !node.text) return;

    let index = node.text.indexOf(SUGGESTED_PARAGRAPH_SENTINEL);
    while (index >= 0) {
      positions.push(pos + index);
      index = node.text.indexOf(SUGGESTED_PARAGRAPH_SENTINEL, index + 1);
    }
  });

  return positions;
}

function isOnlyTextblockContent(
  doc: ProseMirrorNode,
  from: number,
  to: number,
) {
  const $from = doc.resolve(from);
  const $to = doc.resolve(to);

  return (
    $from.sameParent($to) &&
    $from.parent.isTextblock &&
    from === $from.start() &&
    to === $from.end()
  );
}

const CriticChange = Mark.create({
  name: "criticChange",
  priority: 1090,
  inclusive: false,
  spanning: true,

  addAttributes() {
    return {
      kind: {
        default: "addition",
        parseHTML: (element) =>
          readCriticChangeAttrs(element as HTMLElement)?.kind ?? "addition",
        renderHTML: (attributes) => ({
          "data-critic-change-kind": attributes.kind,
        }),
      },
      changeId: {
        default: null,
        parseHTML: (element) =>
          readCriticChangeAttrs(element as HTMLElement)?.changeId ?? null,
        renderHTML: (attributes) =>
          attributes.changeId
            ? { "data-critic-change-id": attributes.changeId }
            : {},
      },
      authorType: {
        default: "user",
        parseHTML: (element) =>
          readCriticChangeAttrs(element as HTMLElement)?.authorType ?? "user",
        renderHTML: () => ({}),
      },
      authorId: {
        default: "user",
        parseHTML: (element) =>
          readCriticChangeAttrs(element as HTMLElement)?.authorId ?? "user",
        renderHTML: (attributes) => ({
          "data-critic-change-by": reviewAuthorToBy(attributes),
        }),
      },
      createdAt: {
        default: null,
        parseHTML: (element) =>
          readCriticChangeAttrs(element as HTMLElement)?.createdAt ?? null,
        renderHTML: (attributes) =>
          attributes.createdAt
            ? { "data-critic-change-at": attributes.createdAt }
            : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-critic-change-kind]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        class: `critic-change critic-change-${HTMLAttributes["data-critic-change-kind"]}`,
      }),
      0,
    ];
  },

  addCommands() {
    return {
      setCriticChange:
        (attributes) =>
        ({ commands }) =>
          commands.setMark(this.name, attributes),
      unsetCriticChange:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
      acceptCriticChange:
        (changeId) =>
        ({ state, dispatch }) => {
          const markType = state.schema.marks.criticChange;
          if (!markType) return false;

          const ranges = collectCriticChangeRanges(state.doc, changeId);
          if (ranges.length === 0) return false;

          const tr = state.tr;

          for (const range of [...ranges].reverse()) {
            if (
              range.kind === "deletion" ||
              range.kind === "substitution-old"
            ) {
              tr.delete(range.from, range.to);
            } else {
              const sentinelPositions = findSuggestedParagraphSentinels(
                state.doc,
                range.from,
                range.to,
              );

              for (const position of [...sentinelPositions].reverse()) {
                tr.delete(
                  position,
                  position + SUGGESTED_PARAGRAPH_SENTINEL.length,
                );
              }

              const from = tr.mapping.map(range.from, -1);
              const to = tr.mapping.map(range.to, -1);
              tr.removeMark(from, to, markType);
            }
          }

          if (dispatch) dispatch(tr);
          return true;
        },
      rejectCriticChange:
        (changeId) =>
        ({ state, dispatch }) => {
          const markType = state.schema.marks.criticChange;
          if (!markType) return false;

          const ranges = collectCriticChangeRanges(state.doc, changeId);
          if (ranges.length === 0) return false;

          const tr = state.tr;

          for (const range of [...ranges].reverse()) {
            if (
              range.kind === "addition" ||
              range.kind === "substitution-new"
            ) {
              const sentinelPositions = findSuggestedParagraphSentinels(
                state.doc,
                range.from,
                range.to,
              );
              if (
                sentinelPositions.length > 0 &&
                isOnlyTextblockContent(state.doc, range.from, range.to)
              ) {
                const $from = state.doc.resolve(range.from);
                tr.delete($from.before(), $from.after());
              } else {
                tr.delete(range.from, range.to);
              }
            } else {
              tr.removeMark(range.from, range.to, markType);
            }
          }

          if (dispatch) dispatch(tr);
          return true;
        },
    };
  },
});

interface CommentHighlightMeta {
  selectedCommentId: string | null;
  hoveredCommentId: string | null;
}

interface CommentHighlightPluginState extends CommentHighlightMeta {
  decorations: DecorationSet;
}

interface CriticChangeHighlightMeta {
  selectedChangeId: string | null;
  hoveredChangeId: string | null;
}

interface CriticChangeHighlightPluginState extends CriticChangeHighlightMeta {
  decorations: DecorationSet;
}

export const commentHighlightPluginKey =
  new PluginKey<CommentHighlightPluginState>("commentHighlight");
export const criticChangeHighlightPluginKey =
  new PluginKey<CriticChangeHighlightPluginState>("criticChangeHighlight");

interface DocumentFindMeta {
  query: string;
  activeIndex: number;
}

interface DocumentFindPluginState extends DocumentFindMeta {
  total: number;
  decorations: DecorationSet;
}

const documentFindPluginKey = new PluginKey<DocumentFindPluginState>(
  "documentFind",
);

function getRichTextFindMatches(
  doc: ProseMirrorNode,
  query: string,
): DocumentFindRange[] {
  if (!query) return [];

  const textRuns: { from: number; text: string }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;

    const previous = textRuns.at(-1);
    if (previous && previous.from + previous.text.length === pos) {
      previous.text += node.text;
      return;
    }
    textRuns.push({ from: pos, text: node.text });
  });

  return textRuns.flatMap((run) => findTextRanges(run.text, query, run.from));
}

function createDocumentFindDecorations(
  doc: ProseMirrorNode,
  matches: DocumentFindRange[],
  activeIndex: number,
) {
  return DecorationSet.create(
    doc,
    matches.map((match, index) =>
      Decoration.inline(match.from, match.to, {
        class:
          index === activeIndex
            ? "document-find-match document-find-match-active"
            : "document-find-match",
        "data-testid":
          index === activeIndex
            ? "document-find-match-active"
            : "document-find-match",
      }),
    ),
  );
}

const DocumentFindHighlight = Extension.create({
  name: "documentFindHighlight",

  addProseMirrorPlugins() {
    return [
      new Plugin<DocumentFindPluginState>({
        key: documentFindPluginKey,
        state: {
          init: () => ({
            query: "",
            activeIndex: -1,
            total: 0,
            decorations: DecorationSet.empty,
          }),
          apply: (tr, pluginState) => {
            const meta = tr.getMeta(documentFindPluginKey) as
              | DocumentFindMeta
              | undefined;
            if (!meta && !tr.docChanged) return pluginState;

            const query = meta?.query ?? pluginState.query;
            const matches = getRichTextFindMatches(tr.doc, query);
            const requestedActiveIndex =
              meta?.activeIndex ?? pluginState.activeIndex;
            const activeIndex =
              matches.length === 0
                ? -1
                : Math.max(
                    0,
                    Math.min(requestedActiveIndex, matches.length - 1),
                  );

            return {
              query,
              activeIndex,
              total: matches.length,
              decorations: createDocumentFindDecorations(
                tr.doc,
                matches,
                activeIndex,
              ),
            };
          },
        },
        props: {
          decorations: (state) =>
            documentFindPluginKey.getState(state)?.decorations ?? null,
        },
      }),
    ];
  },
});

export function updateRichTextDocumentFind(
  editor: Editor,
  query: string,
  direction: DocumentFindDirection,
): DocumentFindResult {
  const pluginState = documentFindPluginKey.getState(editor.state);
  const matches = getRichTextFindMatches(editor.state.doc, query);
  const previousIndex =
    pluginState?.query === query ? pluginState.activeIndex : -1;
  const activeIndex = getDocumentFindActiveIndex(
    previousIndex,
    matches.length,
    direction,
  );
  let transaction = editor.state.tr.setMeta(documentFindPluginKey, {
    query,
    activeIndex,
  } satisfies DocumentFindMeta);

  const activeMatch = matches[activeIndex];
  if (activeMatch) {
    transaction = transaction.setSelection(
      TextSelection.create(editor.state.doc, activeMatch.from, activeMatch.to),
    );
  }
  editor.view.dispatch(transaction);

  if (activeMatch) {
    // ProseMirror's own scrollIntoView is a no-op while focus sits in the
    // find bar (it walks up from the DOM selection, which is outside the
    // editor), so scroll the active decoration element directly.
    editor.view.dom
      .querySelector(".document-find-match-active")
      ?.scrollIntoView({ block: "center", inline: "nearest" });
  }

  return { activeIndex, total: matches.length };
}

export function clearRichTextDocumentFind(editor: Editor): void {
  editor.view.dispatch(
    editor.state.tr.setMeta(documentFindPluginKey, {
      query: "",
      activeIndex: -1,
    } satisfies DocumentFindMeta),
  );
}

export function replaceRichTextDocumentFind(
  editor: Editor,
  replacement: string,
  all: boolean,
): DocumentFindResult {
  const state = documentFindPluginKey.getState(editor.state);
  if (!editor.isEditable || !state?.query) {
    return getRichTextDocumentFindResult(editor);
  }
  const matches = getRichTextFindMatches(editor.state.doc, state.query);
  const activeMatch = matches[state.activeIndex];
  if (!activeMatch) return getRichTextDocumentFindResult(editor);

  const transaction = closeHistory(editor.state.tr);
  // Work backwards so every range still refers to the original document.
  for (const match of (all ? [...matches] : [activeMatch]).reverse()) {
    // Inherit formatting from the matched text, not the current caret.
    const marks = editor.state.doc.nodeAt(match.from)?.marks;
    if (replacement) {
      transaction.replaceWith(
        match.from,
        match.to,
        editor.schema.text(replacement, marks ?? []),
      );
    } else {
      transaction.delete(match.from, match.to);
    }
  }
  const remaining = getRichTextFindMatches(transaction.doc, state.query);
  const nextIndex = all
    ? 0
    : remaining.findIndex(
        (match) => match.from >= activeMatch.from + replacement.length,
      );
  const activeIndex = remaining.length === 0 ? -1 : Math.max(0, nextIndex);
  const nextMatch = remaining[activeIndex];
  transaction.setMeta(documentFindPluginKey, {
    query: state.query,
    activeIndex,
  } satisfies DocumentFindMeta);
  if (nextMatch) {
    transaction.setSelection(
      TextSelection.create(transaction.doc, nextMatch.from, nextMatch.to),
    );
  }
  editor.view.dispatch(transaction);
  // Keep subsequent typing or another replacement in its own undo step.
  editor.view.dispatch(closeHistory(editor.state.tr));
  editor.view.dom
    .querySelector(".document-find-match-active")
    ?.scrollIntoView({ block: "center", inline: "nearest" });
  return { activeIndex, total: remaining.length };
}

export function getRichTextDocumentFindResult(
  editor: Editor,
): DocumentFindResult {
  const pluginState = documentFindPluginKey.getState(editor.state);
  return {
    activeIndex: pluginState?.activeIndex ?? -1,
    total: pluginState?.total ?? 0,
  };
}

function createCommentHighlightDecorations(
  doc: ProseMirrorNode,
  selectedCommentId: string | null,
  hoveredCommentId: string | null,
) {
  const commentMarkType = doc.type.schema.marks.commentRef;
  const changeMarkType = doc.type.schema.marks.criticChange;
  const decorations: Decoration[] = [];

  if (!commentMarkType) {
    return DecorationSet.create(doc, decorations);
  }

  doc.descendants((node: ProseMirrorNode, pos: number) => {
    if (!node.isText) return;

    const commentIds = [
      ...new Set(
        node.marks.flatMap((mark: ProseMirrorMark) =>
          mark.type === commentMarkType && Array.isArray(mark.attrs.commentIds)
            ? mark.attrs.commentIds
            : [],
        ),
      ),
    ];

    if (commentIds.length === 0) return;

    const isSelected =
      !!selectedCommentId && commentIds.includes(selectedCommentId);
    const isHovered =
      !!hoveredCommentId && commentIds.includes(hoveredCommentId);
    const classNames = ["comment-decoration"];

    if (isSelected) {
      classNames.push("comment-decoration-active");
    } else if (isHovered) {
      classNames.push("comment-decoration-hovered");
    }

    if (
      changeMarkType &&
      node.marks.some((mark) => mark.type === changeMarkType)
    ) {
      classNames.push("comment-decoration-on-critic-change");
    }

    decorations.push(
      Decoration.inline(pos, pos + node.nodeSize, {
        class: classNames.join(" "),
        "data-testid": classNames.includes(
          "comment-decoration-on-critic-change",
        )
          ? "comment-decoration-on-critic-change"
          : "comment-decoration",
      }),
    );
  });

  return DecorationSet.create(doc, decorations);
}

const CommentHighlight = Extension.create({
  name: "commentHighlight",

  addProseMirrorPlugins() {
    return [
      new Plugin<CommentHighlightPluginState>({
        key: commentHighlightPluginKey,
        state: {
          init: (_, state) => ({
            selectedCommentId: null,
            hoveredCommentId: null,
            decorations: createCommentHighlightDecorations(
              state.doc,
              null,
              null,
            ),
          }),
          apply: (tr, pluginState) => {
            const meta = tr.getMeta(commentHighlightPluginKey) as
              | CommentHighlightMeta
              | undefined;

            if (!meta && !tr.docChanged) {
              return pluginState;
            }

            const selectedCommentId =
              meta !== undefined
                ? meta.selectedCommentId
                : pluginState.selectedCommentId;
            const hoveredCommentId =
              meta !== undefined
                ? meta.hoveredCommentId
                : pluginState.hoveredCommentId;

            return {
              selectedCommentId,
              hoveredCommentId,
              decorations: createCommentHighlightDecorations(
                tr.doc,
                selectedCommentId,
                hoveredCommentId,
              ),
            };
          },
        },
        props: {
          decorations: (state) =>
            commentHighlightPluginKey.getState(state)?.decorations ?? null,
        },
      }),
    ];
  },
});

function createCriticChangeHighlightDecorations(
  doc: ProseMirrorNode,
  selectedChangeId: string | null,
  hoveredChangeId: string | null,
) {
  const changeMarkType = doc.type.schema.marks.criticChange;
  const decorations: Decoration[] = [];

  if (!changeMarkType) {
    return DecorationSet.create(doc, decorations);
  }

  doc.descendants((node: ProseMirrorNode, pos: number) => {
    if (!node.isText) return;

    const changeIds = [
      ...new Set(
        node.marks.flatMap((mark: ProseMirrorMark) =>
          mark.type === changeMarkType &&
          typeof mark.attrs.changeId === "string"
            ? [mark.attrs.changeId]
            : [],
        ),
      ),
    ];

    if (changeIds.length === 0) return;

    const isSelected =
      !!selectedChangeId && changeIds.includes(selectedChangeId);
    const isHovered = !!hoveredChangeId && changeIds.includes(hoveredChangeId);

    if (!isSelected && !isHovered) return;

    const changeKind = node.marks.find(
      (mark) =>
        mark.type === changeMarkType &&
        typeof mark.attrs.changeId === "string" &&
        changeIds.includes(mark.attrs.changeId) &&
        isCriticChangeKind(mark.attrs.kind),
    )?.attrs.kind as CriticChangeKind | undefined;
    decorations.push(
      Decoration.inline(pos, pos + node.nodeSize, {
        "data-testid": isSelected
          ? "critic-change-decoration-active"
          : "critic-change-decoration-hovered",
        class: [
          isSelected
            ? "critic-change-decoration-active"
            : "critic-change-decoration-hovered",
          changeKind ? `critic-change-decoration-${changeKind}` : null,
        ]
          .filter(Boolean)
          .join(" "),
      }),
    );
  });

  return DecorationSet.create(doc, decorations);
}

const CriticChangeHighlight = Extension.create({
  name: "criticChangeHighlight",

  addProseMirrorPlugins() {
    return [
      new Plugin<CriticChangeHighlightPluginState>({
        key: criticChangeHighlightPluginKey,
        state: {
          init: (_, state) => ({
            selectedChangeId: null,
            hoveredChangeId: null,
            decorations: createCriticChangeHighlightDecorations(
              state.doc,
              null,
              null,
            ),
          }),
          apply: (tr, pluginState) => {
            const meta = tr.getMeta(criticChangeHighlightPluginKey) as
              | CriticChangeHighlightMeta
              | undefined;

            if (!meta && !tr.docChanged) {
              return pluginState;
            }

            const selectedChangeId =
              meta !== undefined
                ? meta.selectedChangeId
                : pluginState.selectedChangeId;
            const hoveredChangeId =
              meta !== undefined
                ? meta.hoveredChangeId
                : pluginState.hoveredChangeId;

            return {
              selectedChangeId,
              hoveredChangeId,
              decorations: createCriticChangeHighlightDecorations(
                tr.doc,
                selectedChangeId,
                hoveredChangeId,
              ),
            };
          },
        },
        props: {
          decorations: (state) =>
            criticChangeHighlightPluginKey.getState(state)?.decorations ?? null,
        },
      }),
    ];
  },
});

const MarkdownLink = Link.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      title: {
        default: null,
        parseHTML: (element) => element.getAttribute("title"),
        renderHTML: (attributes) =>
          attributes.title ? { title: attributes.title } : {},
      },
      dataMarkdownSrc: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-markdown-src"),
        renderHTML: (attributes) =>
          attributes.dataMarkdownSrc
            ? { "data-markdown-src": attributes.dataMarkdownSrc }
            : {},
      },
      dataMarkdownAutolink: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-markdown-autolink"),
        renderHTML: (attributes) =>
          attributes.dataMarkdownAutolink
            ? { "data-markdown-autolink": attributes.dataMarkdownAutolink }
            : {},
      },
    };
  },
});

const MarkdownCode = Code.extend({
  excludes: "bold italic strike link",
});

const MarkdownCodeBlock = CodeBlock.extend({
  marks: "commentRef criticChange",

  addAttributes() {
    return {
      ...this.parent?.(),
      // The rest of the fence's info string, such as `live` in ```html live.
      meta: {
        default: null,
        parseHTML: (element) => element.getAttribute(codeInfoAttribute),
        renderHTML: (attributes) =>
          attributes.meta ? { [codeInfoAttribute]: attributes.meta } : {},
      },
    };
  },

  addNodeView() {
    return ({ node, editor }) => {
      if (node.attrs.language === "mermaid") {
        return new MermaidCodeBlockView(node, editor);
      }
      if (isLiveHtmlCodeBlock(node)) {
        return new LiveHtmlCodeBlockView(node);
      }

      const dom = document.createElement("pre");
      const contentDOM = document.createElement("code");
      if (node.attrs.language) {
        contentDOM.className = `${this.options.languageClassPrefix}${node.attrs.language}`;
      }
      dom.append(contentDOM);

      return {
        dom,
        contentDOM,
        // A change of info string rebuilds the view, so a fence that becomes
        // Mermaid or live HTML starts drawing.
        update: (updated) =>
          updated.type === node.type &&
          updated.attrs.language === node.attrs.language &&
          updated.attrs.meta === node.attrs.meta,
      };
    };
  },
});

const MarkdownImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      title: {
        default: null,
        parseHTML: (element) => element.getAttribute("title"),
        renderHTML: (attributes) =>
          attributes.title ? { title: attributes.title } : {},
      },
      dataMarkdownSrc: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-markdown-src"),
        renderHTML: (attributes) =>
          attributes.dataMarkdownSrc
            ? { "data-markdown-src": attributes.dataMarkdownSrc }
            : {},
      },
    };
  },

  // The node view only marks images that are naturally wider than the text
  // column, so the stylesheet can let them break out into the gutters while
  // smaller images keep their natural size and alignment. Serialisation still
  // goes through renderHTML, so the marker never reaches Markdown.
  addNodeView() {
    return ({ HTMLAttributes }) => {
      const dom = document.createElement("img");
      for (const [name, value] of Object.entries(
        mergeAttributes(this.options.HTMLAttributes, HTMLAttributes),
      )) {
        if (value !== null && value !== undefined) {
          dom.setAttribute(name, String(value));
        }
      }

      const markBreakout = () => {
        const measure = Number.parseFloat(
          getComputedStyle(dom).getPropertyValue("--rich-text-measure"),
        );
        dom.toggleAttribute(
          "data-breakout",
          Number.isFinite(measure) && dom.naturalWidth > measure,
        );
      };
      // Browsers fire load even for cached images, by which time the node
      // view is attached and the measure resolves.
      dom.addEventListener("load", markBreakout);

      return { dom };
    };
  },
});

interface RawMarkdownBlockOptions {
  resolveFileUrl?: MarkdownOptions["resolveFileUrl"];
  resolveLinkUrl?: MarkdownOptions["resolveLinkUrl"];
}

const RawMarkdownBlock = Node.create<RawMarkdownBlockOptions>({
  name: "rawMarkdownBlock",
  group: "block",
  atom: true,
  selectable: true,

  addOptions() {
    return { resolveFileUrl: undefined, resolveLinkUrl: undefined };
  },

  addAttributes() {
    return {
      rawMarkdown: {
        default: "",
        parseHTML: (element) =>
          element.getAttribute(rawMarkdownBlockAttribute) ?? "",
        renderHTML: (attributes) => ({
          [rawMarkdownBlockAttribute]: attributes.rawMarkdown ?? "",
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: `div[${rawMarkdownBlockAttribute}]`, priority: 1000 }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes)];
  },

  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("div");
      dom.contentEditable = "false";
      dom.setAttribute("data-testid", "raw-markdown-block");

      const apply = (current: ProseMirrorNode) => {
        const preview = renderRawMarkdownBlockPreview(
          String(current.attrs.rawMarkdown ?? ""),
          {
            resolveFileUrl: this.options.resolveFileUrl,
            resolveLinkUrl: this.options.resolveLinkUrl,
          },
        );
        dom.className = preview?.hasTable
          ? "raw-markdown-block tableWrapper"
          : "raw-markdown-block";
        dom.innerHTML = preview?.html ?? "";
      };

      apply(node);

      return {
        dom,
        update: (updated) => {
          if (updated.type !== node.type) return false;
          apply(updated);
          return true;
        },
      };
    };
  },
});

// Markdown renders a loose list's items as <li><p>; the editor wraps every
// item in a paragraph, so record looseness explicitly to keep the blank lines
// between items on save.
const LooseLists = Extension.create({
  name: "looseLists",

  addGlobalAttributes() {
    return [
      {
        types: ["bulletList", "orderedList"],
        attributes: {
          loose: {
            default: false,
            parseHTML: (element) => {
              const explicit = element.getAttribute("data-loose");
              if (explicit !== null) return explicit === "true";
              return Array.from(element.children).some(
                (item) =>
                  item.tagName === "LI" &&
                  item.firstElementChild?.tagName === "P",
              );
            },
            renderHTML: (attributes) => ({
              "data-loose": attributes.loose ? "true" : "false",
            }),
          },
        },
      },
    ];
  },
});

// Soft line breaks and thematic-break markers are Markdown source details the
// editor has no node for; carry them as attributes so saving writes them back.
const MarkdownSourceDetails = Extension.create({
  name: "markdownSourceDetails",

  addGlobalAttributes() {
    return [
      {
        types: ["hardBreak"],
        attributes: {
          soft: {
            default: false,
            parseHTML: (element) =>
              element.getAttribute(softBreakAttribute) === "true",
            renderHTML: (attributes) =>
              attributes.soft ? { [softBreakAttribute]: "true" } : {},
          },
        },
      },
      {
        types: ["horizontalRule"],
        attributes: {
          markdownMarker: {
            default: null,
            parseHTML: (element) =>
              element.getAttribute(thematicBreakAttribute),
            renderHTML: (attributes) =>
              attributes.markdownMarker
                ? { [thematicBreakAttribute]: attributes.markdownMarker }
                : {},
          },
        },
      },
    ];
  },
});

// Enter behaves as it does in a raw Markdown file: one press is a single
// newline inside the paragraph (saved as a plain "\n" and shown as a line
// break), and a press on the empty line that follows ends the paragraph.
// Lists, headings, code and tables keep the editor's own Enter.
const lineBreakContainers = new Set([
  "listItem",
  "taskItem",
  "tableCell",
  "tableHeader",
]);

const MarkdownLineBreaks = Extension.create({
  name: "markdownLineBreaks",
  priority: 1000,

  addKeyboardShortcuts() {
    const insertNewline = (endsParagraphOnEmptyLine: boolean) => {
      const { state } = this.editor;
      const { $from, empty } = state.selection;
      if (!empty || $from.parent.type.name !== "paragraph") return false;
      for (let depth = $from.depth - 1; depth > 0; depth -= 1) {
        const name = $from.node(depth).type.name;
        if (name === "tableCell" || name === "tableHeader") return false;
        if (endsParagraphOnEmptyLine && lineBreakContainers.has(name))
          return false;
      }
      const before = $from.nodeBefore;
      // At the start of a paragraph a newline would only open a blank line.
      if (!before) return false;
      const after = $from.nodeAfter;
      const onEmptyLine =
        before.type.name === "hardBreak" &&
        (!after || after.type.name === "hardBreak");
      if (endsParagraphOnEmptyLine && onEmptyLine) {
        return this.editor
          .chain()
          .command(({ tr }) => {
            const position = tr.selection.from;
            tr.delete(
              position - 1,
              after ? position + after.nodeSize : position,
            );
            return true;
          })
          .splitBlock()
          .run();
      }
      return this.editor
        .chain()
        .insertContent({ type: "hardBreak", attrs: { soft: true } })
        .run();
    };
    return {
      Enter: () => insertNewline(true),
      "Shift-Enter": () => insertNewline(false),
    };
  },
});

const StrikethroughShortcut = Extension.create({
  name: "strikethroughShortcut",

  addKeyboardShortcuts() {
    return {
      "Mod-Shift-x": () => this.editor.commands.toggleStrike(),
    };
  },
});

export function createEditorExtensions(
  placeholder: string,
  options?: Pick<MarkdownOptions, "resolveFileUrl" | "resolveLinkUrl">,
) {
  return [
    StarterKit.configure({
      heading: {
        levels: [1, 2, 3],
      },
      code: false,
      codeBlock: false,
      link: false,
    }),
    LooseLists,
    MarkdownSourceDetails,
    MarkdownLineBreaks,
    StrikethroughShortcut,
    MarkdownAlerts,
    Placeholder.configure({
      placeholder,
    }),
    MarkdownLink.configure({
      autolink: true,
      openOnClick: false,
      linkOnPaste: true,
      // The default check rejects relative paths such as "notes/plan.md";
      // validate only links that could name a scheme. Browsers drop
      // whitespace and control characters inside URLs, so strip them first.
      isAllowedUri: (url, ctx) =>
        !/^[^/?#]*:/.test(url.replace(/[\s\p{Cc}\p{Cf}]/gu, "")) ||
        ctx.defaultValidate(url),
    }),
    MarkdownCode,
    Table.configure({
      resizable: true,
    }),
    TableRow,
    TableHeader,
    TableCell,
    TaskList,
    TaskItem.configure({
      nested: true,
    }),
    CommentRef,
    CriticChange,
    RawMarkdownBlock.configure({
      resolveFileUrl: options?.resolveFileUrl,
      resolveLinkUrl: options?.resolveLinkUrl,
    }),
    MarkdownCodeBlock,
    CommentHighlight,
    CriticChangeHighlight,
    DocumentFindHighlight,
    MarkdownImage.configure({
      allowBase64: true,
      inline: false,
    }),
  ];
}
