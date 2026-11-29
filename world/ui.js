/*
 * HUD, interaction prompt, and dialog windows, all drawn into the ASCII grid.
 * Dialog = { kind: "pages", pages, page, scroll } | { kind: "menu", index }
 * Each drawn action is returned as a hitbox so clicks and taps can trigger it.
 */
import figlet from "../vendor/figlet-1.13.0/figlet.mjs";
import smallFont from "../vendor/figlet-1.13.0/fonts/Small.js";
import { blank, put, putText } from "./screen.js";
import { BACKGROUND, CREAM, DIM, SALMON, TEAL } from "./shading.js";

figlet.parseFont("Small", smallFont);

export const COLOR = {
  border: "#5d8c7a",
  title: SALMON,
  text: CREAM,
  meta: TEAL,
  heading: "#a5c2ae",
  link: "#f4a493",
  hud: "#a5c2ae",
  dim: DIM
};

const MAX_DIALOG_WIDTH = 86;

const bannerCache = new Map();

export function banner(text, width) {
  const key = `${width}:${text}`;
  if (!bannerCache.has(key)) {
    const art = figlet.textSync(text.toUpperCase(), { font: "Small", width, whitespaceBreak: true });
    bannerCache.set(key, art.trimEnd().split("\n"));
  }
  return bannerCache.get(key);
}

function wrap(text, width) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const line = (text, color, action = null) => ({ text, color, action });
const gap = () => line("", "");

/* A page link either opens a URL or starts a mini-game. */
export function linkAction(link) {
  return link.game ? { type: "play", game: link.game } : { type: "link", url: link.url };
}

function blockLines(block, width) {
  switch (block.type) {
    case "h":
      return [gap(), ...wrap(`-- ${block.text.toUpperCase()} --`, width).map((text) => line(text, COLOR.heading))];
    case "p":
      return [...wrap(block.text, width).map((text) => line(text, COLOR.text)), gap()];
    case "li":
      return wrap(block.text, width - 2).map((text, i) => line(`${i === 0 ? "* " : "  "}${text}`, COLOR.text));
    case "meta":
      return wrap(block.text, width).map((text) => line(text, COLOR.meta));
    default:
      throw new Error(`Unknown block type: ${block.type}`);
  }
}

function pageLines(page, width) {
  const lines = [...banner(page.title, width).map((text) => line(text, COLOR.title)), gap()];
  for (const block of page.blocks) lines.push(...blockLines(block, width));
  if (page.links.length > 0) {
    lines.push(gap(), line("-- LINKS --", COLOR.heading));
    page.links.forEach((link, i) => lines.push(line(`[${i + 1}] ${link.label}`, COLOR.link, linkAction(link))));
  }
  return lines;
}

function menuLines(locations, visited, selected, width) {
  const lines = [...banner("Map", width).map((text) => line(text, COLOR.title)), gap()];
  lines.push(line("Pick a place and press E to fast travel there.", COLOR.meta), gap());
  locations.forEach((location, i) => {
    const marker = i === selected ? ">" : " ";
    const check = visited.has(location.id) ? "x" : " ";
    lines.push(line(`${marker} [${check}] ${location.name}`, i === selected ? COLOR.link : COLOR.text, { type: "travel", index: i }));
  });
  return lines;
}

/* An opaque bordered box with a title and an [X] button. Returns the [X] hitbox. */
export function drawPanel(screen, col, row, width, height, title) {
  blank(screen, col, row, width, height);
  const horizontal = `+${"-".repeat(width - 2)}+`;
  putText(screen, col, row, horizontal, COLOR.border);
  putText(screen, col, row + height - 1, horizontal, COLOR.border);
  for (let r = row + 1; r < row + height - 1; r++) {
    put(screen, col, r, "|", COLOR.border);
    put(screen, col + width - 1, r, "|", COLOR.border);
  }
  putText(screen, col + 2, row, `[ ${title} ]`, COLOR.border);
  putText(screen, col + width - 6, row, "[X]", COLOR.link);
  return { row, col0: col + width - 6, col1: col + width - 3, action: { type: "close" } };
}

/* A panel centered along the bottom of the screen, as wide as `maxWidth` allows. */
export function drawBottomPanel(screen, maxWidth, height, title) {
  const width = Math.min(screen.cols - 2, maxWidth);
  const col = Math.floor((screen.cols - width) / 2);
  const row = screen.rows - height - 1;
  return { col, row, width, close: drawPanel(screen, col, row, width, height, title) };
}

function footerText(dialog) {
  switch (dialog.kind) {
    case "menu":
      return "[^/v] choose  [E] travel  [ESC] close";
    case "pages": {
      const pages = dialog.pages.length > 1 ? `  [</>] page ${dialog.page + 1}/${dialog.pages.length}` : "";
      return `[^/v] scroll${pages}  [1-9] links  [ESC] close`;
    }
    default:
      throw new Error(`Unknown dialog kind: ${dialog.kind}`);
  }
}

/* Returns { hitboxes, maxScroll }. Hitbox = { row, col0, col1, action }. */
export function drawDialog(screen, dialog, locations, visited) {
  const width = Math.min(screen.cols - 2, MAX_DIALOG_WIDTH);
  const height = screen.rows - 4;
  const col = Math.floor((screen.cols - width) / 2);
  const row = 2;
  const inner = width - 4;
  const view = height - 4;

  const isMenu = dialog.kind === "menu";
  const lines = isMenu
    ? menuLines(locations, visited, dialog.index, inner)
    : pageLines(dialog.pages[dialog.page], inner);
  const maxScroll = Math.max(0, lines.length - view);
  const selectedLine = lines.findIndex((entry) => entry.action?.type === "travel" && entry.action.index === dialog.index);
  const scroll = isMenu
    ? Math.min(maxScroll, Math.max(0, selectedLine - Math.floor(view / 2)))
    : Math.min(dialog.scroll, maxScroll);

  const hitboxes = [drawPanel(screen, col, row, width, height, isMenu ? "ISLAND MAP" : "READING")];
  putText(screen, col, row + height - 3, `+${"-".repeat(width - 2)}+`, COLOR.border);
  lines.slice(scroll, scroll + view).forEach((entry, i) => {
    putText(screen, col + 2, row + 1 + i, entry.text.slice(0, inner), entry.color);
    if (entry.action) hitboxes.push({ row: row + 1 + i, col0: col + 1, col1: col + width - 1, action: entry.action });
  });
  if (scroll > 0) putText(screen, col + width - 4, row + 1, "/\\", COLOR.link);
  if (scroll < maxScroll) putText(screen, col + width - 4, row + height - 4, "\\/", COLOR.link);
  putText(screen, col + 2, row + height - 2, footerText(dialog).slice(0, inner), COLOR.meta);
  return { hitboxes, maxScroll };
}

/* Draws a boxed prompt whose bottom edge sits on `row`. Returns its hitbox. */
export function drawPrompt(screen, col, row, text) {
  const label = ` ${text} `;
  const left = col - Math.floor(label.length / 2) - 1;
  const edge = `+${"-".repeat(label.length)}+`;
  blank(screen, left, row - 2, edge.length, 3);
  putText(screen, left, row - 2, edge, COLOR.border);
  putText(screen, left, row - 1, `|${label}|`, COLOR.link);
  putText(screen, left, row, edge, COLOR.border);
  return { row: row - 1, col0: left, col1: left + edge.length, action: { type: "act" } };
}

/* A two-line name plate centered on `col`: a solid bar with the name, then its tag. */
export function drawLabel(screen, col, row, name, tag, visited) {
  const width = Math.max(name.length, tag.length) + 2;
  const left = col - Math.floor(width / 2);
  blank(screen, left, row, width, 1, visited ? COLOR.heading : COLOR.title);
  blank(screen, left, row + 1, width, 1);
  putText(screen, left + Math.floor((width - name.length) / 2), row, name, BACKGROUND);
  putText(screen, left + Math.floor((width - tag.length) / 2), row + 1, tag, COLOR.text);
}

const SPEECH_WIDTH = 30;

/* A speech bubble with the speaker's name in its top edge and its pointer at (col, row). */
export function drawSpeech(screen, col, row, name, text) {
  const lines = wrap(text, SPEECH_WIDTH);
  const inner = Math.max(name.length + 2, ...lines.map((l) => l.length));
  const width = inner + 4;
  const left = Math.max(0, Math.min(screen.cols - width, col - Math.floor(width / 2)));
  const top = row - lines.length - 1;
  blank(screen, left, top, width, lines.length + 2);
  putText(screen, left, top, `.${"-".repeat(width - 2)}.`, COLOR.border);
  putText(screen, left + 2, top, ` ${name} `, COLOR.link);
  lines.forEach((l, i) => {
    putText(screen, left, top + 1 + i, "|", COLOR.border);
    putText(screen, left + 2, top + 1 + i, l, COLOR.text);
    putText(screen, left + width - 1, top + 1 + i, "|", COLOR.border);
  });
  putText(screen, left, row, `'${"-".repeat(width - 2)}'`, COLOR.border);
  putText(screen, Math.max(left + 1, Math.min(left + width - 2, col)), row, "v", COLOR.link);
}

export function drawHud(screen, explored, total) {
  blank(screen, 0, 0, screen.cols, 1);
  blank(screen, 0, screen.rows - 1, screen.cols, 1);
  putText(screen, 1, 0, "ERIC HURCHEY :: ASCII ISLAND", COLOR.hud);
  const progress = `EXPLORED ${explored}/${total}`;
  putText(screen, screen.cols - progress.length - 1, 0, progress, explored === total ? COLOR.link : COLOR.hud);
  putText(screen, 1, screen.rows - 1, "MOVE arrows/WASD   READ E   MAP M   CLOSE ESC".slice(0, screen.cols - 2), COLOR.dim);
}
