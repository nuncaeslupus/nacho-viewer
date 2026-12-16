// Records the README demo GIF from the e2e build's in-memory shell (the same fake Tauri backend
// the e2e specs use): a typeset document opens, is scrolled, searched, and flipped to dark.
// Offline and deterministic. Run through `make demo`.
/* global process */
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const root = resolve(import.meta.dirname, "..");
const port = 4198;
const base = `http://localhost:${port}`;
const out = join(root, "demo/demo.gif");
const tmp = mkdtempSync(join(tmpdir(), "demo-"));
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
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const ctx = await browser.newContext({
    viewport: { width: 1200, height: 800 },
    recordVideo: { dir: tmp, size: { width: 1200, height: 800 } },
    colorScheme: "light",
  });
  const page = await ctx.newPage();
  const pause = (ms) => page.waitForTimeout(ms);

  await page.goto(`${base}/e2e/shell.html?demo`);
  await page.locator(".katex").first().waitFor({ state: "attached" });
  await pause(3000);

  // Read down the page: table, code, math.
  await page.mouse.move(600, 400);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 110);
    await pause(450);
  }
  await pause(1500);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, -110);
    await pause(250);
  }
  await pause(800);

  // Find in the document.
  await page.locator(".bar-button[data-action=find]").click();
  await page.locator(".find-input").pressSequentially("page", { delay: 160 });
  await pause(1500);
  await page.locator(".find-input").press("Enter");
  await pause(1200);
  await page.locator(".find-input").press("Enter");
  await pause(1500);
  await page.locator(".find-input").press("Escape");
  await pause(600);

  // The same page in dark.
  await page.emulateMedia({ colorScheme: "dark" });
  await pause(3000);
  await page.mouse.move(600, 400);
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, 120);
    await pause(400);
  }
  await pause(2000);

  const webm = join(tmp, "demo.webm");
  await ctx.close();
  await page.video().saveAs(webm);
  await browser.close();

  execFileSync(
    "ffmpeg",
    [
      "-y", "-v", "error", "-i", webm,
      "-vf", "fps=8,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=bayer",
      out,
    ],
    { stdio: "inherit" },
  );
  console.log(`wrote ${out}`);
} finally {
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}
