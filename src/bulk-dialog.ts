import { App, Modal, Platform, Setting } from "obsidian";

export interface BatchResult {
  changed: number;
  failed: number;
}

export function batchMessage(result: BatchResult, action: string): string {
  const summary = action + " " + result.changed + (result.changed === 1 ? " checkbox." : " checkboxes.");
  return result.failed ? summary + " Could not update " + result.failed + " notes." : summary;
}

export class BulkDialog extends Modal {
  private openDialog = false;
  private canUndo = false;

  constructor(
    app: App,
    private readonly count: number,
    private readonly clear: () => Promise<BatchResult>,
    private readonly undo: () => Promise<BatchResult>,
    private readonly closed: () => void,
  ) {
    super(app);
    this.scope.register(["Mod"], "z", () => {
      if (this.canUndo) void this.restore();
      return false;
    });
  }

  onOpen(): void {
    this.openDialog = true;
    this.setTitle("Uncheck all today checkboxes?");
    this.setContent(
      "This will uncheck " + this.count + (this.count === 1 ? " note" : " notes")
      + " and remove the corresponding links from their daily notes.",
    );
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((button) => button.setButtonText("Uncheck").setDestructive().onClick(() => this.confirm()));
  }

  onClose(): void {
    this.openDialog = false;
    this.canUndo = false;
    this.closed();
  }

  private async confirm(): Promise<void> {
    this.setContent("Unchecking today checkboxes…");
    const result = await this.clear();
    this.showResult(batchMessage(result, "Unchecked"), result.changed > 0);
  }

  private async restore(): Promise<void> {
    this.canUndo = false;
    this.setContent("Restoring today checkboxes…");
    const result = await this.undo();
    this.showResult(batchMessage(result, "Restored"), result.failed > 0);
  }

  private showResult(message: string, canUndo: boolean): void {
    if (!this.openDialog) return;
    this.canUndo = canUndo;
    this.setTitle("Today checkboxes");
    const shortcut = Platform.isMacOS ? "Command-Z" : "Ctrl-Z";
    this.setContent(canUndo ? message + " Press " + shortcut + " or choose Undo." : message);
    const buttons = new Setting(this.contentEl);
    buttons.addButton((button) => button.setButtonText("Done").onClick(() => this.close()));
    if (canUndo) buttons.addButton((button) => button.setButtonText("Undo").onClick(() => this.restore()));
  }
}
