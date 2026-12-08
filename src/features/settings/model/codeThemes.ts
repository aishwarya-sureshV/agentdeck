import { WORKSPACE_THEMES, type SyntaxPalette } from "./workspaceThemes";

/**
 * Code colors, picked on their own in Settings in either layout. IntelliJ is
 * the stylesheet's own palette, so it sets nothing and an inset workspace
 * theme keeps its code colors; any other choice wins over both.
 */
export type CodeThemeId = "intellij" | "dusk-star" | "vscode";

type CodeTheme = { id: CodeThemeId; label: string; dark: SyntaxPalette; light: SyntaxPalette };

const syntaxOf = (id: string) => WORKSPACE_THEMES.find((theme) => theme.id === id)!;

export const CODE_THEMES: readonly CodeTheme[] = [
  { id: "intellij", label: "IntelliJ", dark: syntaxOf("default").dark.syntax, light: syntaxOf("default").light.syntax },
  { id: "dusk-star", label: "Dusk Star", dark: syntaxOf("dusk-star").dark.syntax, light: syntaxOf("dusk-star").light.syntax },
  {
    id: "vscode",
    label: "VS Code",
    dark: {
      keyword: "#569cd6", callable: "#dcdcaa", string: "#ce9178", type: "#4ec9b0", tag: "#569cd6",
      number: "#b5cea8", comment: "#6a9955", property: "#9cdcfe", meta: "#dcdcaa", invalid: "#f44747",
    },
    light: {
      keyword: "#0000ff", callable: "#795e26", string: "#a31515", type: "#267f99", tag: "#800000",
      number: "#098658", comment: "#008000", property: "#001080", meta: "#795e26", invalid: "#cd3131",
    },
  },
];

export const CODE_THEME_DEFAULT: CodeThemeId = "intellij";
const KEY = "agentdeck.codeTheme";

export function isCodeThemeId(value: unknown): value is CodeThemeId {
  return CODE_THEMES.some((theme) => theme.id === value);
}

export function loadCodeTheme(): CodeThemeId {
  try {
    const raw = localStorage.getItem(KEY);
    return isCodeThemeId(raw) ? raw : CODE_THEME_DEFAULT;
  } catch {
    return CODE_THEME_DEFAULT;
  }
}

export function saveCodeTheme(id: CodeThemeId) {
  try {
    if (id === CODE_THEME_DEFAULT) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, id);
  } catch {
    // private mode / quota
  }
}

/** The CSS for a code theme: empty for the default, else both schemes. */
export function codeThemeCss(id: CodeThemeId): string {
  if (id === CODE_THEME_DEFAULT) return "";
  const theme = CODE_THEMES.find((t) => t.id === id)!;
  const vars = (palette: SyntaxPalette) =>
    Object.entries(palette).map(([key, color]) => `--syntax-${key}: ${color} !important;`).join(" ");
  return `html:not(.theme-light) { ${vars(theme.dark)} } html.theme-light { ${vars(theme.light)} }`;
}

// A constructed sheet needs no CSP nonce, unlike a <style> tag.
let sheet: CSSStyleSheet | null = null;

export function applyCodeTheme(id: CodeThemeId) {
  if (typeof CSSStyleSheet === "undefined" || !("adoptedStyleSheets" in document)) return;
  if (!sheet) {
    sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  sheet.replaceSync(codeThemeCss(id));
}
