interface EntryLocation {
  id?: string;
  link?: string;
}

export function updateEntry(
  content: string,
  previous: EntryLocation,
  link?: string,
  renamedLink?: string,
): { content: string; ownedLink?: string } {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  const marker = previous.id ? " %% daily-news:" + previous.id + " %%" : undefined;
  let index = marker ? lines.findIndex((line) => line.endsWith(marker)) : -1;
  if (index < 0 && previous.link) {
    const matches = lines.flatMap((line, index) =>
      line === previous.link || line === renamedLink ? [index] : []);
    // A manually copied duplicate makes it impossible to identify the plugin's line.
    if (matches.length > 1) return { content };
    index = matches[0] ?? -1;
  }

  const hasOtherLink = link !== undefined && lines.some((line, i) => i !== index && line === link);
  if (index >= 0) {
    if (link === undefined || hasOtherLink) {
      lines.splice(index, 1);
      return { content: lines.join(eol) };
    }
    if (lines[index] === link) return { content, ownedLink: link };
    lines[index] = link;
    return { content: lines.join(eol), ownedLink: link };
  }
  if (link === undefined || hasOtherLink) return { content };

  const separator = !content || content.endsWith(eol + eol) ? "" : content.endsWith(eol) ? eol : eol + eol;
  return { content: content + separator + link + eol, ownedLink: link };
}
