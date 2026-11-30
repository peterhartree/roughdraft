import {
  ArrowLeft,
  Braces,
  Check,
  CodeXml,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  MessageSquare,
  PencilLine,
  Terminal,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  buildLocationForDocumentEditorViewMode,
  type DocumentEditorViewMode,
  formatWorkspacePathForDisplay,
  getDocumentEditorViewModeFromLocation,
  getPathLeaf,
  getRequestedPathState,
  getRequestedPathStateForPath,
  joinPath,
  PREVIEW_PATH,
  ROUGHDRAFT_FLAVORED_MARKDOWN_PATH,
  syncRequestedPathInUrl,
} from "./app-navigation";
import { Button } from "./components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./components/ui/dialog";
import { DocumentWorkspace } from "./DocumentWorkspace";
import { detectBackend } from "./detect-backend";
import {
  type DocumentDiskChangeState,
  diskChangeStateBlocksFileSwitch,
  fetchDocumentFromDisk,
  resolveDiskWatchEventAction,
} from "./disk-change-state";
import {
  getCommentAnchorMeasurements,
  groupCommentAnchorMeasurements,
  normalizeCommentMeasurement,
  resolveAnchoredRailLayouts,
} from "./document-comments";
import {
  type DocumentViewController,
  type DocumentViewRestoreRequest,
  type DocumentViewState,
  getRestorableDocumentViewState,
} from "./document-view-state";
import { FileBrowser } from "./FileBrowser";
import { GitHubFileButtons } from "./GitHubFileButtons";
import { GitHubUpdateBanner } from "./GitHubUpdateBanner";
import { GitHubChangeMarkRequestContext } from "./github-change-marks";
import {
  type CommitAndPushResult,
  canUpdateAutomatically,
  commitAndPushFile,
  type GitHubRemoteChanges,
  type GitHubUpdateMode,
  gitHubUpdateBannerCopy,
  updatedFromGitHubCopy,
  updateFileFromGitHub,
} from "./github-file";
import { cn } from "./lib/utils";
import { MissingFilePanel } from "./MissingFilePanel";
import { OpenFileSidebar, type SidebarBrowseSection } from "./OpenFileSidebar";
import { OpenFileSwitcher } from "./OpenFileSwitcher";
import {
  getOpenFileCloseCandidates,
  getOpenFileShortcut,
  getOpenFileStepShortcut,
  getSteppedOpenFilePath,
  isCloseAllOpenFilesShortcut,
  isCloseOpenFileShortcut,
  isOpenFileSwitcherShortcut,
  isToggleOpenFileSidebarShortcut,
  markOpenFileRead,
  type OpenFileItem,
  renameOpenFile,
  shouldActivateOpenRequest,
  shouldHandleOpenRequestInSession,
  upsertOpenFile,
} from "./open-file-navigation";
import {
  clearOpenFileSession,
  createWindowOpenFileSessionStorage,
  readOpenFileSession,
  writeOpenFileSession,
} from "./open-file-session";
import type { DocumentSaveController, DocumentSaveState } from "./PageCard";
import { PreviewBackend } from "./preview-backend";
import { RecentDocumentsPage } from "./RecentDocumentsPage";
import { RenameFileDialog } from "./RenameFileDialog";
import { RoughdraftFormatDemo } from "./RoughdraftFormatDemo";
import {
  RECENT_DOCUMENTS_KEY,
  type RecentDocument,
  readRecentDocuments,
  removeRecentDocument,
  renameRecentDocument,
  touchRecentDocument,
  writeRecentDocuments,
} from "./recent-documents";
import {
  MarkdownFileConflictError,
  MarkdownFileNotFoundError,
  MarkdownFilePermissionError,
  type Page,
  type StorageBackend,
} from "./storage";
import { UpdateNotice } from "./UpdateNotice";
import { fetchUpdateStatus, type UpdateStatus } from "./update-status";
import { useFileBrowser } from "./useFileBrowser";
import { useGitHubFile } from "./useGitHubFile";

export type { DocumentDiskChangeState } from "./disk-change-state";

export function shouldWarnBeforeUnload({
  activeDocumentPath,
  isDirty,
  saveState,
  diskChangeState,
}: {
  activeDocumentPath: string | null;
  isDirty: boolean;
  saveState: DocumentSaveState;
  diskChangeState: DocumentDiskChangeState;
}) {
  return (
    !!activeDocumentPath &&
    (isDirty ||
      saveState === "saving" ||
      saveState === "unsaved" ||
      saveState === "error" ||
      diskChangeState !== "clean")
  );
}

const AGENT_SETUP_PROMPT =
  "Install Roughdraft for me using `npm i -g roughdraft`, then read https://roughdraft.md/setup.md and set yourself up to use it.";
const PREVIEW_DOCUMENT_PATH = "preview.md";
const SIDEBAR_WIDTH = "15.5rem";
/** How long "Updated from GitHub" stays before dismissing itself. */
const GITHUB_UPDATED_NOTICE_MS = 12_000;
const PREVIEW_INITIAL_MARKDOWN = [
  "# Live Preview",
  "",
  "This draft only lives in memory. Edit it freely, switch between rich text and code view, and reload the page when you want a clean copy.",
  "",
  "- Comments and suggested changes use Roughdraft flavored Markdown.",
  "- Autosave updates the in-memory document, not disk or browser storage.",
  "",
  "{==Select this sentence==}{>>Try replying to this comment or suggesting a replacement.<<}{#preview-comment}",
  "",
  "---",
  "comments:",
  "  preview-comment:",
  "    by: Roughdraft",
  '    at: "2026-04-28T12:00:00.000Z"',
  "",
].join("\n");
const HOMEPAGE_WORKFLOW_SCENES = [
  {
    step: "1",
    title: "Ask for a plan",
    description:
      "Start in the same agent chat you already use. Ask for a reviewable Markdown plan before implementation begins.",
  },
  {
    step: "2",
    title: "The agent works normally",
    description:
      "It inspects files, runs tools, and drafts the plan in the background. Roughdraft does not replace your agent workflow.",
  },
  {
    step: "3",
    title: "Roughdraft opens the plan",
    description:
      "When the file is ready, the agent opens the Markdown plan in the Roughdraft desktop app.",
  },
  {
    step: "4",
    title: "Leave comments and suggestions",
    description:
      "Ask questions, redirect priorities, and suggest exact wording inline where the agent can read it later.",
  },
  {
    step: "5",
    title: "Close the document",
    description:
      "Your comments and suggested edits are already saved inside the Markdown file, so there is no handoff step.",
  },
  {
    step: "6",
    title: "Ask the agent to read it",
    description:
      "Tell the agent to read the Roughdraft comments. It reopens the same file, responds, and continues with the corrected plan.",
  },
] as const;
const ROUGHDRAFT_MARKDOWN_SYNTAX = [
  {
    label: "Comment",
    syntax: "{==selected text==}{>>Comment text<<}{#c1}",
    description:
      "Highlights the reviewed text and attaches a margin comment to it.",
  },
  {
    label: "Reply",
    syntax:
      'comments:\n  c2:\n    body: I can make that edit.\n    by: AI\n    at: "2026-04-28T12:01:00.000Z"\n    re: c1',
    description:
      "Adds a threaded reply in YAML endmatter by pointing `re` at the parent id.",
  },
  {
    label: "Insertion",
    syntax: "{++new text++}{#s1}",
    description: "Suggests text to add without applying it silently.",
  },
  {
    label: "Deletion",
    syntax: "{--old text--}{#s2}",
    description: "Suggests removing text while keeping the original visible.",
  },
  {
    label: "Substitution",
    syntax: "{~~old text~>new text~~}{#s3}",
    description: "Suggests replacing one span with another.",
  },
] as const;
const ROUGHDRAFT_MARKDOWN_REFERENCES = [
  {
    title: "Official RFM spec",
    href: "/spec/roughdraft-flavored-markdown.md",
    description:
      "The normative syntax, metadata, round-trip, and JSON review-index contract for Roughdraft Flavored Markdown.",
  },
  {
    title: "CriticMarkup",
    href: "https://criticmarkup.com/",
    description:
      "The plain-text review syntax Roughdraft builds on for comments, highlights, insertions, deletions, and substitutions.",
  },
  {
    title: "Notion-flavored Markdown",
    href: "https://developers.notion.com/guides/data-apis/enhanced-markdown",
    description:
      "The product precedent for rich document affordances that still serialize to inspectable Markdown-like text.",
  },
] as const;
const ROUGHDRAFT_MARKDOWN_CONTRACT = [
  {
    title: "Metadata",
    description:
      "Compact inline references keep review anchors portable, while YAML endmatter stores authors, timestamps, statuses, and reply links.",
  },
  {
    title: "Anchors",
    description:
      "Comments attach to highlighted text when a highlight precedes the comment. A bare comment is allowed when the feedback applies to the surrounding paragraph or document.",
  },
  {
    title: "Pending changes",
    description:
      "Insertions, deletions, and substitutions stay visible until accepted or rejected. Roughdraft should not silently collapse suggested edits into normal prose.",
  },
  {
    title: "Round trips",
    description:
      "Normal Markdown should remain normal Markdown. Frontmatter, tables, task lists, links, image paths, code spans, and fenced code blocks should survive review edits with minimal serialization churn.",
  },
] as const;
const ROUGHDRAFT_MARKDOWN_EXTENSION_DETAILS = [
  {
    title: "YAML metadata",
    body: "Roughdraft stores ids inline as compact references such as {>>Looks right.<<}{#c1}, while authors, timestamps, and reply links live in final YAML endmatter.",
  },
  {
    title: "Threaded comments",
    body: "A comment can stand alone, attach to a highlighted span, or reply to another comment by setting `re` to the parent comment id.",
  },
  {
    title: "Reviewable suggestions",
    body: "Insertions, deletions, and substitutions can carry their own ids, then comments can reply to those ids to discuss a proposed edit before accepting it.",
  },
  {
    title: "Literal examples stay literal",
    body: "CriticMarkup inside inline code and fenced code blocks is preserved as example text instead of becoming live review feedback.",
  },
] as const;
const HOMEPAGE_WORKFLOW_REVIEW_ITEMS = [
  {
    key: "nora-comment",
    commentIds: ["nora-comment"],
    author: "Nora",
    body: 'This should go above "It\'s just Markdown."',
    kind: "comment",
    replies: [
      {
        author: "AI",
        body: "Sounds good. I'll move it above that section.",
      },
    ],
  },
  {
    key: "nora-suggestion",
    commentIds: ["nora-suggestion"],
    author: "Nora",
    body: 'Replace: "agent\'s plan" with "homepage plan"',
    kind: "suggestion",
    replies: [],
  },
] as const;

export function HomepageSubtitle() {
  return (
    <>
      Refine complex ideas with{" "}
      <span
        className="rounded-sm bg-[#fff5c7] px-1 text-slate-950 dark:bg-amber-500/35 dark:text-slate-50"
        data-testid="homepage-subtitle-comment"
      >
        comments
      </span>{" "}
      <span
        className="rounded-sm bg-emerald-50 px-1 text-emerald-950 underline decoration-emerald-500/75 underline-offset-[0.16em] dark:bg-emerald-950/50 dark:text-emerald-200"
        data-testid="homepage-subtitle-addition"
      >
        and suggestions
      </span>
      .
      <br data-testid="homepage-subtitle-break" />
      Free, open source, local.
    </>
  );
}

function getHomepageWorkflowDocumentScale(element: HTMLElement | null) {
  const scaleElement = element?.closest<HTMLElement>(
    "[data-homepage-workflow-document-scale]",
  );
  const scaleTransform = scaleElement
    ? window.getComputedStyle(scaleElement).transform
    : "none";
  const matrix =
    scaleTransform === "none" ? null : new DOMMatrixReadOnly(scaleTransform);

  return matrix?.a || 1;
}

export function Homepage({
  message,
  updateStatus,
}: {
  message: ReactNode;
  updateStatus: UpdateStatus | null;
}) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">(
    "idle",
  );
  const workflowStepRefs = useRef<Record<string, HTMLLIElement | null>>({});
  const workflowIntroRef = useRef<HTMLDivElement | null>(null);
  const workflowStickyVisualRef = useRef<HTMLDivElement | null>(null);
  const workflowTerminalRef = useRef<HTMLDivElement | null>(null);
  const [homepageWorkflowStage, setHomepageWorkflowStage] = useState(1);
  const [mobileWorkflowVisualVisible, setMobileWorkflowVisualVisible] =
    useState(false);

  const handleCopySetupPrompt = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(AGENT_SETUP_PROMPT);
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1800);
    } catch {
      setCopyState("error");
    }
  }, []);

  useEffect(() => {
    const updateHomepageWorkflowStage = () => {
      const isMobileStoryboard =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(max-width: 899px)").matches;
      const workflowIntroRect =
        workflowIntroRef.current?.getBoundingClientRect();
      const nextMobileWorkflowVisualVisible =
        !isMobileStoryboard ||
        (workflowIntroRect ? workflowIntroRect.bottom <= 0 : false);

      setMobileWorkflowVisualVisible((current) =>
        current === nextMobileWorkflowVisualVisible
          ? current
          : nextMobileWorkflowVisualVisible,
      );

      const pageCanScroll =
        document.documentElement.scrollHeight > window.innerHeight + 1;
      if (!pageCanScroll) return;

      const stickyVisualRect =
        workflowStickyVisualRef.current?.getBoundingClientRect();
      const terminalRect = workflowTerminalRef.current?.getBoundingClientRect();
      const mobileReadableOffset = stickyVisualRect
        ? Math.min(stickyVisualRect.height + 32, window.innerHeight * 0.35)
        : 0;
      const activationLine =
        isMobileStoryboard && stickyVisualRect
          ? Math.max(0, Math.ceil(stickyVisualRect.top - mobileReadableOffset))
          : (terminalRect?.top ?? 0);

      let nextStage = 1;
      for (const [step, element] of Object.entries(workflowStepRefs.current)) {
        if (!element) continue;

        const stepNumber = Number(step);
        if (
          element.getBoundingClientRect().top <= activationLine &&
          stepNumber > nextStage
        ) {
          nextStage = stepNumber;
        }
      }

      setHomepageWorkflowStage((current) =>
        current === nextStage ? current : nextStage,
      );
    };

    updateHomepageWorkflowStage();
    window.addEventListener("scroll", updateHomepageWorkflowStage, {
      passive: true,
    });
    window.addEventListener("resize", updateHomepageWorkflowStage);

    return () => {
      window.removeEventListener("scroll", updateHomepageWorkflowStage);
      window.removeEventListener("resize", updateHomepageWorkflowStage);
    };
  }, []);

  return (
    <div
      className="flex min-h-screen items-start justify-center bg-[#FCFCFC] dark:bg-background px-6 pt-8 pb-12 text-slate-950 dark:text-slate-50"
      data-testid="homepage"
    >
      {updateStatus ? (
        <div className="absolute top-4 right-4 max-w-sm">
          <UpdateNotice updateStatus={updateStatus} />
        </div>
      ) : null}
      <div className="w-full">
        <div className="font-die-grotesk-a mx-auto max-w-[1500px] text-left">
          <p
            className="text-[clamp(1.125rem,0.9rem+0.35vw,1.375rem)] font-bold text-stone-500 dark:text-stone-500"
            data-testid="homepage-logo"
          >
            roughdraft.md
          </p>
          <div className="mt-20 sm:mt-28">
            <h1
              className="font-die-grotesk-b text-[clamp(2.875rem,14.2vw,5rem)] leading-[0.88] font-bold tracking-[-0.02em] text-slate-950 dark:text-slate-50"
              data-testid="homepage-heading"
            >
              Easier collaboration
              <br data-testid="homepage-heading-break" />
              with your agent
            </h1>
            <p className="mt-7 max-w-5xl font-sans text-[clamp(1.125rem,0.85rem+0.8vw,1.5rem)] leading-none font-medium text-slate-950 dark:text-slate-50">
              {message}
            </p>

            <div className="mt-7 flex flex-col items-start justify-start gap-3">
              <Dialog>
                <DialogTrigger
                  render={
                    <Button
                      className="h-14 cursor-pointer gap-2 px-5 text-[clamp(1.25rem,1rem+0.6vw,1.5rem)]"
                      data-testid="homepage-install-button"
                      size="lg"
                    >
                      Install now
                    </Button>
                  }
                />
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Give this to your coding agent</DialogTitle>
                    <DialogDescription>
                      This prompt tells the agent how to install Roughdraft and
                      set up the review workflow.
                    </DialogDescription>
                  </DialogHeader>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4">
                    <p className="break-words text-sm leading-6 text-stone-800 dark:text-stone-200">
                      {AGENT_SETUP_PROMPT}
                    </p>
                    {copyState === "error" ? (
                      <p className="mt-3 text-sm text-red-600">
                        Copy failed. Select the instruction text and copy it
                        manually.
                      </p>
                    ) : null}
                  </div>

                  <DialogFooter>
                    <Button
                      className="h-9 gap-2 px-3 text-sm"
                      data-testid="homepage-copy-prompt-button"
                      type="button"
                      onClick={handleCopySetupPrompt}
                    >
                      {copyState === "copied" ? (
                        <Check className="size-4" aria-hidden="true" />
                      ) : (
                        <Copy className="size-4" aria-hidden="true" />
                      )}
                      {copyState === "copied" ? "Copied" : "Copy prompt"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <div className="flex flex-wrap items-center justify-start gap-x-4 gap-y-1.5 text-xs text-stone-500">
                <Button
                  className="h-6 gap-1.5 px-1 text-xs text-stone-500 hover:bg-transparent hover:text-stone-700"
                  nativeButton={false}
                  size="sm"
                  variant="ghost"
                  render={
                    <a
                      href="https://github.com/Lex-Inc/roughdraft"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                      View on GitHub
                    </a>
                  }
                />
              </div>
            </div>
          </div>
        </div>

        <div className="mt-10 w-screen max-w-none -translate-x-6 overflow-hidden border-y border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-[0_20px_60px_rgba(15,23,42,0.12)] dark:shadow-[0_20px_60px_rgba(0,0,0,0.4)] min-[1000px]:mx-auto min-[1000px]:w-full min-[1000px]:max-w-[1500px] min-[1000px]:translate-x-0 min-[1000px]:rounded-lg min-[1000px]:border">
          <img
            data-testid="homepage-sneak-peek-image"
            src="/sneak-peek.png"
            alt="Roughdraft markdown review workspace"
            className="block aspect-[1728/1117] w-full object-cover"
          />
        </div>

        <section
          aria-labelledby="homepage-workflow-heading"
          className="mx-auto mt-12 w-full max-w-6xl overflow-visible text-left dark:text-slate-50"
          data-homepage-workflow-storyboard=""
          data-testid="homepage-workflow-storyboard"
        >
          <div
            className="homepage-workflow-intro font-die-grotesk-a py-8 pb-6 font-bold min-[900px]:pt-12 min-[900px]:pb-8"
            ref={workflowIntroRef}
          >
            <h2
              className="font-die-grotesk-b text-center text-[clamp(4rem,2.8rem+3vw,4.5rem)] font-bold text-slate-950 dark:text-slate-50"
              id="homepage-workflow-heading"
              data-testid="homepage-workflow-heading"
            >
              How it works
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-6 [--homepage-workflow-dock-bottom:calc(0.75rem+env(safe-area-inset-bottom,0px))] [--homepage-workflow-dock-gap:clamp(1rem,4vw,1.5rem)] [--homepage-workflow-dock-height:clamp(16rem,38svh,20rem)] max-[899px]:gap-0 min-[900px]:grid-cols-[minmax(16rem,0.72fr)_minmax(0,1.28fr)] min-[900px]:items-start min-[900px]:gap-[clamp(2rem,5vw,4rem)] min-[900px]:[--homepage-workflow-dock-bottom:0rem] min-[900px]:[--homepage-workflow-dock-gap:0rem] min-[900px]:[--homepage-workflow-dock-height:auto]">
            <div
              className="homepage-workflow-sticky-visual min-w-0 max-[899px]:sticky max-[899px]:z-[2] max-[899px]:flex max-[899px]:h-[var(--homepage-workflow-dock-height)] max-[899px]:min-h-0 max-[899px]:items-end max-[899px]:overflow-visible max-[899px]:rounded-[0.65rem] max-[899px]:shadow-[0_18px_48px_rgba(15,23,42,0.16)] max-[899px]:transition-opacity max-[899px]:duration-200 max-[899px]:[bottom:var(--homepage-workflow-dock-bottom)] max-[899px]:[top:calc(100svh-var(--homepage-workflow-dock-height)-var(--homepage-workflow-dock-bottom))] max-[899px]:data-[mobile-workflow-visible=false]:pointer-events-none max-[899px]:data-[mobile-workflow-visible=false]:opacity-0 min-[900px]:sticky min-[900px]:top-8 min-[900px]:order-2 min-[900px]:flex min-[900px]:min-h-[calc(100vh-4rem)] min-[900px]:items-center min-[900px]:overflow-visible"
              data-homepage-workflow-sticky-visual=""
              data-mobile-workflow-visible={
                mobileWorkflowVisualVisible ? "true" : "false"
              }
              data-testid="homepage-workflow-sticky-visual"
              ref={workflowStickyVisualRef}
            >
              <HomepageWorkflowComposite
                workflowStage={homepageWorkflowStage}
                terminalRef={workflowTerminalRef}
              />
            </div>

            <ol
              className="grid list-none grid-cols-1 gap-0 p-0 max-[899px]:pb-[calc(var(--homepage-workflow-dock-height)+var(--homepage-workflow-dock-bottom)+2rem)] min-[900px]:order-1"
              data-testid="homepage-workflow-scene-list"
            >
              {HOMEPAGE_WORKFLOW_SCENES.map((scene) => (
                <HomepageWorkflowScene
                  description={scene.description}
                  key={scene.step}
                  sceneRef={(element) => {
                    workflowStepRefs.current[scene.step] = element;
                  }}
                  step={scene.step}
                  title={scene.title}
                />
              ))}
            </ol>
          </div>
        </section>

        <RoughdraftFormatDemo />
      </div>
    </div>
  );
}

function HomepageWorkflowScene({
  description,
  sceneRef,
  step,
  title,
}: {
  description: string;
  sceneRef?: (element: HTMLLIElement | null) => void;
  step: string;
  title: string;
}) {
  return (
    <li
      className="homepage-workflow-scene relative min-h-72 min-w-0 border-t border-slate-200 py-[clamp(1.75rem,7vw,4.5rem)] first:border-t-0 dark:border-slate-700 max-[899px]:min-h-[calc(100svh-3rem)] max-[899px]:pt-[clamp(2rem,8vw,3rem)] max-[899px]:pb-[calc(var(--homepage-workflow-dock-height)+var(--homepage-workflow-dock-bottom)+var(--homepage-workflow-dock-gap))] min-[900px]:flex min-[900px]:min-h-[min(42rem,calc(100vh-4rem))] min-[900px]:items-center"
      data-homepage-workflow-scene=""
      data-testid="homepage-workflow-scene"
      ref={sceneRef}
    >
      <div className="font-die-grotesk-a min-w-0 max-w-[28rem] font-bold max-[899px]:max-w-[min(100%,27rem)]">
        <div className="inline-flex h-12 min-w-12 items-center justify-center rounded-full border border-slate-950 bg-slate-950 px-2 text-[2.25rem] leading-none font-bold text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-950">
          {step}
        </div>
        <h3 className="font-die-grotesk-b mt-5 text-[clamp(2rem,1.5rem+1.5vw,2.5rem)] leading-tight font-bold text-balance text-slate-950 dark:text-slate-50">
          {title}
        </h3>
        <p
          className="mt-4 max-w-md font-sans text-[clamp(1rem,0.95rem+0.25vw,1.125rem)] leading-7 font-medium text-slate-950 dark:text-slate-50"
          data-testid="homepage-workflow-scene-description"
        >
          {description}
        </p>
      </div>
    </li>
  );
}

function HomepageWorkflowComposite({
  terminalRef,
  workflowStage,
}: {
  terminalRef?: Ref<HTMLDivElement>;
  workflowStage: number;
}) {
  return (
    <div className="relative min-h-[38rem] w-[min(100%,43rem)] max-[899px]:h-full max-[899px]:min-h-0 max-[899px]:w-full max-[520px]:min-h-0 min-[900px]:h-auto min-[900px]:min-h-[38rem]">
      <AgentChatMock terminalRef={terminalRef} workflowStage={workflowStage} />
      <RoughdraftPopupMock workflowStage={workflowStage} />
    </div>
  );
}

function AgentChatMock({
  terminalRef,
  workflowStage,
}: {
  terminalRef?: Ref<HTMLDivElement>;
  workflowStage: number;
}) {
  const showAgentWork = workflowStage >= 2;
  const showRoughdraftCommand = workflowStage >= 3;
  const showAgentFollowUp = workflowStage >= 6;

  return (
    <div
      className="homepage-workflow-terminal w-full overflow-hidden rounded-xl border border-slate-950/70 bg-[#1F232B] font-mono text-slate-50 shadow-[0_20px_48px_rgba(15,23,42,0.16)] max-[899px]:h-full max-[899px]:border-slate-950/60 dark:shadow-[0_18px_44px_rgba(0,0,0,0.35)]"
      data-homepage-workflow-terminal-stage={workflowStage}
      data-testid="homepage-workflow-terminal"
      ref={terminalRef}
    >
      <div className="flex min-h-8 items-center justify-between gap-3 border-b border-slate-400/20 px-3 text-xs font-bold text-slate-300 max-[899px]:min-h-7 max-[899px]:px-2.5 max-[899px]:text-[0.68rem]">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="inline-flex size-[0.65rem] rounded-full bg-rose-500" />
          <span className="inline-flex size-[0.65rem] rounded-full bg-amber-400" />
          <span className="inline-flex size-[0.65rem] rounded-full bg-emerald-500" />
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <Terminal className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">local-agent / roughdraft</span>
        </div>
      </div>

      <div className="grid gap-4 py-4 pb-[7.5rem] text-sm leading-[1.55] max-[899px]:gap-2.5 max-[899px]:py-3 max-[899px]:pb-[5.75rem] max-[899px]:text-[0.72rem] max-[899px]:leading-[1.45]">
        <div className="grid gap-0.5 px-4 text-slate-400 max-[899px]:px-3">
          <div className="font-semibold text-slate-100">Coding agent</div>
          <div>workspace ~/roughdraft</div>
        </div>

        <div className="flex gap-3 bg-zinc-700/75 px-4 py-[0.45rem] text-slate-50 max-[899px]:gap-2 max-[899px]:px-3 max-[899px]:py-1.5">
          <span className="text-slate-400">›</span>
          <span>
            Let's make the homepage more persuasive. Write a plan first.
          </span>
        </div>

        <div
          aria-hidden={showAgentWork ? undefined : true}
          className="grid max-h-80 gap-4 overflow-hidden opacity-100 transition-[max-height,opacity,transform] duration-300 data-[agent-work-visible=false]:max-h-0 data-[agent-work-visible=false]:translate-y-[-0.35rem] data-[agent-work-visible=false]:pointer-events-none data-[agent-work-visible=false]:opacity-0"
          data-agent-work-visible={showAgentWork ? "true" : "false"}
          data-testid="homepage-workflow-agent-work"
        >
          <div className="flex gap-3 px-4 text-slate-50 max-[899px]:px-3">
            <span className="mt-1 size-2 shrink-0 rounded-full bg-slate-100" />
            <span>
              I'll inspect the current homepage, draft a Markdown plan, and open
              it in Roughdraft for review before I code.
            </span>
          </div>

          <div
            className="mx-4 grid gap-1 text-xs leading-[1.55] text-slate-300 max-[899px]:mx-3 max-[899px]:text-[0.66rem]"
            data-testid="homepage-workflow-terminal-tools"
          >
            <div className="flex gap-3 font-bold text-slate-50">
              <span aria-hidden="true">•</span>
              <span>Explored</span>
            </div>
            <div className="grid gap-0.5 pr-1 pl-[1.55rem] max-[899px]:pl-[1.35rem]">
              <div className="grid grid-cols-[0.8rem_minmax(0,1fr)] gap-x-1.5 text-slate-50 [overflow-wrap:anywhere]">
                <span className="font-bold text-slate-400" aria-hidden="true">
                  └
                </span>
                <span>
                  <span className="text-teal-300">Search</span> rg "It's just
                  Markdown" packages/app/src
                </span>
              </div>
              <div className="grid grid-cols-[0.8rem_minmax(0,1fr)] gap-x-1.5 text-slate-50 [overflow-wrap:anywhere]">
                <span className="font-bold text-slate-400" aria-hidden="true" />
                <span>
                  <span className="text-teal-300">Read</span> sed -n '1,220p'
                  packages/app/src/App.tsx
                </span>
              </div>
              <div className="grid grid-cols-[0.8rem_minmax(0,1fr)] gap-x-1.5 text-slate-50 [overflow-wrap:anywhere]">
                <span className="font-bold text-slate-400" aria-hidden="true" />
                <span>
                  <span className="text-teal-300">Write</span>{" "}
                  .context/homepage-conversion-plan.md
                </span>
              </div>
            </div>
          </div>
        </div>

        <div
          aria-hidden={showRoughdraftCommand ? undefined : true}
          className="mx-4 max-h-32 overflow-hidden rounded-lg border border-slate-400/20 bg-slate-950/30 p-3 text-xs leading-[1.55] text-slate-50 opacity-100 transition-[max-height,margin,padding,border-width,opacity,transform] duration-300 data-[terminal-line-visible=false]:mt-[-1rem] data-[terminal-line-visible=false]:max-h-0 data-[terminal-line-visible=false]:translate-y-[-0.35rem] data-[terminal-line-visible=false]:border-0 data-[terminal-line-visible=false]:py-0 data-[terminal-line-visible=false]:pointer-events-none data-[terminal-line-visible=false]:opacity-0 max-[899px]:mx-3 max-[899px]:p-2 max-[899px]:text-[0.66rem]"
          data-terminal-line-visible={showRoughdraftCommand ? "true" : "false"}
          data-testid="homepage-workflow-terminal-command"
        >
          roughdraft open "/workspace/.context/homepage-conversion-plan.md"
          <div className="mt-2 text-slate-400">Opened Roughdraft.app.</div>
        </div>

        <div
          aria-hidden={showAgentFollowUp ? undefined : true}
          className="flex max-h-32 gap-3 overflow-hidden px-4 text-slate-50 opacity-100 transition-[max-height,margin,padding,border-width,opacity,transform] duration-300 data-[terminal-line-visible=false]:mt-[-1rem] data-[terminal-line-visible=false]:max-h-0 data-[terminal-line-visible=false]:translate-y-[-0.35rem] data-[terminal-line-visible=false]:border-0 data-[terminal-line-visible=false]:py-0 data-[terminal-line-visible=false]:pointer-events-none data-[terminal-line-visible=false]:opacity-0 max-[899px]:px-3"
          data-terminal-line-visible={showAgentFollowUp ? "true" : "false"}
          data-testid="homepage-workflow-agent-follow-up"
        >
          <span className="mt-1 size-2 shrink-0 rounded-full bg-emerald-300" />
          <span>
            Read my Roughdraft comments in the plan. I accepted your wording
            suggestion and moved the workflow story above the Markdown section.
          </span>
        </div>

        <div
          aria-hidden={showAgentWork ? undefined : true}
          className="flex min-h-[2.65rem] max-h-32 items-center gap-3 overflow-hidden border-y border-slate-300/60 px-4 text-slate-50 opacity-100 transition-[max-height,margin,padding,border-width,opacity,transform] duration-300 data-[terminal-line-visible=false]:mt-[-1rem] data-[terminal-line-visible=false]:max-h-0 data-[terminal-line-visible=false]:translate-y-[-0.35rem] data-[terminal-line-visible=false]:border-0 data-[terminal-line-visible=false]:py-0 data-[terminal-line-visible=false]:pointer-events-none data-[terminal-line-visible=false]:opacity-0"
          data-terminal-line-visible={showAgentWork ? "true" : "false"}
          data-testid="homepage-workflow-terminal-input"
        >
          <span className="text-slate-100">›</span>
          <span
            className="inline-flex h-5 w-2.5 bg-slate-50"
            aria-hidden="true"
          />
        </div>
      </div>
    </div>
  );
}

function RoughdraftPopupMock({ workflowStage }: { workflowStage: number }) {
  const visible = workflowStage >= 3;
  const showUserFeedback = workflowStage >= 4;
  const showAgentReply = workflowStage >= 6;
  const showIncorporatedPlan = workflowStage >= 6;
  const showCloseButton = workflowStage >= 5 && workflowStage < 6;
  const documentShellRef = useRef<HTMLDivElement | null>(null);
  const documentPageRef = useRef<HTMLDivElement | null>(null);
  const reviewRailRef = useRef<HTMLDivElement | null>(null);
  const threadRefs = useRef(new Map<string, HTMLDivElement>());
  const [commentAnchorGroups, setCommentAnchorGroups] = useState<
    Array<{
      key: string;
      commentIds: string[];
      anchorTop: number;
      anchorBottom: number;
    }>
  >([]);
  const [threadHeights, setThreadHeights] = useState<Record<string, number>>(
    {},
  );

  const measureHomepageReviewLayout = useCallback(() => {
    const shellElement = documentShellRef.current;
    const pageElement = documentPageRef.current;
    const railElement = reviewRailRef.current;

    if (!showUserFeedback || !shellElement || !pageElement || !railElement) {
      setCommentAnchorGroups([]);
      return;
    }

    const railRect = railElement.getBoundingClientRect();
    const measurementScale = getHomepageWorkflowDocumentScale(shellElement);
    const anchorElements =
      pageElement.querySelectorAll<HTMLElement>("[data-comment-ids]");

    setCommentAnchorGroups(
      groupCommentAnchorMeasurements(
        getCommentAnchorMeasurements(
          anchorElements,
          railRect.top,
          measurementScale,
        ),
      ),
    );
  }, [showUserFeedback]);

  useLayoutEffect(() => {
    measureHomepageReviewLayout();

    if (!showUserFeedback) return;

    const shellElement = documentShellRef.current;
    const pageElement = documentPageRef.current;
    const railElement = reviewRailRef.current;
    if (!shellElement || !pageElement || !railElement) return;

    const resizeObserver = new ResizeObserver(() => {
      measureHomepageReviewLayout();
    });

    resizeObserver.observe(shellElement);
    resizeObserver.observe(pageElement);
    resizeObserver.observe(railElement);
    window.addEventListener("resize", measureHomepageReviewLayout);

    if (document.fonts) {
      void document.fonts.ready.then(measureHomepageReviewLayout);
    }

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", measureHomepageReviewLayout);
    };
  }, [measureHomepageReviewLayout, showUserFeedback]);

  const setThreadRef = useCallback(
    (key: string, node: HTMLDivElement | null) => {
      if (node) {
        threadRefs.current.set(key, node);
      } else {
        threadRefs.current.delete(key);
      }
    },
    [],
  );

  useLayoutEffect(() => {
    if (!showUserFeedback) {
      setThreadHeights({});
      return;
    }

    const updateThreadHeights = () => {
      const measurementScale = getHomepageWorkflowDocumentScale(
        documentShellRef.current,
      );

      setThreadHeights((current) => {
        const next: Record<string, number> = {};
        let changed = false;

        for (const item of HOMEPAGE_WORKFLOW_REVIEW_ITEMS) {
          const element = threadRefs.current.get(item.key);
          const measuredHeight = Math.ceil(
            element?.getBoundingClientRect().height ?? 0,
          );
          const height =
            measuredHeight > 0
              ? Math.ceil(
                  normalizeCommentMeasurement(measuredHeight, measurementScale),
                )
              : (current[item.key] ?? 0);
          next[item.key] = height;
          changed ||= current[item.key] !== height;
        }

        if (
          !changed &&
          Object.keys(current).length === Object.keys(next).length
        ) {
          return current;
        }

        return next;
      });
    };

    updateThreadHeights();

    const resizeObserver = new ResizeObserver(() => {
      updateThreadHeights();
    });

    for (const item of HOMEPAGE_WORKFLOW_REVIEW_ITEMS) {
      const element = threadRefs.current.get(item.key);
      if (element) resizeObserver.observe(element);
    }

    return () => {
      resizeObserver.disconnect();
    };
  }, [showUserFeedback]);

  const reviewLayouts = useMemo(() => {
    const railItems = HOMEPAGE_WORKFLOW_REVIEW_ITEMS.map((item) => {
      const anchorGroup = commentAnchorGroups.find((group) =>
        item.commentIds.every((commentId) =>
          group.commentIds.includes(commentId),
        ),
      );

      if (!anchorGroup) return null;

      return {
        ...item,
        anchorTop: anchorGroup.anchorTop,
        anchorBottom: anchorGroup.anchorBottom,
      };
    }).filter(
      (
        item,
      ): item is (typeof HOMEPAGE_WORKFLOW_REVIEW_ITEMS)[number] & {
        anchorTop: number;
        anchorBottom: number;
      } => Boolean(item),
    );

    return resolveAnchoredRailLayouts(railItems, threadHeights, null, 14, 72);
  }, [commentAnchorGroups, threadHeights]);

  return (
    <div
      aria-hidden={visible ? undefined : true}
      className="homepage-workflow-popup absolute right-[calc(-1*var(--homepage-workflow-popup-overhang))] bottom-4 left-[clamp(0.5rem,3vw,1.5rem)] z-[2] w-auto min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-[0_18px_44px_rgba(15,23,42,0.08)] transition-[opacity,transform] duration-200 [--homepage-workflow-popup-overhang:clamp(0rem,calc((100vw-72rem)*0.5),4rem)] data-[popup-visible=false]:translate-y-3 data-[popup-visible=false]:scale-[0.98] data-[popup-visible=false]:pointer-events-none data-[popup-visible=false]:opacity-0 data-[popup-visible=true]:translate-y-0 data-[popup-visible=true]:scale-100 data-[popup-visible=true]:opacity-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50 dark:shadow-[0_18px_44px_rgba(0,0,0,0.28)] max-[899px]:right-2 max-[899px]:bottom-2 max-[899px]:left-2 max-[899px]:[--homepage-workflow-popup-overhang:0rem] max-[520px]:right-1.5 max-[520px]:bottom-1.5 max-[520px]:left-1.5"
      data-homepage-workflow-popup=""
      data-popup-visible={visible ? "true" : "false"}
      data-testid="homepage-workflow-popup"
    >
      <div
        className="homepage-workflow-panel-header flex h-8 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 text-xs font-bold text-stone-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400 max-[520px]:px-2.5"
        data-testid="homepage-workflow-popup-header"
      >
        <div
          className="flex items-center gap-1.5"
          aria-hidden="true"
          data-testid="homepage-workflow-popup-traffic-lights"
        >
          <span
            className="inline-flex size-[0.65rem] rounded-full bg-rose-500"
            data-testid="homepage-workflow-popup-traffic-light"
          />
          <span
            className="inline-flex size-[0.65rem] rounded-full bg-amber-400"
            data-testid="homepage-workflow-popup-traffic-light"
          />
          <span
            className="inline-flex size-[0.65rem] rounded-full bg-emerald-500"
            data-testid="homepage-workflow-popup-traffic-light"
          />
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <FileText className="size-3.5 shrink-0" aria-hidden="true" />
        </div>
      </div>
      <div
        className="relative min-h-[28rem] overflow-hidden bg-stone-50 p-4 [--homepage-workflow-document-offset-y:0rem] [--homepage-workflow-document-scale:1] dark:bg-slate-900 min-[780px]:min-h-[25.5rem] min-[780px]:[--homepage-workflow-document-scale:0.6] max-[899px]:min-h-[14.5rem] max-[899px]:p-2.5 max-[899px]:[--homepage-workflow-document-offset-y:clamp(1rem,5svh,2.75rem)] max-[899px]:[--homepage-workflow-document-scale:0.66] max-[520px]:p-3 max-[520px]:[--homepage-workflow-document-scale:0.6]"
        data-homepage-workflow-review-visible={
          showUserFeedback ? "true" : "false"
        }
        data-testid="homepage-workflow-document-workspace"
      >
        <div
          className="relative w-full min-w-0 origin-top-left transform-[translateY(var(--homepage-workflow-document-offset-y))_scale(var(--homepage-workflow-document-scale))] min-[780px]:w-[calc(100%/var(--homepage-workflow-document-scale))] max-[899px]:w-[calc(100%/var(--homepage-workflow-document-scale))]"
          data-homepage-workflow-document-scale=""
          data-testid="homepage-workflow-document-scale"
        >
          {showCloseButton ? (
            <Button
              className="absolute top-3 right-3 z-[3] h-12 rounded-[7px] bg-black px-4.5 text-base font-bold text-white shadow-[0_10px_28px_rgba(0,0,0,0.18)] hover:bg-black/85"
              data-testid="homepage-workflow-close-button"
              type="button"
              size="sm"
            >
              <Check className="size-6" aria-hidden="true" />
              Close document
            </Button>
          ) : null}
          <div
            className={cn(
              "mx-auto grid max-w-[39rem] min-w-0 items-start gap-4 transition-[max-width,grid-template-columns] duration-200",
              showUserFeedback
                ? "max-w-full min-[780px]:max-w-[56rem] min-[780px]:grid-cols-[minmax(0,1fr)_minmax(11rem,0.48fr)] min-[780px]:gap-5 max-[899px]:max-w-[46rem] max-[899px]:grid-cols-[minmax(0,1fr)_minmax(10rem,0.44fr)] max-[899px]:gap-[0.85rem]"
                : "max-w-[39rem]",
            )}
            data-testid={
              showUserFeedback
                ? "homepage-workflow-document-shell-with-comments"
                : "homepage-workflow-document-shell-no-comments"
            }
            ref={documentShellRef}
          >
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2 px-1 pb-3 font-mono text-[0.7rem] font-medium text-stone-400 dark:text-slate-400">
                <button
                  aria-label="Switch editor view"
                  className="grid h-[1.375rem] grid-cols-[repeat(2,1.625rem)] items-center rounded-full bg-[#DED8CE] p-0.5 shadow-[inset_0_1px_0_rgba(255,251,245,0.72)] dark:bg-slate-700 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                  type="button"
                >
                  <span className="flex h-[1.125rem] items-center justify-center rounded-full bg-[#FFFDFC] text-stone-700 shadow-[0_1px_2px_rgba(41,37,36,0.12)] dark:bg-slate-500 dark:text-white">
                    <Eye className="size-3" aria-hidden="true" />
                  </span>
                  <span className="flex h-[1.125rem] items-center justify-center rounded-full text-stone-500 dark:text-slate-400">
                    <CodeXml className="size-3" aria-hidden="true" />
                  </span>
                </button>
                <span className="min-w-0 truncate text-stone-600 dark:text-slate-400">
                  homepage-conversion-plan.md
                </span>
                <span className="ml-auto inline-flex items-center gap-1 text-stone-400 dark:text-slate-400 max-[520px]:hidden">
                  <PencilLine className="size-3" aria-hidden="true" />
                  editing
                </span>
              </div>
              <div
                className="min-h-[25rem] rounded-xl border border-[#E9E9E8] bg-white p-[clamp(2rem,6vw,3.5rem)] shadow-[0_18px_44px_rgba(57,47,38,0.08)] dark:border-slate-700 dark:bg-slate-900 dark:shadow-[0_18px_44px_rgba(0,0,0,0.35)] max-[899px]:min-h-[19rem] max-[899px]:p-6"
                ref={documentPageRef}
              >
                <p className="m-0 mb-4 text-[0.72rem] leading-none font-semibold tracking-[0.14em] text-stone-600 uppercase dark:text-slate-400">
                  Roughdraft
                </p>
                <h3
                  className="m-0 mb-6 text-[clamp(1.6rem,4vw,2.35rem)] leading-[1.1] font-semibold text-slate-950 dark:text-slate-50"
                  data-testid="homepage-workflow-document-title"
                >
                  Homepage Conversion Plan
                </h3>
                <p className="m-0 mb-4 text-[clamp(0.95rem,2.25vw,1.12rem)] leading-[1.65] text-stone-700 dark:text-stone-300">
                  Move the workflow story above{" "}
                  {showUserFeedback ? (
                    <span
                      className="bg-[#FFF5C7] decoration-clone box-decoration-clone dark:bg-amber-900/35"
                      data-comment-ids='["nora-comment"]'
                      data-testid="homepage-workflow-comment-highlight"
                    >
                      "It's just Markdown."
                    </span>
                  ) : (
                    '"It\'s just Markdown."'
                  )}
                </p>
                <p className="m-0 mb-4 text-[clamp(0.95rem,2.25vw,1.12rem)] leading-[1.65] text-stone-700 dark:text-stone-300">
                  Close the review window, then ask the agent to read the saved
                  comments.
                </p>
                <p className="m-0 mb-4 text-[clamp(0.95rem,2.25vw,1.12rem)] leading-[1.65] text-stone-700 dark:text-stone-300">
                  Keep the format section as proof that the review data is
                  portable Markdown.
                </p>
                {showUserFeedback ? (
                  <p className="m-0 mb-4 text-[clamp(0.95rem,2.25vw,1.12rem)] leading-[1.65] text-stone-700 dark:text-stone-300">
                    <span
                      className="rounded-[0.2rem] bg-rose-50 text-rose-900 line-through decoration-rose-600/75 dark:bg-rose-900/35 dark:text-rose-300"
                      data-comment-ids='["nora-suggestion"]'
                      data-testid="homepage-workflow-suggestion-old"
                    >
                      Review an agent's plan
                    </span>{" "}
                    <span
                      className="rounded-[0.2rem] bg-emerald-50 text-emerald-800 underline decoration-emerald-500/75 underline-offset-[0.16em] dark:bg-emerald-950/50 dark:text-emerald-300"
                      data-comment-ids='["nora-suggestion"]'
                      data-testid="homepage-workflow-suggestion-new"
                    >
                      Review a homepage plan
                    </span>{" "}
                    before it starts coding.
                  </p>
                ) : showIncorporatedPlan ? (
                  <p className="m-0 mb-4 text-[clamp(0.95rem,2.25vw,1.12rem)] leading-[1.65] text-stone-700 dark:text-stone-300">
                    Review a homepage plan before it starts coding.
                  </p>
                ) : (
                  <p className="m-0 mb-4 text-[clamp(0.95rem,2.25vw,1.12rem)] leading-[1.65] text-stone-700 dark:text-stone-300">
                    Review an agent's plan before it starts coding.
                  </p>
                )}
              </div>
            </div>
            {showUserFeedback ? (
              <div
                className="relative min-h-[25rem] min-w-0 text-stone-700"
                data-testid="homepage-workflow-review-rail"
                ref={reviewRailRef}
              >
                {HOMEPAGE_WORKFLOW_REVIEW_ITEMS.map((item) => {
                  const layout = reviewLayouts.find(
                    (reviewLayout) => reviewLayout.key === item.key,
                  );

                  return (
                    <div
                      className="homepage-workflow-review-thread absolute right-0 left-0 grid grid-cols-[2rem_minmax(0,1fr)] items-start gap-3 transition-[top] duration-200"
                      key={item.key}
                      ref={(node) => setThreadRef(item.key, node)}
                      style={layout ? { top: layout.railTop } : undefined}
                    >
                      <div className="flex size-8 items-center justify-center rounded-full border border-stone-300 bg-[#E7E0D5] text-[0.72rem] font-bold text-stone-700">
                        N
                      </div>
                      <div>
                        <div className="mb-1 text-[0.85rem] font-bold text-slate-950 dark:text-slate-50">
                          {item.author}
                        </div>
                        <p
                          className="m-0 text-[0.8rem] leading-[1.65] text-stone-700 dark:text-stone-300"
                          data-testid={
                            item.kind === "comment"
                              ? "homepage-workflow-review-comment"
                              : undefined
                          }
                        >
                          {item.body}
                        </p>
                        {showAgentReply
                          ? item.replies?.map((reply) => (
                              <div
                                className="mt-3 grid grid-cols-[1.65rem_minmax(0,1fr)] gap-2.5 border-t border-stone-200 pt-3"
                                key={`${item.key}-${reply.author}`}
                              >
                                <div className="flex size-[1.65rem] items-center justify-center rounded-full border border-sky-200 bg-sky-50 text-[0.62rem] font-bold text-sky-700">
                                  {reply.author}
                                </div>
                                <div>
                                  <div className="mb-0.5 text-[0.76rem] font-bold text-slate-950 dark:text-slate-50">
                                    {reply.author}
                                  </div>
                                  <p className="m-0 text-[0.8rem] leading-[1.65] text-stone-700 dark:text-stone-300">
                                    {reply.body}
                                  </p>
                                </div>
                              </div>
                            ))
                          : null}
                        {item.kind === "suggestion" ? (
                          <div className="mt-2 flex gap-3 text-[0.95rem] text-stone-400">
                            <Check className="size-3.5" aria-hidden="true" />
                            <span aria-hidden="true">×</span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export function RoughdraftFlavoredMarkdownPage() {
  return (
    <main className="min-h-screen bg-[#FCFCFC] dark:bg-background px-6 py-8 text-slate-950 dark:text-slate-50">
      <div className="mx-auto max-w-5xl">
        <Button
          className="h-9 gap-2 px-3 text-sm"
          nativeButton={false}
          variant="ghost"
          render={
            <a href="/">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to Roughdraft
            </a>
          }
        />

        <section className="mt-12 max-w-3xl">
          <p className="text-xs font-medium tracking-[0.16em] text-stone-500 dark:text-stone-400 uppercase">
            Roughdraft flavored Markdown
          </p>
          <h1 className="mt-3 text-4xl leading-tight font-semibold text-balance text-slate-950 dark:text-slate-50 sm:text-5xl">
            Markdown with review comments and suggested changes
          </h1>
          <p className="mt-5 text-lg leading-8 text-stone-600 dark:text-stone-400">
            Roughdraft Flavored Markdown is regular Markdown plus portable
            review markup. It builds on{" "}
            <a
              className="font-medium text-slate-950 dark:text-slate-50 underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-slate-950 dark:hover:decoration-slate-50"
              href="https://criticmarkup.com/"
              target="_blank"
              rel="noreferrer"
            >
              CriticMarkup
            </a>{" "}
            syntax and the text-first model behind{" "}
            <a
              className="font-medium text-slate-950 dark:text-slate-50 underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-slate-950 dark:hover:decoration-slate-50"
              href="https://developers.notion.com/guides/data-apis/enhanced-markdown"
              target="_blank"
              rel="noreferrer"
            >
              Notion-flavored Markdown
            </a>
            {", "}
            so a person and a coding agent can review the same file without a
            sidecar database or hosted document format.
          </p>
        </section>

        <section className="mt-10 grid gap-3 md:grid-cols-2">
          {ROUGHDRAFT_MARKDOWN_REFERENCES.map(
            ({ description, href, title }) => (
              <a
                className="group rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-[0_10px_30px_rgba(15,23,42,0.05)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.3)] transition hover:border-slate-300 dark:hover:border-slate-600 hover:shadow-[0_14px_34px_rgba(15,23,42,0.08)] dark:hover:shadow-[0_14px_34px_rgba(0,0,0,0.4)]"
                href={href}
                key={title}
                target="_blank"
                rel="noreferrer"
              >
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
                    {title}
                  </h2>
                  <ExternalLink
                    className="size-4 text-stone-400 dark:text-stone-500 transition group-hover:text-stone-700 dark:group-hover:text-stone-300"
                    aria-hidden="true"
                  />
                </div>
                <p className="mt-2 text-sm leading-6 text-stone-600 dark:text-stone-400">
                  {description}
                </p>
              </a>
            ),
          )}
        </section>

        <section className="mt-12 grid gap-4 md:grid-cols-3">
          {[
            {
              title: "Plain text first",
              description:
                "The saved file remains readable in editors, terminals, git diffs, and agent context windows.",
              icon: FileText,
            },
            {
              title: "Threaded review",
              description:
                "Comments carry document-local ids, authors, timestamps, and reply links for back-and-forth discussion.",
              icon: MessageSquare,
            },
            {
              title: "Explicit edits",
              description:
                "Suggestions are represented as insertions, deletions, and substitutions until someone accepts them.",
              icon: PencilLine,
            },
          ].map(({ description, icon: Icon, title }) => (
            <div
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-[0_10px_30px_rgba(15,23,42,0.05)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.3)]"
              key={title}
            >
              <div className="flex size-10 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-stone-700 dark:text-stone-300">
                <Icon className="size-4" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-slate-950 dark:text-slate-50">
                {title}
              </h2>
              <p className="mt-2 text-sm leading-6 text-stone-600 dark:text-stone-400">
                {description}
              </p>
            </div>
          ))}
        </section>

        <section className="mt-14 grid gap-8 lg:grid-cols-[0.75fr_1.25fr]">
          <div>
            <p className="text-xs font-medium tracking-[0.16em] text-stone-500 dark:text-stone-400 uppercase">
              Format contract
            </p>
            <h2 className="mt-3 text-3xl leading-tight font-semibold text-slate-950 dark:text-slate-50">
              Review data lives where agents can inspect it
            </h2>
            <p className="mt-4 text-base leading-7 text-stone-600 dark:text-stone-400">
              Roughdraft treats the Markdown file as the durable source of
              truth. The rich editor can add affordances around the text, but
              the saved representation needs to be readable in a terminal,
              reviewable in git, and understandable to another agent without
              loading Roughdraft.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {ROUGHDRAFT_MARKDOWN_CONTRACT.map(({ description, title }) => (
              <div
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
                key={title}
              >
                <h3 className="text-sm font-semibold text-slate-950 dark:text-slate-50">
                  {title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-stone-600 dark:text-stone-400">
                  {description}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-14 grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="text-xs font-medium tracking-[0.16em] text-stone-500 dark:text-stone-400 uppercase">
              Syntax
            </p>
            <h2 className="mt-3 text-3xl leading-tight font-semibold text-slate-950 dark:text-slate-50">
              The review layer is small on purpose
            </h2>
            <p className="mt-4 text-base leading-7 text-stone-600 dark:text-stone-400">
              Roughdraft uses CriticMarkup-compatible markers for comments,
              highlights, insertions, deletions, and substitutions. Roughdraft
              extends those markers with document-local metadata so review
              threads, authorship, timestamps, and suggested-change discussions
              can survive in the Markdown file itself.
            </p>
          </div>

          <div className="grid gap-3">
            {ROUGHDRAFT_MARKDOWN_SYNTAX.map(
              ({ description, label, syntax }) => (
                <div
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
                  key={label}
                >
                  <div className="flex items-center gap-2">
                    <Braces
                      className="size-4 text-stone-500 dark:text-stone-400"
                      aria-hidden="true"
                    />
                    <h3 className="text-sm font-semibold text-slate-950 dark:text-slate-50">
                      {label}
                    </h3>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-stone-600 dark:text-stone-400">
                    {description}
                  </p>
                  <code className="mt-3 block overflow-x-auto rounded-md border border-slate-200 dark:border-slate-700 bg-[#FAFAF8] dark:bg-slate-800 px-3 py-2 text-xs text-stone-700 dark:text-stone-300">
                    {syntax}
                  </code>
                </div>
              ),
            )}
          </div>
        </section>

        <section className="mt-14 grid gap-8 border-t border-slate-200 dark:border-slate-700 pt-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="text-xs font-medium tracking-[0.16em] text-stone-500 dark:text-stone-400 uppercase">
              Roughdraft extensions
            </p>
            <h2 className="mt-3 text-3xl leading-tight font-semibold text-slate-950 dark:text-slate-50">
              The extra fields make review state portable
            </h2>
            <p className="mt-4 text-base leading-7 text-stone-600 dark:text-stone-400">
              Standard CriticMarkup captures the visible annotation. Roughdraft
              keeps the same readable markers, adds compact inline references,
              and stores review metadata in final YAML endmatter.
            </p>
          </div>

          <div className="grid gap-3">
            {ROUGHDRAFT_MARKDOWN_EXTENSION_DETAILS.map(({ body, title }) => (
              <div
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
                key={title}
              >
                <h3 className="text-sm font-semibold text-slate-950 dark:text-slate-50">
                  {title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-stone-600 dark:text-stone-400">
                  {body}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-14 max-w-3xl border-t border-slate-200 dark:border-slate-700 pt-10">
          <h2 className="text-2xl font-semibold text-slate-950 dark:text-slate-50">
            What this is not
          </h2>
          <p className="mt-4 text-base leading-7 text-stone-600 dark:text-stone-400">
            It is not a new replacement for Markdown, and it is not a hidden app
            state format. If Roughdraft adds review information, that
            information should stay visible, portable, and understandable in the
            Markdown file itself.
          </p>
        </section>
      </div>
    </main>
  );
}

function createPreviewPage(): Page {
  return {
    id: "preview",
    title: "Live Preview",
    content: PREVIEW_INITIAL_MARKDOWN,
    version: "memory:initial",
  };
}

export function PreviewPage() {
  const [backend] = useState(() => new PreviewBackend(createPreviewPage()));
  const [previewPage, setPreviewPage] = useState<Page>(() =>
    backend.getCurrentPage(),
  );
  const [previewForceResetKey, setPreviewForceResetKey] = useState<
    string | null
  >(null);
  const [editorViewMode, setEditorViewMode] = useState<DocumentEditorViewMode>(
    () => getDocumentEditorViewModeFromLocation("rich-text"),
  );
  const [, setSaveState] = useState<DocumentSaveState>("saved");

  useEffect(() => () => backend.dispose(), [backend]);

  useEffect(() => {
    document.title = "Roughdraft Preview";
  }, []);

  const handleSaveDocument = useCallback(
    async (_id: string, content: string) => {
      const savedPage = await backend.saveMarkdownFile(
        PREVIEW_DOCUMENT_PATH,
        content,
      );
      setPreviewPage(savedPage);
    },
    [backend],
  );

  const handleResetPreview = useCallback(async () => {
    const freshBackendPage = createPreviewPage();
    const savedPage = await backend.saveMarkdownFile(
      PREVIEW_DOCUMENT_PATH,
      freshBackendPage.content,
    );
    setPreviewPage(savedPage);
    setPreviewForceResetKey(`preview-reset:${Date.now()}`);
  }, [backend]);

  return (
    <main className="relative flex h-screen min-w-0 flex-col overflow-hidden bg-[#FCFCFC] dark:bg-background text-slate-950 dark:text-slate-50">
      <DocumentWorkspace
        documentPage={previewPage}
        activeDocumentPath={PREVIEW_DOCUMENT_PATH}
        documentCopyPath={PREVIEW_DOCUMENT_PATH}
        documentFilenameLabel={PREVIEW_DOCUMENT_PATH}
        documentEditorViewMode={editorViewMode}
        onDocumentEditorViewModeChange={setEditorViewMode}
        onSaveDocument={handleSaveDocument}
        onDocumentSaveStateChange={setSaveState}
        onDocumentDirtyStateChange={() => {}}
        onDocumentLocalContentChange={() => {}}
        documentDiskChangeState="clean"
        documentForceResetKey={previewForceResetKey}
        onReloadDocumentFromDisk={handleResetPreview}
        onKeepEditingWithoutAutosave={() => {}}
        onOverwriteDocumentOnDisk={() => {}}
        backend={backend}
      />
    </main>
  );
}

export function App() {
  const [openFileSessionStorage] = useState(() => {
    const session = window.roughdraftDesktop?.session;
    return session
      ? createWindowOpenFileSessionStorage(window.localStorage, session)
      : window.localStorage;
  });
  const [startupState] = useState(() => {
    const locationPathState = getRequestedPathState();
    const hasRemoteSession = new URLSearchParams(window.location.search).has(
      "session",
    );
    const restoredSession =
      window.location.pathname === "/" && !hasRemoteSession
        ? readOpenFileSession(openFileSessionStorage)
        : null;
    const restoringSession =
      locationPathState.rawPath === null && restoredSession !== null;
    return {
      requestedPathState: restoringSession
        ? getRequestedPathStateForPath(restoredSession.activePath)
        : locationPathState,
      restoredFiles: restoredSession?.files ?? [],
      restoredViewStates: restoredSession?.viewStates ?? {},
      recentDocuments: readRecentDocuments(window.localStorage),
      restoringSession,
    };
  });
  const { requestedPathState } = startupState;
  const isRoughdraftFlavoredMarkdownRoute =
    window.location.pathname === ROUGHDRAFT_FLAVORED_MARKDOWN_PATH;
  const isPreviewRoute = window.location.pathname === PREVIEW_PATH;
  const isWelcomeRoute = window.location.pathname === "/welcome";
  const [backend, setBackend] = useState<StorageBackend | null>(null);
  const [documentPage, setDocumentPage] = useState<Page | null>(null);
  const [activeDocumentPath, setActiveDocumentPath] = useState<string | null>(
    requestedPathState.documentPath,
  );
  const [activeDocumentAbsolutePath, setActiveDocumentAbsolutePath] = useState<
    string | null
  >(requestedPathState.documentPath ? requestedPathState.rawPath : null);
  const [openFiles, setOpenFiles] = useState<OpenFileItem[]>(
    startupState.restoredFiles,
  );
  const [desktopSessionPaths, setDesktopSessionPaths] = useState<
    string[] | null
  >(() => (window.roughdraftDesktop?.onOpenDocument ? null : []));
  const [desktopOpenListenerReady, setDesktopOpenListenerReady] = useState(
    () => !window.roughdraftDesktop?.onOpenDocument,
  );
  const [desktopCloseListenerReady, setDesktopCloseListenerReady] = useState(
    () => !window.roughdraftDesktop?.onPrepareClose,
  );
  const [recentDocuments, setRecentDocuments] = useState(
    startupState.recentDocuments,
  );
  const [fileSwitcherOpen, setFileSwitcherOpen] = useState(false);
  // An embedder can start with the file sidebar collapsed (?sidebar=0): Workbench's doc pane is too narrow for it.
  const [openFileSidebarVisible, setOpenFileSidebarVisible] = useState(
    () => new URLSearchParams(window.location.search).get("sidebar") !== "0",
  );
  const [closeAllConfirmationOpen, setCloseAllConfirmationOpen] =
    useState(false);
  const [closeAllError, setCloseAllError] = useState<string | null>(null);
  const [pendingOpenRequestPath, setPendingOpenRequestPath] = useState<
    string | null
  >(null);
  const [fileSwitchPending, setFileSwitchPending] = useState(false);
  const [fileSwitchError, setFileSwitchError] = useState<string | null>(null);
  const [missingOpenFilePath, setMissingOpenFilePath] = useState<string | null>(
    null,
  );
  const [renameTargetPath, setRenameTargetPath] = useState<string | null>(null);
  const [documentViewRestoreRequest, setDocumentViewRestoreRequest] =
    useState<DocumentViewRestoreRequest | null>(null);
  const [documentViewStates, setDocumentViewStates] = useState(
    () => new Map(Object.entries(startupState.restoredViewStates)),
  );
  const [documentSaveState, setDocumentSaveState] =
    useState<DocumentSaveState>("saved");
  const [documentDiskChangeState, setDocumentDiskChangeStateValue] =
    useState<DocumentDiskChangeState>("clean");
  const documentDiskChangeStateRef = useRef<DocumentDiskChangeState>("clean");
  const setDocumentDiskChangeState = useCallback(
    (state: DocumentDiskChangeState) => {
      documentDiskChangeStateRef.current = state;
      setDocumentDiskChangeStateValue(state);
    },
    [],
  );
  const [documentForceResetKey, setDocumentForceResetKey] = useState<
    string | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [documentEditorViewMode, setDocumentEditorViewMode] = useState(() =>
    getDocumentEditorViewModeFromLocation("rich-text"),
  );
  const backendRef = useRef<StorageBackend | null>(null);
  const documentPageRef = useRef<Page | null>(null);
  const activeDocumentPathRef = useRef<string | null>(activeDocumentPath);
  const activeDocumentAbsolutePathRef = useRef<string | null>(
    activeDocumentAbsolutePath,
  );
  const documentSaveControllerRef = useRef<DocumentSaveController | null>(null);
  const documentViewControllerRef = useRef<DocumentViewController | null>(null);
  const documentViewRestoreIdRef = useRef(0);
  const documentViewStatesRef =
    useRef<Map<string, DocumentViewState>>(documentViewStates);
  const recentDocumentsRef = useRef(recentDocuments);
  const openFilesRef = useRef(openFiles);
  const pendingDesktopOpenClaimsRef = useRef(new Set<string>());
  const fileSwitchPendingRef = useRef(false);
  const loadingRef = useRef(loading);
  const documentDirtyRef = useRef(false);
  const documentSaveStateRef = useRef<DocumentSaveState>("saved");
  const documentDraftContentRef = useRef<string | null>(null);
  const [documentResolutionPending, setDocumentResolutionPending] =
    useState(false);
  const documentResolutionRef = useRef(false);
  const documentWriteRef = useRef<{
    path: string | null;
    completion: Promise<void>;
  } | null>(null);
  const desktopReadySentRef = useRef(false);
  const closeAllButtonRef = useRef<HTMLButtonElement>(null);

  backendRef.current = backend;
  documentPageRef.current = documentPage;
  activeDocumentPathRef.current = activeDocumentPath;
  activeDocumentAbsolutePathRef.current = activeDocumentAbsolutePath;
  documentSaveStateRef.current = documentSaveState;
  openFilesRef.current = openFiles;
  recentDocumentsRef.current = recentDocuments;
  loadingRef.current = loading;

  const claimDesktopDocument = useCallback(async (path: string) => {
    const claimDocument = window.roughdraftDesktop?.claimDocument;
    if (!claimDocument) {
      return { status: "claimed" as const, path };
    }
    try {
      return await claimDocument(path);
    } catch (error) {
      console.error("Failed to claim the Markdown file:", error);
      return null;
    }
  }, []);

  const reportDesktopOpenDocuments = useCallback((paths: string[]) => {
    const desktop = window.roughdraftDesktop;
    if (!desktop?.reportOpenDocuments) return;
    const pendingClaims = pendingDesktopOpenClaimsRef.current;
    desktop.reportOpenDocuments(
      paths.filter((path) => !pendingClaims.has(path)),
    );
  }, []);

  const releasePendingDesktopOpenClaim = useCallback(
    (path: string): boolean => {
      if (!pendingDesktopOpenClaimsRef.current.delete(path)) return false;

      window.roughdraftDesktop?.releaseDocument(path);
      openFilesRef.current = openFilesRef.current.filter(
        (file) => file.path !== path,
      );
      reportDesktopOpenDocuments(openFilesRef.current.map((file) => file.path));
      setOpenFiles((current) => current.filter((file) => file.path !== path));
      setMissingOpenFilePath((current) => (current === path ? null : current));
      return true;
    },
    [reportDesktopOpenDocuments],
  );

  const applyDocumentPage = useCallback(
    (nextDocument: Page, updateDraft = true) => {
      documentPageRef.current = nextDocument;
      setDocumentPage(nextDocument);
      if (updateDraft) documentDraftContentRef.current = nextDocument.content;
    },
    [],
  );

  const updateRecentDocuments = useCallback(
    (update: (current: RecentDocument[]) => RecentDocument[]) => {
      // Storage events are asynchronous, so read the shared preference again
      // immediately before writing to avoid replacing another window's update.
      const current = readRecentDocuments(window.localStorage);
      const next = update(current);
      if (next === current) return;

      recentDocumentsRef.current = next;
      writeRecentDocuments(window.localStorage, next);
      setRecentDocuments(next);
    },
    [],
  );

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== RECENT_DOCUMENTS_KEY) return;
      const next = readRecentDocuments(window.localStorage);
      recentDocumentsRef.current = next;
      setRecentDocuments(next);
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  // Mirror the list into the desktop app's File > Open Recent menu.
  useEffect(() => {
    window.roughdraftDesktop?.setRecentDocuments?.(
      recentDocuments.map((document) => document.path),
    );
  }, [recentDocuments]);

  const forgetRecentDocument = useCallback(
    (path: string) => {
      updateRecentDocuments((current) => removeRecentDocument(current, path));
    },
    [updateRecentDocuments],
  );

  const rememberRecentDocument = useCallback(
    (absolutePath: string, nextDocument: Page) => {
      updateRecentDocuments((current) =>
        touchRecentDocument(current, {
          path: absolutePath,
          modifiedAt: nextDocument.modifiedAt ?? Date.now(),
        }),
      );
    },
    [updateRecentDocuments],
  );

  const refreshActiveOpenFile = useCallback(
    (nextDocument: Page) => {
      const absolutePath = activeDocumentAbsolutePathRef.current;
      if (!absolutePath) return;

      setOpenFiles((current) =>
        upsertOpenFile(current, {
          path: absolutePath,
          modifiedAt: nextDocument.modifiedAt ?? Date.now(),
          unread: false,
        }),
      );
      rememberRecentDocument(absolutePath, nextDocument);
    },
    [rememberRecentDocument],
  );

  const loadDocument = useCallback(
    async (
      nextBackend: StorageBackend,
      relativePath: string,
      absolutePath?: string | null,
      openedAt?: number,
    ) => {
      const nextDocument = await nextBackend.getMarkdownFile(relativePath);
      applyDocumentPage(nextDocument);
      setActiveDocumentPath(relativePath);
      if (absolutePath) {
        setActiveDocumentAbsolutePath(absolutePath);
        setOpenFiles((current) =>
          upsertOpenFile(current, {
            path: absolutePath,
            modifiedAt: nextDocument.modifiedAt ?? 0,
            openedAt,
            unread: false,
          }),
        );
        rememberRecentDocument(absolutePath, nextDocument);
      }
      documentDirtyRef.current = false;
      setDocumentDiskChangeState("clean");
      return nextDocument;
    },
    [applyDocumentPage, rememberRecentDocument, setDocumentDiskChangeState],
  );

  const getViewStateForPath = useCallback((path: string) => {
    const storedState = documentViewStatesRef.current.get(path);
    const restorableState = getRestorableDocumentViewState(storedState);
    if (storedState && !restorableState) {
      const nextStates = new Map(documentViewStatesRef.current);
      nextStates.delete(path);
      documentViewStatesRef.current = nextStates;
      setDocumentViewStates(nextStates);
    }
    return restorableState;
  }, []);

  const requestDocumentViewRestore = useCallback(
    (path: string, state: DocumentViewState | null) => {
      documentViewRestoreIdRef.current += 1;
      setDocumentViewRestoreRequest({
        id: documentViewRestoreIdRef.current,
        path,
        state,
      });
    },
    [],
  );

  const captureCurrentDocumentView = useCallback(
    (capturedAt = Date.now(), notify = true) => {
      const path = activeDocumentAbsolutePathRef.current;
      if (!path) return null;
      const controller = documentViewControllerRef.current;
      if (controller?.path !== path) return null;
      const state = controller.capture(capturedAt);
      if (!state) return null;

      const nextStates = new Map(documentViewStatesRef.current);
      nextStates.set(path, state);
      documentViewStatesRef.current = nextStates;
      if (notify) setDocumentViewStates(nextStates);
      return state;
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;

    const loadUpdateStatus = async () => {
      const nextUpdateStatus = await fetchUpdateStatus();
      if (!cancelled) {
        setUpdateStatus(nextUpdateStatus);
      }
    };

    void loadUpdateStatus();
    // The app can stay open for days; the server answers from its cache.
    const timer = window.setInterval(
      () => void loadUpdateStatus(),
      60 * 60 * 1000,
    );

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // The bridge subscription and initial claims belong to this renderer load;
  // all referenced startup values are immutable snapshots.
  // biome-ignore lint/correctness/useExhaustiveDependencies: subscribe once per renderer load
  useEffect(() => {
    const handleOpenRequest = (payload: {
      path?: unknown;
      modifiedAt?: unknown;
      activate?: unknown;
    }) => {
      try {
        if (typeof payload.path !== "string" || !payload.path.trim()) return;

        const targetPath = payload.path.trim();
        const isActive = targetPath === activeDocumentAbsolutePathRef.current;

        if (
          shouldHandleOpenRequestInSession(
            backendRef.current?.info.kind,
            activeDocumentAbsolutePathRef.current,
          )
        ) {
          // Stays unread when the switch is withheld because the user is
          // working in the window, or when activation below is blocked, e.g.
          // by a disk conflict on the current file.
          setOpenFiles((current) =>
            upsertOpenFile(current, {
              path: targetPath,
              modifiedAt:
                typeof payload.modifiedAt === "number" ? payload.modifiedAt : 0,
              openedAt: Date.now(),
              unread: !isActive,
            }),
          );
          if (
            !shouldActivateOpenRequest({
              activate: payload.activate === true,
              windowHasFocus: document.hasFocus(),
            })
          ) {
            return;
          }
          window.focus();
          setPendingOpenRequestPath(targetPath);
          return;
        }

        const nextUrl = new URL(window.location.href);
        nextUrl.pathname = "/";
        nextUrl.searchParams.set("path", targetPath);
        nextUrl.hash = "";
        window.focus();
        if (nextUrl.href !== window.location.href) {
          window.location.assign(nextUrl.href);
        }
      } catch (error) {
        console.error("Failed to handle Roughdraft open request:", error);
      }
    };

    const desktop = window.roughdraftDesktop;
    if (desktop?.onOpenDocument) {
      const unsubscribe = desktop.onOpenDocument(handleOpenRequest);
      setDesktopOpenListenerReady(true);

      const initialPaths = startupState.restoringSession
        ? startupState.restoredFiles.map((file) => file.path)
        : requestedPathState.rawPath
          ? [requestedPathState.rawPath]
          : [];
      let cancelled = false;
      void desktop.startDocumentSession(initialPaths).then(
        async (acceptedPaths) => {
          if (cancelled) return;
          const accepted = new Set(acceptedPaths);
          const explicitPath = startupState.restoringSession
            ? null
            : requestedPathState.rawPath;
          if (explicitPath && !accepted.has(explicitPath)) {
            // The batch restore does not focus another owner because restored
            // windows start concurrently. An explicit URL should do so.
            await claimDesktopDocument(explicitPath);
            if (!cancelled) window.location.assign("/");
            return;
          }
          openFilesRef.current = openFilesRef.current.filter((file) =>
            accepted.has(file.path),
          );
          setOpenFiles((current) =>
            current.filter((file) => accepted.has(file.path)),
          );
          setDesktopSessionPaths(acceptedPaths);
        },
        (error: unknown) => {
          if (cancelled) return;
          console.error("Failed to start the desktop document session:", error);
          setDesktopSessionPaths([]);
        },
      );

      return () => {
        cancelled = true;
        unsubscribe();
      };
    }

    const sourceUrl = new URL("/api/open-requests", window.location.origin);
    if (desktop) sourceUrl.searchParams.set("client", "desktop");
    const source = new EventSource(sourceUrl.pathname + sourceUrl.search);
    const handleOpenRequestEvent = (event: Event) => {
      try {
        handleOpenRequest(
          JSON.parse((event as MessageEvent<string>).data) as Record<
            string,
            unknown
          >,
        );
      } catch (error) {
        console.error("Failed to handle Roughdraft open request:", error);
      }
    };

    source.addEventListener("open-request", handleOpenRequestEvent);

    return () => {
      source.removeEventListener("open-request", handleOpenRequestEvent);
      source.close();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const initialize = async () => {
      if (window.roughdraftDesktop?.onOpenDocument && !desktopSessionPaths) {
        return;
      }
      // Stamp the open before any awaits so a file opened via the URL sorts
      // below open requests that arrive while its first load is in flight.
      const startupOpenedAt = Date.now();
      setLoading(true);
      setLoadError(null);
      setDocumentPage(null);

      const releaseExplicitStartupClaim = () => {
        const explicitPath = requestedPathState.rawPath;
        if (
          startupState.restoringSession ||
          !explicitPath ||
          !desktopSessionPaths?.includes(explicitPath)
        ) {
          return;
        }
        window.roughdraftDesktop?.releaseDocument(explicitPath);
      };

      try {
        const detectedBackend = await detectBackend();
        if (cancelled) return;

        setBackend(detectedBackend);

        if (detectedBackend.info.kind === "remote") {
          const documentPath = detectedBackend.info.detail || "remote.md";
          await loadDocument(detectedBackend, documentPath);
          if (cancelled) return;
          setLoading(false);
          return;
        }

        if (!requestedPathState.rawPath) {
          setActiveDocumentPath(null);
          setLoading(false);
          return;
        }

        if (
          !requestedPathState.projectPath ||
          !requestedPathState.documentPath
        ) {
          releaseExplicitStartupClaim();
          setActiveDocumentPath(null);
          setLoadError("Roughdraft now opens one .md file at a time.");
          setLoading(false);
          return;
        }

        const candidatePaths = (
          startupState.restoringSession
            ? Array.from(
                new Set([
                  requestedPathState.rawPath,
                  ...startupState.restoredFiles.map((file) => file.path),
                ]),
              )
            : [requestedPathState.rawPath]
        ).filter(
          (candidatePath) =>
            !window.roughdraftDesktop?.onOpenDocument ||
            desktopSessionPaths?.includes(candidatePath),
        );
        let lastOpenError: unknown = new Error(
          "No restorable Markdown files were available.",
        );

        for (const candidatePath of candidatePaths) {
          const candidate = getRequestedPathStateForPath(candidatePath);
          if (!candidate.projectPath || !candidate.documentPath) {
            setOpenFiles((current) =>
              current.filter((file) => file.path !== candidatePath),
            );
            continue;
          }

          try {
            if (detectedBackend.canManageProjects) {
              await detectedBackend.openProject(candidate.projectPath);
            }
            if (cancelled) return;

            await loadDocument(
              detectedBackend,
              candidate.documentPath,
              candidate.rawPath,
              // An explicit URL open is a fresh open intent and bumps the
              // file; restoring the stored session keeps its open times.
              startupState.restoringSession &&
                startupState.restoredFiles.some(
                  (file) => file.path === candidatePath,
                )
                ? undefined
                : startupOpenedAt,
            );
            if (cancelled) return;

            syncRequestedPathInUrl(candidatePath);
            requestDocumentViewRestore(
              candidatePath,
              getViewStateForPath(candidatePath),
            );
            setLoading(false);
            return;
          } catch (error) {
            lastOpenError = error;
            if (error instanceof MarkdownFileNotFoundError) {
              forgetRecentDocument(candidatePath);
            }
            if (!startupState.restoringSession) throw error;
            setOpenFiles((current) =>
              current.filter((file) => file.path !== candidatePath),
            );
          }
        }

        throw lastOpenError;
      } catch (error) {
        if (cancelled) return;

        console.error("Failed to open markdown file:", error);
        releaseExplicitStartupClaim();
        if (startupState.restoringSession) {
          clearOpenFileSession(openFileSessionStorage);
          setOpenFiles([]);
          setActiveDocumentAbsolutePath(null);
        }
        setActiveDocumentPath(null);
        setLoadError(
          error instanceof MarkdownFilePermissionError
            ? "Roughdraft isn't allowed to read that Markdown file. Quit and reopen Roughdraft; if that doesn't help, check the file's permissions."
            : "Could not open that markdown file.",
        );
        setLoading(false);
      }
    };

    void initialize();

    return () => {
      cancelled = true;
    };
  }, [
    loadDocument,
    forgetRecentDocument,
    getViewStateForPath,
    requestedPathState.documentPath,
    requestedPathState.projectPath,
    requestedPathState.rawPath,
    desktopSessionPaths,
    openFileSessionStorage,
    startupState.restoredFiles,
    startupState.restoringSession,
    requestDocumentViewRestore,
  ]);

  useEffect(() => {
    const openPaths = new Set(openFiles.map((file) => file.path));
    const currentStates = documentViewStatesRef.current;
    if ([...currentStates.keys()].every((path) => openPaths.has(path))) return;

    const nextStates = new Map(
      [...currentStates].filter(([path]) => openPaths.has(path)),
    );
    documentViewStatesRef.current = nextStates;
    setDocumentViewStates(nextStates);
  }, [openFiles]);

  useEffect(() => {
    if (
      backend?.info.kind !== "local-files" ||
      !activeDocumentAbsolutePath ||
      !openFiles.some((file) => file.path === activeDocumentAbsolutePath)
    ) {
      return;
    }

    writeOpenFileSession(openFileSessionStorage, {
      activePath: activeDocumentAbsolutePath,
      files: openFiles,
      viewStates: documentViewStates,
    });
  }, [
    activeDocumentAbsolutePath,
    backend?.info.kind,
    documentViewStates,
    openFileSessionStorage,
    openFiles,
  ]);

  useEffect(() => {
    const handlePageHide = () => {
      const currentBackend = backendRef.current;
      const currentActivePath = activeDocumentAbsolutePathRef.current;
      const currentOpenFiles = openFilesRef.current;
      if (
        currentBackend?.info.kind !== "local-files" ||
        !currentActivePath ||
        !currentOpenFiles.some((file) => file.path === currentActivePath)
      ) {
        return;
      }
      captureCurrentDocumentView(Date.now(), false);

      writeOpenFileSession(openFileSessionStorage, {
        activePath: currentActivePath,
        files: currentOpenFiles,
        viewStates: documentViewStatesRef.current,
      });
    };

    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [captureCurrentDocumentView, openFileSessionStorage]);

  useEffect(() => {
    const desktop = window.roughdraftDesktop;
    if (!desktop?.reportOpenDocuments || desktopSessionPaths === null) return;
    reportDesktopOpenDocuments(openFiles.map((file) => file.path));
  }, [desktopSessionPaths, openFiles, reportDesktopOpenDocuments]);

  useEffect(() => {
    const workspaceTitlePath = activeDocumentPath
      ? formatWorkspacePathForDisplay(
          activeDocumentAbsolutePath ??
            (backend?.info.projectPath
              ? joinPath(backend.info.projectPath, activeDocumentPath)
              : requestedPathState.rawPath),
        )
      : null;

    document.title = isPreviewRoute
      ? "Roughdraft Preview"
      : isRoughdraftFlavoredMarkdownRoute
        ? "Roughdraft Flavored Markdown"
        : (workspaceTitlePath ?? "Roughdraft");
  }, [
    activeDocumentPath,
    activeDocumentAbsolutePath,
    backend,
    isRoughdraftFlavoredMarkdownRoute,
    isPreviewRoute,
    requestedPathState.rawPath,
  ]);

  const handleSaveDocument = useCallback(
    async (id: string, content: string, overwrite = false) => {
      const currentBackend = backendRef.current;
      const absolutePath = activeDocumentAbsolutePathRef.current;
      if (!activeDocumentPath || !currentBackend) return;
      const expectedVersion =
        !overwrite && documentPageRef.current?.id === id
          ? documentPageRef.current.version
          : undefined;
      const stillActive = () =>
        backendRef.current === currentBackend &&
        activeDocumentAbsolutePathRef.current === absolutePath;

      const write = { path: absolutePath, completion: Promise.resolve() };
      write.completion = (async () => {
        try {
          const savedDocument = await currentBackend.saveMarkdownFile(
            activeDocumentPath,
            content,
            expectedVersion,
          );
          if (!stillActive()) return;

          const firstLine = content.split("\n")[0] || "";
          const fallbackTitle = id.split("/").at(-1) || id;
          const nextDocument = savedDocument ?? {
            id,
            content,
            title: firstLine.replace(/^#*\s*/, "") || fallbackTitle,
            version: expectedVersion,
          };

          // Acknowledging an older save must not replace the newer local draft.
          applyDocumentPage(nextDocument, false);
          refreshActiveOpenFile(nextDocument);
          documentDirtyRef.current =
            documentDraftContentRef.current !== nextDocument.content;
        } catch (error) {
          if (stillActive() && error instanceof MarkdownFileConflictError) {
            setDocumentDiskChangeState("conflict");
          }
          throw error;
        } finally {
          if (documentWriteRef.current === write)
            documentWriteRef.current = null;
        }
      })();
      documentWriteRef.current = write;
      await write.completion;
    },
    [
      activeDocumentPath,
      applyDocumentPage,
      refreshActiveOpenFile,
      setDocumentDiskChangeState,
    ],
  );

  const handleDocumentDirtyStateChange = useCallback((isDirty: boolean) => {
    documentDirtyRef.current = isDirty;
  }, []);

  const handleDocumentSaveStateChange = useCallback(
    (state: DocumentSaveState) => {
      documentSaveStateRef.current = state;
      setDocumentSaveState(state);
    },
    [],
  );

  const handleDocumentLocalContentChange = useCallback((markdown: string) => {
    documentDraftContentRef.current = markdown;
  }, []);

  const handleDocumentSaveControllerChange = useCallback(
    (controller: DocumentSaveController | null) => {
      documentSaveControllerRef.current = controller;
    },
    [],
  );

  const handleDocumentViewControllerChange = useCallback(
    (controller: DocumentViewController | null) => {
      documentViewControllerRef.current = controller;
    },
    [],
  );

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (
        !shouldWarnBeforeUnload({
          activeDocumentPath: activeDocumentPathRef.current,
          isDirty: documentDirtyRef.current,
          saveState: documentSaveStateRef.current,
          diskChangeState: documentDiskChangeState,
        })
      ) {
        return;
      }

      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [documentDiskChangeState]);

  useEffect(() => {
    const desktop = window.roughdraftDesktop;
    if (!desktop?.onPrepareClose) return;

    const unsubscribe = desktop.onPrepareClose(async () => {
      if (
        loadingRef.current ||
        fileSwitchPendingRef.current ||
        documentResolutionRef.current ||
        diskChangeStateBlocksFileSwitch(documentDiskChangeStateRef.current)
      ) {
        return false;
      }

      const activePath = activeDocumentAbsolutePathRef.current;
      let flushed = false;
      if (activeDocumentPathRef.current) {
        const controller = documentSaveControllerRef.current;
        if (!controller) return false;
        try {
          const result = await controller.flushSave();
          if (result.status !== "saved") return false;
          flushed = true;
        } catch (error) {
          console.error("Failed to save before closing the window:", error);
          return false;
        }
      }

      // A flushed save is final; the save-state refs follow it only on the
      // next render, so a close straight after a save would otherwise read
      // "saving" and refuse.
      if (
        diskChangeStateBlocksFileSwitch(documentDiskChangeStateRef.current) ||
        (!flushed &&
          (documentDirtyRef.current ||
            documentSaveStateRef.current !== "saved"))
      ) {
        return false;
      }

      captureCurrentDocumentView(Date.now(), false);
      const currentFiles = openFilesRef.current;
      if (
        backendRef.current?.info.kind === "local-files" &&
        activePath &&
        currentFiles.some((file) => file.path === activePath)
      ) {
        writeOpenFileSession(openFileSessionStorage, {
          activePath,
          files: currentFiles,
          viewStates: documentViewStatesRef.current,
        });
      }
      reportDesktopOpenDocuments(currentFiles.map((file) => file.path));
      return true;
    });
    setDesktopCloseListenerReady(true);
    return unsubscribe;
  }, [
    captureCurrentDocumentView,
    openFileSessionStorage,
    reportDesktopOpenDocuments,
  ]);

  useEffect(() => {
    const desktop = window.roughdraftDesktop;
    if (
      !desktop?.ready ||
      desktopReadySentRef.current ||
      !desktopOpenListenerReady ||
      !desktopCloseListenerReady ||
      desktopSessionPaths === null ||
      loading ||
      fileSwitchPending
    ) {
      return;
    }
    reportDesktopOpenDocuments(openFilesRef.current.map((file) => file.path));
    desktopReadySentRef.current = true;
    desktop.ready();
  }, [
    desktopCloseListenerReady,
    desktopOpenListenerReady,
    desktopSessionPaths,
    fileSwitchPending,
    loading,
    reportDesktopOpenDocuments,
  ]);

  const handleReloadDocumentFromDisk = useCallback(async () => {
    const currentBackend = backendRef.current;
    const currentPath = activeDocumentPathRef.current;
    const absolutePath = activeDocumentAbsolutePathRef.current;
    const projectPath = currentBackend?.info.projectPath;
    if (!currentBackend || !currentPath) return;

    if (documentResolutionRef.current || documentWriteRef.current) return;
    documentResolutionRef.current = true;
    setDocumentResolutionPending(true);
    try {
      const draftBeforeRead = documentDraftContentRef.current;
      const result = await fetchDocumentFromDisk(currentBackend, currentPath);
      if (
        currentBackend !== backendRef.current ||
        currentPath !== activeDocumentPathRef.current ||
        absolutePath !== activeDocumentAbsolutePathRef.current ||
        projectPath !== currentBackend.info.projectPath
      )
        return;
      if (documentDraftContentRef.current !== draftBeforeRead) {
        setDocumentDiskChangeState("changed");
        return;
      }
      if (result.status === "missing") {
        setDocumentDiskChangeState("missing");
        return;
      }
      if (result.status === "error") {
        console.error(
          "Failed to reload markdown file from disk:",
          result.error,
        );
        return;
      }

      const nextDocument = result.document;
      applyDocumentPage(nextDocument);
      refreshActiveOpenFile(nextDocument);
      documentDirtyRef.current = false;
      setDocumentDiskChangeState("clean");
      setDocumentForceResetKey(
        `${currentPath}:${nextDocument.version ?? Date.now()}`,
      );
    } finally {
      documentResolutionRef.current = false;
      setDocumentResolutionPending(false);
    }
  }, [applyDocumentPage, refreshActiveOpenFile, setDocumentDiskChangeState]);

  const handleKeepEditingWithoutAutosave = useCallback(() => {
    setDocumentDiskChangeState("paused");
  }, [setDocumentDiskChangeState]);

  const handleOverwriteDocumentOnDisk = useCallback(async () => {
    const currentPath = activeDocumentAbsolutePathRef.current;
    const currentDocument = documentPageRef.current;
    if (!currentPath || !currentDocument) return;
    if (documentResolutionRef.current || documentWriteRef.current) return;
    documentResolutionRef.current = true;
    setDocumentResolutionPending(true);
    try {
      const content =
        documentDraftContentRef.current ?? currentDocument.content;
      try {
        await handleSaveDocument(currentDocument.id, content, true);
      } catch (error) {
        console.error("Failed to write the draft to disk:", error);
        return;
      }
      if (activeDocumentAbsolutePathRef.current !== currentPath) return;
      setDocumentDiskChangeState("clean");
      if (documentDraftContentRef.current === content) {
        handleDocumentSaveStateChange("saved");
        setDocumentForceResetKey(
          `${currentPath}:${documentPageRef.current?.version ?? Date.now()}:overwrite`,
        );
      }
    } finally {
      documentResolutionRef.current = false;
      setDocumentResolutionPending(false);
    }
  }, [
    handleSaveDocument,
    handleDocumentSaveStateChange,
    setDocumentDiskChangeState,
  ]);

  const switchToOpenFileResult = useCallback(
    async (
      absolutePath: string,
      action: "switch" | "close" = "switch",
    ): Promise<"switched" | "blocked" | "unavailable"> => {
      if (absolutePath === activeDocumentAbsolutePathRef.current) {
        setMissingOpenFilePath(null);
        setOpenFiles((current) => markOpenFileRead(current, absolutePath));
        const currentViewState =
          captureCurrentDocumentView() ?? getViewStateForPath(absolutePath);
        requestDocumentViewRestore(absolutePath, currentViewState);
        return "switched";
      }

      if (
        fileSwitchPendingRef.current ||
        diskChangeStateBlocksFileSwitch(documentDiskChangeState)
      ) {
        return "blocked";
      }

      const target = getRequestedPathStateForPath(absolutePath);
      const currentBackend = backendRef.current;
      if (
        currentBackend?.info.kind !== "local-files" ||
        !target.projectPath ||
        !target.documentPath
      ) {
        return "blocked";
      }

      const previousProjectPath = currentBackend.info.projectPath;
      fileSwitchPendingRef.current = true;
      setFileSwitchPending(true);
      setFileSwitchError(null);

      try {
        const saveResult = await documentSaveControllerRef.current?.flushSave();
        if (saveResult && saveResult.status !== "saved") {
          setFileSwitchError(
            saveResult.status === "error"
              ? `The current file could not be saved, so it remains open.`
              : `Resolve the current file changes before ${action === "switch" ? "switching files" : "closing it"}.`,
          );
          return "blocked";
        }

        captureCurrentDocumentView();

        await currentBackend.openProject(target.projectPath);
        const nextDocument = await loadDocument(
          currentBackend,
          target.documentPath,
          absolutePath,
        );

        activeDocumentPathRef.current = target.documentPath;
        activeDocumentAbsolutePathRef.current = absolutePath;
        documentSaveStateRef.current = "saved";
        setDocumentSaveState("saved");
        setDocumentForceResetKey(
          `${absolutePath}:${nextDocument.version ?? Date.now()}:switch`,
        );
        syncRequestedPathInUrl(absolutePath);
        requestDocumentViewRestore(
          absolutePath,
          getViewStateForPath(absolutePath),
        );
        setMissingOpenFilePath(null);
        return "switched";
      } catch (error) {
        if (previousProjectPath) {
          try {
            await currentBackend.openProject(previousProjectPath);
          } catch (restoreError) {
            console.error(
              "Failed to restore the current Markdown project:",
              restoreError,
            );
            setFileSwitchError(
              "Could not restore the current file after the next file failed to open.",
            );
            return "blocked";
          }
        }
        console.error("Failed to switch markdown files:", error);
        if (error instanceof MarkdownFileNotFoundError) {
          forgetRecentDocument(absolutePath);
          // A user-initiated switch surfaces the missing file in the
          // document panel; the close flow prunes such candidates silently.
          if (action === "switch") {
            setFileSwitchError(null);
            setMissingOpenFilePath(absolutePath);
          }
          return "unavailable";
        }
        const fileName = getPathLeaf(absolutePath) ?? "that file";
        setFileSwitchError(
          error instanceof MarkdownFilePermissionError
            ? `Roughdraft isn't allowed to read ${fileName}. Quit and reopen Roughdraft; if that doesn't help, check the file's permissions.`
            : `Could not open ${fileName}. The current file is still open.`,
        );
        return "blocked";
      } finally {
        fileSwitchPendingRef.current = false;
        setFileSwitchPending(false);
      }
    },
    [
      captureCurrentDocumentView,
      documentDiskChangeState,
      forgetRecentDocument,
      getViewStateForPath,
      loadDocument,
      requestDocumentViewRestore,
    ],
  );

  // Activate the most recent open request once startup and any in-flight
  // switch have finished; in an idle session this fires on the next render,
  // i.e. immediately.
  useEffect(() => {
    if (!pendingOpenRequestPath || loading || fileSwitchPending) return;
    if (backend?.info.kind !== "local-files") return;
    const targetPath = pendingOpenRequestPath;
    // Only clear the request this run consumes; a newer request may already
    // have replaced it.
    setPendingOpenRequestPath((current) =>
      current === targetPath ? null : current,
    );
    void switchToOpenFileResult(targetPath).then((result) => {
      if (!pendingDesktopOpenClaimsRef.current.has(targetPath)) return;
      if (result !== "switched") {
        releasePendingDesktopOpenClaim(targetPath);
        return;
      }

      pendingDesktopOpenClaimsRef.current.delete(targetPath);
      reportDesktopOpenDocuments(openFilesRef.current.map((file) => file.path));
    });
  }, [
    pendingOpenRequestPath,
    loading,
    fileSwitchPending,
    backend,
    releasePendingDesktopOpenClaim,
    reportDesktopOpenDocuments,
    switchToOpenFileResult,
  ]);

  const switchToOpenFile = useCallback(
    async (absolutePath: string) =>
      (await switchToOpenFileResult(absolutePath)) === "switched",
    [switchToOpenFileResult],
  );

  const pruneOpenFileSessionEntries = useCallback(
    (paths: string[]) => {
      const removedPaths = new Set(paths);
      openFilesRef.current = openFilesRef.current.filter(
        (file) => !removedPaths.has(file.path),
      );
      reportDesktopOpenDocuments(openFilesRef.current.map((file) => file.path));
      setOpenFiles((files) =>
        files.filter((file) => !removedPaths.has(file.path)),
      );

      const nextViewStates = new Map(documentViewStatesRef.current);
      for (const path of removedPaths) nextViewStates.delete(path);
      documentViewStatesRef.current = nextViewStates;
      setDocumentViewStates(nextViewStates);
    },
    [reportDesktopOpenDocuments],
  );

  const closeMissingOpenFile = useCallback(() => {
    if (!missingOpenFilePath) return;
    pruneOpenFileSessionEntries([missingOpenFilePath]);
    setMissingOpenFilePath(null);
  }, [missingOpenFilePath, pruneOpenFileSessionEntries]);

  const locateMissingOpenFile = useCallback(async () => {
    const locate = window.roughdraftDesktop?.locateMarkdownFile;
    if (!missingOpenFilePath || !locate) return;

    let chosenPath: string | null = null;
    try {
      chosenPath = await locate();
    } catch (error) {
      console.error("Failed to locate the Markdown file:", error);
      return;
    }
    if (!chosenPath) return;

    const claim = await claimDesktopDocument(chosenPath);
    if (!claim || claim.status === "focused-existing") return;

    pendingDesktopOpenClaimsRef.current.add(claim.path);
    pruneOpenFileSessionEntries([missingOpenFilePath]);
    setMissingOpenFilePath(null);
    setOpenFiles((current) =>
      upsertOpenFile(current, {
        path: claim.path,
        modifiedAt: 0,
        openedAt: Date.now(),
        unread: true,
      }),
    );
    setPendingOpenRequestPath(claim.path);
  }, [claimDesktopDocument, missingOpenFilePath, pruneOpenFileSessionEntries]);

  // `onClosing` runs once the closing file has been saved and the view has
  // moved on, or just before leaving for the start page when it was the last
  // open file; returning false there keeps that last file open.
  const closeActiveOpenFile = useCallback(
    async (onClosing?: () => Promise<boolean>): Promise<boolean> => {
      const closingPath = activeDocumentAbsolutePathRef.current;
      const currentFiles = openFilesRef.current;
      if (
        !closingPath ||
        !currentFiles.some((file) => file.path === closingPath) ||
        fileSwitchPendingRef.current ||
        diskChangeStateBlocksFileSwitch(documentDiskChangeState)
      ) {
        return false;
      }

      const unavailablePaths: string[] = [];
      const closeCandidates = getOpenFileCloseCandidates(
        currentFiles,
        closingPath,
      );
      for (const candidatePath of closeCandidates) {
        const result = await switchToOpenFileResult(candidatePath, "close");
        if (result === "blocked") return false;
        if (result === "unavailable") {
          unavailablePaths.push(candidatePath);
          continue;
        }

        pruneOpenFileSessionEntries([closingPath, ...unavailablePaths]);
        setFileSwitcherOpen(false);
        await onClosing?.();
        return true;
      }

      if (closeCandidates.length === 0) {
        fileSwitchPendingRef.current = true;
        setFileSwitchPending(true);
        setFileSwitchError(null);

        try {
          const saveResult =
            await documentSaveControllerRef.current?.flushSave();
          if (saveResult && saveResult.status !== "saved") {
            setFileSwitchError(
              saveResult.status === "error"
                ? "Could not close the file because it could not be saved."
                : "Resolve the current file changes before closing it.",
            );
            return false;
          }
        } catch (error) {
          console.error("Failed to save the closing Markdown file:", error);
          setFileSwitchError(
            "Could not close the file because it could not be saved.",
          );
          return false;
        } finally {
          fileSwitchPendingRef.current = false;
          setFileSwitchPending(false);
        }
      }

      if (onClosing && !(await onClosing())) return false;

      pruneOpenFileSessionEntries([closingPath, ...unavailablePaths]);
      activeDocumentPathRef.current = null;
      activeDocumentAbsolutePathRef.current = null;
      setActiveDocumentPath(null);
      setActiveDocumentAbsolutePath(null);
      documentPageRef.current = null;
      setDocumentPage(null);
      clearOpenFileSession(openFileSessionStorage);
      setFileSwitcherOpen(false);
      window.location.assign("/");
      return true;
    },
    [
      documentDiskChangeState,
      openFileSessionStorage,
      pruneOpenFileSessionEntries,
      switchToOpenFileResult,
    ],
  );

  const closeAllOpenFiles = useCallback(async (): Promise<boolean> => {
    const currentFiles = openFilesRef.current;
    if (currentFiles.length === 0 || fileSwitchPendingRef.current) return false;

    if (documentDiskChangeState !== "clean") {
      setCloseAllError(
        "Resolve the current file changes before closing all documents.",
      );
      return false;
    }

    fileSwitchPendingRef.current = true;
    setFileSwitchPending(true);
    setCloseAllError(null);

    try {
      const saveResult = await documentSaveControllerRef.current?.flushSave();
      if (saveResult && saveResult.status !== "saved") {
        setCloseAllError(
          saveResult.status === "error"
            ? "The current file could not be saved, so the documents remain open."
            : "Resolve the current file changes before closing all documents.",
        );
        return false;
      }
    } catch (error) {
      console.error("Failed to save before closing all Markdown files:", error);
      setCloseAllError(
        "The current file could not be saved, so the documents remain open.",
      );
      return false;
    } finally {
      fileSwitchPendingRef.current = false;
      setFileSwitchPending(false);
    }

    pruneOpenFileSessionEntries(currentFiles.map((file) => file.path));
    activeDocumentPathRef.current = null;
    activeDocumentAbsolutePathRef.current = null;
    setActiveDocumentPath(null);
    setActiveDocumentAbsolutePath(null);
    documentPageRef.current = null;
    setDocumentPage(null);
    clearOpenFileSession(openFileSessionStorage);
    setFileSwitcherOpen(false);
    setCloseAllConfirmationOpen(false);
    window.location.assign("/");
    return true;
  }, [
    documentDiskChangeState,
    openFileSessionStorage,
    pruneOpenFileSessionEntries,
  ]);

  useEffect(() => {
    if (backend?.info.kind !== "local-files" || openFiles.length === 0) return;

    const handleFileNavigationShortcut = (event: KeyboardEvent) => {
      if (isToggleOpenFileSidebarShortcut(event)) {
        event.preventDefault();
        event.stopPropagation();
        if (
          document.activeElement instanceof Element &&
          (document.activeElement.closest("#open-file-sidebar") ||
            document.activeElement.closest(
              "[data-open-file-sidebar-context-menu]",
            ))
        ) {
          document
            .getElementById("document-sidebar-toggle")
            ?.focus({ preventScroll: true });
        }
        setOpenFileSidebarVisible((visible) => !visible);
        return;
      }

      if (isCloseAllOpenFilesShortcut(event)) {
        event.preventDefault();
        event.stopPropagation();
        setCloseAllError(null);
        setCloseAllConfirmationOpen(true);
        return;
      }

      if (isCloseOpenFileShortcut(event)) {
        event.preventDefault();
        event.stopPropagation();
        if (missingOpenFilePath) {
          closeMissingOpenFile();
        } else {
          void closeActiveOpenFile();
        }
        return;
      }

      if (isOpenFileSwitcherShortcut(event)) {
        event.preventDefault();
        event.stopPropagation();
        setFileSwitcherOpen(true);
        return;
      }

      const step = getOpenFileStepShortcut(event);
      if (step) {
        event.preventDefault();
        event.stopPropagation();
        const targetPath = getSteppedOpenFilePath(
          openFiles,
          missingOpenFilePath ?? activeDocumentAbsolutePathRef.current,
          step,
        );
        if (targetPath) void switchToOpenFile(targetPath);
        return;
      }

      const shortcut = getOpenFileShortcut(event, openFiles.length);
      if (!shortcut) return;

      const target = openFiles[shortcut.index];
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      void switchToOpenFile(target.path);
    };

    window.addEventListener("keydown", handleFileNavigationShortcut, {
      capture: true,
    });
    return () =>
      window.removeEventListener("keydown", handleFileNavigationShortcut, {
        capture: true,
      });
  }, [
    backend?.info.kind,
    closeActiveOpenFile,
    closeMissingOpenFile,
    missingOpenFilePath,
    openFiles,
    switchToOpenFile,
  ]);

  useEffect(() => {
    if (!backend?.watchMarkdownFile || !activeDocumentPath) return;

    let disposed = false;
    let latestRead = 0;
    const watchedBackend = backend;
    const watchedProjectPath = backend.info.projectPath;
    const watchedAbsolutePath = activeDocumentAbsolutePath;
    const stopWatching = backend.watchMarkdownFile(
      activeDocumentPath,
      (event) => {
        if (disposed || event.path !== activeDocumentPath) return;
        const read = ++latestRead;
        const stillWatchingActiveFile = () =>
          !disposed &&
          read === latestRead &&
          backendRef.current === watchedBackend &&
          watchedBackend.info.projectPath === watchedProjectPath &&
          activeDocumentAbsolutePathRef.current === watchedAbsolutePath;

        void (async () => {
          while (stillWatchingActiveFile()) {
            // The watcher can see our write before its HTTP response arrives.
            // Wait for its acknowledgement before classifying the disk content.
            const write = documentWriteRef.current;
            if (write?.path === watchedAbsolutePath) {
              await write.completion.catch(() => {});
              continue;
            }
            if (documentDiskChangeStateRef.current === "paused" && event.exists)
              return;
            const versionBeforeRead = documentPageRef.current?.version;
            const result = await fetchDocumentFromDisk(
              watchedBackend,
              activeDocumentPath,
            );
            if (!stillWatchingActiveFile()) return;
            if (
              documentWriteRef.current?.path === watchedAbsolutePath ||
              documentPageRef.current?.version !== versionBeforeRead
            ) {
              continue;
            }
            if (result.status === "error") {
              console.error(
                "Failed to reload changed markdown file:",
                result.error,
              );
              return;
            }
            const nextDocument =
              result.status === "loaded" ? result.document : null;
            const action = resolveDiskWatchEventAction({
              event: {
                path: activeDocumentPath,
                exists: !!nextDocument,
                version: nextDocument?.version ?? null,
              },
              currentVersion: documentPageRef.current?.version,
              diskChangeState: documentDiskChangeStateRef.current,
              isDirty: documentDirtyRef.current,
            });
            if (action === "ignore") return;
            if (action === "missing") {
              setDocumentDiskChangeState("missing");
              return;
            }
            if (!nextDocument) return;
            if (nextDocument.content === documentPageRef.current?.content) {
              // A metadata-only update must not touch a newer local draft.
              applyDocumentPage(nextDocument, false);
              refreshActiveOpenFile(nextDocument);
              return;
            }
            if (
              action === "mark-changed" ||
              documentDiskChangeStateRef.current === "conflict" ||
              documentDiskChangeStateRef.current === "changed"
            ) {
              if (documentDiskChangeStateRef.current !== "conflict") {
                setDocumentDiskChangeState("changed");
              }
              return;
            }
            applyDocumentPage(nextDocument);
            refreshActiveOpenFile(nextDocument);
            setDocumentDiskChangeState("clean");
            return;
          }
        })();
      },
    );

    return () => {
      disposed = true;
      stopWatching();
    };
  }, [
    activeDocumentAbsolutePath,
    activeDocumentPath,
    applyDocumentPage,
    backend,
    refreshActiveOpenFile,
    setDocumentDiskChangeState,
  ]);

  const handleDocumentEditorViewModeChange = useCallback(
    (nextMode: DocumentEditorViewMode) => {
      setDocumentEditorViewMode((current) => {
        if (nextMode === current) return current;
        window.history.replaceState(
          null,
          "",
          buildLocationForDocumentEditorViewMode(nextMode),
        );
        return nextMode;
      });
    },
    [],
  );

  const openClaimedFile = useCallback(
    (path: string, modifiedAt: number) => {
      const activePath = activeDocumentAbsolutePathRef.current;
      if (openFilesRef.current.some((file) => file.path === path)) {
        void switchToOpenFile(path);
        return;
      }
      if (
        !shouldHandleOpenRequestInSession(
          backendRef.current?.info.kind,
          activePath,
        )
      ) {
        const nextUrl = new URL(window.location.origin);
        nextUrl.searchParams.set("path", path);
        window.location.assign(nextUrl.href);
        return;
      }
      setOpenFiles((current) =>
        upsertOpenFile(current, {
          path,
          modifiedAt,
          openedAt: Date.now(),
          unread: true,
        }),
      );
      setPendingOpenRequestPath(path);
    },
    [switchToOpenFile],
  );

  const claimAndOpenFile = useCallback(
    async (path: string, modifiedAt: number) => {
      const wasAlreadyOpen = openFilesRef.current.some(
        (file) => file.path === path,
      );
      const claim = await claimDesktopDocument(path);
      if (!claim || claim.status === "focused-existing") return;
      if (!wasAlreadyOpen) {
        pendingDesktopOpenClaimsRef.current.add(claim.path);
      }
      openClaimedFile(claim.path, modifiedAt);
    },
    [claimDesktopDocument, openClaimedFile],
  );

  const handleOpenRecentDocument = useCallback(
    (path: string) => {
      if (window.roughdraftDesktop?.claimDocument) {
        const modifiedAt =
          recentDocumentsRef.current.find((document) => document.path === path)
            ?.modifiedAt ?? 0;
        void claimAndOpenFile(path, modifiedAt);
        return;
      }
      const nextUrl = new URL(window.location.origin);
      nextUrl.searchParams.set("path", path);
      window.location.assign(nextUrl.href);
    },
    [claimAndOpenFile],
  );

  const fileBrowser = useFileBrowser({
    enabled: backend?.info.kind === "local-files",
    activePath: activeDocumentAbsolutePath,
  });
  const {
    status: documentGitHubStatus,
    checkedGitHub: documentGitHubChecked,
    replace: replaceGitHubStatus,
  } = useGitHubFile({
    enabled: backend?.info.kind === "local-files",
    path: activeDocumentAbsolutePath,
    saved: documentSaveState === "saved",
  });

  const commitAndPushActiveDocument =
    useCallback(async (): Promise<CommitAndPushResult> => {
      const path = activeDocumentAbsolutePathRef.current;
      if (!path) {
        return { ok: false, error: "No file is open.", status: null };
      }
      const blocked = {
        ok: false as const,
        error: "Resolve the changes on disk before pushing.",
        status: null,
      };
      if (diskChangeStateBlocksFileSwitch(documentDiskChangeStateRef.current)) {
        return blocked;
      }
      const saveResult = await documentSaveControllerRef.current?.flushSave();
      if (saveResult?.status === "error") {
        return {
          ok: false,
          error: "The file couldn't be saved, so nothing was pushed.",
          status: null,
        };
      }
      if (saveResult?.status === "blocked") return blocked;

      const result = await commitAndPushFile(path);
      if (result.status) replaceGitHubStatus(path, result.status);
      return result;
    }, [replaceGitHubStatus]);

  const [gitHubUpdate, setGitHubUpdate] = useState<{
    path: string;
    mode: GitHubUpdateMode;
    pending: boolean;
    error: string | null;
  } | null>(null);
  const [gitHubUpdatedNotice, setGitHubUpdatedNotice] = useState<{
    path: string;
    changes: GitHubRemoteChanges | null;
  } | null>(null);
  // "Not now" hides the banner until GitHub's branch moves again.
  const [dismissedGitHubUpdate, setDismissedGitHubUpdate] = useState<{
    path: string;
    head: string;
  } | null>(null);
  const [gitHubChangeMarkRequest, setGitHubChangeMarkRequest] = useState<{
    path: string;
    requestedAt: number;
  } | null>(null);
  const gitHubUpdatePendingRef = useRef(false);
  // Each GitHub version is updated to automatically at most once per file,
  // so a refused update is not retried on every focus.
  const autoUpdateAttemptsRef = useRef(new Set<string>());

  // biome-ignore lint/correctness/useExhaustiveDependencies: clears per-file notices when the file changes
  useEffect(() => {
    setGitHubUpdatedNotice(null);
    setGitHubChangeMarkRequest(null);
  }, [activeDocumentAbsolutePath]);

  useEffect(() => {
    if (!gitHubUpdatedNotice) return;
    const timer = window.setTimeout(
      () => setGitHubUpdatedNotice(null),
      GITHUB_UPDATED_NOTICE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [gitHubUpdatedNotice]);

  const updateActiveDocumentFromGitHub = useCallback(
    async (mode: GitHubUpdateMode) => {
      const path = activeDocumentAbsolutePathRef.current;
      if (!path || gitHubUpdatePendingRef.current) return;
      const refuse = (error: string) =>
        setGitHubUpdate({ path, mode, pending: false, error });
      if (diskChangeStateBlocksFileSwitch(documentDiskChangeStateRef.current)) {
        if (mode === "manual") {
          refuse("Resolve the changes on disk before updating.");
        }
        return;
      }
      if (mode === "manual") {
        const saveResult = await documentSaveControllerRef.current?.flushSave();
        if (saveResult?.status === "error") {
          refuse("The file couldn't be saved, so it wasn't updated.");
          return;
        }
        if (saveResult?.status === "blocked") {
          refuse("Resolve the changes on disk before updating.");
          return;
        }
      }

      gitHubUpdatePendingRef.current = true;
      setGitHubUpdate({ path, mode, pending: true, error: null });
      setGitHubChangeMarkRequest({ path, requestedAt: Date.now() });
      const result = await updateFileFromGitHub(path, mode);
      gitHubUpdatePendingRef.current = false;
      if (result.status) replaceGitHubStatus(path, result.status);
      if (result.ok && result.updated) {
        setGitHubUpdate(null);
        setGitHubUpdatedNotice({ path, changes: result.changes });
        return;
      }
      setGitHubChangeMarkRequest(null);
      // An automatic update that can't go ahead leaves the banner to ask.
      setGitHubUpdate(
        result.ok || mode === "auto"
          ? null
          : { path, mode, pending: false, error: result.error },
      );
    },
    [replaceGitHubStatus],
  );

  // GitHub's newer version replaces an unchanged copy without asking, but
  // only right after opening the file or refocusing the window.
  useEffect(() => {
    const path = activeDocumentAbsolutePath;
    const status = documentGitHubStatus;
    if (!path || !documentGitHubChecked || !status?.remote) return;
    if (!canUpdateAutomatically(status)) return;
    if (documentSaveState !== "saved" || documentDirtyRef.current) return;
    if (diskChangeStateBlocksFileSwitch(documentDiskChangeState)) return;
    const attempt = `${path}\0${status.remote.head}`;
    if (autoUpdateAttemptsRef.current.has(attempt)) return;
    autoUpdateAttemptsRef.current.add(attempt);
    void updateActiveDocumentFromGitHub("auto");
  }, [
    activeDocumentAbsolutePath,
    documentGitHubStatus,
    documentGitHubChecked,
    documentSaveState,
    documentDiskChangeState,
    updateActiveDocumentFromGitHub,
  ]);

  const gitHubChangeMarkContext = useMemo(
    () =>
      gitHubChangeMarkRequest &&
      gitHubChangeMarkRequest.path === activeDocumentAbsolutePath
        ? { requestedAt: gitHubChangeMarkRequest.requestedAt }
        : null,
    [gitHubChangeMarkRequest, activeDocumentAbsolutePath],
  );

  // A file chosen in the browser behaves like an explicit open request:
  // it joins the open list and becomes active unless the switch is blocked,
  // in which case it waits there unread.
  const openFileFromBrowser = useCallback(
    (path: string, modifiedAt: number) => {
      if (window.roughdraftDesktop?.claimDocument) {
        void claimAndOpenFile(path, modifiedAt);
        return;
      }
      openClaimedFile(path, modifiedAt);
    },
    [claimAndOpenFile, openClaimedFile],
  );

  const copyPathToClipboard = useCallback(async (path: string) => {
    try {
      await navigator.clipboard.writeText(path);
    } catch (error) {
      console.error("Failed to copy document path:", error);
    }
  }, []);

  const moveFileToTrash = useCallback(
    async (path: string) => {
      setFileSwitchError(null);
      const trash = async () => {
        try {
          const response = await fetch("/api/markdown-file/trash", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path }),
          });
          if (!response.ok) {
            const body = (await response.json().catch(() => null)) as {
              error?: string;
            } | null;
            throw new Error(
              body?.error ??
                `Couldn't move ${getPathLeaf(path) ?? "the file"} to the Trash.`,
            );
          }
        } catch (error) {
          console.error("Failed to move a Markdown file to the Trash:", error);
          setFileSwitchError(
            error instanceof Error
              ? error.message
              : `Couldn't move ${getPathLeaf(path) ?? "the file"} to the Trash.`,
          );
          return false;
        }
        forgetRecentDocument(path);
        fileBrowser.refresh();
        return true;
      };

      // The active file is closed first, so no pending save or autosave can
      // write it back after it has gone.
      if (
        path === activeDocumentAbsolutePathRef.current &&
        path !== missingOpenFilePath
      ) {
        await closeActiveOpenFile(trash);
        return;
      }
      if (!(await trash())) return;
      if (openFilesRef.current.some((file) => file.path === path)) {
        pruneOpenFileSessionEntries([path]);
      }
      if (path === missingOpenFilePath) setMissingOpenFilePath(null);
    },
    [
      closeActiveOpenFile,
      fileBrowser.refresh,
      forgetRecentDocument,
      missingOpenFilePath,
      pruneOpenFileSessionEntries,
    ],
  );

  // Moving a file to another window closes it here first, saving the active
  // file, so the two windows never edit it at once.
  const moveFileToWindow = useCallback(
    async (path: string, windowId: string | null) => {
      const moveDocument = window.roughdraftDesktop?.moveDocument;
      if (!moveDocument) return;
      setFileSwitchError(null);
      const move = async () => {
        try {
          if (await moveDocument(path, windowId)) return true;
        } catch (error) {
          console.error("Failed to move a Markdown file:", error);
        }
        setFileSwitchError(
          `Couldn't move ${getPathLeaf(path) ?? "the file"} to another window.`,
        );
        return false;
      };

      if (
        path === activeDocumentAbsolutePathRef.current &&
        path !== missingOpenFilePath
      ) {
        await closeActiveOpenFile(move);
        return;
      }
      if (!openFilesRef.current.some((file) => file.path === path)) return;
      pruneOpenFileSessionEntries([path]);
      if (path === missingOpenFilePath) setMissingOpenFilePath(null);
      await move();
    },
    [closeActiveOpenFile, missingOpenFilePath, pruneOpenFileSessionEntries],
  );
  const desktopWindowMoves = useMemo(() => {
    const desktop = window.roughdraftDesktop;
    const listOtherWindows = desktop?.listOtherWindows;
    if (!listOtherWindows || !desktop?.moveDocument) return undefined;
    return {
      listOtherWindows,
      onMove: (path: string, windowId: string | null) =>
        void moveFileToWindow(path, windowId),
    };
  }, [moveFileToWindow]);

  // Renaming the active file saves it first and reopens it under its new
  // name, so no pending save can recreate the old path.
  const renameFile = useCallback(
    async (path: string, name: string): Promise<string | null> => {
      const fileName = getPathLeaf(path) ?? "the file";
      const isActive =
        path === activeDocumentAbsolutePathRef.current &&
        path !== missingOpenFilePath;
      const currentBackend = backendRef.current;
      if (isActive) {
        if (
          fileSwitchPendingRef.current ||
          diskChangeStateBlocksFileSwitch(documentDiskChangeStateRef.current)
        ) {
          return "Resolve the current file changes before renaming it.";
        }
        fileSwitchPendingRef.current = true;
        setFileSwitchPending(true);
      }
      setFileSwitchError(null);
      let reservedPath: string | null = null;
      let renameCommitted = false;

      try {
        if (window.roughdraftDesktop?.claimDocument) {
          const separator = path.lastIndexOf("/");
          const proposedPath = `${path.slice(0, separator + 1)}${name.trim()}`;
          const claim = await claimDesktopDocument(proposedPath);
          if (!claim) return `Couldn't check whether ${name.trim()} is open.`;
          if (claim.status === "focused-existing") {
            return `${name.trim()} is already open in another Roughdraft window.`;
          }
          // A case-only rename can resolve to the source identity. That is not
          // a new reservation and must never release the source on failure.
          if (claim.path !== path) reservedPath = claim.path;
        }

        if (isActive) {
          const saveResult =
            await documentSaveControllerRef.current?.flushSave();
          if (saveResult && saveResult.status !== "saved") {
            return saveResult.status === "error"
              ? `${fileName} could not be saved, so it keeps its name.`
              : "Resolve the current file changes before renaming it.";
          }
          captureCurrentDocumentView();
        }

        let renamedPath: string;
        try {
          const response = await fetch("/api/markdown-file/rename", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path, name }),
          });
          const body = (await response.json().catch(() => null)) as {
            path?: unknown;
            error?: string;
          } | null;
          if (!response.ok || typeof body?.path !== "string") {
            return body?.error ?? `Couldn't rename ${fileName}.`;
          }
          renamedPath = body.path;
        } catch (error) {
          console.error("Failed to rename a Markdown file:", error);
          return `Couldn't rename ${fileName}.`;
        }
        if (renamedPath === path) return null;

        if (
          window.roughdraftDesktop?.claimDocument &&
          renamedPath !== reservedPath
        ) {
          const finalClaim = await claimDesktopDocument(renamedPath);
          if (!finalClaim || finalClaim.status === "focused-existing") {
            console.error(
              "The renamed Markdown path could not be claimed by this window.",
            );
          }
          if (reservedPath && reservedPath !== renamedPath) {
            window.roughdraftDesktop.releaseDocument(reservedPath);
            reservedPath = null;
          }
        }

        openFilesRef.current = renameOpenFile(
          openFilesRef.current,
          path,
          renamedPath,
        );
        setOpenFiles((current) => renameOpenFile(current, path, renamedPath));
        const viewState = documentViewStatesRef.current.get(path);
        if (viewState) {
          const nextStates = new Map(documentViewStatesRef.current);
          nextStates.delete(path);
          nextStates.set(renamedPath, viewState);
          documentViewStatesRef.current = nextStates;
          setDocumentViewStates(nextStates);
        }
        updateRecentDocuments((current) =>
          renameRecentDocument(current, path, renamedPath),
        );
        setPendingOpenRequestPath((current) =>
          current === path ? renamedPath : current,
        );
        fileBrowser.renamePinnedFile(path, renamedPath);
        fileBrowser.refresh();
        renameCommitted = true;

        if (!isActive || !currentBackend) return null;

        // Moving the active path first stops the old path's watcher from
        // reporting the file as missing.
        activeDocumentAbsolutePathRef.current = renamedPath;
        const target = getRequestedPathStateForPath(renamedPath);
        try {
          if (!target.projectPath || !target.documentPath) {
            throw new Error(`Unusable path: ${renamedPath}`);
          }
          await currentBackend.openProject(target.projectPath);
          const nextDocument = await loadDocument(
            currentBackend,
            target.documentPath,
            renamedPath,
          );
          activeDocumentPathRef.current = target.documentPath;
          documentSaveStateRef.current = "saved";
          setDocumentSaveState("saved");
          setDocumentForceResetKey(
            `${renamedPath}:${nextDocument.version ?? Date.now()}:rename`,
          );
          syncRequestedPathInUrl(renamedPath);
          requestDocumentViewRestore(
            renamedPath,
            getViewStateForPath(renamedPath),
          );
        } catch (error) {
          console.error("Failed to reopen a renamed Markdown file:", error);
          setActiveDocumentAbsolutePath(renamedPath);
          setDocumentDiskChangeState("missing");
          setFileSwitchError(
            `Renamed ${fileName} to ${getPathLeaf(renamedPath)}, but couldn't reopen it.`,
          );
        }
        return null;
      } finally {
        if (reservedPath && !renameCommitted) {
          window.roughdraftDesktop?.releaseDocument(reservedPath);
        }
        if (isActive) {
          fileSwitchPendingRef.current = false;
          setFileSwitchPending(false);
        }
      }
    },
    [
      captureCurrentDocumentView,
      claimDesktopDocument,
      fileBrowser.refresh,
      fileBrowser.renamePinnedFile,
      getViewStateForPath,
      loadDocument,
      missingOpenFilePath,
      requestDocumentViewRestore,
      setDocumentDiskChangeState,
      updateRecentDocuments,
    ],
  );

  const fileSwitchBlocked =
    fileSwitchPending ||
    diskChangeStateBlocksFileSwitch(documentDiskChangeState);
  const sidebarBrowseSection: SidebarBrowseSection = {
    content: (
      <FileBrowser
        project={fileBrowser.project}
        projectRootIsPinned={fileBrowser.projectRootIsPinned}
        pinnedRoots={fileBrowser.pinnedRoots}
        pinnedFiles={fileBrowser.preferences.pinnedFiles}
        newestFilePinFolders={fileBrowser.preferences.newestFilePins}
        newestFilePins={fileBrowser.newestFilePins}
        pins={fileBrowser.pins}
        projectPins={fileBrowser.preferences.projectPins}
        activePath={activeDocumentAbsolutePath}
        openPaths={new Set(openFiles.map((file) => file.path))}
        disabled={fileSwitchBlocked}
        isFolderOpen={fileBrowser.isFolderOpen}
        onToggleFolder={fileBrowser.toggleFolder}
        onOpenFile={openFileFromBrowser}
        onAddFolderToPinned={fileBrowser.pinFolder}
        onRemoveFolderFromPinned={fileBrowser.unpinFolder}
        onAddFileToPinned={fileBrowser.pinFile}
        onRemoveFileFromPinned={fileBrowser.unpinFile}
        onPinNewestFile={fileBrowser.pinNewestFile}
        onUnpinNewestFile={fileBrowser.unpinNewestFile}
        folderSortOrder={fileBrowser.folderSortOrder}
        onSetFolderSortOrder={fileBrowser.setFolderSortOrder}
        onPinToProject={fileBrowser.pinToProject}
        onUnpinFromProject={fileBrowser.unpinFromProject}
        onMoveToTrash={(path) => void moveFileToTrash(path)}
        onRename={setRenameTargetPath}
        onCopyPath={copyPathToClipboard}
      />
    ),
    openSectionHeight: fileBrowser.preferences.openSectionHeight,
    openSectionCollapsed: fileBrowser.preferences.openSectionCollapsed,
    browseSectionCollapsed: fileBrowser.preferences.browseSectionCollapsed,
    onOpenSectionHeightChange: fileBrowser.setOpenSectionHeight,
    onToggleOpenSection: fileBrowser.toggleOpenSection,
    onToggleBrowseSection: fileBrowser.toggleBrowseSection,
  };

  const renameFileDialog = (
    <RenameFileDialog
      path={renameTargetPath}
      onRename={renameFile}
      onClose={() => setRenameTargetPath(null)}
    />
  );

  if (loading) {
    return (
      <div
        className="h-screen bg-[#FCFCFC] dark:bg-background"
        aria-hidden="true"
      />
    );
  }

  if (isRoughdraftFlavoredMarkdownRoute) {
    return <RoughdraftFlavoredMarkdownPage />;
  }

  if (isPreviewRoute) {
    return <PreviewPage />;
  }

  if (isWelcomeRoute) {
    return (
      <Homepage message={<HomepageSubtitle />} updateStatus={updateStatus} />
    );
  }

  if (!requestedPathState.rawPath || loadError) {
    const recentDocumentsPage = (
      <RecentDocumentsPage
        documents={recentDocuments}
        error={loadError}
        onOpen={handleOpenRecentDocument}
        updateNotice={
          updateStatus ? <UpdateNotice updateStatus={updateStatus} /> : null
        }
      />
    );
    if (
      backend?.info.kind !== "local-files" ||
      (fileBrowser.preferences.pinnedFolders.length === 0 &&
        fileBrowser.preferences.pinnedFiles.length === 0 &&
        fileBrowser.preferences.newestFilePins.length === 0)
    ) {
      return recentDocumentsPage;
    }
    return (
      <div
        className="flex h-screen min-w-0 overflow-hidden bg-[#FCFCFC] dark:bg-background"
        style={{ "--roughdraft-sidebar-width": SIDEBAR_WIDTH } as CSSProperties}
      >
        <OpenFileSidebar
          files={[]}
          activePath={null}
          disabled={false}
          error={null}
          onSelect={handleOpenRecentDocument}
          onCopyPath={copyPathToClipboard}
          browse={sidebarBrowseSection}
        />
        {renameFileDialog}
        <div className="min-w-0 flex-1 overflow-y-auto">
          {recentDocumentsPage}
        </div>
      </div>
    );
  }

  const documentAbsolutePath =
    activeDocumentAbsolutePath ??
    (activeDocumentPath && backend?.info.projectPath
      ? joinPath(backend.info.projectPath, activeDocumentPath)
      : requestedPathState.rawPath);
  const documentFilenameLabel =
    getPathLeaf(documentAbsolutePath ?? activeDocumentPath) ?? "Untitled.md";

  const hasOpenFileSidebar =
    backend?.info.kind === "local-files" && openFiles.length > 0;
  const showOpenFileSidebar = hasOpenFileSidebar && openFileSidebarVisible;

  const gitHubPath = activeDocumentAbsolutePath;
  const gitHubUpdateForFile =
    gitHubUpdate && gitHubUpdate.path === gitHubPath ? gitHubUpdate : null;
  const documentGitHubControls =
    documentGitHubStatus && gitHubPath ? (
      <GitHubFileButtons
        key={`github:${gitHubPath}`}
        status={documentGitHubStatus}
        onCommitAndPush={commitAndPushActiveDocument}
        onUpdate={() => void updateActiveDocumentFromGitHub("manual")}
        updatePending={gitHubUpdateForFile?.pending ?? false}
      />
    ) : null;
  let documentGitHubBanner: ReactNode = null;
  if (gitHubUpdatedNotice && gitHubUpdatedNotice.path === gitHubPath) {
    const { title, detail } = updatedFromGitHubCopy(
      gitHubUpdatedNotice.changes,
      documentFilenameLabel,
      Date.now(),
    );
    documentGitHubBanner = (
      <GitHubUpdateBanner
        kind="updated"
        title={title}
        detail={detail}
        compareUrl={gitHubUpdatedNotice.changes?.compareUrl ?? null}
        onDismiss={() => setGitHubUpdatedNotice(null)}
      />
    );
  } else if (documentGitHubStatus?.remote && gitHubPath) {
    const copy = gitHubUpdateBannerCopy(
      documentGitHubStatus,
      documentFilenameLabel,
      Date.now(),
    );
    const head = documentGitHubStatus.remote.head;
    const dismissed =
      dismissedGitHubUpdate?.path === gitHubPath &&
      dismissedGitHubUpdate.head === head;
    const updatingAutomatically =
      gitHubUpdateForFile?.mode === "auto" && gitHubUpdateForFile.pending;
    if (
      copy &&
      !updatingAutomatically &&
      (!dismissed || gitHubUpdateForFile?.mode === "manual")
    ) {
      documentGitHubBanner = (
        <GitHubUpdateBanner
          kind="newer"
          copy={copy}
          compareUrl={documentGitHubStatus.remote.compareUrl}
          pending={gitHubUpdateForFile?.pending ?? false}
          error={gitHubUpdateForFile?.error ?? null}
          onUpdate={() => void updateActiveDocumentFromGitHub("manual")}
          onDismiss={() => {
            setDismissedGitHubUpdate({ path: gitHubPath, head });
            setGitHubUpdate(null);
          }}
        />
      );
    }
  }

  return (
    <main
      className="relative flex h-screen min-w-0 overflow-hidden bg-[#FCFCFC] text-slate-950 dark:bg-background dark:text-slate-50"
      style={
        showOpenFileSidebar
          ? ({ "--roughdraft-sidebar-width": SIDEBAR_WIDTH } as CSSProperties)
          : undefined
      }
    >
      {showOpenFileSidebar ? (
        <OpenFileSidebar
          files={openFiles}
          activePath={missingOpenFilePath ?? activeDocumentAbsolutePath}
          disabled={
            fileSwitchPending ||
            diskChangeStateBlocksFileSwitch(documentDiskChangeState)
          }
          error={fileSwitchError}
          onSelect={(path) => void switchToOpenFile(path)}
          onCopyPath={copyPathToClipboard}
          onMoveToTrash={(path) => void moveFileToTrash(path)}
          onRename={setRenameTargetPath}
          windowMoves={desktopWindowMoves}
          browse={sidebarBrowseSection}
          notice={
            updateStatus ? (
              <UpdateNotice updateStatus={updateStatus} compact />
            ) : null
          }
        />
      ) : null}
      {renameFileDialog}
      {hasOpenFileSidebar ? (
        <OpenFileSwitcher
          files={openFiles}
          activePath={activeDocumentAbsolutePath}
          disabled={
            fileSwitchPending ||
            diskChangeStateBlocksFileSwitch(documentDiskChangeState)
          }
          open={fileSwitcherOpen}
          onOpenChange={setFileSwitcherOpen}
          onSelect={switchToOpenFile}
        />
      ) : null}
      {hasOpenFileSidebar ? (
        <Dialog
          open={closeAllConfirmationOpen}
          onOpenChange={(open) => {
            if (fileSwitchPending) return;
            setCloseAllConfirmationOpen(open);
            if (!open) setCloseAllError(null);
          }}
        >
          <DialogContent
            data-testid="close-all-confirmation"
            initialFocus={closeAllButtonRef}
            role="alertdialog"
            showCloseButton={false}
          >
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void closeAllOpenFiles();
              }}
            >
              <DialogHeader>
                <DialogTitle>Are you sure?</DialogTitle>
                <DialogDescription>
                  Close all {openFiles.length} open documents? Your files will
                  stay on disk.
                </DialogDescription>
              </DialogHeader>
              {closeAllError ? (
                <p className="text-sm text-destructive" role="alert">
                  {closeAllError}
                </p>
              ) : null}
              <DialogFooter>
                <Button
                  className="h-11 px-4 sm:h-7 sm:px-2"
                  disabled={fileSwitchPending}
                  type="button"
                  variant="outline"
                  onClick={() => setCloseAllConfirmationOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  className="h-11 px-4 sm:h-7 sm:px-2"
                  disabled={fileSwitchPending}
                  ref={closeAllButtonRef}
                  type="submit"
                  variant="destructive"
                >
                  Close all
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <GitHubChangeMarkRequestContext.Provider
          value={gitHubChangeMarkContext}
        >
          <DocumentWorkspace
            documentPage={documentPage}
            activeDocumentPath={activeDocumentPath}
            documentCopyPath={documentAbsolutePath}
            documentGitHubControls={documentGitHubControls}
            documentGitHubBanner={documentGitHubBanner}
            documentFilenameLabel={documentFilenameLabel}
            documentEditorViewMode={documentEditorViewMode}
            onDocumentEditorViewModeChange={handleDocumentEditorViewModeChange}
            onSaveDocument={handleSaveDocument}
            onDocumentSaveStateChange={handleDocumentSaveStateChange}
            onDocumentDirtyStateChange={handleDocumentDirtyStateChange}
            onDocumentLocalContentChange={handleDocumentLocalContentChange}
            onSaveControllerChange={handleDocumentSaveControllerChange}
            onViewControllerChange={handleDocumentViewControllerChange}
            documentDiskChangeState={documentDiskChangeState}
            documentForceResetKey={documentForceResetKey}
            documentResolutionPending={documentResolutionPending}
            documentViewRestoreRequest={documentViewRestoreRequest}
            onReloadDocumentFromDisk={handleReloadDocumentFromDisk}
            onKeepEditingWithoutAutosave={handleKeepEditingWithoutAutosave}
            onOverwriteDocumentOnDisk={handleOverwriteDocumentOnDisk}
            backend={backend}
            documentSidebarAvailable={hasOpenFileSidebar}
            documentSidebarVisible={showOpenFileSidebar}
            onToggleDocumentSidebar={() =>
              setOpenFileSidebarVisible((visible) => !visible)
            }
            onMoveDocumentToTrash={
              backend?.info.kind === "local-files" && activeDocumentAbsolutePath
                ? () => moveFileToTrash(activeDocumentAbsolutePath)
                : undefined
            }
          />
        </GitHubChangeMarkRequestContext.Provider>
        {missingOpenFilePath ? (
          <MissingFilePanel
            path={missingOpenFilePath}
            disabled={fileSwitchPending}
            canLocate={Boolean(window.roughdraftDesktop?.locateMarkdownFile)}
            onLocate={() => void locateMissingOpenFile()}
            onClose={closeMissingOpenFile}
          />
        ) : null}
      </div>
    </main>
  );
}
