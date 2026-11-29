/*
 * Palette, character ramps, ordered dithering, and noise. Every lit surface turns a
 * brightness (0..1) into a glyph and a color through `shade`, so the whole island shares
 * one limited palette the way a pixel-art game does.
 */

export const BACKGROUND = "#0a1210";

/* Accent colors shared by landmarks, street life, and the UI. */
export const CREAM = "#e2e6cf";
export const SALMON = "#e3786e";
export const GLOW = "#f6c48a";
export const TEAL = "#7ea08e";
export const DIM = "#3a6255";
export const WOOD = "#a88563";

/* Ramps run from dark to bright. Glyph ramps run from sparse to dense ink. */
const MATERIALS = {
  grass: { chars: " .,'`:;\"vwW", colors: ["#15261c", "#1f3926", "#2d4f31", "#40693f", "#5c8752", "#86a86e"] },
  flower: { chars: "*", colors: ["#e3786e", "#f4a493"] },
  sand: { chars: " .,:;~-=", colors: ["#3a3a2c", "#585640", "#7a7656", "#a19c74", "#c9c29a"] },
  stone: { chars: " .:-=+*#%@", colors: ["#1a2f2a", "#284840", "#3a6255", "#56806f", "#7ea08e", "#b4c9b4", "#e2e6cf"] },
  cobble: { chars: ".,:;oO0@", colors: ["#1a2f2a", "#284840", "#3a6255", "#56806f", "#7ea08e", "#b4c9b4"] },
  slab: { chars: ".,:;=+", colors: ["#1a2f2a", "#284840", "#3a6255", "#56806f", "#7ea08e"] },
  wood: { chars: " .:-=+*#%", colors: ["#2b211a", "#45342a", "#5f4836", "#80634a", "#a88563", "#cfae84"] },
  brick: { chars: " .:=#%", colors: ["#2a1416", "#4a2224", "#6e3232", "#934544", "#b55e57", "#d47c6c"] },
  shingle: { chars: " .:^AM", colors: ["#3b1c1f", "#5a2a2c", "#8f3f43", "#c4585a", "#e3786e"] },
  gravel: { chars: " .,:;=", colors: ["#16241f", "#203630", "#2e4a42", "#436457"] },
  glass: { chars: " .:/%#", colors: ["#10262a", "#1b3a40", "#2a5660", "#3f7a82", "#6fa8ac", "#bfe0dc"] },
  glow: { chars: " :+*#%@", colors: ["#8f3f43", "#c4585a", "#e98a6c", "#f6c48a", "#fbe7b8"] },
  leaf: { chars: " .,;:*&%@", colors: ["#122119", "#1c3424", "#2a4b30", "#3d6a3f", "#5e8f55", "#8fb877"] },
  bark: { chars: " .:|I", colors: ["#1f1813", "#3a2c22", "#5a4433", "#7c5f47"] },
  water: { chars: " .,-~=", colors: ["#0c1c1f", "#11292c", "#173a3c", "#22504f", "#336b66"] },
  foam: { chars: "-~*o@", colors: ["#4d8580", "#8fb6a8", "#cfe0cf", "#f0f2e2"] },
  ink: { chars: "#", colors: ["#e2e6cf", "#f0f2e2"] },
  accent: { chars: "#", colors: ["#c4585a", "#e3786e", "#f4a493"] }
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

function bayer(col, row) {
  return BAYER[(row & 3) * 4 + (col & 3)];
}

const pick = (list, level) => list[Math.min(list.length - 1, Math.max(0, Math.round(level)))];

/* Dithered glyph and color for `material` at brightness `light`, anchored to a world cell. */
export function shade(material, light, col, row) {
  const { chars, colors } = MATERIALS[material];
  const l = Math.min(1, Math.max(0, light));
  const d = bayer(col, row) - 0.5;
  return { ch: pick(chars, l * (chars.length - 1) + d), color: pick(colors, l * (colors.length - 1) + d) };
}

/* Color only, for structural glyphs like edges and frames that keep their own shape. */
export function tone(material, light, col, row) {
  return shade(material, light, col, row).color;
}

export function hash(a, b) {
  let h = Math.imul(a, 374761393) + Math.imul(b, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

export function noise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}

export function fbm(x, y) {
  return noise(x, y) * 0.55 + noise(x * 2.1 + 17, y * 2.1 + 5) * 0.3 + noise(x * 4.3 + 3, y * 4.3 + 29) * 0.15;
}
