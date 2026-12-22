import {
  type BackendInfo,
  type MarkdownFileChangeEvent,
  MarkdownFileConflictError,
  MarkdownFileNotFoundError,
  MarkdownFilePermissionError,
  type Page,
  type StorageBackend,
  type StoredAsset,
} from "./storage";

export class ApiBackend implements StorageBackend {
  info: BackendInfo;
  canManageProjects = true;

  constructor(info: BackendInfo) {
    this.info = info;
  }

  private updateProjectInfo(projectPath?: string): void {
    this.info = {
      ...this.info,
      detail: projectPath || "Markdown file on disk",
      projectPath,
    };
  }

  private buildUrl(route: string, params?: Record<string, string>): string {
    const url = new URL(route, window.location.origin);
    const normalizedProjectPath = this.info.projectPath?.trim();

    if (normalizedProjectPath) {
      url.searchParams.set("projectPath", normalizedProjectPath);
    }

    Object.entries(params ?? {}).forEach(([key, value]) => {
      url.searchParams.set(key, value);
    });

    return `${url.pathname}${url.search}`;
  }

  async getMarkdownFile(relativePath: string): Promise<Page> {
    const res = await fetch(
      this.buildUrl("/api/markdown-file", {
        path: relativePath,
      }),
    );
    if (res.status === 404) {
      throw new MarkdownFileNotFoundError(relativePath);
    }
    if (res.status === 403) {
      throw new MarkdownFilePermissionError(relativePath);
    }
    if (!res.ok) {
      throw new Error(
        `Failed to get markdown file ${relativePath}: ${res.status}`,
      );
    }
    return res.json();
  }

  async saveMarkdownFile(
    relativePath: string,
    content: string,
    expectedVersion?: string,
  ): Promise<Page> {
    const res = await fetch(
      this.buildUrl("/api/markdown-file", { path: relativePath }),
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
          expectedVersion,
          projectPath: this.info.projectPath,
        }),
      },
    );
    if (res.status === 409) {
      const payload = (await res.json()) as { current?: Page };
      if (payload.current) {
        throw new MarkdownFileConflictError(payload.current);
      }
    }
    if (!res.ok) {
      throw new Error(
        `Failed to save markdown file ${relativePath}: ${res.status}`,
      );
    }
    return res.json();
  }

  /**
   * Reports the file changing on disk by asking for it every second, not over
   * a stream held open: a browser opens at most 6 connections to one host,
   * shared by all its pages, so six open pages each holding one left every
   * save queued for ever. A page that isn't visible asks only once it is.
   */
  watchMarkdownFile(
    relativePath: string,
    onChange: (event: MarkdownFileChangeEvent) => void,
  ): () => void {
    let stopped = false;
    let known: string | null | undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const url = this.buildUrl("/api/markdown-file", { path: relativePath });

    const check = async () => {
      timer = null;
      if (stopped) return;
      if (typeof document === "undefined" || !document.hidden) {
        try {
          const res = await fetch(url, { cache: "no-store" });
          let version: string | null | undefined;
          if (res.status === 404) version = null;
          else if (res.ok) {
            const page = (await res.json()) as { version?: string };
            version =
              typeof page.version === "string" ? page.version : undefined;
          }
          if (!stopped && version !== undefined) {
            if (known !== undefined && version !== known) {
              onChange({
                path: relativePath,
                exists: version !== null,
                version,
              });
            }
            known = version;
          }
        } catch (error) {
          console.error("Failed to check the markdown file on disk:", error);
        }
      }
      if (!stopped) timer = setTimeout(() => void check(), 1000);
    };
    void check();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }

  async saveAsset(file: File): Promise<StoredAsset> {
    const projectPath = this.info.projectPath;
    const requestUrl = this.buildUrl("/api/assets");
    const buffer = await file.arrayBuffer();
    let binary = "";
    const bytes = new Uint8Array(buffer);
    for (let index = 0; index < bytes.length; index += 1) {
      const byte = bytes[index];
      if (byte === undefined) continue;
      binary += String.fromCharCode(byte);
    }

    const res = await fetch(requestUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: file.name,
        mimeType: file.type || "application/octet-stream",
        dataBase64: btoa(binary),
        projectPath,
      }),
    });

    if (!res.ok) throw new Error(`Failed to save asset: ${res.status}`);
    return res.json();
  }

  resolveFileUrl(path: string): string | null {
    const normalized = path.replace(/^\.?\//, "");
    return this.buildUrl("/api/files", { path: normalized });
  }

  async openProject(path: string): Promise<void> {
    this.updateProjectInfo(path);
  }
}
