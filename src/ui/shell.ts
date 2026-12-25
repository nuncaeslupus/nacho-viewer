import logo from "../../assets/icon.svg?url";
import { renderDocument } from "../render/document";
import { blockRemoteImages, imagePolicy, watchUpgraded } from "../render/enhance/images";
import { inlineSvgs } from "../render/enhance/svg";
import { LANGUAGE_KEY, language, resolveLanguage, strings } from "../strings";
import { applyUserCss } from "../themes/user-css";
import { type ActionId, actions, bar } from "./definition";
import { basename, h, iconButton, userText } from "./dom";
import { FindBar } from "./find-bar";
import { type Backend, type Config, type Doc, type DocumentChanged, errorMessage } from "./ipc";
import { routeKey } from "./keyboard";
import { type Entry, findTarget, type Gesture, MARKDOWN, route } from "./links";
import { Menus } from "./menus";
import { Modal } from "./modal";
import { sections } from "./outline";
import { OutlinePanel } from "./outline-panel";
import { Printing } from "./print-dialog";
import { drawEmpty, withRecent } from "./recents";
import { keepReopen, takeReopen } from "./reopen";
import { buildAbout, buildSettings, STYLES, THEMES } from "./settings-dialog";
import { buildShortcuts } from "./shortcuts-panel";
import { buildTab, pathOf, shown, type Tab } from "./tabs";
import { restoreScroll, scrollAnchor, watchFile } from "./watch";
import { addWindowButtons, dragOnMove } from "./window-controls";
import { clampZoom, sheetLayout, stepZoom } from "./zoom";

export { basename };

const NOTICE_MS = 6000;
/** Zoom keys come in bursts; the level is saved once the reader settles on it. */
const ZOOM_SAVE_MS = 500;

/** The window: tab strip, the slim bar, and the tabs' sheets or the empty state. */
export class Shell {
  private tabs: Tab[] = [];
  private active: Tab | null = null;
  /** The start page as a tab of its own ("+", Ctrl+T); it shows while `active` is null. */
  private startTab: HTMLElement | null = null;
  private config: Config | null = null;
  /** The title bar, Chrome's way: the tab strip, room to drag the window, its buttons. */
  private readonly titleBar = h("div", "titlebar");
  private stopResize = () => {};
  /** Re-sizes the sheet when its canvas changes width: the outline, a scrollbar, the window. */
  private readonly canvasWidth =
    typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.layoutSheet());
  private readonly tabStrip = h("nav", "tabs");
  private readonly view = h("div", "view");
  private readonly empty = h("main", "empty");
  private readonly menus: Menus;
  /** The user guide once opened: it stays out of the recent files. */
  private guidePath = "";
  /** Documents the reader chose to load remote images for, kept across the reload that allows it. */
  private readonly remoteDocs = new Set<string>();
  private readonly notice = h("span", "notice");
  /** The zoom level; a click fits the sheet to the window's width, or returns to 100%. */
  private readonly zoomReadout = h("button", "zoom");
  private readonly outline = new OutlinePanel(this.view);
  private readonly find: FindBar;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private remoteItem: HTMLElement | null = null;
  /** The sheet fills the window rather than keeping a book's line length. */
  private wide = false;
  private shortcutsPanel: HTMLElement | null = null;
  /** The dialog overlay (print, settings, about) while open. */
  private readonly modal: Modal;
  private readonly printing: Printing;
  private themeItems: HTMLElement[] = [];
  private theme: Config["theme"] = "system";
  private style: (typeof STYLES)[number] = "classic";
  private styleItems: HTMLElement[] = [];
  /** Settings › Language: `auto` or a code. The strings were picked from it at load. */
  private language = "auto";
  private languageSelect?: HTMLSelectElement;
  private zoom = 100;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private dialogOpen = false;
  private disposed = false;
  private readonly listeners = new AbortController();
  private unlisten: (() => void)[] = [];

  private readonly handlers: Record<ActionId, () => void> = {
    open: () => void this.openDialog(),
    print: () => this.printing.openDialog("print"),
    export: () => this.printing.openDialog("export"),
    closeTab: () => (this.active ? this.close(this.active) : this.closeStartTab()),
    nextTab: () => this.cycleTab(1),
    previousTab: () => this.cycleTab(-1),
    outline: () => {
      this.outline.toggle();
      this.update();
    },
    back: () => this.active && this.go(this.active, "back"),
    forward: () => this.active && this.go(this.active, "forward"),
    zoomOut: () => this.setZoom(stepZoom(this.zoom, -1)),
    zoomIn: () => this.setZoom(stepZoom(this.zoom, 1)),
    zoomReset: () => this.setZoom(100),
    // "+" and Ctrl+T show the start page, with the recent files, in a tab of its own.
    newTab: () => this.openStartTab(),
    wideSheet: () =>
      this.keepPlace(() => {
        this.wide = !this.wide;
        this.saveSettings();
      }),
    find: () => this.find.open(),
    findNext: () => this.find.step(1),
    findPrevious: () => this.find.step(-1),
    findClose: () => this.find.close(),
    theme: () => {
      this.theme = THEMES[(THEMES.indexOf(this.theme) + 1) % THEMES.length];
      this.saveSettings();
    },
    remoteImages: () => {
      void this.setRemoteImages(!(this.config?.remoteImages ?? false)).then(() => this.update());
    },
    viewSource: () => this.active && this.toggleSource(this.active),
    settings: () => this.openSettings(),
    shortcuts: () => this.toggleShortcuts(),
    help: () => void this.openGuide(),
    about: () => void this.openAbout(),
  };

  constructor(
    private readonly root: HTMLElement,
    private readonly backend: Backend,
    private readonly reloadWindow: () => void = () => location.reload(),
  ) {
    const shell = this;
    this.menus = new Menus(root, {
      backend,
      run: (id) => this.run(id),
      show: (message) => this.show(message),
    });
    this.find = new FindBar({
      get active() {
        return shell.active;
      },
      update: () => this.update(),
      actionButton: (id, className) => this.actionButton(id, className),
    });
    this.modal = new Modal(root, () => this.active?.canvas);
    this.printing = new Printing({
      backend,
      modal: this.modal,
      root,
      get active() {
        return shell.active;
      },
      get dialogOpen() {
        return shell.dialogOpen;
      },
      set dialogOpen(open: boolean) {
        shell.dialogOpen = open;
      },
      recentFile: () => this.config?.recentFiles[0],
      show: (message) => this.show(message),
    });
    this.tabStrip.setAttribute("role", "tablist");
    this.view.append(this.empty, this.outline.panel);
    root.replaceChildren(this.buildTitleBar(), this.buildBar(), this.view);
    this.notice.setAttribute("role", "status");
    const signal = this.listeners.signal;
    this.view.addEventListener("click", (e) => this.onLinkClick(e), { signal });
    this.view.addEventListener("auxclick", (e) => this.onLinkClick(e), { signal });
    const doc = root.ownerDocument;
    doc.addEventListener("keydown", (e) => this.onKey(e), { signal });
    const outside = (e: Event) => {
      const inside = (el: Element) => this.menus.contains(el) || el.closest(".tab-menu");
      if (!(e.target instanceof Element && inside(e.target))) this.closeMenus();
    };
    doc.addEventListener("click", outside, { signal });
    // WebKit's own menu is a browser's: Reload, Open Link, and Inspect in dev builds. It stays
    // only where it has a use: pasting into the find box and copying selected text.
    doc.addEventListener(
      "contextmenu",
      (e) => {
        const el = e.target as Element;
        const picked = doc.getSelection();
        const copying = picked && !picked.isCollapsed && picked.getRangeAt(0).intersectsNode(el);
        if (!this.find.isInput(el) && !(copying && !el.closest("a, img"))) e.preventDefault();
      },
      { signal },
    );
    doc.defaultView?.addEventListener("resize", () => this.layoutSheet(), { signal });
    this.update();
  }

  /** Listens for `open-files` first, so a second launch during startup is not lost. */
  async start(): Promise<void> {
    const unlisten = await Promise.all([
      this.backend.onOpenFiles((paths) => {
        if (!this.disposed) void this.openPaths(paths);
      }),
      this.backend.onDocumentChanged((change) => {
        if (!this.disposed) this.onDocumentChanged(change);
      }),
      this.backend.onUpdateAvailable(({ version }) => {
        if (!this.disposed) this.menus.offerUpdate(version);
      }),
    ]);
    if (this.disposed) for (const stop of unlisten) stop();
    else this.unlisten = unlisten;
    this.config = await this.backend.getConfig().catch(() => {
      this.show(strings.notices.settingsUnavailable);
      return null;
    });
    // Before any document is inserted. Remote images are off unless the setting says on, so an
    // unread config blocks them too. A window reloaded for one document's "load remote images"
    // cannot narrow the CSP (it would block that document too); the render policy still holds.
    const reopen = takeReopen();
    for (const path of reopen.remoteDocs) this.remoteDocs.add(path);
    if (this.config?.remoteImages !== true && this.remoteDocs.size === 0) {
      blockRemoteImages(this.root.ownerDocument);
    }
    if (this.config) {
      this.theme = THEMES.includes(this.config.theme) ? this.config.theme : "system";
      this.zoom = clampZoom(this.config.defaultZoom);
      this.wide = this.config.wideSheet === true;
      const style = STYLES.find((s) => s === this.config?.style);
      this.style = style ?? "classic";
      this.language = this.config.language ?? "auto";
      // The window picked its strings before the config was read; a stale pick reloads once.
      if (this.keepLanguage() && resolveLanguage(this.language, navigator.languages) !== language) {
        keepReopen(reopen);
        this.reloadWindow();
        return;
      }
    }
    this.root.ownerDocument.documentElement.lang = language;
    await this.backend.readUserCss().then(
      (css) => applyUserCss(this.root.ownerDocument, css),
      () => this.show(strings.notices.userCssUnavailable),
    );
    this.update();
    this.guidePath = reopen.guide;
    // A guide kept across a language switch is written again, in the language loaded now.
    if (reopen.guide) {
      const guide = await this.backend.helpFile(language).catch(() => reopen.guide);
      reopen.paths = reopen.paths.map((p) => (p === reopen.guide ? guide : p));
      this.guidePath = guide;
    }
    await this.openPaths([...reopen.paths, ...(await this.backend.takeOpenFiles())]);
    if (reopen.startTab) {
      const was = this.active;
      this.openStartTab();
      if (reopen.startTab === "open" && was) this.activate(was);
    }
    if (reopen.settings) this.openSettings();
    // After first paint, so the request cannot delay it; offline is no notice (D-31).
    this.backend.checkUpdate().catch(() => {});
  }

  /** Removes the window's listeners; the shell does nothing afterwards. */
  dispose(): void {
    this.disposed = true;
    this.listeners.abort();
    for (const stop of this.unlisten) stop();
    this.stopResize();
    this.canvasWidth?.disconnect();
    for (const tab of this.tabs) this.release(tab);
    clearTimeout(this.noticeTimer);
    this.find.dispose();
    if (this.saveTimer !== undefined) this.writeSettings();
  }

  /** A one-line message in the bar that fades on its own: never a dialog (D-11). */
  private show(message: string): void {
    this.notice.textContent = message;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.notice.replaceChildren();
    }, NOTICE_MS);
  }

  /**
   * The remote-images setting (D-12), saved first. Off applies at once: the CSP is narrowed and
   * open tabs re-render without remote images. On reloads the window, since a narrowed CSP cannot
   * be lifted.
   */
  async setRemoteImages(on: boolean): Promise<void> {
    if (!this.config || this.config.remoteImages === on) return;
    const next = { ...this.config, remoteImages: on };
    try {
      await this.backend.setConfig(next);
    } catch {
      this.show(strings.notices.settingNotSaved);
      return;
    }
    this.config = next;
    if (on) {
      return this.reloadReopening();
    }
    blockRemoteImages(this.root.ownerDocument);
    await Promise.all(this.tabs.map((tab) => this.load(tab, true)));
  }

  /**
   * Reloads the window. It would close every tab and the dialog: `start` reopens them (the active
   * tab last). The guide is named too, so it reopens without becoming a recent file.
   */
  private reloadReopening(): void {
    const paths = this.tabs.map(pathOf);
    if (this.active) paths.push(pathOf(this.active));
    const reopen = {
      paths,
      guide: this.guidePath,
      settings: this.modal.current !== null,
      remoteDocs: [...this.remoteDocs],
      startTab: !this.startTab
        ? ("" as const)
        : this.active
          ? ("open" as const)
          : ("active" as const),
    };
    keepReopen(reopen);
    this.reloadWindow();
  }

  /** "Load remote images" for one document: it, and only it, may fetch them from now on. */
  private allowRemoteImages(path: string): void {
    this.remoteDocs.add(path);
    this.reloadReopening();
  }

  /** Opens each path in a new tab, or focuses its tab; the last one becomes active. */
  async openPaths(paths: string[]): Promise<void> {
    // Dialog, drop, launch args and recent files all land here; only Markdown opens (D-14).
    const markdown = paths.filter((path) => MARKDOWN.test(path));
    if (markdown.length < paths.length) this.show(strings.notices.notMarkdown);
    await this.openEntries(markdown.map((path) => ({ path, fragment: "", scroll: 0 })));
  }

  private async openEntries(entries: Entry[]): Promise<void> {
    const added: Tab[] = [];
    let last: Tab | undefined;
    // A `#fragment` for a tab that is already open; a new tab lands on its own.
    let jump = "";
    for (const entry of entries) {
      last = this.tabs.find((t) => pathOf(t) === entry.path);
      jump = last ? entry.fragment : "";
      if (!last) {
        last = this.addTab(entry);
        added.push(last);
      }
    }
    if (!last) return;
    const tab = last;
    // A file opened from the start tab takes its place.
    if (this.startTab && !this.active) {
      this.startTab.before(...added.map((t) => t.handle));
      this.dropStartTab();
      // The file array follows the strip, so closing and reloading keep the shown order.
      const strip = [...this.tabStrip.children];
      this.tabs.sort((a, b) => strip.indexOf(a.handle) - strip.indexOf(b.handle));
    }
    this.activate(tab);
    await Promise.all(added.map((t) => this.load(t)));
    if (!jump) return;
    // Lands once that tab's own load is done, so a half-loaded sheet is not searched.
    let pending: Promise<void>;
    do {
      pending = tab.loading;
      await pending;
    } while (pending !== tab.loading);
    if (!this.disposed && this.active === tab) this.land(tab, jump);
  }

  /** ⋮ More › Settings: theme and remote images, each applied as soon as it is picked. */
  private openSettings(): void {
    if (this.modal.current || this.dialogOpen) return;
    const built = buildSettings({
      pickTheme: (theme) => {
        this.theme = theme;
        this.saveSettings();
      },
      pickStyle: (style) => {
        this.style = style;
        this.saveSettings();
      },
      pickLanguage: (code) => void this.setLanguage(code),
      toggleRemoteImages: () => this.run("remoteImages"),
      done: () => this.modal.close(),
    });
    this.themeItems = built.themeItems;
    this.styleItems = built.styleItems;
    this.languageSelect = built.languageSelect;
    this.remoteItem = built.remoteItem;
    this.modal.show(
      built.panel,
      this.themeItems.find((i) => i.dataset.theme === this.theme) ?? built.done,
    );
    this.update();
  }

  /** Saves the language and reloads the window in it, with its tabs and Settings reopened. */
  private async setLanguage(code: string): Promise<void> {
    if (code === this.language) return;
    const previous = this.language;
    this.language = code;
    this.update();
    if (!this.config || !this.keepLanguage()) {
      this.language = previous;
      this.keepLanguage();
      this.update();
      this.show(strings.notices.settingNotSaved);
      return;
    }
    this.writeSettings();
    const saved = await this.saving;
    // A newer pick reloads after its own write.
    if (this.language !== code) return;
    if (saved) {
      this.reloadReopening();
      return;
    }
    this.language = previous;
    if (this.config) this.config = { ...this.config, language: previous };
    this.keepLanguage();
    this.update();
  }

  /** Mirrors the language setting where the next load reads it; false if it could not. */
  private keepLanguage(): boolean {
    try {
      localStorage.setItem(LANGUAGE_KEY, this.language);
      return localStorage.getItem(LANGUAGE_KEY) === this.language;
    } catch {
      return false;
    }
  }

  private async openDialog(): Promise<void> {
    // A second Ctrl+O while the dialog is up does nothing.
    if (this.dialogOpen) return;
    this.dialogOpen = true;
    let paths: string[] = [];
    try {
      paths = await this.backend.openDialog(this.config?.recentFiles[0]);
    } catch {
      this.show(strings.notices.openFailed);
    } finally {
      this.dialogOpen = false;
    }
    await this.openPaths(paths);
  }

  /** `read_document` → render → sanitise → insert → enhance. Errors stay in the sheet, never a
   * dialog. A reload keeps the reader's place and, if it fails, the last version. */
  private load(tab: Tab, reload = false): Promise<void> {
    tab.loading = this.fill(tab, reload);
    return tab.loading;
  }

  private async fill(tab: Tab, reload: boolean): Promise<void> {
    const entry = tab.history.current;
    // Orders overlapping reads by request, not by mtime: a coarse or older mtime still reloads.
    const seq = ++tab.loads;
    // A tab closed, moved on or reloaded again while its read was in flight takes no result.
    const live = () => !this.disposed && this.tabs.includes(tab) && tab.loads === seq;
    try {
      const doc = await this.read(entry, await tab.id, seq);
      if (!live()) return;
      tab.text = doc.text;
      if (!tab.source.hidden) tab.source.textContent = doc.text;
      const anchor = reload ? scrollAnchor(tab.canvas, tab.sheet) : undefined;
      const remoteImages = this.config?.remoteImages === true || this.remoteDocs.has(doc.path);
      const { readSvg, imageUrl } = this.backend;
      const localImages = new Set<string>();
      const { outline, settled } = await renderDocument(tab.sheet, doc.text, {
        current: live,
        images: imagePolicy(
          doc.path,
          remoteImages,
          (path) => imageUrl(path),
          (path) => localImages.add(path),
        ),
      });
      if (!live()) return;
      if (localImages.size > 0) {
        this.backend.imagesBlocked([...localImages]).then(
          (blocked) => {
            if (blocked && live()) this.folderNotice(tab, doc.path);
          },
          () => {},
        );
      }
      if (!remoteImages && tab.sheet.querySelector("img[data-remote-src]")) {
        this.remoteNotice(tab, doc.path);
      }
      if (remoteImages) {
        watchUpgraded(
          tab.sheet,
          () => {
            if (live() && !tab.sheet.querySelector(".http-notice")) this.httpNotice(tab);
          },
          strings.fileNotices.imageBlockedTitle,
        );
      }
      // Back and forward return to where the user was; the fragment is for the first visit.
      const fragment = !anchor && !entry.visited ? entry.fragment : "";
      const place = anchor ?? (fragment ? undefined : entry.anchor);
      // A plain offset (the top, mostly) is taken at once, so a reader scrolling while the
      // rest settles is not sent back.
      if (!place && !fragment) tab.canvas.scrollTop = entry.scroll;
      if (!anchor) {
        this.remember(doc.path);
        entry.visited = true;
      }
      // A large document shows at once but is laid out by estimate off screen until it
      // settles (after its diagrams); a heading or fragment is found on the real layout.
      await settled;
      if (!live()) return;
      // Before the scroll is restored, since inlined SVGs take their own height.
      await inlineSvgs(
        tab.sheet,
        (path) => readSvg(path),
        (path) => imageUrl(path),
      );
      if (!live()) return;
      tab.sections = sections(tab.sheet, outline);
      if (this.find.root === shown(tab)) this.find.run(false);
      // ponytail: watching starts after a successful read, so a missing file adds no second
      // notice; a save in the moment between the two is not seen.
      this.watch(tab, entry.path);
      if (place) restoreScroll(tab.canvas, tab.sheet, place);
      else if (fragment) this.land(tab, fragment);
    } catch (err) {
      if (!live()) return;
      if (reload) return this.fileNotice(tab, strings.fileNotices.reloadFailed);
      this.watch(tab, null);
      tab.sections = [];
      // No source either: View source must not show the file the tab came from.
      tab.text = "";
      tab.source.replaceChildren();
      const box = h("div", "doc-error");
      box.append(h("p", "", strings.documentError), userText("p", "", errorMessage(err)));
      tab.sheet.replaceChildren(box);
    }
    this.update();
  }

  /** Reads the entry's file, or the first of its alternates that exists. */
  private async read(entry: Entry, tab: number, load: number): Promise<Doc> {
    let first: unknown;
    for (const path of [entry.path, ...(entry.alternates ?? [])]) {
      try {
        const doc = await this.backend.readDocument(path, tab, load);
        entry.path = path;
        entry.alternates = undefined;
        return doc;
      } catch (err) {
        first ??= err;
        if ((err as { kind?: string } | null)?.kind !== "not_found") break;
      }
    }
    throw first;
  }

  /** Records where the reader is in `entry`: the offset, and the heading at the top, which
   * survives a large document's boxes being laid out after it comes back. */
  private leave(tab: Tab, entry: Entry): void {
    entry.scroll = tab.canvas.scrollTop;
    entry.anchor = scrollAnchor(tab.canvas, tab.sheet);
  }

  /** Follows a link in place: a new history entry in the same tab. */
  private navigate(tab: Tab, entry: Entry): void {
    this.leave(tab, tab.history.current);
    tab.history.push(entry);
    this.update();
    void this.load(tab);
  }

  private go(tab: Tab, direction: "back" | "forward"): void {
    this.leave(tab, tab.history.current);
    if (!tab.history[direction]()) return;
    this.update();
    void this.load(tab);
  }

  /** Scrolls to `#fragment`, or to the top for `#`; a missing one is a notice, not a dialog. */
  private land(tab: Tab, fragment: string): void {
    if (!fragment) {
      tab.canvas.scrollTop = 0;
      return;
    }
    const target = findTarget(tab.sheet, fragment);
    if (target) target.scrollIntoView();
    else this.show(strings.notices.sectionNotFound);
  }

  /** `document-changed`: every tab on the path reloads, or keeps its sheet if it was deleted. */
  private onDocumentChanged(change: DocumentChanged): void {
    for (const tab of this.tabs) {
      // A tab still loading another file after navigating takes the change on its own load.
      if (tab.watched?.path !== change.path || pathOf(tab) !== change.path) continue;
      if (change.deleted) this.fileNotice(tab, strings.fileNotices.deleted);
      else void this.load(tab, true);
    }
  }

  /** A one-line notice at the top of the sheet, over the last version; the next render clears it. */
  private fileNotice(tab: Tab, message: string): void {
    tab.sheet.querySelector(":scope > .file-notice")?.remove();
    const notice = h("p", "file-notice", message);
    notice.setAttribute("role", "status");
    tab.sheet.prepend(notice);
  }

  /** Tells the reader this document's remote images were not loaded, and offers to load them. */
  private remoteNotice(tab: Tab, path: string): void {
    const notice = h("p", "file-notice remote-notice", strings.fileNotices.remoteBlocked);
    const load = h("button", "remote-load", strings.fileNotices.remoteLoad);
    load.addEventListener("click", () => this.allowRemoteImages(path));
    notice.append(" ", load);
    tab.sheet.prepend(notice);
  }

  /** Tells the reader some local images lie outside the document's folder, and offers to open the
   * folder that holds them. */
  private folderNotice(tab: Tab, path: string): void {
    const notice = h("p", "file-notice folder-notice", strings.fileNotices.folderBlocked);
    const pick = h("button", "remote-load", strings.fileNotices.folderPick);
    pick.addEventListener("click", () => void this.pickImageFolder(tab, path));
    notice.append(" ", pick);
    tab.sheet.prepend(notice);
  }

  private async pickImageFolder(tab: Tab, path: string): Promise<void> {
    if (this.dialogOpen) return;
    this.dialogOpen = true;
    try {
      if (!(await this.backend.imageFolderDialog(path, await tab.id))) return;
    } catch {
      this.show(strings.notices.openFailed);
      return;
    } finally {
      this.dialogOpen = false;
    }
    if (this.tabs.includes(tab)) await this.load(tab, true);
  }

  /** Tells the reader an image served over plain http would not load even upgraded to https. */
  private httpNotice(tab: Tab): void {
    const notice = h("p", "file-notice http-notice", strings.fileNotices.httpBlocked);
    notice.setAttribute("role", "status");
    tab.sheet.prepend(notice);
  }

  /** Moves the tab's watch to `path`, or ends it; the core counts watchers per path. */
  private watch(tab: Tab, path: string | null): void {
    if (tab.watched?.path === path) return;
    tab.watched?.stop();
    tab.watched = path
      ? { path, stop: watchFile(this.backend, path, () => this.show(strings.notices.watchFailed)) }
      : undefined;
  }

  /** Ends what the core holds for a tab that closes: its watch and its folder's read grant. */
  private release(tab: Tab): void {
    this.watch(tab, null);
    void tab.id.then((id) => this.backend.closeTab(id)).catch(() => {});
  }

  /** Theme and zoom: applied at once, kept in the config (when it could be read) after `delay`.
   * The zoom last used is the default zoom: it has no field in Settings, so this is how one is set. */
  private saveSettings(delay = 0): void {
    this.update();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.writeSettings(), delay);
  }

  /** The last config write, so a reload can wait for it. */
  private saving: Promise<boolean> = Promise.resolve(true);

  private writeSettings(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (!this.config) return;
    this.config = {
      ...this.config,
      theme: this.theme,
      style: this.style,
      defaultZoom: this.zoom,
      wideSheet: this.wide,
      language: this.language,
    };
    this.saving = this.backend.setConfig(this.config).then(
      () => true,
      () => {
        this.show(strings.notices.settingNotSaved);
        return false;
      },
    );
  }

  /** Zooms the sheets; the active tab keeps the heading the reader is at. */
  private setZoom(percent: number): void {
    this.keepPlace(() => {
      this.zoom = clampZoom(percent);
      this.saveSettings(ZOOM_SAVE_MS);
    });
  }

  /** Runs `reflow`, which changes the document's height, and keeps the reader where they were. */
  private keepPlace(reflow: () => void): void {
    const tab = this.active;
    const anchor = tab && scrollAnchor(tab.canvas, tab.sheet);
    reflow();
    if (tab && anchor) restoreScroll(tab.canvas, tab.sheet, anchor);
  }

  /** Help › Keyboard shortcuts: a list beside the page, not a dialog; F1 or Esc closes it. */
  private toggleShortcuts(): void {
    if (this.shortcutsPanel) {
      this.shortcutsPanel.remove();
      this.shortcutsPanel = null;
      return;
    }
    const panel = buildShortcuts();
    this.view.append(panel);
    this.shortcutsPanel = panel;
  }

  /** More › User guide. Not a recent file: its folder would become where the dialogs start. */
  private async openGuide(): Promise<void> {
    try {
      this.guidePath = await this.backend.helpFile(language);
      await this.openPaths([this.guidePath]);
    } catch {
      this.show(strings.notices.helpFailed);
    }
  }

  private async openAbout(): Promise<void> {
    const version = await this.backend.appVersion();
    if (this.modal.current) return;
    const { panel, close } = buildAbout(
      version,
      (url) => void this.backend.openExternal(url),
      () => this.modal.close(),
    );
    this.modal.show(panel, close);
  }

  private remember(path: string): void {
    if (!this.config || path === this.guidePath) return;
    this.saveRecent(withRecent(this.config.recentFiles, path));
  }

  private saveRecent(recentFiles: string[]): void {
    if (!this.config) return;
    this.config = { ...this.config, recentFiles };
    void this.backend
      .setConfig(this.config)
      .catch(() => this.show(strings.notices.recentFilesNotSaved));
  }

  /** "Open or drop a Markdown file", and the recent files under it. */
  private drawEmpty(): void {
    drawEmpty(this.empty, {
      recentFiles: () => this.config?.recentFiles ?? [],
      open: () => this.run("open"),
      openPath: (path) => void this.openPaths([path]),
      saveRecent: (recentFiles) => this.saveRecent(recentFiles),
    });
  }

  private addTab(entry: Entry): Tab {
    const close = this.actionButton("closeTab", "tab-close");
    const { tab, menu } = buildTab(this.backend.openTab(), entry, close);
    const { handle, canvas } = tab;
    tab.label.addEventListener("click", () => this.activate(tab));
    menu.addEventListener("click", () => {
      if (!this.menus.fileMenuHidden) return this.closeMenus();
      const at = menu.getBoundingClientRect();
      this.menus.openFileMenu(at.left, at.bottom, pathOf(tab));
      menu.setAttribute("aria-expanded", "true");
    });
    handle.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this.menus.openFileMenu(e.clientX, e.clientY, pathOf(tab));
    });
    canvas.addEventListener(
      "scroll",
      () => {
        if (tab === this.active) this.outline.follow(tab);
      },
      { passive: true, signal: this.listeners.signal },
    );
    // The reader scrolling, not a jump from the outline, releases the clicked entry.
    for (const type of ["wheel", "touchstart", "mousedown"]) {
      canvas.addEventListener(
        type,
        () => {
          this.outline.held = false;
        },
        { passive: true, signal: this.listeners.signal },
      );
    }
    // The tab's own close button closes that tab, not the active one.
    close.addEventListener("click", (e) => {
      e.stopPropagation();
      this.close(tab);
    });

    this.tabs.push(tab);
    this.tabStrip.append(handle);
    this.view.append(canvas);
    this.canvasWidth?.observe(canvas);
    return tab;
  }

  private activate(tab: Tab): void {
    this.active = tab;
    this.update();
  }

  /** Swaps the rendered sheet for the file's Markdown, or back; each tab keeps its own. */
  private toggleSource(tab: Tab): void {
    const on = tab.source.hidden;
    tab.source.textContent = on ? tab.text : "";
    tab.source.hidden = !on;
    tab.sheet.hidden = on;
    tab.canvas.scrollTop = 0;
    if (this.find.isOpen) this.find.run(true);
    this.update();
  }

  /** Ctrl+Tab and Ctrl+Shift+Tab, wrapping at the ends; the start tab is one of them. */
  private cycleTab(step: number): void {
    const handles = [...this.tabStrip.children];
    const n = handles.length;
    const at = handles.indexOf((this.active?.handle ?? this.startTab) as Element);
    if (at < 0) return;
    const next = handles[(at + step + n) % n];
    this.active = this.tabs.find((t) => t.handle === next) ?? null;
    this.update();
  }

  /** Shows the start tab, adding it after the open files if there is none yet. */
  private openStartTab(): void {
    if (this.tabs.length > 0 && !this.startTab) {
      const handle = h("div", "tab start-tab");
      handle.setAttribute("role", "tab");
      const label = h("button", "tab-label", strings.actions.newTab);
      label.addEventListener("click", () => {
        this.active = null;
        this.update();
      });
      const close = iconButton("tab-close", strings.icons.closeTab);
      close.title = strings.actions.closeTab;
      close.setAttribute("aria-label", close.title);
      close.addEventListener("click", (e) => {
        e.stopPropagation();
        this.closeStartTab();
      });
      handle.append(label, close);
      this.tabStrip.append(handle);
      this.startTab = handle;
    }
    this.active = null;
    this.update();
    this.empty.querySelector<HTMLElement>(".drop")?.focus();
  }

  private dropStartTab(): void {
    this.startTab?.remove();
    this.startTab = null;
  }

  /** Closes the start tab; the last file tab shows in its place, if it was showing. */
  private closeStartTab(): void {
    if (!this.startTab) return;
    this.dropStartTab();
    this.active ??= this.tabs[this.tabs.length - 1] ?? null;
    this.update();
  }

  private close(tab: Tab): void {
    const index = this.tabs.indexOf(tab);
    this.tabs.splice(index, 1);
    this.canvasWidth?.unobserve(tab.canvas);
    this.release(tab);
    tab.handle.remove();
    tab.canvas.remove();
    if (this.active === tab) this.active = this.tabs[Math.min(index, this.tabs.length - 1)] ?? null;
    this.update();
  }

  private enabled(id: ActionId): boolean {
    if (id === "closeTab" || id === "nextTab" || id === "previousTab") {
      if (!this.active && this.startTab) return true;
    }
    if (actions[id].needsDocument && !this.active) return false;
    if (id === "back") return this.active?.history.canGoBack === true;
    if (id === "forward") return this.active?.history.canGoForward === true;
    if (id === "findNext" || id === "findPrevious") return this.find.matches > 0;
    if (id === "findClose") return this.find.isOpen;
    if (id === "remoteImages") return this.config !== null;
    // The outline lists the rendered headings.
    if (id === "outline") return this.active?.source.hidden === true;
    return true;
  }

  private run(id: ActionId): void {
    if (this.enabled(id)) this.handlers[id]();
  }

  private actionButton(id: ActionId, className: string): HTMLButtonElement {
    const action = actions[id];
    const button = iconButton(className, action.icon ?? action.label);
    button.title = action.label;
    button.setAttribute("aria-label", action.label);
    button.dataset.action = id;
    // The tab's close button is wired per tab in addTab.
    if (id !== "closeTab") button.addEventListener("click", () => this.run(id));
    return button;
  }

  private buildTitleBar(): HTMLElement {
    const drag = h("div", "drag");
    const brand = h("div", "brand");
    const mark = h("img");
    mark.src = logo;
    mark.alt = "";
    brand.append(mark, h("span", "", strings.appName));
    // "+" sits right after the last tab, before the empty strip that drags the window.
    const plus = this.actionButton("newTab", "new-tab");
    this.titleBar.append(brand, this.tabStrip, plus, drag);
    const controls = this.backend.window;
    // The window moves by the bar, not by the tabs on it; a double-click maximizes.
    const handles = [this.titleBar, brand, this.tabStrip, drag];
    if (!/Linux/.test(navigator.platform)) {
      for (const el of handles) el.dataset.tauriDragRegion = "";
    } else {
      dragOnMove(this.titleBar, handles, controls, this.listeners.signal);
    }
    // Dragging the window takes the mouse before any click, so the menus close here.
    this.titleBar.addEventListener(
      "mousedown",
      (e) => {
        if (!(e.target instanceof Element && e.target.closest(".tab-menu"))) this.closeMenus();
      },
      { capture: true, signal: this.listeners.signal },
    );
    // No scrollbar to grab on a drag region: the wheel scrolls the tabs sideways.
    this.tabStrip.addEventListener(
      "wheel",
      (e) => {
        this.tabStrip.scrollLeft += e.deltaY;
      },
      { passive: true, signal: this.listeners.signal },
    );
    // macOS keeps its own buttons, over the strip's left end.
    if (/Mac/.test(navigator.platform)) this.titleBar.classList.add("mac");
    else if (controls) {
      addWindowButtons(
        this.titleBar,
        controls,
        () => this.disposed,
        (stop) => {
          this.stopResize = stop;
        },
      );
    }
    return this.titleBar;
  }

  private buildBar(): HTMLElement {
    const header = h("header", "bar");
    for (const items of bar) {
      const zone = h("div", "zone");
      for (const item of items) {
        if (item.kind === "button") zone.append(this.actionButton(item.action, "bar-button"));
        else if (item.kind === "notice") zone.append(this.notice);
        else if (item.kind === "more") zone.append(this.menus.build());
        else {
          this.zoomReadout.title = strings.zoomToggle;
          this.zoomReadout.addEventListener("click", () => this.setZoom(100));
          zone.append(this.zoomReadout);
        }
      }
      header.append(zone);
    }
    header.append(this.find.build());
    return header;
  }

  private closeMenus(): void {
    this.menus.close();
  }

  private onKey(e: KeyboardEvent): void {
    const shell = this;
    routeKey(e, {
      releaseSection: () => {
        this.outline.held = false;
      },
      get modalOpen() {
        return shell.modal.current !== null;
      },
      closeModal: () => this.modal.close(),
      get menuOpen() {
        return shell.menus.isOpen;
      },
      get shortcutsOpen() {
        return shell.shortcutsPanel !== null;
      },
      closeMenus: () => this.closeMenus(),
      toggleShortcuts: () => this.toggleShortcuts(),
      enabled: (id) => this.enabled(id),
      run: (id) => this.run(id),
    });
  }

  /**
   * Links never navigate the webview: external ones go to the OS, `#` ones scroll, Markdown
   * ones open in the tab, or in a new tab on Ctrl-click or middle-click.
   */
  private onLinkClick(e: MouseEvent): void {
    const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
    const tab = this.active;
    if (!link || !tab?.sheet.contains(link)) return;
    e.preventDefault();
    let gesture: Gesture;
    if (e.type === "auxclick" && e.button === 1) gesture = "newTab";
    else if (e.type === "click" && e.button === 0) {
      gesture = e.ctrlKey || e.metaKey ? "newTab" : "click";
    } else return;
    const action = route(link, pathOf(tab), gesture);
    if (action.type === "external") void this.backend.openExternal(action.url).catch(() => {});
    else if (action.type === "scroll") this.land(tab, action.fragment);
    else if (action.type === "navigate") this.navigate(tab, action.entry);
    else if (action.type === "newTab") void this.openEntries([action.entry]);
    else this.show(strings.notices.notMarkdown);
  }

  private update(): void {
    const { active } = this;
    for (const tab of this.tabs) {
      tab.label.textContent = basename(pathOf(tab));
      tab.label.title = pathOf(tab);
      tab.handle.classList.toggle("active", tab === active);
      tab.handle.setAttribute("aria-selected", String(tab === active));
      tab.canvas.hidden = tab !== active;
    }
    this.startTab?.classList.toggle("active", active === null);
    this.startTab?.setAttribute("aria-selected", String(active === null));
    this.empty.hidden = active !== null;
    if (!active) {
      // A redraw while the start page shows (a tab behind it loaded) keeps the focused control:
      // the same kind of button for the same file, since the list may have reordered.
      const was = this.root.ownerDocument.activeElement;
      const focused = was instanceof HTMLElement && this.empty.contains(was) ? was : null;
      const path = focused?.closest("li")?.querySelector<HTMLElement>(".recent-file")?.title;
      this.drawEmpty();
      if (focused) {
        const row = [...this.empty.querySelectorAll("li")].find(
          (li) => li.querySelector<HTMLElement>(".recent-file")?.title === path,
        );
        const kind = `.${focused.classList[0]}`;
        (
          (path
            ? row?.querySelector<HTMLElement>(kind)
            : this.empty.querySelector<HTMLElement>(kind)) ??
          this.empty.querySelector<HTMLElement>(".drop")
        )?.focus();
      }
    }
    this.root.ownerDocument.title = active
      ? strings.windowTitle(basename(pathOf(active)))
      : strings.appName;
    this.find.followTab(active);
    for (const node of this.root.querySelectorAll<HTMLButtonElement>("button[data-action]")) {
      if (node.classList.contains("tab-close")) continue;
      node.disabled = !this.enabled(node.dataset.action as ActionId);
    }
    for (const node of this.root.querySelectorAll(".bar-button[data-action=outline]")) {
      node.setAttribute("aria-pressed", String(this.outline.open));
    }
    this.applySettings();
    this.outline.draw(active);
    // After the outline, which moves the canvas's edge.
    this.layoutSheet();
  }

  /** Sizes the sheet to the window: text scales with the zoom and lines rewrap, so the sheet
   * never runs past the canvas (no sideways scrolling). */
  private layoutSheet(): void {
    const width = this.active?.canvas.clientWidth ?? 0;
    if (width <= 0) return;
    const { maxWidth, padScale } = sheetLayout(width, this.wide);
    this.view.style.setProperty("--sheet-max", `${maxWidth}px`);
    this.view.style.setProperty("--sheet-pad", String(padScale));
  }

  private applySettings(): void {
    const html = this.root.ownerDocument.documentElement;
    if (this.theme === "system") delete html.dataset.theme;
    else html.dataset.theme = this.theme;
    html.dataset.style = this.style;
    this.view.style.setProperty("--zoom", String(this.zoom / 100));
    // biome-ignore lint/security/noSecrets: CSS attribute selector, not a credential
    for (const el of this.root.querySelectorAll('[data-action="wideSheet"]')) {
      if (el.getAttribute("role") === "menuitemcheckbox") {
        el.setAttribute("aria-checked", String(this.wide));
        continue;
      }
      // Toolbar toggle: icon and tooltip name the layout a click switches to.
      el.setAttribute("aria-pressed", String(this.wide));
      const label = this.wide ? strings.sheetFixed : strings.sheetFill;
      el.setAttribute("aria-label", label);
      (el as HTMLElement).title = label;
      el.querySelector("path")?.setAttribute(
        "d",
        this.wide ? strings.icons.sheetFixed : strings.icons.sheetFill,
      );
    }
    this.zoomReadout.textContent = strings.zoomPercent(this.zoom);
    // Tab stops at the checked choice of each group; arrows move within it (`arrowKeys`).
    for (const item of this.themeItems) {
      item.setAttribute("aria-checked", String(item.dataset.theme === this.theme));
      item.tabIndex = item.dataset.theme === this.theme ? 0 : -1;
    }
    for (const item of this.styleItems) {
      item.setAttribute("aria-checked", String(item.dataset.style === this.style));
      item.tabIndex = item.dataset.style === this.style ? 0 : -1;
    }
    if (this.languageSelect) this.languageSelect.value = this.language;
    this.remoteItem?.setAttribute("aria-checked", String(this.config?.remoteImages ?? false));
    this.menus.sourceItem?.setAttribute(
      "aria-checked",
      String(this.active?.source.hidden === false),
    );
  }
}
