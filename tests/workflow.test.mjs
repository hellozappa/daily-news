import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { runInThisContext } from "node:vm";
import { build } from "esbuild";
import moment from "moment";

class File {
  extension = "md";

  constructor(path, content = "") {
    this.path = path;
    this.content = content;
  }

  get basename() {
    return this.path.split("/").at(-1).slice(0, -3);
  }
}

class Folder {}

test("checkbox entries survive restart, update after rename, and support confirmed bulk clear and undo", async () => {
  const result = await build({
    entryPoints: ["src/main.ts"],
    bundle: true,
    external: ["obsidian"],
    format: "cjs",
    write: false,
  });
  const vault = new EventEmitter();
  const metadataCache = new EventEmitter();
  let stored = null;
  let date = "2026-12-20";
  const source = new File("Library/Story.md");
  const template = new File("Templates/Daily.md", "# {{title}}\nPublished {{date:MMM D}}\n");
  const files = new Map([[source.path, source], [template.path, template]]);
  Object.assign(vault, {
    configDir: ".obsidian",
    adapter: {
      exists: async () => true,
      read: async () => JSON.stringify({ folder: "Daily", template: template.path, format: "YYYY/MM/DD" }),
    },
    getAbstractFileByPath: (path) => files.get(path),
    getMarkdownFiles: () => [...files.values()].filter((file) => file instanceof File),
    createFolder: async (path) => files.set(path, new Folder()),
    create: async (path, content) => {
      const file = new File(path, content);
      files.set(path, file);
      return file;
    },
    cachedRead: async (file) => file.content,
    process: async (file, transform) => { file.content = transform(file.content); },
  });
  metadataCache.getFileCache = (file) => file.cache ?? {};
  const app = {
    vault,
    metadataCache,
    workspace: { onLayoutReady: (callback) => callback() },
    fileManager: {
      generateMarkdownLink: (file, _source, _subpath, alias) => "[[" + file.path + "|" + alias + "]]",
      async processFrontMatter(file, change) {
        change(file.cache.frontmatter);
        metadataCache.emit("changed", file);
      },
    },
  };
  let dialog;
  class Modal {
    contentEl = { buttons: new Map() };
    scope = { register: (_modifiers, _key, action) => { this.undoShortcut = action; } };
    setTitle(title) { this.title = title; }
    setContent(content) { this.content = content; this.contentEl.buttons.clear(); }
    open() { dialog = this; this.onOpen(); }
    close() { this.onClose(); }
  }
  class Setting {
    constructor(element) { this.buttons = element.buttons; }
    addButton(setup) {
      let label;
      const button = {
        setButtonText(text) { label = text; return this; },
        setDestructive() { return this; },
        onClick: (action) => this.buttons.set(label, action),
      };
      setup(button);
      return this;
    }
  }
  class Plugin {
    app = app;
    listeners = [];
    commands = new Map();
    addCommand(command) { this.commands.set(command.id, command); }
    registerEvent(ref) { this.listeners.push(ref); }
    async saveData(data) { stored = structuredClone(data); }
    async loadData() { return structuredClone(stored); }
  }
  for (const emitter of [vault, metadataCache]) {
    const on = emitter.on.bind(emitter);
    emitter.on = (event, listener) => {
      on(event, listener);
      return () => emitter.off(event, listener);
    };
  }
  const obsidian = {
    TFile: File,
    TFolder: Folder,
    Plugin,
    Modal,
    Setting,
    Notice: class {},
    Platform: { isMacOS: true },
    normalizePath: (path) => path,
    moment: () => moment(date + "T09:00:00"),
  };
  const module = { exports: {} };
  runInThisContext("(function(require,module){" + result.outputFiles[0].text + "\n})")(
    () => obsidian, module,
  );
  const DailyNews = module.exports.default;
  let plugin = new DailyNews();
  await plugin.onload();

  source.cache = { frontmatter: { today: "true" } };
  metadataCache.emit("changed", source);
  await plugin.queue;
  assert.equal(files.has("Daily/2026/12/20.md"), false);

  source.cache.frontmatter.today = true;
  metadataCache.emit("changed", source);
  metadataCache.emit("changed", source);
  await plugin.queue;
  const daily = files.get("Daily/2026/12/20.md");
  assert.match(daily.content, /^# 20\nPublished Dec 20\n/);
  assert.equal(daily.content.match(/\[\[Library\/Story.md\|Story\]\]/g).length, 1);
  assert.match(daily.content, /^\[\[Library\/Story.md\|Story\]\]$/m);
  const id = "12345678-1234-1234-1234-123456789abc";
  stored[source.path] = { dailyPath: daily.path, id };
  daily.content = daily.content.replace(
    "\n[[Library/Story.md|Story]]",
    "\n- [[Library/Story.md|Story]] %% daily-news:" + id + " %%",
  );
  for (const unsubscribe of plugin.listeners) unsubscribe();
  plugin.onunload();

  date = "2026-12-21";
  plugin = new DailyNews();
  await plugin.onload();
  await plugin.queue;
  assert.equal(files.has("Daily/2026/12/21.md"), false);
  assert.match(daily.content, /^\[\[Library\/Story.md\|Story\]\]$/m);
  assert.doesNotMatch(daily.content, /daily-news:/);

  const oldPath = source.path;
  files.delete(oldPath);
  source.path = "Library/Renamed.md";
  files.set(source.path, source);
  daily.content = daily.content.replace("Library/Story.md|Story", "Library/Renamed.md|Story");
  vault.emit("rename", source, oldPath);
  await plugin.queue;
  assert.match(daily.content, /\[\[Library\/Renamed.md\|Renamed\]\]/);

  const manual = "- [[Library/Renamed.md|Renamed]]\n";
  daily.content += manual;
  source.cache.frontmatter.today = false;
  metadataCache.emit("changed", source);
  await plugin.queue;
  assert.equal(daily.content, "# 20\nPublished Dec 20\n\n" + manual);

  source.cache.frontmatter.today = true;
  metadataCache.emit("changed", source);
  await plugin.queue;
  const currentDaily = files.get("Daily/2026/12/21.md");
  assert.match(currentDaily.content, /^\[\[Library\/Renamed.md\|Renamed\]\]$/m);
  assert.doesNotMatch(currentDaily.content, /daily-news:/);

  const second = new File("Library/Second.md");
  second.cache = { frontmatter: { today: true } };
  files.set(second.path, second);
  const unchecked = new File("Library/Unchecked.md");
  unchecked.cache = { frontmatter: { today: false } };
  files.set(unchecked.path, unchecked);
  metadataCache.emit("changed", second);
  await plugin.queue;

  const clear = plugin.commands.get("uncheck-all-today").callback;
  clear();
  assert.match(dialog.content, /uncheck 2 notes/);
  dialog.undoShortcut();
  assert.equal(source.cache.frontmatter.today, true);
  dialog.contentEl.buttons.get("Cancel")();
  assert.equal(second.cache.frontmatter.today, true);

  clear();
  await dialog.contentEl.buttons.get("Uncheck")();
  await plugin.queue;
  assert.equal(source.cache.frontmatter.today, false);
  assert.equal(second.cache.frontmatter.today, false);
  assert.doesNotMatch(currentDaily.content, /Renamed|Second/);
  assert.match(dialog.content, /Command-Z/);

  date = "2026-12-22";
  dialog.undoShortcut();
  await plugin.queue;
  await plugin.queue;
  assert.equal(source.cache.frontmatter.today, true);
  assert.equal(second.cache.frontmatter.today, true);
  assert.equal(unchecked.cache.frontmatter.today, false);
  assert.match(currentDaily.content, /Renamed/);
  assert.match(currentDaily.content, /Second/);
  assert.equal(files.has("Daily/2026/12/22.md"), false);

  dialog.close();
  clear();
  await dialog.contentEl.buttons.get("Uncheck")();
  await plugin.queue;
  dialog.close();
  const paletteUndo = plugin.commands.get("undo-uncheck-all-today").checkCallback;
  assert.equal(paletteUndo(true), true);
  assert.equal(paletteUndo(false), true);
  await plugin.queue;
  await plugin.queue;
  assert.equal(source.cache.frontmatter.today, true);
  assert.equal(second.cache.frontmatter.today, true);
  assert.equal(paletteUndo(true), false);

  const copiedLink = "[[Library/Second.md|Second]]";
  currentDaily.content += "\n" + copiedLink + "\n";
  second.cache.frontmatter.today = false;
  metadataCache.emit("changed", second);
  await plugin.queue;
  assert.equal(currentDaily.content.split(copiedLink).length - 1, 2);
});
