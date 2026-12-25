import { afterEach, expect, test } from "vitest";
import { mustNotDraw, sanitizeDiagram } from "./diagram";
import { blockRemoteImages, imagePolicy } from "./images";

const policy = (remote: boolean) => imagePolicy("/n/a.md", remote, (p) => `image://localhost${p}`);

const DRAWN = `<svg id="m1" xmlns="http://www.w3.org/2000/svg" aria-roledescription="flowchart">
<style>#m1 .node{fill:red}#m1 .x{background-image:url(https://example.com/c.png)}</style>
<g class="node" onclick="alert(1)"><rect style="fill:blue" marker-end="url(#m1_end)"/>
<foreignObject width="9" height="9"><div xmlns="http://www.w3.org/1999/xhtml"><span class="nodeLabel"><p>Hi<img src="https://example.com/l.png"></p></span><form><input></form><iframe src="x"></iframe></div></foreignObject></g>
<image href="https://example.com/a.png"/><image xlink:href="https://example.com/b.png"/>
<image href="data:image/png;base64,AA"/><image href="pic.png"/>
<script>alert(1)</script></svg>`;

const insert = (remote: boolean) => {
  const el = document.createElement("div");
  el.append(sanitizeDiagram(DRAWN, policy(remote)));
  return el;
};
const sources = (el: Element) =>
  [...el.querySelectorAll("image")].map((i) => i.getAttribute("href"));

afterEach(() => document.head.replaceChildren());

test("test_mermaid_svg_is_sanitised", () => {
  const el = insert(false);
  expect(el.querySelector("script, form, input, iframe, [onclick]")).toBeNull();
  expect(el.innerHTML.replace(/data-remote-src="[^"]*"/, "")).not.toMatch(
    /(?:src|href)="https?:|url\(http/,
  );
  expect(sources(el)).toEqual([
    null,
    null,
    "data:image/png;base64,AA",
    "image://localhost/n/pic.png",
  ]);
  // What Mermaid needs stays.
  expect(el.querySelector("svg > style")?.textContent).toContain("#m1 .node{fill:red}");
  expect(el.querySelector("foreignObject > div > span.nodeLabel > p")?.textContent).toBe("Hi");
  expect(el.querySelector("rect")?.getAttribute("marker-end")).toBe("url(#m1_end)");
  expect(el.querySelector("svg")?.getAttribute("aria-roledescription")).toBe("flowchart");
});

test("test_mermaid_remote_images_kept_when_allowed", () => {
  const el = insert(true);
  expect(sources(el).slice(0, 2)).toEqual([
    "https://example.com/a.png",
    "https://example.com/b.png",
  ]);
  expect(el.querySelector("img")?.getAttribute("src")).toBe("https://example.com/l.png");
});

test("test_mermaid_image_source_not_drawn_while_another_document_may_load_images", () => {
  const image = 'graph LR\n  A@{ img: "https://example.com/a.png" }';
  expect(mustNotDraw(image, policy(false))).toBe(true);
  expect(mustNotDraw(image, policy(true))).toBe(false);
  expect(mustNotDraw("graph LR\n  A[one\\ntwo] --> B", policy(false))).toBe(false);
  // With the CSP narrowed, nothing can load: Mermaid may draw.
  blockRemoteImages();
  expect(mustNotDraw(image, policy(false))).toBe(false);
});
