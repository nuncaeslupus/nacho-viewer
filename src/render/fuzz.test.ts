// Fuzz test: a Markdown file is untrusted input. Whatever bytes it holds, rendering
// must return a string, chunking must agree with a whole render, and the sanitised
// result must carry no script element, event handler or javascript: URL.
import fc from "fast-check";
import { expect, test } from "vitest";
import { render, renderChunks } from "./pipeline";
import { sanitize } from "./sanitize";

const FRAGMENTS = [
  "# ",
  "## ",
  "> ",
  "- ",
  "1. ",
  "```",
  "~~~",
  "|",
  "---",
  "***",
  "[x](",
  ")",
  "![i](",
  "<",
  ">",
  "<script>",
  "<img src=x onerror=1>",
  '<a href="javascript:1">',
  "<svg>",
  "<details>",
  "</div>",
  "$$",
  "$",
  "[^1]",
  "[^1]: ",
  "==",
  "~~",
  "\\",
  "&#0;",
  "&#x110000;",
  "<!--",
  "\u0000",
  "\r\n",
];
const sourceArb = fc
  .array(fc.oneof(fc.string(), fc.constantFrom(...FRAGMENTS)), { maxLength: 40 })
  .map((parts) => parts.join(""));

test("render never throws and always returns a string", () => {
  fc.assert(
    fc.property(fc.oneof(sourceArb, fc.string({ unit: "binary" })), (source) => {
      expect(typeof render(source)).toBe("string");
    }),
    { numRuns: 200 },
  );
});

test("renderChunks joins back to the whole render", () => {
  fc.assert(
    fc.property(sourceArb, fc.integer({ min: 1, max: 200 }), (source, size) => {
      expect(renderChunks(source, size).join("")).toBe(render(source));
    }),
    { numRuns: 200 },
  );
});

test("sanitised output has no script, event handler or javascript: URL", () => {
  fc.assert(
    fc.property(sourceArb, (source) => {
      const el = document.createElement("article");
      el.innerHTML = sanitize(render(source));
      expect(el.querySelector("script, iframe, object, embed")).toBeNull();
      for (const node of el.querySelectorAll("*")) {
        for (const attr of node.getAttributeNames()) {
          expect(attr.startsWith("on")).toBe(false);
          expect(node.getAttribute(attr)?.replace(/\s/g, "").toLowerCase()).not.toMatch(
            /^javascript:/,
          );
        }
      }
    }),
    { numRuns: 200 },
  );
});
