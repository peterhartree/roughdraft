import { describe, expect, it } from "vitest";
import { widestNaturalWidth } from "./wide-content-width";

function table(width?: string) {
  const el = document.createElement("table");
  if (width) el.style.width = width;
  return el;
}

function diagram(width: string) {
  const el = document.createElement("div");
  el.style.setProperty("--mermaid-frame-width", width);
  return el;
}

function image(naturalWidth: number) {
  const el = document.createElement("img");
  Object.defineProperty(el, "naturalWidth", { value: naturalWidth });
  return el;
}

describe("widestNaturalWidth", () => {
  it("is zero with nothing wider than the text", () => {
    expect(widestNaturalWidth([], 944, 1152)).toBe(0);
  });

  it("gives a table with set column widths that width, however wide", () => {
    expect(widestNaturalWidth([table("1400px")], 944, 1152)).toBe(1400);
  });

  it("gives any other table substantially more room than the text", () => {
    expect(widestNaturalWidth([table()], 944, 1152)).toBe(1152);
  });

  it("caps an image at the furthest it may break out", () => {
    expect(widestNaturalWidth([image(2000)], 944, 1152)).toBe(944);
    expect(widestNaturalWidth([image(800)], 944, 1152)).toBe(800);
  });

  it("takes the widest of several blocks", () => {
    expect(widestNaturalWidth([image(800), diagram("1200px")], 944, 1152)).toBe(
      1200,
    );
  });
});
