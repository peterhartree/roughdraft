import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import {
  createMarkdownProject,
  openMarkdownFile,
  removeMarkdownProject,
  richTextEditor,
  selectRichText,
  writeProjectFile,
} from "./helpers";

// The desktop Chrome preset reports Windows; these check the Mac shortcuts.
test.use({
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
});

// Native cut follows the host OS, whatever platform the page reports.
const nativeModifier = process.platform === "darwin" ? "Meta" : "Control";

test.describe("strikethrough", () => {
  let projectDir: string;
  let filePath: string;

  test.beforeEach(async ({ page }) => {
    projectDir = createMarkdownProject("strikethrough");
    filePath = writeProjectFile(
      projectDir,
      "strike.md",
      "# Strike\n\nIntro.\n\nMore.\n\nKeep this but drop that phrase here.\n",
    );
    await openMarkdownFile(page, filePath);
    await selectRichText(page, "drop that phrase");
  });

  test.afterEach(() => {
    removeMarkdownProject(projectDir);
  });

  const savedFile = () => fs.readFileSync(filePath, "utf8");
  const struck =
    "# Strike\n\nIntro.\n\nMore.\n\nKeep this but ~~drop that phrase~~ here.\n";

  test("the selection menu strikes the selected text", async ({ page }) => {
    const button = page.getByTestId("selection-menu-action-strikethrough");
    await button.hover();
    await expect(
      page.getByTestId("selection-menu-action-tooltip"),
    ).toContainText(/Strikethrough\s*⇧⌘X/);

    await button.click();

    await expect(button).toHaveAttribute("aria-pressed", "true");
    const screenshotDir = process.env.ROUGHDRAFT_SCREENSHOT_DIR;
    if (screenshotDir) {
      await page.screenshot({ path: path.join(screenshotDir, "strike.png") });
    }
    await page.keyboard.press("Meta+s");
    await expect.poll(savedFile).toBe(struck);
  });

  test("the shortcut toggles strikethrough on and off", async ({ page }) => {
    const button = page.getByTestId("selection-menu-action-strikethrough");
    await page.keyboard.press("Meta+Shift+x");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Meta+Shift+x");
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(richTextEditor(page)).toContainText("drop that phrase");
  });

  test("the shortcut strikes rather than cuts in Suggesting mode", async ({
    page,
  }) => {
    await page.keyboard.press("Meta+Alt+s");
    await expect(page.getByTestId("document-mode-trigger")).toContainText(
      "Suggesting",
    );
    await selectRichText(page, "drop that phrase");
    await page.keyboard.press("Meta+Shift+x");
    await page.keyboard.press("Meta+s");
    await expect.poll(savedFile).toBe(struck);
  });

  test("plain cut still removes the selected text", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.keyboard.press(`${nativeModifier}+x`);
    await expect(richTextEditor(page)).not.toContainText("drop that phrase");
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe("drop that phrase");
  });
});
