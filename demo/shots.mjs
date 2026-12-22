// Photographs the real interface for demo/board.yaml into demo/shots/*.png:
//   npm exec -- vite --mode e2e &   then   node demo/shots.mjs
// Run it again when the toolbar or a dialog changes.
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
// Every picture is drawn 760x366 on the board; a wider window shows more, smaller.
const sizes = { rich: 960, table: 1250, "table-wide": 1250 };

async function shot(name, { doc = "field-notes", scheme = "light", act } = {}) {
  const width = sizes[name] ?? 760;
  const viewport = { width, height: Math.round((width * 366) / 760) };
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2, colorScheme: scheme });
  await page.goto(`http://localhost:1420/demo/shots.html?doc=${doc}`);
  await page.waitForTimeout(1500);
  if (act) {
    await act(page);
    await page.waitForTimeout(700);
  }
  await page.screenshot({ path: `demo/shots/${name}.png` });
  if (name === "table") {
    // Where the board's cursor clicks, in the board's units.
    const b = await page.getByRole("button", { name: "Fill the window" }).boundingBox();
    const k = 760 / width;
    console.log("Fill the window:", Math.round((b.x + b.width / 2) * k), Math.round((b.y + b.height / 2) * k));
  }
  await page.close();
}

await shot("page");
await shot("source", { act: (p) => p.keyboard.press("Control+u") });
await shot("dark", { scheme: "dark" });
await shot("rich", { doc: "rich", act: (p) => p.mouse.move(400, 300).then(() => p.mouse.wheel(0, 70)) });
await shot("table", { doc: "table" });
await shot("table-wide", { doc: "table", act: (p) => p.keyboard.press("Control+9") });
await shot("outline", { act: (p) => p.keyboard.press("Control+b") });
await shot("print", { act: (p) => p.keyboard.press("Control+p") });
await browser.close();
