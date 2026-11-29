/*
 * Isometric projection of the island into ASCII cells.
 * Screen coordinates are in cells: sx = columns, sy = rows. A tile is a diamond
 * 2 * TILE_W columns wide and 2 * TILE_H rows tall. Depth is x + y: larger is nearer.
 * Light comes from the -x side (upper left on screen), so x = x1 walls sit in shade and
 * shadows fall toward +x.
 *
 * Heights, window bands, and texture periods are written in base units: a base row is
 * DETAIL cells tall and a tile wall is BASE_W base columns wide. Raising DETAIL draws the
 * same world with more, smaller cells, so lines stay one cell thick and get finer.
 *
 * Everything except the water is baked once into `baked`; each frame copies the visible
 * window and animates the water on top.
 */
import { BUILDINGS, LAMPS, LAND_TILES, PARTS, PROPS, TREES, terrainAt } from "./map.js";
import { fbm, hash, noise, shade, tone } from "./shading.js";
import { createScreen } from "./screen.js";

export const DETAIL = 1.5;
/* One cell's height in base rows, and its width in base columns. */
const CELL = 1 / DETAIL;
const BASE_W = 8;
const TILE_W = BASE_W * DETAIL;
const TILE_H = 2 * DETAIL;
const ROW_STEP = 1 / (2 * TILE_H);
const FLOOR_DEPTH = -1e9;
const STORY = 12;
export const DOOR_HEIGHT = 11;
const SHADOW_PER_ROW = 0.06;
const OPEN_SEA = 99;
const DOME_ROWS_PER_TILE = 4;
const LAMP_REACH = 1.4;
const LAMP_ART = [" _ ", "(*)", "/_\\", " | ", " | ", " | ", " | ", " | ", " | ", "_|_"];

export function project(x, y) {
  return { sx: (x - y) * TILE_W, sy: (x + y) * TILE_H };
}

function toWorld(sx, sy) {
  return { x: sx / (2 * TILE_W) + sy / (2 * TILE_H), y: sy / (2 * TILE_H) - sx / (2 * TILE_W) };
}

/* Picks ' - - . for a line that sits `f` (0..1) of the way down a cell. */
function edgeChar(f) {
  return ["'", "-", "-", "."][Math.min(3, Math.floor(f * 4))];
}

/*
 * Where the next whole-number line crosses a cell whose top samples `v`, as a fraction of
 * the cell's height, or -1. `step` is how much `v` grows over one row.
 */
function crossing(v, step = ROW_STEP) {
  const k = Math.ceil(v);
  return k < v + step ? (k - v) / step : -1;
}

/* Same as `crossing`, for the single line v = c. */
function lineAt(v, c) {
  return v <= c && c < v + ROW_STEP ? (c - v) / ROW_STEP : -1;
}

/*
 * On a wall a cell spans base heights (zTop - CELL, zTop]. These find where a line crosses
 * it, as a fraction of the cell's height from its top, or -1.
 */
function zCrossing(zTop, period) {
  const line = Math.floor(zTop / period) * period;
  return line > zTop - CELL ? (zTop - line) / CELL : -1;
}

function zLine(zTop, height) {
  return height <= zTop && height > zTop - CELL ? (zTop - height) / CELL : -1;
}

/* Whether a cell starting at base column `col` holds a vertical line at offset + k * period. */
function onColumn(col, period, offset = 0) {
  return offset + Math.ceil((col - offset) / period) * period < col + CELL;
}

/* A base column's position within its tile wall, 0 up to BASE_W. */
function withinTile(col) {
  return ((col % BASE_W) + BASE_W) % BASE_W;
}

const SMALL_CASTERS = [
  ...TREES.map((tree) => ({ x: tree.x + 1.3, y: tree.y + 0.5, rx: 1.1 * tree.size, ry: 0.5 })),
  ...PROPS.map((prop) => ({ x: prop.x + 1.1, y: prop.y + 0.5, rx: 0.9, ry: 0.4 }))
];

function lightAt(x, y) {
  let light = 1;
  for (const part of PARTS) {
    const reach = (part.z0 + part.h) * SHADOW_PER_ROW;
    const grounded = part.z0 === 0;
    if (part.type === "cylinder") {
      const gap = Math.max(0, Math.hypot(x - part.cx, y - part.cy) - part.r);
      if (grounded && gap < 0.7) light *= 0.5 + 0.5 * (gap / 0.7);
      const across = Math.abs(y - part.cy);
      const edge = part.cx + Math.sqrt(Math.max(0, part.r * part.r - across * across));
      if (across < part.r && x > edge && x < edge + reach) light *= 0.4 + 0.5 * ((x - edge) / reach);
      continue;
    }
    const gap = Math.hypot(Math.max(part.x0 - x, 0, x - part.x1), Math.max(part.y0 - y, 0, y - part.y1));
    if (grounded && gap < 0.7) light *= 0.5 + 0.5 * (gap / 0.7);
    if (y > part.y0 && y < part.y1 && x > part.x1 && x < part.x1 + reach) light *= 0.4 + 0.5 * ((x - part.x1) / reach);
  }
  for (const [lx, ly] of LAMPS) {
    const d = Math.hypot(x - lx, y - ly);
    if (d < LAMP_REACH) light *= 1 + 0.5 * (1 - d / LAMP_REACH);
  }
  for (const caster of SMALL_CASTERS) {
    const d = ((x - caster.x) / caster.rx) ** 2 + ((y - caster.y) / caster.ry) ** 2;
    if (d < 1) light *= 0.45 + 0.55 * d;
  }
  return light;
}

function grassCell(x, y, light, wsx, wsy) {
  const patches = fbm(x * 0.9, y * 0.9);
  if (hash(wsx, wsy) < (patches > 0.6 ? 0.012 : 0.002)) return shade("flower", light, wsx, wsy);
  const blades = hash(wsx * 3 + 1, wsy) - 0.5;
  return shade("grass", (0.3 + patches * 0.55 + blades * 0.15) * light, wsx, wsy);
}

function sandCell(x, y, light, wsx, wsy) {
  const ripples = Math.sin((x - y) * 9 + fbm(x, y) * 6);
  return shade("sand", (0.42 + fbm(x * 2, y * 2) * 0.25 + ripples * 0.12) * light, wsx, wsy);
}

function cobbleCell(top, x, y, light, wsx, wsy) {
  const seamX = crossing(top.x);
  const seam = seamX >= 0 ? seamX : crossing(top.y);
  if (seam >= 0) return { ch: edgeChar(seam), color: tone("stone", 0.15 * light, wsx, wsy) };
  const stone = hash(Math.floor(x * 3), Math.floor(y * 3));
  const facing = 1 - (x * 3 - Math.floor(x * 3));
  return shade("cobble", (0.3 + stone * 0.25 + facing * 0.2 + fbm(x * 6, y * 6) * 0.15) * light, wsx, wsy);
}

function plazaCell(top, x, y, light, wsx, wsy) {
  if (Math.abs(Math.hypot(x - 21, y - 20) - 1.4) < 0.13) return { ch: "o", color: tone("stone", 0.65 * light, wsx, wsy) };
  const seamX = crossing(top.x);
  const seam = seamX >= 0 ? seamX : crossing(top.y);
  if (seam >= 0) return { ch: edgeChar(seam), color: tone("stone", 0.55 * light, wsx, wsy) };
  const slab = hash(Math.floor(x), Math.floor(y));
  return shade("slab", (0.4 + slab * 0.2 + fbm(x * 3, y * 3) * 0.25) * light, wsx, wsy);
}

function courtCell(top, x, y, light, wsx, wsy) {
  const lines = [lineAt(top.x, 18.3), lineAt(top.x, 24.7), lineAt(top.y, 26.3), lineAt(top.y, 31.7), lineAt(top.y, 29)];
  const inBounds = x > 18.2 && x < 24.8 && y > 26.2 && y < 31.8;
  const line = lines.find((f) => f >= 0);
  if (inBounds && line !== undefined) return { ch: edgeChar(line), color: tone("ink", light, wsx, wsy) };
  if (inBounds && Math.abs(Math.hypot(x - 21.5, y - 29) - 1) < 0.15) return { ch: "o", color: tone("ink", light, wsx, wsy) };
  if (x > 20.2 && x < 22.8 && y > 26.3 && y < 28.2) return shade("accent", 0.35 * light, wsx, wsy);
  const seam = crossing(top.y * 3, ROW_STEP * 3);
  if (seam >= 0) return { ch: edgeChar(seam), color: tone("wood", 0.25 * light, wsx, wsy) };
  return shade("wood", (0.45 + fbm(x * 1.5, y * 12) * 0.3) * light, wsx, wsy);
}

function stageCell(top, x, y, light, wsx, wsy) {
  if (Math.min(x - 10, 16 - x, y - 31, 34 - y) < 0.2) return shade("accent", 0.6 * light, wsx, wsy);
  const seam = crossing(top.x * 3, ROW_STEP * 3);
  if (seam >= 0) return { ch: edgeChar(seam), color: tone("wood", 0.15 * light, wsx, wsy) };
  return shade("wood", (0.25 + fbm(x * 12, y * 1.5) * 0.25) * light, wsx, wsy);
}

function groundCell(terrain, wsx, wsy) {
  const top = toWorld(wsx + 0.5, wsy);
  const x = top.x + ROW_STEP / 2;
  const y = top.y + ROW_STEP / 2;
  const light = lightAt(x, y);
  switch (terrain) {
    case "grass":
      return grassCell(x, y, light, wsx, wsy);
    case "sand":
      return sandCell(x, y, light, wsx, wsy);
    case "road":
      return cobbleCell(top, x, y, light, wsx, wsy);
    case "plaza":
      return plazaCell(top, x, y, light, wsx, wsy);
    case "court":
      return courtCell(top, x, y, light, wsx, wsy);
    case "stage":
      return stageCell(top, x, y, light, wsx, wsy);
    default:
      throw new Error(`Unknown terrain: ${terrain}`);
  }
}

/*
 * Texture functions below take `col`, the base column at the cell's left edge (BASE_W per
 * tile), and `zTop`, the base height at the cell's top edge above the part's base.
 */

/* Only one part of each building has a door, so `b.door` is often absent. */
function doorCell(b, face, col, zTop, wsx, wsy) {
  if (face !== b.door?.face) return null;
  const local = col - b.door.at * BASE_W;
  if (local >= 7 && local < BASE_W && zLine(zTop, 7) >= 0) return { ch: "*", color: tone("glow", 1, wsx, wsy) };
  if (local < 1 || local >= 7 || zTop - CELL >= DOOR_HEIGHT) return null;
  const frame = tone("wood", 0.8, wsx, wsy);
  if (zTop > DOOR_HEIGHT) return { ch: edgeChar((zTop - DOOR_HEIGHT) / CELL), color: frame };
  if (local < 1 + CELL || local >= 7 - CELL) return { ch: "|", color: frame };
  return shade("glow", 0.25 + 0.5 * (1 - zTop / DOOR_HEIGHT), wsx, wsy);
}

/* Workshop door: slats rolled most of the way down, with light spilling out underneath. */
function rollUpDoor(b, face, col, zTop, wsx, wsy) {
  if (face !== b.door?.face) return null;
  const local = col - b.door.at * BASE_W;
  if (local < 0 || local >= BASE_W || zTop - CELL >= DOOR_HEIGHT) return null;
  const frame = tone("stone", 0.8, wsx, wsy);
  if (zTop > DOOR_HEIGHT) return { ch: edgeChar((zTop - DOOR_HEIGHT) / CELL), color: frame };
  if (local < CELL || local >= BASE_W - CELL) return { ch: "|", color: frame };
  if (zTop - CELL / 2 < 3) return shade("glow", 0.5 + 0.3 * hash(wsx, wsy), wsx, wsy);
  return { ch: "=", color: tone("wood", Math.floor(zTop * DETAIL) % 2 ? 0.75 : 0.45, wsx, wsy) };
}

function storyBase(zTop) {
  return Math.floor((zTop - CELL / 2) / STORY) * STORY;
}

/*
 * A framed window spanning base columns [left, right] of each tile and story heights
 * `bottom`..`top`. `interior` fills the glass and gets the height within the story; `arch`
 * peaks the lintel.
 */
function paneCell(b, face, u, col, zTop, wsx, wsy, pane) {
  const local = withinTile(col);
  const right = pane.right + 1;
  if (local < pane.left || local >= right) return null;
  const base = storyBase(zTop);
  const bottom = base + pane.bottom;
  const top = base + pane.top;
  if (top > b.h - 2 || zTop - CELL >= top || zTop <= bottom) return null;
  const frame = tone("stone", 0.85, wsx, wsy);
  const leftEdge = local < pane.left + CELL;
  const rightEdge = local >= right - CELL;
  if (zTop > top) {
    if (pane.arch && leftEdge) return { ch: "/", color: frame };
    if (pane.arch && rightEdge) return { ch: "\\", color: frame };
    return { ch: edgeChar((zTop - top) / CELL), color: frame };
  }
  if (zTop - CELL < bottom) return { ch: edgeChar((zTop - bottom) / CELL), color: frame };
  if (leftEdge || rightEdge) return { ch: "|", color: frame };
  return pane.interior(b, face, u, local, zTop - base, base, wsx, wsy);
}

function officeInterior(b, face, u, local, z, base, wsx, wsy) {
  const transom = zLine(z, 7);
  if (transom >= 0) return { ch: edgeChar(transom), color: tone("stone", 0.85, wsx, wsy) };
  const lit = hash(b.x0 * 13 + Math.floor(u) + (face === "left" ? 0 : 50), b.y0 * 7 + base) > 0.4;
  if (lit) return shade("glow", 0.4 + 0.4 * hash(wsx, wsy), wsx, wsy);
  return shade("glass", 0.15 + 0.3 * ((z - 4) / 6), wsx, wsy);
}

const BOOK_GLYPHS = "|I!l[";
const BOOK_COLORS = ["#e3786e", "#c98a4a", "#e2e6cf", "#7ea08e", "#f6c48a"];

/* Two shelves of book spines; each screen column is one spine. */
function booksInterior(b, face, u, local, z, base, wsx, wsy) {
  if (zLine(z, 6.5) >= 0) return { ch: "=", color: tone("wood", 0.7, wsx, wsy) };
  const shelf = z > 6.5 ? 1 : 0;
  return {
    ch: BOOK_GLYPHS[Math.floor(hash(wsx * 3 + shelf, base) * BOOK_GLYPHS.length)],
    color: BOOK_COLORS[Math.floor(hash(wsx, base + shelf * 7) * BOOK_COLORS.length)]
  };
}

function factoryInterior(b, face, u, local, z, base, wsx, wsy) {
  const frame = tone("stone", 0.7, wsx, wsy);
  if (onColumn(local, BASE_W, 4.5)) return { ch: "|", color: frame };
  const bar = zCrossing(z, 2.5);
  if (bar >= 0) return { ch: edgeChar(bar), color: frame };
  if (hash(Math.floor(u), base) > 0.5) return shade("glow", 0.3 + 0.3 * hash(wsx, wsy), wsx, wsy);
  return shade("glass", 0.2 + 0.2 * hash(wsx, wsy), wsx, wsy);
}

const OFFICE_PANE = { left: 2, right: 5, bottom: 4, top: 10, interior: officeInterior };
const ARCHED_PANE = { ...OFFICE_PANE, bottom: 3, arch: true };
const BOOK_PANE = { left: 1, right: 6, bottom: 3, top: 10, interior: booksInterior };
const FACTORY_PANE = { left: 1, right: 7, bottom: 3, top: 10, interior: factoryInterior };

const panes = (pane) => (b, face, u, col, zTop, wsx, wsy) => paneCell(b, face, u, col, zTop, wsx, wsy, pane);
const noWindows = () => null;

/* GAIN's front wall is a screen, so only the side wall gets windows. */
function mediaWindow(b, face, u, col, zTop, wsx, wsy) {
  return face === "left" ? null : paneCell(b, face, u, col, zTop, wsx, wsy, OFFICE_PANE);
}

/* Shutters beside each window and a flower box under the sill. */
function cottageWindow(b, face, u, col, zTop, wsx, wsy) {
  const local = withinTile(col);
  const base = storyBase(zTop);
  const z = zTop - CELL / 2 - base;
  if (base + OFFICE_PANE.top <= b.h - 2 && local >= 1 && local < 7) {
    if ((local < 2 || local >= 6) && z > 4 && z < 10) return { ch: "#", color: tone("shingle", 0.6, wsx, wsy) };
    if (z > 3 && z < 4) {
      const bloom = Math.floor(local * DETAIL) % 2;
      return bloom ? { ch: "*", color: tone("flower", 0.8, wsx, wsy) } : { ch: ",", color: tone("leaf", 0.6, wsx, wsy) };
    }
  }
  return paneCell(b, face, u, col, zTop, wsx, wsy, OFFICE_PANE);
}

function brickWall(b, face, u, col, zTop, light, wsx, wsy) {
  const mortar = zCrossing(zTop, 2);
  if (mortar >= 0) return { ch: edgeChar(mortar), color: tone("stone", light * 0.3, wsx, wsy) };
  const course = Math.floor((zTop - CELL / 2) / 2);
  const shift = (course & 1) * 2;
  if (onColumn(col + shift, 4)) return { ch: "|", color: tone("stone", light * 0.35, wsx, wsy) };
  const brick = hash(course, Math.floor((col + shift) / 4) + b.x0 * 31);
  return shade("brick", light * (0.75 + brick * 0.35), wsx, wsy);
}

function stoneWall(b, face, u, col, zTop, light, wsx, wsy) {
  const joint = zCrossing(zTop, 3);
  if (joint >= 0) return { ch: edgeChar(joint), color: tone("stone", light * 0.4, wsx, wsy) };
  const course = Math.floor((zTop - CELL / 2) / 3);
  const shift = (course & 1) * 4;
  if (onColumn(col + shift, 8)) return { ch: "|", color: tone("stone", light * 0.45, wsx, wsy) };
  const block = hash(course + b.y0 * 11, Math.floor((col + shift) / 8));
  return shade("stone", light * (0.7 + block * 0.3 + (fbm((wsx * 0.4) / DETAIL, (wsy * 0.7) / DETAIL) - 0.5) * 0.3), wsx, wsy);
}

function sidingWall(b, face, u, col, zTop, light, wsx, wsy) {
  const color = tone("wood", light * (0.85 + hash(Math.floor(col), Math.floor(zTop)) * 0.3), wsx, wsy);
  const board = zCrossing(zTop, 1);
  return board >= 0 ? { ch: edgeChar(board), color } : { ch: "=", color };
}

/* Stone with ivy climbing highest near the corners. */
function ivyWall(b, face, u, col, zTop, light, wsx, wsy) {
  const length = face === "left" ? b.w : b.d;
  const nearCorner = Math.min(u, length - u) < 0.8;
  const reach = b.h * (nearCorner ? 0.8 : 0.35) * (0.6 + fbm((wsx * 0.12) / DETAIL, 3) * 0.8);
  const leaves = fbm((wsx * 0.5) / DETAIL, (wsy * 0.8) / DETAIL);
  if (zTop - CELL / 2 < reach && leaves > 0.42) return shade("leaf", (leaves - 0.2) * light * 1.4, wsx, wsy);
  return stoneWall(b, face, u, col, zTop, light, wsx, wsy);
}

/* Pale lab panelling with a band of ribbon glass on every story. */
function clinicWall(b, face, u, col, zTop, light, wsx, wsy) {
  const level = (zTop - CELL / 2) % STORY;
  if (level >= 5 && level < 9) {
    if (onColumn(col, 4)) return { ch: "|", color: tone("ink", light, wsx, wsy) };
    return shade("glass", 0.3 + 0.35 * (0.5 + 0.5 * Math.sin(col * 0.3 - zTop * 0.5)), wsx, wsy);
  }
  const panel = tone("stone", 0.15 + light * 0.45, wsx, wsy);
  const seam = zCrossing(zTop, 3);
  if (seam >= 0) return { ch: edgeChar(seam), color: panel };
  if (onColumn(col, 6)) return { ch: "|", color: panel };
  return { ch: hash(wsx, wsy) < 0.5 ? ":" : ".", color: tone("stone", 0.6 + light * 0.35, wsx, wsy) };
}

/* GAIN's tower front: a framed screen above the podium with a rising chart, area filled. */
function mediaWall(b, face, u, col, zTop, light, wsx, wsy) {
  const low = Math.round(b.h * 0.45);
  const high = b.h - 4;
  const margin = 0.4;
  const onScreen = face === "left" && u > margin && u < b.w - margin && zTop - CELL < high && zTop > low;
  if (!onScreen) return brickWall(b, face, u, col, zTop, light, wsx, wsy);
  const frame = tone("ink", 0.8, wsx, wsy);
  if (u < margin + 1 / TILE_W || u > b.w - margin - 1 / TILE_W) return { ch: "|", color: frame };
  if (zTop > high) return { ch: edgeChar((zTop - high) / CELL), color: frame };
  if (zTop - CELL < low) return { ch: edgeChar((zTop - low) / CELL), color: frame };
  const t = (u - margin) / (b.w - 2 * margin);
  const line = low + 1.5 + (0.12 + 0.7 * t + 0.08 * Math.sin(t * 14)) * (high - low - 3);
  const z = zTop - CELL / 2;
  if (Math.abs(z - line) < CELL * 0.75) return { ch: "*", color: tone("glow", 1, wsx, wsy) };
  if (z < line) return shade("brick", 0.3 + 0.6 * ((z - low) / (line - low)), wsx, wsy);
  if (zCrossing(zTop - low, 3) >= 0) return { ch: ".", color: tone("glass", 0.3, wsx, wsy) };
  return { ch: " ", color: "" };
}

/* Kairo's glass: one lit pane per column, climbing in a rising curve across the face. */
function arcWall(b, face, u, col, zTop, light, wsx, wsy) {
  const spandrel = zCrossing(zTop, 4);
  if (spandrel >= 0) return { ch: edgeChar(spandrel), color: tone("stone", 0.3 + light * 0.4, wsx, wsy) };
  if (onColumn(col, 4)) return { ch: "|", color: tone("stone", 0.35 + light * 0.45, wsx, wsy) };
  const columns = (face === "left" ? b.w : b.d) * 2;
  const rows = Math.floor(b.h / 4);
  const peak = Math.round((rows - 1) * Math.sqrt(Math.floor(col / 4) / (columns - 1)));
  const row = Math.floor((zTop - CELL / 2) / 4);
  if (row === peak) return shade("glow", 0.75, wsx, wsy);
  if (row === peak - 1) return shade("glow", 0.35, wsx, wsy);
  const sheen = 0.5 + 0.5 * Math.sin(col * 0.35 - zTop * 0.55 + b.x0);
  return shade("glass", (0.15 + sheen * 0.55) * light * 1.3, wsx, wsy);
}

/* Theron's armor: riveted steel plates, glowing slit windows, and hazard stripes at the base. */
function armorWall(b, face, u, col, zTop, light, wsx, wsy) {
  const z = zTop - CELL / 2;
  if (z < 2) return { ch: "/", color: Math.floor(col + z * 2) % 6 < 3 ? tone("accent", 0.8, wsx, wsy) : tone("stone", 0.15, wsx, wsy) };
  const plate = tone("stone", 0.2 + light * 0.35, wsx, wsy);
  const seam = zCrossing(zTop, 6);
  if (seam >= 0) return { ch: edgeChar(seam), color: plate };
  if (onColumn(col, BASE_W)) return { ch: "|", color: plate };
  const local = Math.floor(withinTile(col));
  const height = z % 6;
  if ((local === 1 || local === 7) && height > 4.5) return { ch: "o", color: tone("stone", 0.6, wsx, wsy) };
  if (local >= 2 && local <= 5 && height > 2.5 && height < 3.5) return shade("glow", 0.55 + hash(wsx, wsy) * 0.3, wsx, wsy);
  return shade("gravel", 0.35 + light * 0.35 + (hash(wsx, Math.floor(z / 6)) - 0.5) * 0.15, wsx, wsy);
}

/* Contemporary glass: thin mullions, a slab line every floor, and the sky reflected across it. */
function curtainWall(b, face, u, col, zTop, light, wsx, wsy) {
  const slab = zCrossing(zTop, 3);
  if (slab >= 0) return { ch: edgeChar(slab), color: tone("ink", 0.35 + light * 0.4, wsx, wsy) };
  if (onColumn(col, 3)) return { ch: "|", color: tone("glass", 0.5 + light * 0.3, wsx, wsy) };
  if (hash(Math.floor(col / 3) + Math.round(b.x0 * 7), Math.floor((zTop - CELL / 2) / 3) + Math.round(b.z0)) > 0.9) return shade("glow", 0.5, wsx, wsy);
  const sky = 0.5 + 0.5 * Math.sin(col * 0.25 + zTop * 0.2 + b.x0 * 3);
  return shade("glass", (0.2 + sky * 0.6) * (0.5 + light), wsx, wsy);
}

/* A slim supertall's concrete frame of identical square windows. */
function gridWall(b, face, u, col, zTop, light, wsx, wsy) {
  const frame = tone("stone", 0.45 + light * 0.45, wsx, wsy);
  const beam = zCrossing(zTop, 3);
  if (beam >= 0) return { ch: edgeChar(beam), color: frame };
  if (onColumn(col, 4)) return { ch: "|", color: frame };
  const lit = hash(Math.floor(col / 4) + Math.round(b.x0 * 5), Math.floor((zTop - CELL / 2) / 3)) > 0.75;
  return lit ? shade("glow", 0.45, wsx, wsy) : shade("glass", 0.15 + light * 0.25, wsx, wsy);
}

/* Art Deco: pale piers, chevron spandrels, and dark windows between. */
function decoWall(b, face, u, col, zTop, light, wsx, wsy) {
  const z = zTop - CELL / 2;
  if (onColumn(col, 4)) return { ch: "|", color: tone("stone", 0.55 + light * 0.4, wsx, wsy) };
  if (z % 6 < 1) return { ch: Math.floor(col * DETAIL) % 2 ? "^" : "v", color: tone("glow", 0.4 + light * 0.3, wsx, wsy) };
  if (hash(Math.floor(col / 4), Math.floor(z / 6)) > 0.7) return shade("glow", 0.4, wsx, wsy);
  return shade("stone", 0.15 + light * 0.25, wsx, wsy);
}

/* Stacked glass boxes edged with white balcony slabs. */
function balconyWall(b, face, u, col, zTop, light, wsx, wsy) {
  const slab = zCrossing(zTop, 2);
  if (slab >= 0) return { ch: "=", color: tone("ink", 0.5 + light * 0.4, wsx, wsy) };
  if (onColumn(col, 6)) return { ch: "|", color: tone("ink", 0.4 + light * 0.3, wsx, wsy) };
  return shade("glass", 0.2 + light * 0.5 + hash(wsx, wsy) * 0.1, wsx, wsy);
}

/* Brown sandstone courses under a cornice. */
function brownstoneWall(b, face, u, col, zTop, light, wsx, wsy) {
  if (zTop > b.h - 1.5) return { ch: "=", color: tone("wood", 0.8, wsx, wsy) };
  const course = zCrossing(zTop, 3);
  if (course >= 0) return { ch: edgeChar(course), color: tone("wood", light * 0.3, wsx, wsy) };
  return shade("wood", light * (0.45 + hash(wsx, Math.floor(zTop / 3)) * 0.15), wsx, wsy);
}

/* A wooden water tower: vertical staves held by iron hoops. */
function barrelWall(b, face, u, col, zTop, light, wsx, wsy) {
  if (zCrossing(zTop, 2) >= 0) return { ch: "=", color: tone("stone", 0.35, wsx, wsy) };
  return { ch: "|", color: tone("wood", light * (0.7 + hash(Math.floor(col * DETAIL), 3) * 0.3), wsx, wsy) };
}

const AIRMAIL = ["accent", "ink", "glass"];

/* Brick with a band of salmon, cream, and teal airmail stripes under the windows. */
function airmailWall(b, face, u, col, zTop, light, wsx, wsy) {
  const z = zTop - CELL / 2;
  if (z > 1.5 && z < 3.5) return { ch: "/", color: tone(AIRMAIL[Math.floor((col + Math.floor(z) * 2) / 2) % AIRMAIL.length], 0.8, wsx, wsy) };
  return brickWall(b, face, u, col, zTop, light, wsx, wsy);
}

/* Each building's door, windows, and wall, keyed by `wall` in map.js. */
const FACADES = {
  brick: { door: doorCell, window: panes(OFFICE_PANE), wall: brickWall },
  ivy: { door: doorCell, window: panes(ARCHED_PANE), wall: ivyWall },
  clinic: { door: doorCell, window: noWindows, wall: clinicWall },
  media: { door: doorCell, window: mediaWindow, wall: mediaWall },
  arc: { door: doorCell, window: noWindows, wall: arcWall },
  armor: { door: doorCell, window: noWindows, wall: armorWall },
  cottage: { door: doorCell, window: cottageWindow, wall: sidingWall },
  library: { door: doorCell, window: panes(BOOK_PANE), wall: stoneWall },
  factory: { door: rollUpDoor, window: panes(FACTORY_PANE), wall: brickWall },
  airmail: { door: doorCell, window: panes(OFFICE_PANE), wall: airmailWall },
  curtain: { door: doorCell, window: noWindows, wall: curtainWall },
  grid: { door: doorCell, window: noWindows, wall: gridWall },
  deco: { door: doorCell, window: noWindows, wall: decoWall },
  balcony: { door: doorCell, window: noWindows, wall: balconyWall },
  brownstone: { door: doorCell, window: panes(OFFICE_PANE), wall: brownstoneWall },
  barrel: { door: doorCell, window: noWindows, wall: barrelWall }
};

/* Rows a cylinder's cap rises above its wall; domes default to a hemisphere. */
function capRise(part) {
  return part.capRise ?? (part.cap === "dome" ? part.r * DOME_ROWS_PER_TILE : 0);
}

/* Cap height as a fraction of its rise at normalized distance `d` (0..1) from the axis. */
function capProfile(part, d) {
  if (part.cap === "cone") return 1 - d;
  if (part.cap === "dome") return Math.sqrt(1 - d * d);
  return 0;
}

/* Height in rows of a part's top surface above plan point (x, y), measured from the ground. */
export function roofHeight(part, x, y) {
  const top = part.z0 + part.h;
  if (part.type === "cylinder") return top + capRise(part) * capProfile(part, Math.min(1, Math.hypot(x - part.cx, y - part.cy) / part.r));
  if (part.roof !== "gable") return top;
  const [q, middle, half] = part.ridge === "x" ? [y, (part.y0 + part.y1) / 2, part.d / 2] : [x, (part.x0 + part.x1) / 2, part.w / 2];
  return top + part.peak * (1 - Math.abs(q - middle) / half);
}

/*
 * Texture for a wall cell. u runs left to right along the wall in tiles, zTop is the height
 * at the cell's top edge, and `top` is the wall's height there (taller under a gable).
 */
function wallSurface(b, face, u, zTop, lit, top, wsx, wsy) {
  if (zTop > top) {
    const length = face === "left" ? b.w : b.d;
    const rake = u < length / 2 ? "/" : "\\";
    return { ch: top > b.h ? rake : edgeChar((zTop - top) / CELL), color: tone("ink", lit, wsx, wsy) };
  }
  if (zTop < CELL) return { ch: edgeChar(zTop / CELL), color: tone("stone", 0.1, wsx, wsy) };
  const col = u * BASE_W;
  const light = lit * (0.55 + 0.45 * Math.min(1, (zTop - CELL / 2) / 8));
  const facade = FACADES[b.wall];
  return (
    facade.door(b, face, col, zTop, wsx, wsy) ??
    facade.window(b, face, u, col, zTop, wsx, wsy) ??
    facade.wall(b, face, u, col, zTop, light, wsx, wsy)
  );
}

function boxFaceCell(b, face, u, zTop, top, depth, wsx, wsy) {
  const length = face === "left" ? b.w : b.d;
  const j = Math.floor(u * TILE_W);
  const lit = face === "left" ? 0.75 : 0.38;
  const onWall = zTop <= top && zTop >= CELL;
  if (onWall && face === "right" && j === 0) return { ch: "|", color: tone("ink", 0.8, wsx, wsy), depth };
  if (onWall && (j === 0 || (face === "right" && j === length * TILE_W - 1))) return { ch: "|", color: tone("stone", lit * 0.6, wsx, wsy), depth };
  return { ...wallSurface(b, face, u, zTop, lit, top, wsx, wsy), depth };
}

function flatRoofCell(b, wsx, wsy) {
  const { x, y } = toWorld(wsx + 0.5, wsy + (b.z0 + b.h) * DETAIL);
  if (x + ROW_STEP <= b.x0 || x >= b.x1 || y + ROW_STEP <= b.y0 || y >= b.y1) return null;
  const depth = x + y;
  if (x < b.x0) return { ch: edgeChar((b.x0 - x) / ROW_STEP), color: tone("ink", 0.7, wsx, wsy), depth };
  if (y < b.y0) return { ch: edgeChar((b.y0 - y) / ROW_STEP), color: tone("ink", 0.7, wsx, wsy), depth };
  if (Math.min(x - b.x0, b.x1 - x, y - b.y0, b.y1 - y) < 0.22) return { ch: "=", color: tone("stone", 0.75, wsx, wsy), depth };
  if (b.roof === "garden") return { ...shade("leaf", 0.3 + fbm(x * 5, y * 5) * 0.7, wsx, wsy), depth };
  return { ...shade("gravel", 0.3 + fbm(x * 4, y * 4) * 0.6, wsx, wsy), depth };
}

/*
 * The two sloped planes of a gable roof. Along a cell's view ray, plan position and height
 * both change linearly with s = x + y, so each plane's hit point solves in closed form.
 */
function gableRoofCell(b, wsx, wsy) {
  const c = (wsx + 0.5) / TILE_W;
  const sy = wsy + 0.5;
  const alongX = b.ridge === "x";
  const sign = alongX ? -1 : 1;
  const middle = alongX ? (b.y0 + b.y1) / 2 : (b.x0 + b.x1) / 2;
  const slope = (b.peak * DETAIL) / ((alongX ? b.d : b.w) / 2);
  let hit = null;
  for (const side of [1, -1]) {
    const denominator = TILE_H + (slope * side) / 2;
    if (denominator <= 0) continue;
    const s = (sy + (b.z0 + b.h + b.peak) * DETAIL - slope * side * ((sign * c) / 2 - middle)) / denominator;
    const x = (s + c) / 2;
    const y = (s - c) / 2;
    const across = (alongX ? y : x) - middle;
    if (x < b.x0 || x >= b.x1 || y < b.y0 || y >= b.y1 || side * across < 0) continue;
    if (!hit || s > hit.s) hit = { s, x, y, across, side };
  }
  if (!hit) return null;
  const depth = hit.s;
  if (Math.abs(hit.across) < 0.1) return { ch: "=", color: tone("ink", 0.85, wsx, wsy), depth };
  const facingLight = alongX ? 0.85 : 0.5;
  const course = (Math.abs(hit.across) * 3) % 1;
  if (course < 0.2) return { ch: "-", color: tone("shingle", 0.2, wsx, wsy), depth };
  return { ...shade("shingle", facingLight * (0.45 + course * 0.4) + hash(wsx, wsy) * 0.15, wsx, wsy), depth };
}

/* The face of a gable box that shows the triangular end of the roof. */
function gableFace(b) {
  return b.roof === "gable" ? (b.ridge === "x" ? "right" : "left") : null;
}

/* Base height above a part's own base at a wall point, for a cell whose top is row `wsy`. */
function wallHeight(b, depth, wsy) {
  return (depth * TILE_H - wsy) / DETAIL - b.z0;
}

function boxCell(b, wsx, wsy) {
  const sx = wsx + 0.5;
  const leftX = sx / TILE_W + b.y1;
  if (leftX >= b.x0 && leftX < b.x1) {
    const zTop = wallHeight(b, leftX + b.y1, wsy);
    const top = gableFace(b) === "left" ? roofHeight(b, leftX, b.y1) - b.z0 : b.h;
    if (zTop > 0 && zTop - CELL < top) return boxFaceCell(b, "left", leftX - b.x0, zTop, top, leftX + b.y1, wsx, wsy);
  }
  const rightY = b.x1 - sx / TILE_W;
  if (rightY > b.y0 && rightY <= b.y1) {
    const zTop = wallHeight(b, b.x1 + rightY, wsy);
    const top = gableFace(b) === "right" ? roofHeight(b, b.x1, rightY) - b.z0 : b.h;
    if (zTop > 0 && zTop - CELL < top) return boxFaceCell(b, "right", b.y1 - rightY, zTop, top, b.x1 + rightY, wsx, wsy);
  }
  return b.roof === "gable" ? gableRoofCell(b, wsx, wsy) : flatRoofCell(b, wsx, wsy);
}

/* Light falls from -x, so the side of a cylinder facing -x is brightest. */
function cylinderLight(nx, ny) {
  return 0.3 + 0.5 * Math.min(1, Math.max(0, (ny - nx + Math.SQRT2) / (2 * Math.SQRT2)));
}

function capCell(b, c, sy, wsx, wsy) {
  const center = b.cx + b.cy;
  const top = b.z0 + b.h;
  if (b.cap === "flat") {
    const s = (sy + top * DETAIL) / TILE_H;
    const x = (s + c) / 2;
    const y = (s - c) / 2;
    const d = Math.hypot(x - b.cx, y - b.cy);
    if (d > b.r) return null;
    if (d > b.r - 0.15) return { ch: "=", color: tone("stone", 0.75, wsx, wsy), depth: s };
    return { ...shade("gravel", 0.25 + fbm(x * 4, y * 4) * 0.4, wsx, wsy), depth: s };
  }
  const rise = capRise(b);
  /* March from the near side of the cap back to the first point under its surface. */
  for (let s = center + b.r * Math.SQRT2; s > center - b.r * Math.SQRT2; s -= 0.04) {
    const x = (s + c) / 2;
    const y = (s - c) / 2;
    const nx = (x - b.cx) / b.r;
    const ny = (y - b.cy) / b.r;
    const d = Math.hypot(nx, ny);
    if (d > 1 || (s * TILE_H - sy) / DETAIL > top + rise * capProfile(b, d)) continue;
    const nz = b.cap === "cone" ? 0.6 : Math.sqrt(1 - d * d);
    const light = 0.2 + 0.75 * Math.max(0, -0.55 * nx + 0.25 * ny + 0.8 * nz);
    if (b.cap === "cone") {
      const tier = ((1 - d) * 6) % 1;
      if (tier < 0.25) return { ch: "^", color: tone(b.capMaterial, 0.9, wsx, wsy), depth: s };
      return { ...shade(b.capMaterial, light, wsx, wsy), depth: s };
    }
    const rib = ((Math.atan2(ny, nx) / Math.PI) * 6 + 12) % 1 < 0.1 && nz < 0.95;
    if (rib) return { ch: ":", color: tone(b.capMaterial, light * 0.7, wsx, wsy), depth: s };
    return { ...shade(b.capMaterial, light, wsx, wsy), depth: s };
  }
  return null;
}

/*
 * A cylinder seen along a view ray: the ray's plan line crosses the circle, and the nearer
 * crossing (larger s) is the visible side. Above the side wall the ray can only hit the cap.
 */
function cylinderCell(b, wsx, wsy) {
  const c = (wsx + 0.5) / TILE_W;
  const sy = wsy + 0.5;
  const offset = c - (b.cx - b.cy);
  const reach = 2 * b.r * b.r - offset * offset;
  if (reach < 0) return null;
  const s = b.cx + b.cy + Math.sqrt(reach);
  const z = (s * TILE_H - sy) / DETAIL - b.z0;
  if (z > b.h + CELL / 2) return capCell(b, c, sy, wsx, wsy);
  if (z < -CELL / 2) return null;
  const nx = ((s + c) / 2 - b.cx) / b.r;
  const ny = ((s - c) / 2 - b.cy) / b.r;
  const lit = cylinderLight(nx, ny);
  if (Math.sqrt(reach) < 0.12 && z + CELL / 2 <= b.h) return { ch: offset < 0 ? "(" : ")", color: tone("ink", lit, wsx, wsy), depth: s };
  const u = ((3 * Math.PI) / 4 - Math.atan2(ny, nx)) * b.r;
  return { ...wallSurface(b, "left", u, z + CELL / 2, lit, b.h, wsx, wsy), depth: s };
}

function partCell(part, wsx, wsy) {
  return part.type === "cylinder" ? cylinderCell(part, wsx, wsy) : boxCell(part, wsx, wsy);
}

/* A part's extent in x - y (left, right) and x + y (far, near), and its tallest point. */
function planSpan(part) {
  if (part.type === "cylinder") {
    const sweep = part.r * Math.SQRT2;
    const across = part.cx - part.cy;
    const depth = part.cx + part.cy;
    return { left: across - sweep, right: across + sweep, far: depth - sweep, near: depth + sweep, rise: part.z0 + part.h + capRise(part) };
  }
  const rise = part.z0 + part.h + (part.roof === "gable" ? part.peak : 0);
  return { left: part.x0 - part.y1, right: part.x1 - part.y0, far: part.x0 + part.y0, near: part.x1 + part.y1, rise };
}

/* The world-screen cells a part can cover: [left, right] x [top, bottom]. */
function partBounds(part) {
  const { left, right, far, near, rise } = planSpan(part);
  return {
    left: Math.floor(TILE_W * left) - 1,
    right: Math.ceil(TILE_W * right) + 1,
    top: Math.floor(TILE_H * far - rise * DETAIL) - 1,
    bottom: Math.ceil(TILE_H * near) + 1
  };
}

function bounds() {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const [x, y] of LAND_TILES) {
    left = Math.min(left, (x - y - 1) * TILE_W);
    right = Math.max(right, (x - y + 1) * TILE_W);
    top = Math.min(top, (x + y) * TILE_H);
    bottom = Math.max(bottom, (x + y + 2) * TILE_H);
  }
  for (const part of PARTS) top = Math.min(top, partBounds(part).top);
  const pad = (cells) => Math.round(cells * DETAIL);
  return { left: left - pad(40), top: top - pad(24), right: right + pad(40), bottom: bottom + pad(16) };
}

const area = bounds();
const baked = {
  ...createScreen(area.right - area.left, area.bottom - area.top),
  left: area.left,
  top: area.top
};
baked.water = new Uint8Array(baked.cols * baked.rows);
baked.shore = new Float32Array(baked.cols * baked.rows);

function bakePut(wsx, wsy, ch, color, depth) {
  const col = wsx - baked.left;
  const row = wsy - baked.top;
  if (col < 0 || row < 0 || col >= baked.cols || row >= baked.rows) return;
  const i = row * baked.cols + col;
  if (depth < baked.depth[i]) return;
  baked.ch[i] = ch;
  baked.fg[i] = ch === " " ? "" : color;
  baked.depth[i] = depth;
  baked.water[i] = 0;
}

const FIELD_MIN = -6;
const FIELD_SIZE = 58;
const shoreField = new Float32Array(FIELD_SIZE * FIELD_SIZE);
for (let fy = 0; fy < FIELD_SIZE; fy++) {
  for (let fx = 0; fx < FIELD_SIZE; fx++) {
    let nearest = OPEN_SEA;
    for (const [x, y] of LAND_TILES) nearest = Math.min(nearest, Math.hypot(x - fx - FIELD_MIN, y - fy - FIELD_MIN));
    shoreField[fy * FIELD_SIZE + fx] = nearest;
  }
}

/* Distance in tiles from a point to the nearest land tile center, bilinearly sampled. */
function shoreDistance(x, y) {
  const fx = x - 0.5 - FIELD_MIN;
  const fy = y - 0.5 - FIELD_MIN;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  if (ix < 0 || iy < 0 || ix >= FIELD_SIZE - 1 || iy >= FIELD_SIZE - 1) return OPEN_SEA;
  const tx = fx - ix;
  const ty = fy - iy;
  const at = (dx, dy) => shoreField[(iy + dy) * FIELD_SIZE + ix + dx];
  return (at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - ty) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * ty;
}

function bakeGround() {
  for (let row = 0; row < baked.rows; row++) {
    for (let col = 0; col < baked.cols; col++) {
      const wsx = col + baked.left;
      const wsy = row + baked.top;
      const { x, y } = toWorld(wsx + 0.5, wsy + 0.5);
      const terrain = terrainAt(Math.floor(x), Math.floor(y));
      const i = row * baked.cols + col;
      baked.depth[i] = FLOOR_DEPTH;
      if (terrain === "water") {
        baked.water[i] = 1;
        baked.shore[i] = shoreDistance(x, y);
        continue;
      }
      const cell = groundCell(terrain, wsx, wsy);
      bakePut(wsx, wsy, cell.ch, cell.color, FLOOR_DEPTH);
    }
  }
}

function bakePart(part) {
  const { left, right, top, bottom } = partBounds(part);
  for (let wsy = top; wsy <= bottom; wsy++) {
    for (let wsx = left; wsx <= right; wsx++) {
      const cell = partCell(part, wsx, wsy);
      if (cell) bakePut(wsx, wsy, cell.ch, cell.color, cell.depth);
    }
  }
}

/* Legs under a raised cylinder, from the roof it stands on up to its base. */
function bakeStilts(part) {
  for (const angle of [Math.PI * 0.75, Math.PI * 0.25, -Math.PI * 0.25]) {
    const x = part.cx + part.r * 0.8 * Math.cos(angle);
    const y = part.cy + part.r * 0.8 * Math.sin(angle);
    const { sx, sy } = project(x, y);
    for (let z = part.stilts; z < part.z0; z += CELL) {
      const col = Math.round(sx);
      const row = Math.round(sy - z * DETAIL - 0.5);
      bakePut(col, row, "|", tone("wood", 0.5, col, row), x + y);
    }
  }
}

/* Bakes ASCII art with its top-left at (left, top); spaces stay transparent. */
function bakeArt(lines, left, top, depth, colorOf) {
  lines.forEach((line, row) => {
    for (let k = 0; k < line.length; k++) {
      if (line[k] !== " ") bakePut(left + k, top + row, line[k], colorOf(line[k], k, left + k, top + row), depth);
    }
  });
}

function bakeLamp([x, y]) {
  const { sx, sy } = project(x, y);
  bakeArt(LAMP_ART, Math.round(sx) - 1, Math.round(sy) - LAMP_ART.length, x + y, (ch, k, col, row) =>
    ch === "*" ? tone("glow", 1, col, row) : tone("stone", 0.6, col, row)
  );
}

function roundTreeCell(tree, dx, dy, wsx, wsy) {
  const bx = wsx / DETAIL;
  const by = wsy / DETAIL;
  const r = Math.hypot(dx, dy) + (fbm(bx * 0.3, by * 0.55 + tree.x) - 0.5) * 0.45;
  if (r >= 1) return null;
  const facing = Math.sqrt(1 - Math.min(1, r * r));
  const light = 0.15 + 0.7 * Math.max(0, -0.55 * dx - 0.5 * dy + 0.65 * facing) + (fbm(bx * 0.45, by * 0.8) - 0.5) * 0.45;
  return shade("leaf", light, wsx, wsy);
}

function pineCell(dx, t, wsx, wsy) {
  const tier = (t * 4) % 1;
  const width = (0.2 + 0.8 * t) * (0.7 + 0.3 * tier);
  if (Math.abs(dx) > width) return null;
  const light = 0.2 + 0.45 * (1 - (dx / width + 1) / 2) + 0.3 * tier + (hash(wsx, wsy) - 0.5) * 0.25;
  return shade("leaf", light, wsx, wsy);
}

function bakeTree(tree) {
  const base = project(tree.x + 0.5, tree.y + 0.5);
  const ground = Math.round(base.sy);
  const pine = tree.kind === "pine";
  const height = Math.round((pine ? 17 : 14) * tree.size * DETAIL);
  const trunk = Math.round(3 * tree.size * DETAIL);
  const halfWidth = (pine ? 6 : 8) * tree.size * DETAIL;
  const crownTop = ground - height;
  const depth = tree.x + tree.y + 1;
  for (let wsy = crownTop; wsy < ground; wsy++) {
    for (let wsx = Math.floor(base.sx - halfWidth - 2); wsx <= Math.ceil(base.sx + halfWidth + 2); wsx++) {
      const offset = wsx + 0.5 - base.sx;
      const t = (wsy - crownTop) / (height - trunk);
      const crown = t >= 1 ? null : pine ? pineCell(offset / halfWidth, t, wsx, wsy) : roundTreeCell(tree, offset / halfWidth, 2 * t - 1, wsx, wsy);
      const isTrunk = ground - wsy <= trunk + 2 * DETAIL && Math.abs(offset) < DETAIL;
      const cell = crown ?? (isTrunk ? shade("bark", offset < 0 ? 0.8 : 0.45, wsx, wsy) : null);
      if (cell) bakePut(wsx, wsy, cell.ch, cell.color, depth);
    }
  }
}

/* The world-screen cell of the art's top-left corner, with the art standing on its tile. */
function propOrigin(prop) {
  const base = project(prop.x + 0.5, prop.y + 0.5);
  const width = Math.max(...prop.art.map((line) => line.length));
  return { left: Math.round(base.sx - width / 2), top: Math.ceil(base.sy) - prop.art.length, width, base };
}

function bakeProp(prop) {
  const { left, top, width } = propOrigin(prop);
  const depth = prop.x + prop.y + 1;
  prop.art.slice(0, prop.solidRows).forEach((line, row) => {
    for (let k = line.search(/\S/); k < line.trimEnd().length; k++) bakePut(left + k, top + row, " ", "", depth);
  });
  bakeArt(prop.art, left, top, depth, (ch, k, col, row) => {
    const material = /[A-Z0-9]/.test(ch) ? "ink" : (prop.accents[ch] ?? prop.material);
    return tone(material, 0.9 - 0.45 * (k / width), col, row);
  });
}

bakeGround();
PARTS.forEach(bakePart);
PARTS.filter((part) => part.stilts !== undefined).forEach(bakeStilts);
LAMPS.forEach(bakeLamp);
TREES.forEach(bakeTree);
PROPS.forEach(bakeProp);

/* The world-screen point at the top center of a part's roof. */
function partPeak(part) {
  const x = (part.x0 + part.x1) / 2;
  const y = (part.y0 + part.y1) / 2;
  const { sx, sy } = project(x, y);
  return { sx, sy: sy - roofHeight(part, x, y) * DETAIL };
}

/* The highest roof point among a building's parts, which is the smallest row on screen. */
export function highestPeak(parts) {
  return parts.map(partPeak).reduce((high, p) => (p.sy < high.sy ? p : high));
}

/* Name plates float above each place: `sx` is the center column and `sy` the top row. */
export const LABELS = [
  ...BUILDINGS.map((b) => {
    const peak = highestPeak(b.parts);
    return { id: b.id, name: b.name, tag: b.tag, sx: peak.sx, sy: peak.sy - 6 * DETAIL };
  }),
  ...PROPS.map((prop) => {
    const { base, top } = propOrigin(prop);
    return { id: prop.id, name: prop.name, tag: prop.tag, sx: base.sx, sy: top - 3 * DETAIL };
  })
];

function hoopGeometry() {
  const court = PROPS.find((prop) => prop.id === "court");
  const { left, top, base } = propOrigin(court);
  const row = court.art.findIndex((line) => line.includes("===="));
  const rimLine = court.art[row];
  const col = rimLine.indexOf("=") + (rimLine.lastIndexOf("=") - rimLine.indexOf("=")) / 2;
  return { rim: { sx: left + col + 0.5, sy: top + row + 0.5 }, floorSy: base.sy };
}

/* The hoop's rim center and the court floor beneath it, in world-screen cells. */
export const HOOP = hoopGeometry();

function waterCell(wsx, wsy, shore, time) {
  if (shore < 2.4) {
    const band = Math.sin(shore * 6 - time * 2.4);
    const foam = Math.max(0, band) * (1 - shore / 2.4) ** 1.5;
    if (foam > 0.2) return shade("foam", foam * 1.3, wsx, wsy);
  }
  if (hash(wsx, wsy * 31 + Math.floor(time * 3)) < 0.0015 / (DETAIL * DETAIL)) return { ch: "*", color: "#cfe0cf" };
  const bx = wsx / DETAIL;
  const by = wsy / DETAIL;
  const swell = Math.sin(bx * 0.09 + by * 0.42 - time * 1.1) + Math.sin(bx * 0.043 - by * 0.27 + time * 0.6) * 0.8;
  const light = 0.3 + swell * 0.14 + (noise(bx * 0.15, by * 0.3 + time * 0.4) - 0.5) * 0.35;
  return shade("water", light, wsx, wsy);
}

/* Fills `screen` with the world window whose top-left cell is world-screen (left, top). */
export function drawWorld(screen, left, top, time) {
  for (let row = 0; row < screen.rows; row++) {
    for (let col = 0; col < screen.cols; col++) {
      const i = row * screen.cols + col;
      const wsx = left + col;
      const wsy = top + row;
      const bcol = wsx - baked.left;
      const brow = wsy - baked.top;
      const inside = bcol >= 0 && brow >= 0 && bcol < baked.cols && brow < baked.rows;
      const b = brow * baked.cols + bcol;
      screen.bg[i] = "";
      if (inside && !baked.water[b]) {
        screen.ch[i] = baked.ch[b];
        screen.fg[i] = baked.fg[b];
        screen.depth[i] = baked.depth[b];
        continue;
      }
      const cell = waterCell(wsx, wsy, inside ? baked.shore[b] : OPEN_SEA, time);
      screen.ch[i] = cell.ch;
      screen.fg[i] = cell.ch === " " ? "" : cell.color;
      screen.depth[i] = FLOOR_DEPTH;
    }
  }
}
