export function updateEntry(content: string, id: string, link?: string): string {
  const marker = " %% daily-news:" + id + " %%";
  const entry = link === undefined ? undefined : link + marker;
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  const index = lines.findIndex((line) => line.endsWith(marker));
  if (index >= 0) {
    if (lines[index] === entry) return content;
    if (entry === undefined) lines.splice(index, 1);
    else lines[index] = entry;
    return lines.join(eol);
  }
  if (entry === undefined) return content;
  const separator = !content || content.endsWith(eol + eol) ? "" : content.endsWith(eol) ? eol : eol + eol;
  return content + separator + entry + eol;
}
