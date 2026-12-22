import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiBackend } from "./api-backend";
import {
  MarkdownFileNotFoundError,
  MarkdownFilePermissionError,
} from "./storage";

describe("ApiBackend.getMarkdownFile", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  function backend() {
    return new ApiBackend({
      kind: "local-files",
      label: "Local file",
      detail: "/work",
      projectPath: "/work",
    });
  }

  it("identifies a missing file as permanently unavailable", async () => {
    global.fetch = vi.fn(async () => new Response(null, { status: 404 }));

    await expect(
      backend().getMarkdownFile("missing.md"),
    ).rejects.toBeInstanceOf(MarkdownFileNotFoundError);
  });

  it("does not classify a transient server failure as a missing file", async () => {
    global.fetch = vi.fn(async () => new Response(null, { status: 500 }));

    const error = await backend()
      .getMarkdownFile("available.md")
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(MarkdownFileNotFoundError);
    expect((error as Error).message).toContain("500");
  });

  it("identifies an unreadable file as a permission failure", async () => {
    global.fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: "Markdown file not readable",
            code: "permission-denied",
          }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        ),
    );

    const error = await backend()
      .getMarkdownFile("notes/locked.md")
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(MarkdownFilePermissionError);
    expect(error).not.toBeInstanceOf(MarkdownFileNotFoundError);
    expect((error as MarkdownFilePermissionError).path).toBe("notes/locked.md");
  });
});

// A browser opens at most 6 connections to one host, shared by every page of it: a page that held one open for good
// (an EventSource) left saves queued for ever once six pages were open (Workbench, 22 Dec 2026). The watcher asks
// instead, and reports a change of version or a file gone.
describe("ApiBackend.watchMarkdownFile", () => {
  const originalFetch = global.fetch;
  const originalEventSource = globalThis.EventSource;

  afterEach(() => {
    global.fetch = originalFetch;
    globalThis.EventSource = originalEventSource;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("holds no connection open and reports a changed or deleted file", async () => {
    vi.useFakeTimers();
    const opened = vi.fn();
    globalThis.EventSource = class {
      constructor() {
        opened();
      }
    } as unknown as typeof EventSource;
    let reply: () => Response = () => Response.json({ version: "v1" });
    global.fetch = vi.fn(async () => reply());
    const events: unknown[] = [];
    const stop = new ApiBackend({
      kind: "local-files",
      label: "Local file",
      detail: "/work",
      projectPath: "/work",
    }).watchMarkdownFile("doc.md", (e) => events.push(e));

    await vi.advanceTimersByTimeAsync(2500);
    expect(opened).not.toHaveBeenCalled();
    expect(events).toEqual([]);

    reply = () => Response.json({ version: "v2" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(events).toEqual([{ path: "doc.md", exists: true, version: "v2" }]);

    reply = () => new Response(null, { status: 404 });
    await vi.advanceTimersByTimeAsync(1500);
    expect(events.at(-1)).toEqual({
      path: "doc.md",
      exists: false,
      version: null,
    });

    stop();
    const calls = vi.mocked(global.fetch).mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(vi.mocked(global.fetch).mock.calls.length).toBe(calls);
  });
});
