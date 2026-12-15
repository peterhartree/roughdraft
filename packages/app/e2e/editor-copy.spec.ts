import fs from "node:fs";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import {
  createMarkdownProject,
  logE2eEvent,
  openMarkdownFile,
  removeMarkdownProject,
  richTextEditor,
  selectRichText,
  writeProjectFile,
} from "./helpers";

const richCopyAction = "editor-context-menu-action-copy-as-rich-text";
const markdownCopyAction = "editor-context-menu-action-copy-as-markdown";

async function captureMenuScreenshot(page: Page, name: string) {
  const screenshotDir = process.env.ROUGHDRAFT_SCREENSHOT_DIR;
  if (!screenshotDir) return;

  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, name) });
}

async function readClipboard(page: Page) {
  return page.evaluate(() => navigator.clipboard.readText());
}

async function readClipboardItems(page: Page) {
  return page.evaluate(async () => {
    const flavours: Record<string, string> = {};
    for (const item of await navigator.clipboard.read()) {
      for (const type of item.types) {
        flavours[type] = await (await item.getType(type)).text();
      }
    }
    return flavours;
  });
}

// Selects from the start of the text node holding `startText` to the end of
// the one holding `endText`, so the selection spans differently formatted runs.
async function selectAcrossTextNodes(
  page: Page,
  startText: string,
  endText: string,
) {
  await richTextEditor(page).focus();
  await page.evaluate(
    ({ startText, endText }) => {
      const editor = document.querySelector(".ProseMirror");
      if (!editor) throw new Error("Could not find rich-text editor");
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      let start: Node | null = null;
      let end: Node | null = null;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!start && node.textContent === startText) start = node;
        if (start && node.textContent === endText) {
          end = node;
          break;
        }
      }
      if (!start || !end) throw new Error("Could not find selection ends");
      const range = document.createRange();
      range.setStart(start, 0);
      range.setEnd(end, end.textContent?.length ?? 0);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    },
    { startText, endText },
  );
}

async function primaryModifier(page: Page) {
  return page.evaluate(() => {
    const platform =
      (
        navigator as Navigator & {
          userAgentData?: { platform?: string };
        }
      ).userAgentData?.platform ?? navigator.platform;
    return /mac|iphone|ipad|ipod/i.test(platform) ? "Meta" : "Control";
  });
}

function copyShortcutLabel(modifier: string, richText = false) {
  if (modifier === "Meta") return richText ? "⇧⌘C" : "⌘C";
  return richText ? "Ctrl+Shift+C" : "Ctrl+C";
}

test.describe("rich-text editor copy actions", () => {
  let projectDir: string;

  test.beforeEach(() => {
    projectDir = createMarkdownProject("editor-copy");
  });

  test.afterEach(() => {
    removeMarkdownProject(projectDir);
  });

  test("Copy as rich text puts the selection's text in the plain flavour", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const filePath = writeProjectFile(
      projectDir,
      "copy.md",
      "# Copy\n\nThis has **formatted phrase** in the middle.\n",
    );

    await openMarkdownFile(page, filePath);
    const editor = richTextEditor(page);
    await selectRichText(page, "formatted phrase");
    const selectionTarget = editor.getByText("formatted phrase", {
      exact: true,
    });
    await selectionTarget.click({ button: "right" });

    const copy = page.getByTestId(richCopyAction);
    await expect(copy).toBeVisible();
    await expect(copy).toBeEnabled();
    const modifier = await primaryModifier(page);
    await expect(copy).toContainText(copyShortcutLabel(modifier, true));
    await captureMenuScreenshot(page, "selected-context-menu.png");
    await copy.click();

    await expect.poll(() => readClipboard(page)).toBe("formatted phrase");
    const copiedText = await readClipboard(page);
    logE2eEvent("editor-copy.plain-text", {
      action: "copy",
      characterCount: copiedText.length,
      passed: true,
    });
  });

  test("Copy as rich text puts the selection on the clipboard as clean HTML", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const filePath = writeProjectFile(
      projectDir,
      "copy-rich.md",
      "# Copy\n\nThis has **formatted phrase** and _emphasis_ {>>a review note<<} here.\n",
    );

    await openMarkdownFile(page, filePath);
    const editor = richTextEditor(page);
    await selectAcrossTextNodes(page, "formatted phrase", "emphasis");
    await editor
      .getByText("formatted phrase", { exact: true })
      .click({ button: "right" });
    await page.getByTestId(richCopyAction).click();

    await expect
      .poll(() => readClipboard(page))
      .toBe("formatted phrase and emphasis");
    const clipboard = await readClipboardItems(page);
    expect(clipboard["text/plain"]).toBe("formatted phrase and emphasis");
    // Chat apps such as Slack keep formatting only from the HTML flavour.
    expect(clipboard["text/html"]).toContain(
      "<strong>formatted phrase</strong>",
    );
    expect(clipboard["text/html"]).toContain("<em>emphasis</em>");
    expect(clipboard["text/html"]).not.toContain("data-");
    expect(clipboard["text/html"]).not.toContain("a review note");
    logE2eEvent("editor-copy.rich-text", {
      action: "copy",
      types: Object.keys(clipboard),
      passed: true,
    });
  });

  test("Copy as Markdown preserves formatting in a selected list", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const filePath = writeProjectFile(
      projectDir,
      "copy-markdown.md",
      "# Copy\n\n- First **bold item**\n- Second *italic item*\n\nAfter the list.\n",
    );

    await openMarkdownFile(page, filePath);
    const editor = richTextEditor(page);
    await selectTextRange(page, "First", "italic item");
    await editor
      .getByText("First", { exact: false })
      .click({ button: "right" });

    const copyAsMarkdown = page.getByTestId(markdownCopyAction);
    await expect(copyAsMarkdown).toBeVisible();
    await expect(copyAsMarkdown).toBeEnabled();
    const modifier = await primaryModifier(page);
    await expect(copyAsMarkdown).toContainText(copyShortcutLabel(modifier));
    await captureMenuScreenshot(page, "selected-list-context-menu.png");
    await copyAsMarkdown.click();

    const copiedMarkdown = await readClipboard(page);
    expect(copiedMarkdown).toBe(
      "- First **bold item**\n- Second _italic item_",
    );
    logE2eEvent("editor-copy.markdown", {
      action: "copy-as-markdown",
      characterCount: copiedMarkdown.length,
      passed: true,
    });
  });

  test("the native copy shortcut copies a formatted selection as Markdown only", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const filePath = writeProjectFile(
      projectDir,
      "keyboard-copy.md",
      "# Copy\n\nThis has **formatted phrase** in the middle.\n",
    );

    await openMarkdownFile(page, filePath);
    await selectRichText(page, "formatted phrase");
    // Native copy follows the host OS even when Chromium reports a Linux
    // platform from userAgentData in this macOS test environment.
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    await page.keyboard.press(`${modifier}+c`);

    await expect.poll(() => readClipboard(page)).toBe("**formatted phrase**");
    // No HTML flavour, so rich-text apps paste the Markdown source.
    expect(Object.keys(await readClipboardItems(page))).toEqual(["text/plain"]);
    logE2eEvent("editor-copy.keyboard-markdown", {
      action: "copy",
      passed: true,
    });
  });

  test("Cmd+Shift+C copies a formatted selection as rich text", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const filePath = writeProjectFile(
      projectDir,
      "keyboard-copy-markdown.md",
      "# Copy\n\nThis has **formatted phrase** in the middle.\n",
    );

    await openMarkdownFile(page, filePath);
    await selectRichText(page, "formatted phrase");
    const modifier = await primaryModifier(page);
    await page.keyboard.press(`${modifier}+Shift+c`);

    await expect.poll(() => readClipboard(page)).toBe("formatted phrase");
    expect((await readClipboardItems(page))["text/html"]).toContain(
      "<strong>formatted phrase</strong>",
    );
    logE2eEvent("editor-copy.keyboard-rich-text", {
      action: "copy-as-rich-text",
      passed: true,
    });
  });

  test("does not change the clipboard when the rich-text shortcut has no selection", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const filePath = writeProjectFile(
      projectDir,
      "keyboard-copy-empty-selection.md",
      "# Copy\n\nThere is no selected text here.\n",
    );

    await openMarkdownFile(page, filePath);
    await page.evaluate(() =>
      navigator.clipboard.writeText("clipboard sentinel"),
    );
    const editor = richTextEditor(page);
    await editor.getByText("There is no selected text here.").click();
    await expect
      .poll(() => page.evaluate(() => window.getSelection()?.toString() ?? ""))
      .toBe("");

    const modifier = await primaryModifier(page);
    await page.keyboard.press(`${modifier}+Shift+c`);

    await expect.poll(() => readClipboard(page)).toBe("clipboard sentinel");
    logE2eEvent("editor-copy.keyboard-empty-selection", {
      action: "copy-as-markdown",
      passed: true,
    });
  });

  test("does not intercept the rich-text shortcut in the document find input", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const filePath = writeProjectFile(
      projectDir,
      "keyboard-copy-input.md",
      "# Copy\n\nThis has **formatted phrase** in the middle.\n",
    );

    await openMarkdownFile(page, filePath);
    await selectRichText(page, "formatted phrase");
    const modifier = await primaryModifier(page);
    await page.keyboard.press(`${modifier}+F`);
    const findInput = page.getByTestId("document-find-input");
    await expect(findInput).toBeFocused();
    await findInput.fill("find query");
    await page.evaluate(() =>
      navigator.clipboard.writeText("clipboard sentinel"),
    );
    await page.keyboard.press(`${modifier}+Shift+c`);

    await expect(findInput).toHaveValue("find query");
    await expect.poll(() => readClipboard(page)).toBe("clipboard sentinel");
    logE2eEvent("editor-copy.keyboard-input", {
      action: "copy-as-markdown",
      passed: true,
    });
  });

  test("copy actions remain available in Viewing mode", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const filePath = writeProjectFile(
      projectDir,
      "copy-viewing.md",
      "# Copy\n\nThis has **formatted phrase** in the middle.\n",
    );

    await openMarkdownFile(page, filePath);
    await page.getByTestId("document-mode-trigger").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("document-mode-trigger")).toContainText(
      "Viewing",
    );

    const editor = richTextEditor(page);
    await selectRichText(page, "formatted phrase");
    await editor
      .getByText("formatted phrase", { exact: true })
      .click({ button: "right" });

    const copy = page.getByTestId(richCopyAction);
    await expect(copy).toBeEnabled();
    await copy.click();
    await expect.poll(() => readClipboard(page)).toBe("formatted phrase");
    const copiedText = await readClipboard(page);
    logE2eEvent("editor-copy.viewing-mode", {
      action: "copy",
      characterCount: copiedText.length,
      passed: true,
    });
  });

  test("keeps the menu open and allows retry when clipboard writing fails", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const filePath = writeProjectFile(
      projectDir,
      "copy-retry.md",
      "# Copy\n\nThis has **formatted phrase** in the middle.\n",
    );

    await openMarkdownFile(page, filePath);
    await page.evaluate(() => {
      const clipboard = navigator.clipboard;
      let attempts = 0;
      // Copy as rich text uses write(); Copy as Markdown uses writeText().
      for (const method of ["write", "writeText"] as const) {
        const original = clipboard[method].bind(clipboard) as (
          data: never,
        ) => Promise<void>;
        Object.defineProperty(clipboard, method, {
          configurable: true,
          value: async (data: never) => {
            attempts += 1;
            if (attempts === 1) {
              throw new DOMException(
                "Simulated clipboard failure",
                "NotAllowedError",
              );
            }
            return original(data);
          },
        });
      }
    });

    const editor = richTextEditor(page);
    await selectRichText(page, "formatted phrase");
    await editor
      .getByText("formatted phrase", { exact: true })
      .click({ button: "right" });

    const menu = page.getByTestId("editor-context-menu");
    const copy = page.getByTestId(richCopyAction);
    await copy.click();
    await expect(page.getByTestId("editor-context-menu-copy-error")).toHaveText(
      "Could not copy. Try again.",
    );
    await expect(menu).toBeVisible();
    await expect(copy).toBeEnabled();

    await copy.click();
    const copiedText = await readClipboard(page);
    expect(copiedText).toBe("formatted phrase");
    logE2eEvent("editor-copy.retry", {
      action: "copy",
      characterCount: copiedText.length,
      writeAttempts: 2,
      passed: true,
    });
  });

  test("copy actions are disabled when no text is selected", async ({
    page,
  }) => {
    const filePath = writeProjectFile(
      projectDir,
      "copy-empty-selection.md",
      "# Copy\n\nThere is no selected text here.\n",
    );

    await openMarkdownFile(page, filePath);
    const editor = richTextEditor(page);
    const paragraph = editor.getByText("There is no selected text here.");
    await paragraph.click({ button: "right" });

    const copy = page.getByTestId(richCopyAction);
    const copyAsMarkdown = page.getByTestId(markdownCopyAction);
    await expect(copy).toBeVisible();
    await expect(copyAsMarkdown).toBeVisible();
    await expect(copy).toBeDisabled();
    await expect(copyAsMarkdown).toBeDisabled();
    await captureMenuScreenshot(page, "empty-selection-context-menu.png");

    logE2eEvent("editor-copy.empty-selection", {
      copyDisabled: await copy.isDisabled(),
      copyAsMarkdownDisabled: await copyAsMarkdown.isDisabled(),
      passed: true,
    });
  });
});

async function selectTextRange(page: Page, startText: string, endText: string) {
  await richTextEditor(page).focus();
  await page.evaluate(
    ({ startText, endText }) => {
      const editor = document.querySelector(".ProseMirror");
      if (!editor) throw new Error("Could not find rich-text editor");

      const findTextNode = (text: string, fromEnd = false) => {
        const matches: Array<{ node: Text; index: number }> = [];
        const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          const index = node.textContent?.indexOf(text) ?? -1;
          if (index >= 0) matches.push({ node: node as Text, index });
          node = walker.nextNode();
        }

        const match = fromEnd ? matches.at(-1) : matches[0];
        if (!match) throw new Error(`Could not find text "${text}"`);
        return match;
      };

      const start = findTextNode(startText);
      const end = findTextNode(endText, true);
      const range = document.createRange();
      range.setStart(start.node, start.index);
      range.setEnd(end.node, end.index + endText.length);

      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    },
    { startText, endText },
  );
}
