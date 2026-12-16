// Takes the real screenshots for the promo video from the e2e build's in-memory shell (the
// same fake Tauri backend the e2e specs use), into demo/build/. Offline and deterministic.
// Run through `make demo`.
/* global process */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const root = resolve(import.meta.dirname, "..");
const out = join(root, "demo/build");
mkdirSync(out, { recursive: true });
const port = 4198;
const base = `http://localhost:${port}`;
const vite = join(root, "node_modules/vite/bin/vite.js");

execFileSync(process.execPath, [vite, "build", "--mode", "e2e"], { cwd: root, stdio: "ignore" });
const server = spawn(
  process.execPath,
  [vite, "preview", "--mode", "e2e", "--port", String(port), "--strictPort"],
  { cwd: root, stdio: "ignore" },
);

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/e2e/shell.html`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("preview server did not start");
}

try {
  await waitForServer();
  const browser = await chromium.launch();
  const open = async (query, scheme = "light", size = { width: 1200, height: 660 }) => {
    const ctx = await browser.newContext({ viewport: size, colorScheme: scheme });
    const page = await ctx.newPage();
    await page.goto(`${base}/e2e/shell.html?${query}`);
    await page.locator(".sheet table:visible").first().waitFor();
    await page.waitForTimeout(800);
    return page;
  };
  const shot = (page, name) => page.screenshot({ path: join(out, `${name}.png`) });
  const click = (page, action) => page.locator(`.bar-button[data-action=${action}]`).click();

  // The document as one page, light and dark, and with find and the outline.
  let page = await open("demo");
  await shot(page, "page-light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(500);
  await shot(page, "page-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await click(page, "find");
  await page.locator(".find-input").pressSequentially("page");
  await page.waitForTimeout(500);
  await shot(page, "page-find");
  await page.locator(".find-input").press("Escape");
  await click(page, "outline");
  await page.waitForTimeout(500);
  await shot(page, "page-outline");

  // A narrow window beside the Markdown source.
  page = await open("demo", "light", { width: 720, height: 600 });
  await shot(page, "page-narrow");

  // Stretch: a table wider than the book column, before and after the toggle.
  page = await open("demo&wide");
  await shot(page, "stretch-before");
  await click(page, "wideSheet");
  await page.waitForTimeout(600);
  await shot(page, "stretch-after");

  // Widen the text: zoom in on the same page.
  page = await open("demo");
  await shot(page, "zoom-before");
  for (let i = 0; i < 4; i++) await click(page, "zoomIn");
  await page.waitForTimeout(600);
  await shot(page, "zoom-after");
  await browser.close();
  console.log(`screenshots in ${out}`);
} finally {
  server.kill();
}
