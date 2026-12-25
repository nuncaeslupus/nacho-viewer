/** Rewrites an `img` or `source` element while it is still in DOMPurify's inert document. */
export type ImagePolicy = (el: Element) => void;

const DATA = /^\s*data:/i;
const WEB = /^https?:/;
const SVG = /\.svg$/i;
/** Marks an `<img>` whose `http:` URL was moved to https, so its failure can be told apart. */
const UPGRADED = "data-http-upgraded";

/** Where an image URL in the document at `docPath` points: a local file or a remote URL. */
export type Target = { local: string } | { remote: string };

/**
 * Resolves `src` the way the URL parser will, so a URL is local only if it really names a file:
 * `https:host/x` and `HTTPS://host/x` are remote even without the usual spelling, and `//host/x`
 * is remote over https. `null` when it does not parse.
 */
export function classify(docPath: string, src: string): Target | null {
  try {
    const base = new URL("file:///");
    base.pathname = docPath;
    const url = new URL(src.trim(), base);
    if (url.protocol !== "file:") return { remote: url.href };
    if (url.host) return { remote: `https://${url.host}${url.pathname}${url.search}` };
    // A Windows path comes back as `/C:/…`; the drive letter has to lead again.
    return { local: decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, "$1") };
  } catch {
    return null;
  }
}

// Remote images off (D-12) is enforced here, before insertion, not after: an `<img>` created in
// the live document starts fetching at once, even detached, while DOMPurify's document is
// inert. So a remote URL never reaches a live element and no request is even attempted (a CSP
// block alone still starts one and cancels it). `blockRemoteImages` then narrows the CSP as a
// second lock for anything this misses. Both are checked in e2e/images.spec.ts.
/** Local paths go to the `image:` protocol (SVGs are marked for inlining) and to `onLocal`; remote
 * ones are kept or dropped. Only `data:` is left as written. */
export function imagePolicy(
  docPath: string,
  remoteImages: boolean,
  toImageUrl: (path: string) => string,
  onLocal: (path: string) => void = () => {},
): ImagePolicy {
  const web = (url: string) => {
    const target = classify(docPath, url);
    return target !== null && "remote" in target && WEB.test(target.remote);
  };
  return (el) => {
    const srcset = el.getAttribute("srcset");
    // ponytail: a local `srcset` is dropped, not rewritten; `src` still shows the image.
    if (srcset !== null) {
      if (remoteImages && candidates(srcset).every(web)) {
        el.setAttribute("srcset", upgradeSrcset(docPath, srcset));
        if (candidates(srcset).some((c) => /^http:/i.test(classifiedHref(docPath, c)))) {
          const img = el.tagName === "IMG" ? el : el.closest("picture")?.querySelector("img");
          img?.setAttribute(UPGRADED, "");
        }
      } else el.removeAttribute("srcset");
    }
    const src = el.getAttribute("src");
    if (src === null || el.tagName !== "IMG" || DATA.test(src)) return;
    el.removeAttribute("src");
    const target = classify(docPath, src);
    if (target === null) return;
    if ("remote" in target) {
      if (!remoteImages) el.setAttribute("data-remote-src", src);
      // The CSP admits only https images, so http is upgraded rather than left to break.
      else if (WEB.test(target.remote)) {
        el.setAttribute("src", target.remote.replace(WEB, "https:"));
        if (/^http:/i.test(target.remote)) el.setAttribute(UPGRADED, "");
      }
      return;
    }
    onLocal(target.local);
    if (SVG.test(target.local)) el.setAttribute("data-svg-path", target.local);
    else el.setAttribute("src", toImageUrl(target.local));
  };
}

/**
 * An image that was upgraded from http and then fails to load (the server has no https), from `src` or `srcset`, is
 * given the blocked treatment: its source is dropped, `data-http-blocked` is set and `onBlocked`
 * is called once per image. Not the remote-images-off notice: the setting is on.
 */
export function watchUpgraded(
  root: ParentNode,
  onBlocked: () => void,
  title: (alt: string) => string,
): void {
  for (const img of root.querySelectorAll<HTMLImageElement>(`img[${UPGRADED}]`)) {
    const block = () => {
      if (img.hasAttribute("data-http-blocked")) return;
      img.removeAttribute("src");
      img.removeAttribute("srcset");
      img.setAttribute("data-http-blocked", "");
      img.title = title(img.alt);
      onBlocked();
    };
    img.addEventListener("error", block, { once: true });
    if (img.complete && img.naturalWidth === 0 && (img.currentSrc || img.getAttribute("src"))) {
      block();
    }
  }
}

/** Each candidate's URL resolved and moved to https, its descriptor (`2x`, `300w`) kept. */
function upgradeSrcset(docPath: string, srcset: string): string {
  return srcset
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => {
      const [url, ...descriptor] = c.split(/\s+/);
      const target = classify(docPath, url);
      const href = target && "remote" in target ? target.remote.replace(WEB, "https:") : url;
      return [href, ...descriptor].join(" ");
    })
    .join(", ");
}

function classifiedHref(docPath: string, url: string): string {
  const target = classify(docPath, url);
  return target && "remote" in target ? target.remote : "";
}

function candidates(srcset: string): string[] {
  return srcset
    .split(",")
    .map((c) => c.trim().split(/\s+/)[0])
    .filter(Boolean);
}

/** Whether `blockRemoteImages` has narrowed this page's CSP. */
export function remoteImagesBlocked(doc: Document = document): boolean {
  return doc.querySelector('meta[data-remote-images="off"]') !== null;
}

/** Narrows the page's CSP so no image can load from outside the app, whatever the markup. */
export function blockRemoteImages(doc: Document = document): void {
  if (remoteImagesBlocked(doc)) return;
  // Policies intersect, so this meta can only tighten the one from `tauri.conf.json`. It cannot
  // be lifted again: turning the setting back on reloads the window (`Shell.setRemoteImages`).
  const meta = doc.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = "img-src 'self' image: http://image.localhost data:";
  meta.setAttribute("data-remote-images", "off");
  doc.head.append(meta);
}
