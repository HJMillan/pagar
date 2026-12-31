import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Read from disk: Vitest runs with `css: false`, which empties CSS imports.
const tokensCss = readFileSync(path.resolve("src/styles/tokens.css"), "utf8");

type Rgb = [number, number, number];

function parseTokens(block: string): Record<string, Rgb> {
  const tokens: Record<string, Rgb> = {};
  for (const [, name, l, c, h] of block.matchAll(
    /--([\w-]+):\s*oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g,
  )) {
    tokens[name!] = oklchToLinearRgb(Number(l), Number(c), Number(h));
  }
  return tokens;
}

function oklchToLinearRgb(l: number, c: number, h: number): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return [
    clamp(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    clamp(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    clamp(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
  ];
}

const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const decode = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);

function tint(color: Rgb, base: Rgb, alpha: number): Rgb {
  return color.map((x, i) => decode(encode(x) * alpha + encode(base[i]!) * (1 - alpha))) as Rgb;
}

function contrast(a: Rgb, b: Rgb): number {
  const luminance = ([r, g, bl]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const [rootBlock = "", darkBlock = ""] = tokensCss.split(".dark {");
const light = parseTokens(rootBlock);
const themes = { light, dark: { ...light, ...parseTokens(darkBlock) } };

const homeCss = readFileSync(path.resolve("src/styles/home.css"), "utf8");
const [homeLightBlock = "", homeDarkBlock = ""] = homeCss.split(".dark .home-theme {");
const homeThemes = { light: parseTokens(homeLightBlock), dark: parseTokens(homeDarkBlock) };

const BADGE_TOKENS = [
  "success",
  "warning",
  "destructive",
  "card-neutral",
  ...Array.from({ length: 10 }, (_, i) => `category-${i + 1}`),
];

describe.each(Object.entries(themes))("color tokens contrast (%s)", (_name, tokens) => {
  it.each(BADGE_TOKENS)("%s is readable as text on its own badge tint", (name) => {
    for (const surface of ["background", "card"]) {
      const color = tokens[name]!;
      expect(contrast(color, tint(color, tokens[surface]!, 0.15))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(["primary", "secondary", "destructive", "success", "warning"])(
    "%s-foreground is readable on its fill",
    (name) => {
      expect(contrast(tokens[`${name}-foreground`]!, tokens[name]!)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("form control borders reach 3:1 against their surroundings", () => {
    expect(contrast(tokens.input!, tokens.background!)).toBeGreaterThanOrEqual(3);
    expect(contrast(tokens.input!, tokens.card!)).toBeGreaterThanOrEqual(3);
  });
});

describe.each(Object.entries(homeThemes))("public Home contrast (%s)", (_name, tokens) => {
  it.each([
    ["foreground", "background"],
    ["muted-foreground", "background"],
    ["card-foreground", "card"],
    ["muted-foreground", "card"],
    ["primary-foreground", "primary"],
    ["secondary-foreground", "secondary"],
    ["mark-foreground", "mark"],
  ])("%s is readable on %s", (text, surface) => {
    expect(contrast(tokens[text]!, tokens[surface]!)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["success", "destructive"])("%s badge is readable on the ticket", (name) => {
    const color = tokens[name]!;
    expect(contrast(color, tint(color, tokens.card!, 0.15))).toBeGreaterThanOrEqual(4.5);
  });

  it("outline button borders reach 3:1", () => {
    expect(contrast(tokens.input!, tokens.background!)).toBeGreaterThanOrEqual(3);
  });
});
