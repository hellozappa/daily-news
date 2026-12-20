import { moment, normalizePath, TFile, TFolder } from "obsidian";
import type { App } from "obsidian";
import type { Moment } from "moment";

// Obsidian exports Moment as a callable, even though its declaration imports a namespace.
export const localTime = moment as unknown as () => Moment;

export async function findOrCreateDailyNote(app: App, day: Moment, source: TFile): Promise<TFile | null> {
  const { vault } = app;
  const configPath = normalizePath(vault.configDir + "/daily-notes.json");
  const settings = (await vault.adapter.exists(configPath))
    ? JSON.parse(await vault.adapter.read(configPath)) as { folder?: string; format?: string; template?: string }
    : {};
  const name = day.format(settings.format || "YYYY-MM-DD");
  const path = normalizePath([settings.folder, name + ".md"].filter(Boolean).join("/"));
  if (source.path === path) return null;

  const existing = vault.getAbstractFileByPath(path);
  if (existing instanceof TFile) return existing;

  let content = "";
  if (settings.template) {
    const templatePath = normalizePath(settings.template);
    const template = vault.getAbstractFileByPath(templatePath)
      ?? vault.getAbstractFileByPath(templatePath + ".md");
    if (!(template instanceof TFile)) {
      throw new Error("Could not find the configured daily note template.");
    }
    content = (await vault.cachedRead(template)).replace(
      /\{\{\s*(title|date|time)(?::([^}]+))?\s*\}\}/g,
      (_match: string, key: string, format?: string) => {
        if (key === "title") return name.split("/").at(-1) ?? name;
        return day.format(format || (key === "date" ? "YYYY-MM-DD" : "HH:mm"));
      },
    );
  }

  let folder = "";
  for (const part of path.split("/").slice(0, -1)) {
    folder = folder ? folder + "/" + part : part;
    if (vault.getAbstractFileByPath(folder) instanceof TFolder) continue;
    try {
      await vault.createFolder(folder);
    } catch (error) {
      if (!(vault.getAbstractFileByPath(folder) instanceof TFolder)) throw error;
    }
  }

  try {
    return await vault.create(path, content);
  } catch (error) {
    const concurrentFile = vault.getAbstractFileByPath(path);
    if (concurrentFile instanceof TFile) return concurrentFile;
    throw error;
  }
}
