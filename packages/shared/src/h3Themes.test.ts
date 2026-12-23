import { expect, it } from "@effect/vitest";

import { H3_THEMES } from "./h3Themes.ts";
import { parseThemeColor, themeContrastRatio, themeOklchToRgb } from "./themeColors.ts";
import type { ThemeColorRole } from "./themePalettes.ts";

const rgb = (color: string) => themeOklchToRgb(parseThemeColor(color)!.color);

const READABLE_PAIRS: ReadonlyArray<readonly [ThemeColorRole, ThemeColorRole]> = [
  ["text", "canvas"],
  ["textMuted", "canvas"],
  ["textMuted", "surfaceOverlay"],
  ["textMuted", "messageSurface"],
  ["messageForeground", "messageSurface"],
  ["messageActionForeground", "messageAction"],
  ["messageActionForeground", "messageActionHover"],
  ["codeForeground", "codeBackground"],
  ["sidebarForeground", "sidebar"],
  ["sidebarMutedForeground", "sidebarRowSelected"],
  ["sidebarMutedForeground", "sidebarRowActive"],
  ["errorForeground", "errorSurface"],
  ["warningForeground", "warningSurface"],
  ["updateForeground", "updateSurface"],
  // Links, focus rings and icons.
  ["focus", "canvas"],
  ["focus", "surface"],
  ["terminalForeground", "terminalSelection"],
];

it.each(H3_THEMES.map((theme) => [theme.label, theme] as const))(
  "%s keeps every text pair at 4.5:1 or better",
  (_label, { colors, syntax }) => {
    const unreadable = READABLE_PAIRS.filter(
      ([text, surface]) => themeContrastRatio(rgb(colors[text]), rgb(colors[surface])) < 4.5,
    );
    expect(unreadable).toEqual([]);
    const dimTokens = Object.entries(syntax?.dark ?? {}).filter(
      ([, { color }]) => color && themeContrastRatio(rgb(color), rgb(colors.codeBackground)) < 4.5,
    );
    expect(dimTokens).toEqual([]);
  },
);
