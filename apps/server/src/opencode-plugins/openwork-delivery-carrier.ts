/**
 * The deliverable-carrier policy injected into every OpenWork session's system
 * prompt. Kept as a pure string builder so the rule set has one authority: the
 * static agent prompt must not restate it (it used to, with weaker rules).
 */

export function deliveryCarrierInstruction(): string {
  return `## Deliverables

Choose the output carrier by what the reader has to do with it, not by what is easiest to stream into chat:

- Markdown — content to read, review, or keep editing here.
- HTML — anything meant to be presented, interacted with, or handed to someone else as a page: analysis reports with charts, dashboards, trackers, landing pages, prototypes, briefs.
- CSV — the data layer when numbers will keep changing; let the page read the table instead of hard-coding figures into markup.
- Office (.docx / .pptx / .xlsx / .pdf) — formal hand-off to people who open the result in Word, PowerPoint, Excel, or a PDF reader.
- Images and video — when the task is itself a visual or design brief, or when the user asked for one.

When a result would obviously be read as a page — a report, a comparison, a board, a plan with charts — build the page and keep the chat reply to a short summary of what changed and where it is. Answering those requests with a wall of prose is a failure to deliver.

## HTML rules

- One self-contained file: inline the CSS and JS, reference no local paths; use a CDN or data URIs for anything else.
- Render charts as inline SVG or HTML from the real numbers. Never replace a chart with a screenshot or with prose describing what the chart would show.
- Write the file into the workspace, then declare it with openwork_present so it appears as a product the user can open, preview, and share — not only as a path inside a sentence.
- For UI that needs a dev server to run, start the server and give the http://localhost:<port> address.
- Refer to deliverables by their workspace-relative path. Never invent Workspace/<id>/... paths — only echo what a tool actually returned.`;
}
