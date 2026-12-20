import { Notice, Plugin, TFile } from "obsidian";
import { findOrCreateDailyNote, localTime } from "./daily-note";
import { updateEntry } from "./entry";
import { batchMessage, BulkDialog } from "./bulk-dialog";
import type { BatchResult } from "./bulk-dialog";

interface Entry {
  id: string;
  dailyPath: string;
}

interface ClearedNote {
  file: TFile;
  entry?: Entry;
}

export default class DailyNewsPlugin extends Plugin {
  private entries = new Map<string, Entry>();
  private queue = Promise.resolve();
  private active = false;
  private bulkDialog?: BulkDialog;
  private batchRunning = false;
  private lastClear: ClearedNote[] = [];

  async onload(): Promise<void> {
    const saved = (await this.loadData()) as Record<string, Entry> | null;
    this.entries = new Map(Object.entries(saved ?? {}));
    this.active = true;

    this.addCommand({
      id: "uncheck-all-today",
      name: "Uncheck all today checkboxes",
      callback: () => this.confirmClear(),
    });
    this.addCommand({
      id: "undo-uncheck-all-today",
      name: "Undo uncheck all today checkboxes",
      checkCallback: (checking) => {
        if (this.batchRunning || !this.lastClear.length) return false;
        if (!checking) void this.runBatch(this.lastClear, true).then((result) => {
          new Notice(batchMessage(result, "Restored"));
        });
        return true;
      },
    });

    const { metadataCache, vault, workspace } = this.app;
    this.registerEvent(metadataCache.on("changed", (file) => {
      const day = localTime();
      void this.enqueue(() => this.sync(file, day));
    }));
    this.registerEvent(vault.on("delete", (file) => {
      void this.enqueue(async () => {
        for (const sourcePath of this.entries.keys()) {
          if (sourcePath === file.path || sourcePath.startsWith(file.path + "/")) {
            await this.remove(sourcePath);
          }
        }
      });
    }));
    this.registerEvent(vault.on("rename", (file, oldPath) => {
      const newPath = file.path;
      void this.enqueue(() => this.rename(oldPath, newPath));
    }));
    workspace.onLayoutReady(() => {
      const day = localTime();
      for (const file of vault.getMarkdownFiles()) {
        const cache = metadataCache.getFileCache(file);
        if (cache?.frontmatter?.today === true || this.entries.has(file.path)) {
          void this.enqueue(() => this.sync(file, day));
        }
      }
    });
  }

  onunload(): void {
    this.active = false;
    this.bulkDialog?.close();
  }

  private enqueue<T>(action: () => Promise<T>): Promise<T | undefined> {
    const job = this.queue.then(() => this.active ? action() : undefined);
    this.queue = job.then(() => undefined, (error: unknown) => console.error("[daily news]", error));
    return job.catch(() => undefined);
  }

  private confirmClear(): void {
    if (this.bulkDialog || this.batchRunning) return;
    const { vault, metadataCache } = this.app;
    const notes = vault.getMarkdownFiles()
      .filter((file) => metadataCache.getFileCache(file)?.frontmatter?.today === true)
      .map((file) => ({ file }));
    if (!notes.length) {
      new Notice("No today checkboxes are checked.");
      return;
    }
    this.bulkDialog = new BulkDialog(
      this.app,
      notes.length,
      () => this.runBatch(notes, false),
      () => this.runBatch(this.lastClear, true),
      () => { this.bulkDialog = undefined; },
    );
    this.bulkDialog.open();
  }

  private async runBatch(notes: ClearedNote[], restore: boolean): Promise<BatchResult> {
    this.batchRunning = true;
    try {
      return await this.enqueue(() => this.changeCheckboxes(notes, restore))
        ?? { changed: 0, failed: notes.length };
    } finally {
      this.batchRunning = false;
    }
  }

  private async changeCheckboxes(notes: ClearedNote[], restore: boolean): Promise<BatchResult> {
    const { vault, fileManager } = this.app;
    const changed: ClearedNote[] = [];
    const failed: ClearedNote[] = [];
    const unchanged = new Error("Checkbox state has changed");
    const entries = new Map(this.entries);

    for (const note of notes) {
      const { file } = note;
      if (!this.active) break;
      if (vault.getAbstractFileByPath(file.path) !== file) continue;
      const entry = restore ? note.entry : entries.get(file.path);
      try {
        await fileManager.processFrontMatter(file, (frontmatter: { today?: unknown }) => {
          if (frontmatter.today !== !restore) throw unchanged;
          frontmatter.today = restore;
        });
        changed.push({ file, entry });
        if (restore && entry) entries.set(file.path, entry);
      } catch (error) {
        if (error === unchanged) continue;
        failed.push(note);
        console.error("[daily news]", file.path, error);
      }
    }

    if (restore) {
      this.lastClear = failed;
      if (changed.some(({ entry }) => entry)) await this.saveEntries(entries);
    } else if (changed.length) {
      this.lastClear = changed;
    }
    return { changed: changed.length, failed: failed.length };
  }

  private async sync(file: TFile, day: ReturnType<typeof localTime>): Promise<void> {
    const { vault, metadataCache, fileManager } = this.app;
    if (file.extension !== "md" || vault.getAbstractFileByPath(file.path) !== file) return;
    const cache = metadataCache.getFileCache(file);
    if (!cache) return;

    if (cache.frontmatter?.today !== true) {
      await this.remove(file.path);
      return;
    }

    const sourcePath = file.path;
    let entry = this.entries.get(sourcePath);
    const trackedDaily = entry && vault.getAbstractFileByPath(entry.dailyPath);
    const daily = trackedDaily instanceof TFile
      ? trackedDaily
      : await findOrCreateDailyNote(this.app, day, file);
    if (!daily || !this.active) return;

    if (!entry || entry.dailyPath !== daily.path) {
      entry = { id: entry?.id ?? crypto.randomUUID(), dailyPath: daily.path };
      const entries = new Map(this.entries).set(sourcePath, entry);
      await this.saveEntries(entries);
    }
    const { id } = entry;
    const link = fileManager.generateMarkdownLink(file, daily.path, "", file.basename);
    await this.writeEntry(daily, id, link);
  }

  private async remove(sourcePath: string): Promise<void> {
    const entry = this.entries.get(sourcePath);
    if (!entry) return;

    const daily = this.app.vault.getAbstractFileByPath(entry.dailyPath);
    if (daily instanceof TFile) {
      await this.writeEntry(daily, entry.id);
    }
    if (!this.active) return;
    const entries = new Map(this.entries);
    entries.delete(sourcePath);
    await this.saveEntries(entries);
  }

  private async rename(oldPath: string, newPath: string): Promise<void> {
    const movedPath = (path: string) => path === oldPath || path.startsWith(oldPath + "/")
      ? newPath + path.slice(oldPath.length)
      : path;
    const movedSources: string[] = [];
    const entries = new Map(this.entries);

    for (const [sourcePath, entry] of this.entries) {
      const source = movedPath(sourcePath);
      const dailyPath = movedPath(entry.dailyPath);
      if (source === sourcePath && dailyPath === entry.dailyPath) continue;
      entries.delete(sourcePath);
      entries.set(source, { ...entry, dailyPath });
      movedSources.push(source);
    }
    if (!movedSources.length) return;
    await this.saveEntries(entries);
    for (const path of movedSources) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) await this.sync(file, localTime());
    }
  }

  private async writeEntry(daily: TFile, id: string, link?: string): Promise<void> {
    const { vault } = this.app;
    const current = await vault.cachedRead(daily);
    if (!this.active || updateEntry(current, id, link) === current) return;
    await vault.process(daily, (content) => this.active ? updateEntry(content, id, link) : content);
  }

  private async saveEntries(entries: Map<string, Entry>): Promise<void> {
    await this.saveData(Object.fromEntries(entries));
    this.entries = entries;
  }
}
