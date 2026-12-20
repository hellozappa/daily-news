# daily news

Check a Markdown note’s `today` checkbox to add its linked filename on its own line in that day’s daily note. Uncheck it to remove the link, including when you uncheck it on a later day.

## Install and use

Requires Obsidian 1.13.7 or later. Tested on macOS.

1. Download `main.js` and `manifest.json` from the [GitHub release](https://github.com/hellozappa/daily-news/releases), or build them from source with `npm ci` and `npm run build`. Copy both files to `.obsidian/plugins/daily-news/` inside your vault.
2. Open **Settings → Community plugins** in Obsidian and enable **daily news**.
3. Add a property named `today` with the **Checkbox** type. Check it, then open today’s daily note.

The plugin follows the Daily notes folder and date format. It creates a missing daily note using the configured template, with support for the built-in `{{title}}`, `{{date}}`, and `{{time}}` variables. A checked note first seen when the plugin starts is added to that day. A note that stays checked keeps its original entry across days. To add it to a later day, uncheck and check it again.

The plugin appends standalone links and uses an inline Obsidian comment to identify each one. Keep the comment with the link if you move it within the daily note. Links you add by hand are preserved. The plugin stores its link assignments locally in its Obsidian plugin data and makes no network requests.

## Clear all today checkboxes

Open the command palette and run **daily news: Uncheck all today checkboxes**. The confirmation shows how many notes will change. Choose **Uncheck** to clear them and remove their daily-note links.

In the results dialog, press **Command-Z** on macOS, **Ctrl-Z** on Windows or Linux, or choose **Undo**. After closing the dialog, use **daily news: Undo uncheck all today checkboxes** from the command palette. Undo covers the most recent batch in the current plugin session.

## Development

Run `npm run dev` for a watch build, `npm run lint` for lint checks, and `npm test` for automated checks. This project is available under the [MIT License](LICENSE).

Report bugs or request features in [GitHub Issues](https://github.com/hellozappa/daily-news/issues).

## Disclaimer

Use at your own risk. Things might go sideways, hard. I'm not responsible for any data loss or damage. You have been warned.

Always back up your data. Seriously.
