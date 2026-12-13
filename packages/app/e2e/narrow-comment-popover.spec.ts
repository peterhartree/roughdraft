import { expect, type Locator, test } from "@playwright/test";
import {
  createMarkdownProject,
  openMarkdownFile,
  removeMarkdownProject,
  richTextEditor,
  selectRichText,
  writeProjectFile,
} from "./helpers";

const filler = Array.from(
  { length: 6 },
  (_, i) =>
    `Paragraph ${i + 1} gives the page some height so the commented text sits well below the top.`,
);

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error("Element has no bounding box");
  return found;
}

test.describe("comments in a window too narrow for the rail", () => {
  let projectDir: string;

  test.beforeEach(async ({ page }) => {
    projectDir = createMarkdownProject("narrow-comment-popover");
    await page.setViewportSize({ width: 760, height: 900 });
  });

  test.afterEach(() => {
    removeMarkdownProject(projectDir);
  });

  test("shows a comment above its highlight on click and hides it on clicking elsewhere", async ({
    page,
  }) => {
    const filePath = writeProjectFile(
      projectDir,
      "narrow.md",
      [
        "# Narrow",
        "",
        ...filler.flatMap((p) => [p, ""]),
        "This has {==commented words==}{>>Needs a source<<}{#c1} in it.",
        "",
        "A last paragraph to click on, with {==a second note==}{>>Second thought<<}{#c2}.",
        "",
        "---",
        "comments:",
        "  c1:",
        "    by: user",
        "    at: 2026-12-13T10:00:00.000Z",
        "  c2:",
        "    by: user",
        "    at: 2026-12-13T10:01:00.000Z",
        "",
      ].join("\n"),
    );

    await openMarkdownFile(page, filePath);
    const popover = page.getByTestId("document-comment-popover");
    await expect(popover).toHaveCount(0);

    const anchor = richTextEditor(page)
      .locator(".comment-anchor[data-comment-ids]")
      .first();
    await anchor.click();
    await page.screenshot({
      path: `${test.info().outputDir}/narrow-comment-popover.png`,
    });

    await expect(popover).toBeVisible();
    await expect(popover).toContainText("Needs a source");
    await expect(popover).toHaveAttribute("data-side", "above");
    const anchorBox = await box(anchor);
    const popoverBox = await box(popover);
    expect(popoverBox.y + popoverBox.height).toBeLessThanOrEqual(anchorBox.y);
    expect(anchorBox.y - (popoverBox.y + popoverBox.height)).toBeLessThan(24);

    await richTextEditor(page)
      .locator(".comment-anchor[data-comment-ids]")
      .nth(1)
      .click();
    await expect(popover).toContainText("Second thought");
    await expect(popover).not.toContainText("Needs a source");

    await richTextEditor(page).getByText("Paragraph 2 gives").click();
    await expect(popover).toHaveCount(0);
  });

  test("keeps the commented text visible while writing a new comment", async ({
    page,
  }) => {
    const filePath = writeProjectFile(
      projectDir,
      "new.md",
      [
        "# New",
        "",
        ...filler.flatMap((p) => [p, ""]),
        "This paragraph has target text to review.",
        "",
      ].join("\n"),
    );

    await openMarkdownFile(page, filePath);
    await selectRichText(page, "target text");
    await page.getByTestId("selection-menu-action-comment").click();

    const popover = page.getByTestId("document-comment-popover");
    const editorBox = popover.getByRole("textbox");
    await expect(editorBox).toBeFocused();
    await editorBox.pressSequentially("Clarify this");

    const anchor = richTextEditor(page)
      .locator(".comment-anchor[data-comment-ids]")
      .first();
    await expect(anchor).toBeInViewport();
    const anchorBox = await box(anchor);
    const popoverBox = await box(popover);
    expect(popoverBox.y + popoverBox.height).toBeLessThanOrEqual(anchorBox.y);
    await expect(popover).toBeVisible();
  });
  test("moves the comment below its highlight once scrolling leaves no room above", async ({
    page,
  }) => {
    const filePath = writeProjectFile(
      projectDir,
      "scroll.md",
      [
        "# Scroll",
        "",
        ...filler.flatMap((p) => [p, ""]),
        "This has {==commented words==}{>>Needs a source<<}{#c1} in it.",
        "",
        ...filler.flatMap((p) => [p, ""]),
        ...filler.flatMap((p) => [p, ""]),
        "---",
        "comments:",
        "  c1:",
        "    by: user",
        "    at: 2026-12-13T10:00:00.000Z",
        "",
      ].join("\n"),
    );

    await openMarkdownFile(page, filePath);
    const anchor = richTextEditor(page)
      .locator(".comment-anchor[data-comment-ids]")
      .first();
    await anchor.click();
    const popover = page.getByTestId("document-comment-popover");
    await expect(popover).toHaveAttribute("data-side", "above");

    await anchor.evaluate((element) =>
      element.scrollIntoView({ block: "start" }),
    );
    await expect(popover).toHaveAttribute("data-side", "below");
    const anchorBox = await box(anchor);
    const popoverBox = await box(popover);
    expect(popoverBox.y).toBeGreaterThanOrEqual(anchorBox.y + anchorBox.height);
  });

  test("keeps a hovered reply dark in dark mode", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    const filePath = writeProjectFile(
      projectDir,
      "dark.md",
      [
        "# Dark",
        "",
        ...filler.flatMap((p) => [p, ""]),
        "This has {==commented words==}{>>Needs a source<<}{#c1} in it.",
        "",
        "---",
        "comments:",
        "  c1:",
        "    by: user",
        "    at: 2026-12-13T10:00:00.000Z",
        "  c2:",
        "    by: user",
        "    at: 2026-12-13T10:01:00.000Z",
        "    body: A reply in the thread",
        "    re: c1",
        "",
      ].join("\n"),
    );

    await openMarkdownFile(page, filePath);
    await richTextEditor(page)
      .locator(".comment-anchor[data-comment-ids]")
      .first()
      .click();
    const popover = page.getByTestId("document-comment-popover");
    const reply = popover.getByText("A reply in the thread");
    await expect(reply).toBeVisible();
    await reply.hover();
    await page.screenshot({
      path: `${test.info().outputDir}/dark-reply-hover.png`,
    });

    const whiteBackgrounds = await popover.evaluate((root) =>
      [root, ...root.querySelectorAll("*")].filter(
        (element) =>
          getComputedStyle(element).backgroundColor === "rgb(255, 255, 255)",
      ).length,
    );
    expect(whiteBackgrounds).toBe(0);
  });
});
