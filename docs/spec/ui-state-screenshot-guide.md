# Roughdraft UI State Screenshot Guide
This file is a reusable checklist for capturing Roughdraft's major UI states. It is meant to support periodic visual review, not to replace automated tests.
## Screenshot Folder Convention
Put each run in a timestamped directory:

```bash
mkdir -p .context/ui-state-screenshots/$(date +%Y%m%d-%H%M%S)
```

Use filenames that sort by product area, viewport, and state:

```text
01-home-desktop.png
01-home-mobile.png
02-home-install-dialog.png
03-home-workflow-stage-1.png
04-preview-rich-review-rail.png
```
## Starting The App
For route-only states, the Vite app is enough:

```bash
pnpm --filter @roughdraft/app dev -- --host 127.0.0.1 --port 5173
```

Useful URLs:

```text
http://127.0.0.1:5173/
http://127.0.0.1:5173/roughdraft-flavored-markdown
http://127.0.0.1:5173/preview
http://127.0.0.1:5173/preview?editor=code
http://127.0.0.1:5173/preview?editor=rich-text
```

For local file backend states, use the worktree-specific CLI wrapper:

```bash
worktree_root="$(git rev-parse --show-toplevel)"
worktree_name="$(basename "$worktree_root")"
roughdraft_cmd="roughdraft-dev-$worktree_name"

command -v "$roughdraft_cmd" >/dev/null || pnpm dev:install-cli
"$roughdraft_cmd" start
"$roughdraft_cmd" open "$worktree_root/.context/ui-state-fixtures/review.md" --print-url --no-open
```
## Fixture Documents
Create these under `.context/ui-state-fixtures/` when a capture run needs stable local-file states.
### Plain Document
```markdown
# Plain document
Paragraph with **bold**, [link](https://example.com), `inline code`.

- [ ] Task
- [x] Done

| Area | Status |
| --- | --- |
| Intro | Draft |
```
### Review Document
```markdown
# Review document {==Select this sentence==}{>>Root comment<<}{#root} This sentence includes {++clearer wording++}{#s1}. Replace {~~old phrase~>new phrase~~}{#s2} and remove {--dead text--}{#s3}.

---
comments:
  root:
    by: Nora
    at: "2026-04-28T12:00:00.000Z"
  child:
    body: Nested reply
    by: AI
    at: "2026-04-28T12:01:00.000Z"
    re: root
  c1:
    body: Looks good.
    by: Nora
    at: "2026-04-28T12:03:00.000Z"
    re: s1
suggestions:
  s1:
    by: AI
    at: "2026-04-28T12:02:00.000Z"
  s2:
    by: AI
    at: "2026-04-28T12:04:00.000Z"
  s3:
    by: AI
    at: "2026-04-28T12:05:00.000Z"
```
### Fenced CriticMarkup Document
```markdown
# Fenced examples This page should not show a review rail just because examples appear inside code fences. ```text {==example==}{>>comment<<}{#c1} {++inserted++} {--deleted--} {~~old~>new~~} ```
```
## Capture Matrix
For live-refresh checks, use a long document and place the caret in a paragraph well below the top. Insert text above and below that paragraph from disk. Capture before and after: the same text should remain under the caret at the same viewport height, typing focus should remain in the editor, and Undo should still undo the user's edit. Repeat with Find open. With unsaved local typing, verify the external change instead raises the existing conflict notice without replacing the draft.

During a delayed Reload or Overwrite request, all conflict-resolution buttons are disabled. Editing remains available; typing during the request must survive its response.

| Area | State | How to reach it | Useful selectors | Notes |
| --- | --- | --- | --- | --- |
| App shell | Initial loading | Load any route and capture before backend initialization completes, usually with a route/mock delay | none | Transient; easiest in a mocked route or component harness. |
| Homepage | Desktop | `/` at desktop viewport | `homepage-workflow-storyboard` | Capture first viewport and a lower scroll position where the storyboard is active. |
| Homepage | Mobile | `/` at mobile viewport | `homepage-workflow-storyboard`, `homepage-workflow-scene-list` | Sticky visual is hidden until the workflow heading has scrolled past. |
| Homepage | Install dialog | Click the install CTA | Base UI dialog content | Include the terminal command and close affordance. |
| Homepage | Workflow stage 1 | Scroll storyboard to first scene | `homepage-workflow-terminal`, `homepage-workflow-scene` | User request visible; agent work and popup are hidden. |
| Homepage | Workflow stage 2 | Scroll to second scene | `homepage-workflow-agent-work` | Agent work becomes visible. |
| Homepage | Workflow stage 3 | Scroll to third scene | `homepage-workflow-terminal-command`, `homepage-workflow-popup` | Roughdraft command and document popup are visible. |
| Homepage | Workflow stage 4 | Scroll to fourth scene | `homepage-workflow-review-rail`, `homepage-workflow-comment-highlight` | User feedback appears in the document/review rail. |
| Homepage | Workflow stage 5 | Scroll to fifth scene | `homepage-workflow-close-button` | Close-document button is visible. |
| Homepage | Workflow stage 6 | Scroll to final scene | `homepage-workflow-agent-follow-up` | The request to read Roughdraft comments and the incorporated plan are visible; close button is hidden. |
| Homepage and sidebar | Update notice | Mock `/api/update-status` with a newer `latestVersion` and a `releaseUrl`, then mock `/api/update-progress` as running, then as failed | `update-notice`, `update-notice-button`, `update-notice-release-link`, `update-notice-progress`, `update-notice-error` | Capture the card on the homepage and the compact version above the sidebar's shortcut hints. After **Update**: the spinner with the current step and "Roughdraft will close and reopen when it's ready". On failure: the red reason with **Try again**. |
| RFM guide | Default page | `/roughdraft-flavored-markdown` | `rfm-source-editor` | Capture the source editor plus rendered output. |
| RFM guide | Plan review example | Click `rfm-format-example-plan-review` | `rfm-format-example-plan-review` | Default example if already selected. |
| RFM guide | Spec review example | Click `rfm-format-example-spec-review` | `rfm-format-example-spec-review` | Confirms comments/suggestions render in the embedded demo. |
| RFM guide | Writing edit example | Click `rfm-format-example-writing-edit` | `rfm-format-example-writing-edit` | Useful for prose-focused review states. |
| Preview | Rich text default | `/preview?editor=rich-text` | `page-card-rich-text`, `rich-text-editor` | Uses in-memory preview backend and includes a sample anchored comment. |
| Preview | Code editor default | `/preview?editor=code` | `page-card-code`, `markdown-code-editor` | Capture line wrapping, code editor chrome, and rail behavior. |
| Document | Rich/code toggle | Use `document-editor-view-toggle` | `document-editor-view-toggle` | URL changes to `?editor=code` or `?editor=rich-text`. |
| Document | Sticky controls | Open a long document and scroll beyond the first viewport | `document-page-header`, `document-editor-view-toggle`, `document-mode-trigger` | The full control row remains at the top of the document scroller without covering conflict notices. Capture before and after scrolling. |
| Document | Find results | Open a document with repeated text, press `⌘F`, enter the repeated text, then use `⌘G` and `⇧⌘G` | `document-find-bar`, `document-find-input`, `document-find-count`, `document-find-match-active` | Capture the sticky find bar, all highlighted matches, the active match, and the result count in both rich-text and code views. |
| Document | Find and replace | Expand “Show replace” in Find, or press `⇧⌘F` or `⌥⌘F` (`Ctrl+H` outside macOS). Enter replacement text and use Replace or Replace all. | `document-find-bar`, `document-replace-toggle`, `document-replace-input`, `document-replace-current`, `document-replace-all` | Capture expanded controls with matches and with no results, in rich-text and code views. Include a narrow viewport and dark theme. Empty replacement deletes matches; each replacement action is undoable. |
| Document | Replace unavailable | Expand Replace, then switch to Suggesting or Viewing. | `document-find-bar`, `document-replace-input` | Replacement controls are disabled and “Switch to Editing to replace text.” is visible; find navigation remains available. |
| Document | Wide table | Open a wide viewport with a Markdown table containing at least five text-heavy columns | `document-content-card`, `rich-text-editor` | Prose remains centred at a readable measure while the table breaks out symmetrically to about 1.5 times the text's width (or to its set column widths, if every column has one). Capture the full table and nearby prose at desktop width. |
| Document | Wide image | Open a Markdown file with a screenshot wider than the text column and a small image, at a wide viewport and again below 1100px; repeat with a comment in the file | `rich-text-editor`, `document-review-rail` | The screenshot extends up to 100px past each side of the text column, centred on it, and never past the editor or into the review rail. Small images keep their natural size, aligned with the text. In narrow windows the screenshot fits the text column with no horizontal scroll. |
| Document | Pinned outline | Open a document with a title and at least three further headings at 1720px wide, with no comments, then scroll to a mid-document section | `document-outline`, `document-outline-item` | The outline sits in the left margin clear of the text, below the sticky header. The current section is marked; the title H1 is not listed. Hovering shows the search and collapse buttons. |
| Document | Wide window | Open a document with headings and a comment at 2600px wide, then again with a wide table added | `document-content-card`, `document-outline`, `document-review-rail` | The page stops at the text's width plus its padding, or the table's width, and is centred with the review rail beside it. The outline sits just left of the page. Nothing sits at the window's far edges. |
| Document | Outline ticks | Open the same document at 1280px wide, or at 1720px with a comment in the file, then hover the ticks | `document-outline-ticks`, `document-outline-popover` | Short ticks sit just left of the text with the current section darker. On hover the full outline expands over the margin; the pin button appears only when the margin has room for the pinned outline. |
| Document | Go to heading | Open a document with several headings, press `⇧⌘O`, then type part of a subsection's name | `document-outline-palette`, `document-outline-palette-input`, `document-outline-palette-option` | The palette lists every heading indented by level; when filtering, subsections show their parent section on the right. Capture in light and dark mode. |
| Document | Notes dock minimised | Open a document whose frontmatter has `notes:` text, with the dock minimised | `notes-dock`, `notes-dock-open` | A dark bar sits in the bottom-right corner showing "Notes" and the first line of the notes, with section links shown as `§ Heading`. It does not cover the comment rail's controls. |
| Document | Notes dock open with a section suggestion | Open a document with a title and at least three further headings, open the dock (`⇧⌘J`), scroll to a mid-document section, start a new line in the notes and type a few words | `notes-dock`, `notes-dock-editor`, `notes-dock-suggestion`, `notes-dock-reading` | A faint dashed `§ Heading` tag and a **Tab** key hint sit under the line being written; the footer names the section being read. Existing tags render as grey chips. Capture **Expand** (full height) too, in light and dark mode. |
| Document | Notes section picker | With the dock open, type `§` in the notes, then a few letters of another heading | `notes-dock-section-picker` | A list opens above the caret with the section being read first, marked "reading now"; typing filters it. No dashed suggestion shows at the same time. |
| Document | Alert callouts | Open a Markdown file with one blockquote per GitHub alert type (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) and a plain blockquote | `rich-text-editor` | Each callout has a coloured left border, icon and uppercase label, with faint brackets that remain editable text; the plain blockquote is unchanged. Capture light and dark mode. |
| Document | Raw HTML blocks | Open a Markdown file with a styled `<div>`, a multi-line inline `<svg>` containing a blank line, and `<img src="assets/…" width="240">` beside the file | `rich-text-editor` | Each block renders as its HTML (border, full SVG, sized image from the relative path) and is read-only: clicking selects it with the **Read-only** badge. Text around the blocks stays editable. |
| Document | Mermaid diagrams | Open a Markdown file with three ` ```mermaid ` fences: a plain flowchart, one containing a CriticMarkup substitution, and one with a syntax error | `mermaid-block`, `mermaid-diagram`, `mermaid-source-toggle`, `mermaid-version-toggle`, `mermaid-pending-note`, `mermaid-error` | The plain diagram shows with **Source** folded. The one with a suggestion opens its source by itself and reads **Showing suggested changes** with **Show original**; capture both versions. The broken one shows a one-line error under an open source. Capture light and dark mode. |
| Document | Wide Mermaid diagram | Open a Markdown file with a ` ```mermaid ` flowchart wider than the text column at 1600px wide, first with no headings and then with a title and at least three further headings so the outline shows | `mermaid-diagram`, `mermaid-toolbar`, `document-outline-layer` | The diagram's frame breaks out past both sides of the text column, up to the diagram's natural width and never past the editor. With the outline it passes over the outline, which comes forward while the pointer is on it. The toolbar and source stay in the text column. |
| Document | Zoomed Mermaid diagram | Hold Shift and scroll up over a diagram, then drag it | `mermaid-diagram`, `mermaid-canvas`, `mermaid-zoom-reset` | The diagram grows around the pointer inside its frame, with a grab cursor, and dragging moves it without leaving empty space in the frame. **Reset zoom** appears in the toolbar and restores it. A plain scroll over the diagram still scrolls the page. |
| Document | Full-screen Mermaid diagram | Click **Full screen** under a large diagram, then Shift-scroll and drag in the viewer | `mermaid-full-screen`, `mermaid-viewer`, `mermaid-viewer-stage`, `mermaid-viewer-zoom-level`, `mermaid-viewer-fit` | The diagram fills the window at the width that fits it, with a bar giving the zoom hint, zoom out, the zoom level, zoom in, **Fit** and close. **Fit** shows the whole diagram. Escape closes the viewer and returns focus to **Full screen**. Capture light and dark mode. |
| Document | Live HTML widgets | Open a Markdown file with a ` ```html live ` fence whose script responds to a button, and a second one containing a CriticMarkup substitution | `live-html-block`, `live-html-frame`, `live-html-source-toggle`, `live-html-version-toggle`, `live-html-pending-note` | The widget runs in a bordered frame sized to its content, with **Source** folded. The one with a suggestion opens its source by itself and runs the suggested version, with **Show original**; capture both versions. Capture light and dark mode. |
| Document | Read-only protected table | Open a Markdown file whose table has a cell containing a code span with a pipe, e.g. `` `gh api \| base64 -d` `` | `rich-text-editor` | The table renders as a read-only preview instead of blank space, with pipes inside code spans kept literal. Click the table to select it and capture the outline plus the **Read-only** badge in the top-right corner. |
| Document | Open-file sidebar | Open one local file, create a disk conflict on it, then send another `/api/open-request` | `open-file-sidebar`, `open-file-sidebar-item`, `open-file-unread-indicator` | An incoming open request normally becomes the active document; the unread state only appears when activation is blocked, e.g. by a conflict on the current file. Capture the blocked unread incoming file next to the conflicted active file. Confirm most-recently-opened-first ordering and the `⌘W` close, `⌘⌥←→` step and `⌘P` switch hints. |
| Document | Hidden open-file sidebar | Open a local file, then click `document-sidebar-toggle` or press `⌘⇧E` | `document-sidebar-toggle`, `document-page-header` | Capture the document workspace with the sidebar hidden. Confirm the toggle remains reachable in the sticky header, its label changes to **Show document sidebar**, and `⌘⇧E` restores the sidebar. |
| Document | Open-file path actions | Open a local file, then right-click its sidebar row; separately click the copy icon beside the top-bar filename | `open-file-sidebar-copy-path`, `document-copy-path-button` | Capture the sidebar context menu with **Copy path** visible and the top-bar button's copied checkmark state. `⌥⌘C` should copy the active file's absolute path without opening a menu. |
| Document | File browser | Open a local file inside a git repository that has nested folders, non-Markdown files and a `node_modules` folder | `file-browser-section`, `file-browser-project-root`, `file-browser-root`, `file-browser-folder`, `file-browser-file`, `sidebar-section-divider` | Capture the stacked **Open** and **Browse** sections. The project tree shows only Markdown files, reveals and highlights the active file, and skips `node_modules`. Drag the divider and fold each section header; both survive a reload. |
| Document | Pinned projects | Right-click a project's top row and choose **Pin project**, then open a file in another project; separately pin a folder large enough to exceed 5,000 Markdown files | `file-browser-pin`, `file-browser-unpin`, `file-browser-pin-root`, `file-browser-truncated` | Capture the **Pinned** group above **Project**, the "is pinned above" note when the current project is pinned, and the truncation note. |
| Document | Pinned within a project | Right-click a folder and a file inside a project and choose **Pin to top** | `file-browser-pin-to-top`, `file-browser-unpin-from-top`, `file-browser-project-pins` | Pinned items sit at the top of the tree with a pin marker and their folder path, above a divider and the normal tree. |
| Document | Pinned files and folders | Right-click a file and a project subfolder and choose **Add to Pinned** | `file-browser-pin`, `file-browser-unpin`, `file-browser-pinned-files`, `file-browser-pin-root` | Pinned files appear as single rows with their folder path at the top of **Pinned**, above pinned folder trees. |
| Document | Newest-file pin | Right-click a folder of date-named files and choose **Add newest file to Pinned** | `file-browser-pin-newest`, `file-browser-unpin-newest`, `file-browser-newest-files` | The Pinned section starts with the folder's newest file and the hint "newest in *folder*"; an empty folder reads "No Markdown files in *folder*". |
| Document | Folder sort order | Right-click a folder and choose **Sort Z–A** | `file-browser-sort-asc`, `file-browser-sort-desc` | Capture the context menu with the check on the current order, and the folder's contents reversed with folders still above files. |
| Document | GitHub link and push | Open local files in a git repository whose `origin` is on GitHub: one pushed and unchanged, one with saved but unpushed edits, one never committed, one gitignored; separately make a push fail (for example when origin has newer commits) and open a file outside any repository | `document-github-link`, `document-github-push-button`, `document-github-push-error` | Capture the GitHub mark button between copy path and trash with its **View on GitHub** tooltip; the push button beside it after an edit, its tooltip naming any earlier commits it will also push, its spinner and its check after pushing; the crossed-out GitHub mark with its "Not on GitHub yet" reason; and the error popover under the push button. Neither button appears outside a repository, without an `origin` remote or for non-GitHub remotes. |
| Document | Newer on GitHub | Open a file in a git repository whose `origin` is on GitHub after a colleague pushed a change to it: once with no local changes, once with uncommitted edits to other lines, once with edits to the same lines; separately click **Not now** | `document-github-banner`, `document-github-banner-update`, `document-github-banner-dismiss`, `document-github-banner-compare`, `document-github-banner-error`, `document-github-update-button`, `github-change-mark` | With no local changes the file updates by itself: capture the blue **Updated README.md from GitHub** banner and the blue margin marks on changed passages. With other edits, capture the amber **GitHub and this copy both changed** banner, the blue download button with its commit count in the toolbar, the **Updating…** state and the merged result. With clashing edits, capture the red explanation inside the amber banner. After **Not now**, the banner is gone but the toolbar button stays. |
| Document | Move to Trash | Right-click a file in Browse or Open and choose **Move to Trash**; separately click the top-bar trash button once | `file-browser-move-to-trash`, `open-file-sidebar-move-to-trash`, `document-move-to-trash-button` | Capture both context menus and the armed top-bar button reading **Move to Trash?** in red beside the copy-path button. It disarms after four seconds, on Escape or on blur. |
| Document | Rename file | Right-click a file in Browse or Open and choose **Rename…**; separately submit a name that already exists in the folder | `file-browser-rename`, `open-file-sidebar-rename`, `rename-file-dialog`, `rename-file-error` | Capture the dialog with the name selected up to its `.md` extension, and the inline error for a taken name. Renaming the active file keeps its place in the Open list. |
| Document | Move to window | In the desktop app with two windows open, right-click a file in the Open list | `open-file-sidebar-move-to-new-window`, `open-file-sidebar-move-to-window`, `open-file-sidebar-move-to-window-item` | Capture the menu with **Move to new window** and the **Move to window** submenu listing the other window by its active file's name. With one window only **Move to new window** shows. The moved file leaves this window's Open list and becomes the active file in the target window. |
| Document | Open-file quick switcher | Open several local files and press `⌘P` | `open-file-switcher`, `open-file-switcher-input`, `open-file-switcher-option` | Type part of a filename. Capture the filtered list, selected row, parent paths and unread marker. |
| Document | Open-file switch failure | Add an incoming file, make it unavailable, then select it | `open-file-sidebar`, `open-file-switch-error` | The current document remains visible and the sidebar explains that the target could not be opened. Restore the file and select it again to verify recovery. |
| Start | Recent documents | Open and close at least two local documents with `⌘W` | `recent-documents`, `recent-document-item` | Capture the file list ordered by last viewed, with filename, parent path and last-opened time. Confirm the marketing homepage is absent while history exists. |
| Document workspace | Close all confirmation | Open at least two local documents, then press `⌘⇧W` | `close-all-confirmation` with `role="alertdialog"` | Capture the confirmation before acting. Confirm the sidebar remains populated, the document count is correct, and **Close all** has initial focus so Enter confirms. |
| Start | Recent documents with pinned folders | Pin a folder, close every document with `⌘⇧W` | `recent-documents`, `open-file-sidebar`, `file-browser-pin-root` | The sidebar appears beside recent documents with **No open documents.** and the pinned projects; choosing a file opens it. |
| Desktop | Independent windows | Open two native windows with File > New Window and a different local Markdown file in each | `rich-text-editor`, `open-file-sidebar` | Capture both windows; sidebars and active documents remain independent. Reopen either file and verify its owning window comes forward. |
| Desktop | Restored windows | Quit after opening two documents in separate native windows, then relaunch | `rich-text-editor` | Capture each restored window with its own document and sidebar. Confirm positions restore on-screen. |
| Desktop | Blocked window close | Create an unresolved disk conflict, then close the window or quit | `file-conflict-notice` | Capture the native explanation and the retained document. Cancelling quit must retain every window. |
| Start | Empty recent documents | Open `/` in a fresh browser profile | `recent-documents`, `recent-documents-empty` | Confirm the app workspace replaces the marketing homepage even before any document history exists. Capture desktop and mobile. |
| Document | Editing mode | Open mode menu and choose Editing, or press `⌘⌥S` from Suggesting | `document-mode-trigger` | Normal edit behaviour. |
| Document | Suggesting mode | Open mode menu and choose Suggesting, or press `⌘⌥S` from Editing | `document-mode-trigger` | Selection actions should create suggestions instead of direct edits. |
| Document | Viewing mode | Open mode menu and choose Viewing | `document-mode-trigger` | Editing controls should look non-editable. |
| Document | Save status: saved | Any clean document after autosave | `document-save-status` | Checkmark should sit fixed in the top-left corner and fade out over 2 seconds; accessible label remains `Saved`. |
| Document | Save status: unsaved | Type in a local document before save completes | `document-save-status` | Spinner-only pending state; accessible label is `Unsaved changes`. Transient; often easier with save throttling or network mocking. |
| Document | Save status: saving | Type and capture during autosave | `document-save-status` | Spinner-only pending state; accessible label is `Saving`. Transient; easiest with mocked delayed save. |
| Document | Save status: failed | Force save error | `document-save-status` | Icon-only error state; accessible label is `Save failed`. Use backend/API mocking or a component harness. |
| Document | Disk changed | Open local file, modify file externally while browser content is clean | `file-conflict-notice`, `file-conflict-action-reload`, `file-conflict-action-overwrite` | Banner title: `File changed on disk`. |
| Document | Save conflict | Edit in browser, then modify file externally before autosave resolves | `file-conflict-notice`, `file-conflict-action-keep-editing` | Banner title: `Save conflict`; autosave pauses. |
| Document | Autosave paused | Keep editing after conflict | `file-conflict-notice`, `file-conflict-action-overwrite` | Banner title: `Autosave paused`; no keep-editing action. |
| Document | File deleted | Open local file, then delete or move it on disk | `file-conflict-notice`, `file-conflict-action-reload`, `file-conflict-action-overwrite` | Banner title: `File deleted on disk`; overwrite action reads `Save draft to disk`; no keep-editing action. Sidebar navigation stays enabled, unlike other conflict states. |
| Remote | Connected banner | Open with `?session=<id>&token=<token>` and remote capability enabled | `role=status`, `aria-label="Remote session connected"` | Requires remote backend support in `/api/status`. |
| Remote | Disconnected banner | Drop remote session connection | `role=alert`, `aria-label="Remote session disconnected"` | Best captured with backend mocking. |
| Editor | Selection menu | Select text in rich editor | `selection-menu` | Capture formatting buttons and comment/suggestion actions. |
| Editor | Selection menu in table | Select text inside a table cell | `selection-menu-action-delete-table-row` | Capture the trash-icon **Delete table row** button, which appears only when the selection is in a table. |
| Editor | Selection menu on suggestion | Select existing suggestion text | `selection-menu-action-accept-suggestion`, `selection-menu-action-reject-suggestion` | Requires review fixture. |
| Editor | Link popover | Click a link or choose Link from selection menu | `link-popover`, `link-url-input`, `link-action-open`, `link-action-delete` | Use the plain fixture link. |
| Editor | Context menu | Select text and right-click in rich editor; repeat with only a caret | `editor-context-menu`, `editor-context-menu-action-copy-as-markdown`, `editor-context-menu-action-copy-as-rich-text` | Capture **Copy as Markdown** (⌘C), **Copy as rich text** (⇧⌘C), comment, suggestion, and paste actions. Non-Apple platforms show Ctrl+C and Ctrl+Shift+C. Both copy actions are enabled for a selection and disabled with only a caret. |
| Editor | Copy failed | Make the clipboard write reject, then choose either copy action | `editor-context-menu`, `editor-context-menu-copy-error` | Menu stays open with **Could not copy. Try again.** so the same selection can be retried. |
| Editor | Context menu in table | Right-click inside a table cell | `editor-context-menu-action-insert-row-above`, `editor-context-menu-action-insert-row-below`, `editor-context-menu-action-delete-row` | Capture the **Insert row above**, **Insert row below**, and **Delete table row** actions, which appear only when the caret is in a table. |
| Review rail | Comments | Open review fixture in rich mode | `document-review-rail`, `comment-thread-root` | Thread containers use `data-comment-thread-container="true"`. |
| Review rail | Suggestions | Open review fixture in rich mode | `suggestion-thread-s1`, `suggestion-thread-s2`, `suggestion-thread-s3` | Thread containers use `data-suggestion-thread-container="true"`. |
| Review rail | Draft suggestion | Select text and choose a suggestion action | `draft-suggestion-thread`, `draft-suggestion-editor` | Capture dismiss/cancel/apply actions. |
| Review rail | Crowded rail, new comment | Open a fixture with many comments, then add a comment below them | `document-review-rail`, `comment-rail-c*-editor` | The new comment card stays beside its anchor; earlier threads shift up and may overflow above the rail rather than pushing the card down. |
| Comment editor | New root comment draft | Select text and choose Add comment | `comment-rail-c1-editor`, `comment-rail-c1-action-save` | Save uses the popover-style button; footer Cancel is absent because the thread trash action dismisses the draft. |
| Comment editor | Root comment editing | Use a comment card edit action | `comment-rail-root-editor` | Comment test IDs follow `comment-${variant}-${id}-...`. |
| Comment editor | Reply editing | Use a reply action | `comment-rail-child-editor` | Useful for nested thread spacing. |
| Code mode | Review rail present | Open review fixture with `?editor=code` | `page-card-code`, `markdown-code-editor` | Confirms code editor and rail can coexist. |
| Code mode | Review rail absent | Open fenced fixture with `?editor=code` | `page-card-code`, `markdown-code-editor` | Confirms fenced CriticMarkup alone does not create review rail. |
| Error/home fallback | Non-Markdown path | Open URL with `?path=/tmp/file.txt` | homepage error message | Copy: `Roughdraft now opens one .md file at a time.` |
| Error/home fallback | Missing/unloadable path | Open URL with invalid markdown path through local backend | homepage error message | Captures load-error homepage variant. |
| Error/home fallback | Missing-file panel | With two open files, remove one on disk and click it in the sidebar | `missing-file-panel`, `missing-file-path`, `missing-file-close` | Full-panel "File not found" state over the document area; `missing-file-locate` appears only in the desktop app. Dismiss with the close button or ⌘W. |
## Playwright Capture Skeleton
```ts
import { chromium, devices } from "playwright";

const baseUrl = process.env.ROUGHDRAFT_BASE_URL ?? "http://127.0.0.1:5173";
const outDir = process.env.ROUGHDRAFT_SCREENSHOT_DIR ?? ".context/ui-state-screenshots/manual";

const browser = await chromium.launch();
const desktop = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await desktop.goto(`${baseUrl}/`);
await desktop.screenshot({ path: `${outDir}/01-home-desktop.png`, fullPage: true });

const mobile = await browser.newPage({ ...devices["iPhone 13"] });
await mobile.goto(`${baseUrl}/`);
await mobile.screenshot({ path: `${outDir}/01-home-mobile.png`, fullPage: true });

await browser.close();
```

For interaction-heavy states, prefer selectors over coordinates. The current code has stable `data-testid` hooks for the homepage storyboard, editor view toggle, mode trigger, conflict banner/actions, review rail, rich editor, code editor, selection menu, link popover, and context menu.
## States That Need A Harness Or Mocking
These are real product states, but they are awkward to capture deterministically through only public routes:

- Initial loading
  
- Save status: saving, failed, and sometimes unsaved
  
- Disk conflict and autosave paused
  
- Remote connected/disconnected banners
  
- Update notice
  

The most reliable long-term solution is a dedicated screenshot harness route or Playwright component harness that renders `DocumentWorkspace` with controlled backend, disk, remote, and save states. Keep the production-route screenshots for broad layout coverage and use the harness for rare operational states.
## Maintenance Checklist
- Add a row when a new route, dialog, popover, banner, editor mode, or empty/error state ships.
  
- Add or update a fixture when a new Markdown/Roughdraft Format feature changes rendering.
  
- Prefer `data-testid` selectors for screenshot automation; add a selector when a state matters visually.
  
- Capture desktop and mobile for page-level states.
  
- Capture both rich-text and code editor for document states that affect the editor surface or review rail.
  
- Keep screenshots in `.context/` unless the run is intentionally being committed as visual documentation.
