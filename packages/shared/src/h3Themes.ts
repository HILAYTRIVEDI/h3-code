// H3 Code's own built-in themes. Each one is a row of brand colours, and every other role is
// derived from that row. Kept apart from themePalettes.ts so upstream changes merge cleanly.
import type {
  ThemeAppearance,
  ThemeColors,
  ThemeDefinition,
  ThemeSyntax,
} from "./themePalettes.ts";

const INK = "#05282a";
const LEMON = "#f7df3e";
const CORAL = "#ff5b3a";
const SKY = "#8fd8ff";

interface BrandRow {
  readonly background: string;
  readonly card: string;
  readonly text: string;
  readonly mutedText: string;
  readonly primary: string;
  readonly onPrimary: string;
  /** Links, focus rings and icons, where the primary does not read well on the background. */
  readonly line?: string;
}

const channels = (hex: string) =>
  [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));

/** `amount` of `over` painted on `base`. */
function mix(base: string, over: string, amount: number): string {
  const top = channels(over);
  return `#${channels(base)
    .map((value, index) =>
      Math.round(value + (top[index]! - value) * amount)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

// Rose, amber and periwinkle, so a status never looks like coral, lemon or sky.
const STATUS = {
  dark: { error: "#ff7b9c", warning: "#ffae42", update: "#a9b8ff" },
  light: { error: "#b3123f", warning: "#8a4b00", update: "#3447b8" },
} as const;

function brandColors(appearance: ThemeAppearance, row: BrandRow): ThemeColors {
  const dark = appearance === "dark";
  const { background, card, text, mutedText, primary, onPrimary } = row;
  const line = row.line ?? primary;
  const status = STATUS[appearance];
  const tint = (amount: number) => mix(background, text, amount);
  const statusSurface = (color: string) => mix(background, color, dark ? 0.16 : 0.1);
  const border = tint(dark ? 0.14 : 0.15);
  const sidebar = dark ? mix(background, card, 0.45) : tint(0.035);
  return {
    canvas: background,
    chrome: background,
    toolbar: background,
    toolbarForeground: text,
    toolbarBorder: border,
    toolbarControl: card,
    toolbarControlForeground: text,
    toolbarControlHover: mix(card, text, 0.07),
    surface: card,
    surfaceRaised: dark ? mix(card, text, 0.03) : card,
    surfaceOverlay: dark ? mix(card, text, 0.05) : card,
    text,
    textMuted: mutedText,
    border,
    input: tint(dark ? 0.22 : 0.24),
    focus: line,
    accent: primary,
    accentForeground: onPrimary,
    secondary: tint(0.08),
    secondaryForeground: text,
    muted: tint(0.06),
    mutedForeground: mutedText,
    placeholder: mutedText,
    secondaryLabel: mutedText,
    iconMuted: mutedText,
    error: status.error,
    errorForeground: status.error,
    errorSurface: statusSurface(status.error),
    warning: status.warning,
    warningForeground: status.warning,
    warningSurface: statusSurface(status.warning),
    update: status.update,
    updateForeground: status.update,
    updateSurface: statusSurface(status.update),
    accentSurface: mix(background, primary, dark ? 0.14 : 0.12),
    accentSurfaceForeground: text,
    messageSurface: mix(background, dark ? mutedText : primary, dark ? 0.17 : 0.13),
    messageForeground: text,
    messageAction: primary,
    messageActionForeground: onPrimary,
    messageActionHover: mix(primary, dark ? "#ffffff" : background, 0.14),
    codeBackground: tint(0.05),
    codeForeground: text,
    searchMatchBackground: LEMON,
    searchMatchForeground: INK,
    searchMatchActiveBackground: CORAL,
    searchMatchActiveForeground: INK,
    sidebar,
    sidebarForeground: text,
    sidebarMutedForeground: mutedText,
    sidebarControlSurface: mix(sidebar, text, 0.06),
    sidebarRowHover: mix(sidebar, text, 0.05),
    sidebarRowActive: mix(sidebar, text, 0.1),
    sidebarRowSelected: dark ? mix(sidebar, text, 0.09) : card,
    sidebarBorder: border,
    terminalBackground: background,
    terminalForeground: text,
    terminalCursor: line,
    terminalSelection: mix(background, dark ? SKY : primary, dark ? 0.28 : 0.22),
    terminalScrollbar: tint(0.2),
    terminalScrollbarHover: tint(0.32),
  };
}

/** Code colours for the dark themes. Upstream's dim comments and punctuation are lost on petrol. */
function darkSyntax({ text, mutedText }: BrandRow): ThemeSyntax {
  const quiet = { color: mutedText };
  const keyword = { color: "#ff9a86" };
  const string = { color: "#a5e3a0" };
  const value = { color: SKY };
  const callable = { color: LEMON };
  const type = { color: "#cdbcff" };
  const property = { color: "#ffd0a1" };
  return {
    foreground: { color: text },
    comment: { ...quiet, font_style: "italic" },
    "comment.doc": { ...quiet, font_style: "italic" },
    punctuation: quiet,
    "punctuation.bracket": quiet,
    "punctuation.delimiter": quiet,
    operator: quiet,
    keyword,
    tag: keyword,
    string,
    "string.escape": value,
    "string.regex": value,
    number: value,
    boolean: value,
    constant: value,
    function: callable,
    constructor: type,
    type,
    attribute: property,
    property,
    variable: { color: text },
    title: callable,
    link_text: value,
    link_uri: value,
  };
}

const theme = (
  id: H3ThemeId,
  label: string,
  appearance: ThemeAppearance,
  row: BrandRow,
): ThemeDefinition => ({
  id,
  label,
  appearance,
  colors: brandColors(appearance, row),
  ...(appearance === "dark" ? { syntax: { dark: darkSyntax(row) } } : {}),
});

export const H3_THEME_IDS = [
  "h3-petrol",
  "h3-pitch-black",
  "h3-ink",
  "h3-porcelain",
  "h3-lemon-paper",
  "h3-coral-paper",
] as const;
export type H3ThemeId = (typeof H3_THEME_IDS)[number];

/** What a new profile starts with: one theme per system appearance. */
export const H3_DEFAULT_THEME_HALVES = { light: "h3-porcelain", dark: "h3-petrol" } as const;

export const H3_THEMES: ReadonlyArray<ThemeDefinition> = [
  theme("h3-petrol", "H3 Petrol", "dark", {
    background: "#032b2d",
    card: "#05393a",
    text: "#f4f6ee",
    mutedText: "#a9d3cc",
    primary: LEMON,
    onPrimary: INK,
  }),
  theme("h3-pitch-black", "H3 Pitch Black", "dark", {
    background: "#000000",
    card: "#0a0a0a",
    text: "#f4f6ee",
    mutedText: "#a3a3a3",
    primary: CORAL,
    onPrimary: INK,
  }),
  theme("h3-ink", "H3 Ink", "dark", {
    background: "#070d0e",
    card: "#132224",
    text: "#f4f6ee",
    mutedText: "#a9d3cc",
    primary: SKY,
    onPrimary: INK,
  }),
  theme("h3-porcelain", "H3 Porcelain", "light", {
    background: "#f4f6ee",
    card: "#ffffff",
    text: INK,
    mutedText: "#3f5f60",
    primary: "#0b5a57",
    onPrimary: "#f4f6ee",
  }),
  theme("h3-lemon-paper", "Lemon Paper", "light", {
    background: "#fdf8d6",
    card: "#ffffff",
    text: INK,
    mutedText: "#4d5a3a",
    primary: INK,
    onPrimary: LEMON,
  }),
  theme("h3-coral-paper", "Coral Paper", "light", {
    background: "#fff1ec",
    card: "#ffffff",
    text: INK,
    mutedText: "#6b4a43",
    primary: CORAL,
    onPrimary: INK,
    line: INK,
  }),
];
