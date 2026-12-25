import DOMPurify from "dompurify";
import { type ImagePolicy, remoteImagesBlocked } from "./images";

const XLINK_NS = "http://www.w3.org/1999/xlink";
/** CSS that could fetch: anything but a `url()` to a fragment or embedded data. */
const EXTERNAL_CSS = /url\((?!\s*['"]?\s*(?:#|data:))|image-set\(|@import/gi;
/** What a diagram's source needs to make Mermaid load an image while it draws: an image shape, or
 * CSS (spelled out, or behind an escape; `\\n` is a line break in a label). */
const MAY_FETCH = /img|url\(|image-set\(|@import|\\(?!n)/i;

// HTML that Mermaid's labels use inside `foreignObject`, on top of the SVG and MathML profiles.
// biome-ignore format: a dense list reads better than one entry per line
const LABEL_TAGS = [
  "foreignobject", "div", "span", "p", "br", "b", "i", "strong", "em", "u", "s", "del", "code",
  "pre", "ul", "ol", "li", "sub", "sup", "small", "img",
];

const purify = DOMPurify(window);
let images: ImagePolicy | undefined;

// Runs in DOMPurify's inert document, so a dropped image was never fetched from here.
purify.addHook("afterSanitizeAttributes", (node) => {
  const css = node.getAttribute("style");
  if (css !== null && images) node.setAttribute("style", localCss(css));
  if (node.localName === "style" && images) node.textContent = localCss(node.textContent ?? "");
  if (node instanceof HTMLImageElement) images?.(node);
  else if (node.localName === "image" || node.localName === "feImage") {
    const href = node.getAttribute("href") ?? node.getAttributeNS(XLINK_NS, "href");
    node.removeAttribute("href");
    node.removeAttributeNS(XLINK_NS, "href");
    const allowed = href === null ? null : allowedSource(href, node.ownerDocument);
    if (allowed !== null) node.setAttribute("href", allowed);
  }
});

/** `css` with nothing left that fetches. An escape could hide a function's name, so they go;
 * an unknown function makes the parser drop its declaration. */
function localCss(css: string): string {
  return css.replace(/\\/g, "").replace(EXTERNAL_CSS, "blocked(");
}

/** What the document's image policy makes of an `<img>` with this source; null when dropped.
 * `doc` is inert, so asking loads nothing. */
function allowedSource(src: string, doc: Document): string | null {
  if (!images) return src;
  const img = doc.createElement("img");
  img.setAttribute("src", src);
  images(img);
  return img.getAttribute("src");
}

/** Sanitises the SVG Mermaid drew, as nodes ready to insert; `policy` is the document's image
 * policy, applied to the diagram's images as to any `<img>`. */
export function sanitizeDiagram(svg: string, policy?: ImagePolicy): DocumentFragment {
  images = policy;
  try {
    return (
      purify.sanitize(svg, {
        USE_PROFILES: { svg: true, svgFilters: true, mathMl: true },
        ADD_TAGS: LABEL_TAGS,
        ADD_ATTR: ["dominant-baseline", "src", "alt", "title"],
        HTML_INTEGRATION_POINTS: { foreignobject: true },
        RETURN_DOM_FRAGMENT: true,
      }) ?? document.createDocumentFragment()
    );
  } finally {
    images = undefined;
  }
}

/** Whether drawing `source` could load a remote image its document may not. Mermaid loads images
 * to measure them, before there is an SVG to sanitise. The narrowed CSP stops that, but it is
 * lifted for every tab once the reader allows remote images for one document. */
export function mustNotDraw(source: string, policy?: ImagePolicy): boolean {
  if (!policy || remoteImagesBlocked() || !MAY_FETCH.test(source)) return false;
  const inert = document.implementation.createHTMLDocument("");
  images = policy;
  try {
    return allowedSource("https://example.com/", inert) === null;
  } finally {
    images = undefined;
  }
}
