import { expect, test } from "@playwright/test";
import {
  createMarkdownProject,
  openMarkdownFile,
  readProjectFile,
  removeMarkdownProject,
  richTextEditor,
  writeProjectFile,
} from "./helpers";

const markdown = [
  "| Name | Role | Team |",
  "| --- | --- | --- |",
  "| Alpha | First | Red |",
  "| Beta | Second | Blue |",
  "",
].join("\n");

function headerCells(saved: string): string[] {
  const header = saved.split("\n").find((line) => line.startsWith("|")) ?? "";
  return header
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());
}

test.describe("table column actions", () => {
  let projectDir: string;

  test.beforeEach(() => {
    projectDir = createMarkdownProject("table-column-actions");
  });

  test.afterEach(() => {
    removeMarkdownProject(projectDir);
  });

  const cases = [
    ["delete-column", ["Name", "Team"]],
    ["insert-column-left", ["Name", "", "Role", "Team"]],
    ["insert-column-right", ["Name", "Role", "", "Team"]],
  ] as const;

  for (const [action, expectedHeader] of cases) {
    test(`${action} from the context menu`, async ({ page }) => {
      const filePath = writeProjectFile(projectDir, "table.md", markdown);
      await openMarkdownFile(page, filePath);
      const editor = richTextEditor(page);
      await expect(editor).toContainText("Second");

      const targetCell = editor.getByRole("cell", { name: "Second" });
      await targetCell.click();
      await targetCell.click({ button: "right" });

      const button = page.getByTestId(`editor-context-menu-action-${action}`);
      await expect(button).toBeEnabled();
      await button.click();

      await expect(() => {
        const saved = readProjectFile(projectDir, "table.md");
        expect(headerCells(saved)).toEqual([...expectedHeader]);
        expect(saved).toContain("Beta");
      }).toPass();
    });
  }
});
