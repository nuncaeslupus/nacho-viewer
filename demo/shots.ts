// The real window shell over the in-memory core, with the promo's documents: demo/shots.mjs
// photographs it. Served only by `vite --mode e2e`, never built into the app.
import { fakeBackend } from "../src/ui/fake-backend";
import { Shell } from "../src/ui/shell";

const files: Record<string, string> = {
  "/home/you/notes/README.md": "# Readme\n",
  "/home/you/notes/field-notes.md": [
    "# Field notes on typesetting",
    "Markdown is a *writing* format. **Nacho Viewer** treats it as a *reading* one: every file opens as a page.",
    "> [!TIP]\n> Open any `.md` file and it reads like a finished document.",
    "## What a good page needs",
    "1. A comfortable measure\n2. Generous leading\n3. ==Highlights== that survive printing",
    "## Tables",
    "Ruled and aligned.",
    "## Code",
    "Highlighted.",
  ].join("\n\n"),
  "/home/you/notes/rich.md": [
    "> [!NOTE]\n> Alerts, math and diagrams are drawn for you.",
    "$$e^{i\\pi} + 1 = 0 \\qquad \\sum_{n \\ge 1} \\frac{1}{n^2} = \\frac{\\pi^2}{6}$$",
    "```mermaid\nflowchart LR\n  A[Write .md] --> B[Open it] --> C[Read or print]\n```",
  ].join("\n\n"),
  "/home/you/notes/table.md": [
    "# Typefaces at a glance",
    "| Typeface | Designer | Year | Style | Best for | Weights |\n| --- | --- | --- | --- | --- | --- |\n| EB Garamond | Georg Duffner | 2010 | Old-style serif | Long-form reading | 400 to 800 |\n| Figtree | Erik Kennedy | 2022 | Geometric sans | Interface labels | 300 to 900 |\n| JetBrains Mono | JetBrains | 2020 | Monospace | Code blocks | 100 to 800 |",
  ].join("\n\n"),
  // The store pictures' documents: a trip, told in what Markdown can hold.
  "/home/you/notes/lisbon.md": [
    "# Lisbon weekend",
    "An easy pace, mostly **on foot**, with a tram ride and one evening of music.",
    "| Day | Morning | Afternoon | Evening |\n| --- | --- | --- | --- |\n| Saturday | Alfama | Tram 28 | Live fado |\n| Sunday | Belém | River walk | Sunset view |",
    "> [!TIP]\n> Start Belém early, before the queues.",
    "## Before you go",
    "1. Book the fado dinner\n2. ==Pack shoes with grip==: the hills are steep",
    "## Budget",
    "To be agreed.",
    "## Packing list",
    "- [x] Tickets",
  ].join("\n\n"),
  "/home/you/notes/typefaces.md": [
    "# Typefaces at a glance",
    "| Typeface | Designer | Year | Style | Best for | Weights | Licence |\n| --- | --- | --- | --- | --- | --- | --- |\n| EB Garamond | Georg Duffner | 2010 | Old-style serif | Long-form reading | 400–800 | OFL |\n| Figtree | Erik Kennedy | 2022 | Geometric sans | Interface labels | 300–900 | OFL |\n| Inter | Rasmus Andersson | 2017 | Neo-grotesque sans | Screens and apps | 100–900 | OFL |\n| JetBrains Mono | JetBrains | 2020 | Monospace | Code blocks | 100–800 | OFL |\n| Source Serif | Frank Grießhammer | 2014 | Transitional serif | Documents and print | 200–900 | OFL |",
  ].join("\n\n"),
};
const name = new URLSearchParams(location.search).get("doc") ?? "field-notes";
const root = document.getElementById("app") as HTMLElement;
const open = ["/home/you/notes/README.md", `/home/you/notes/${name}.md`];
void new Shell(root, fakeBackend(files, open).backend).start();
