// ⋮ More › Settings and About: the dialogs that are not about a document.

import { LANGUAGES, strings } from "../strings";
import { arrowKeys, h } from "./dom";
import { dialogPanel } from "./modal";

export const THEMES = ["system", "light", "dark"] as const;
export const STYLES = Object.keys(strings.styles) as (keyof typeof strings.styles)[];
const REPOSITORY = "https://github.com/nuncaeslupus/nacho-viewer";

export type Theme = (typeof THEMES)[number];
export type Style = (typeof STYLES)[number];

export interface SettingsHandlers {
  pickTheme(theme: Theme): void;
  pickStyle(style: Style): void;
  pickLanguage(code: string): void;
  toggleRemoteImages(): void;
  done(): void;
}

/** Settings: theme and remote images, each applied as soon as it is picked. The caller keeps the
 * items to mark the current choices, and focuses `focus(theme)`. */
export function buildSettings(handlers: SettingsHandlers): {
  panel: HTMLElement;
  themeItems: HTMLElement[];
  styleItems: HTMLElement[];
  languageSelect: HTMLSelectElement;
  remoteItem: HTMLElement;
  done: HTMLElement;
} {
  const s = strings.settingsDialog;
  const panel = dialogPanel("print-dialog settings-dialog", s.title);

  const themes = h("div", "settings-group");
  themes.setAttribute("role", "radiogroup");
  themes.setAttribute("aria-label", s.theme);
  const themeItems = THEMES.map((theme) => {
    const item = h("button", "menu-item", strings.themes[theme]);
    item.setAttribute("role", "radio");
    item.dataset.theme = theme;
    item.addEventListener("click", () => handlers.pickTheme(theme));
    return item;
  });
  themes.append(...themeItems);

  const styles = h("div", "settings-group");
  styles.setAttribute("role", "radiogroup");
  styles.setAttribute("aria-label", s.style);
  const styleItems = STYLES.map((style) => {
    const item = h("button", "menu-item", strings.styles[style]);
    item.setAttribute("role", "radio");
    item.dataset.style = style;
    item.addEventListener("click", () => handlers.pickStyle(style));
    return item;
  });
  styles.append(...styleItems);
  arrowKeys(themes, themeItems);
  arrowKeys(styles, styleItems);

  const languages = h("select", "settings-select");
  languages.setAttribute("aria-label", s.language);
  const choices: [string, string][] = [["auto", s.languageSystem], ...Object.entries(LANGUAGES)];
  for (const [code, name] of choices) {
    const option = h("option", "", name);
    option.value = code;
    if (code !== "auto") option.lang = code;
    languages.append(option);
  }
  languages.addEventListener("change", () => handlers.pickLanguage(languages.value));

  const remote = h("button", "menu-item", strings.actions.remoteImages);
  remote.setAttribute("role", "checkbox");
  remote.dataset.action = "remoteImages";
  remote.addEventListener("click", () => handlers.toggleRemoteImages());

  const row = h("div", "print-actions");
  const done = h("button", "print-go", s.done);
  done.addEventListener("click", () => handlers.done());
  row.append(done);
  panel.append(h("h2", "", s.title), h("h3", "", s.theme), themes, h("h3", "", s.style), styles);
  panel.append(h("h3", "", s.language), languages, h("h3", "", s.images), remote, row);
  return {
    panel,
    themeItems,
    styleItems,
    languageSelect: languages,
    remoteItem: remote,
    done,
  };
}

/** About: the version, the licence and a link to the repository. */
export function buildAbout(
  version: string,
  openRepository: (url: string) => void,
  close: () => void,
): { panel: HTMLElement; close: HTMLElement } {
  const s = strings.aboutDialog;
  const panel = dialogPanel("print-dialog about-dialog", strings.actions.about);
  const row = h("div", "print-actions");
  const github = h("button", "print-go", s.github);
  github.addEventListener("click", () => openRepository(REPOSITORY));
  const closeButton = h("button", "print-cancel", s.close);
  closeButton.addEventListener("click", close);
  row.append(github, closeButton);
  panel.append(
    h("h2", "", strings.appName),
    h("p", "", s.version(version)),
    h("p", "", s.tagline),
    h("p", "", s.license),
    row,
  );
  return { panel, close: closeButton };
}
