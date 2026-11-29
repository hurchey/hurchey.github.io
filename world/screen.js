/*
 * A grid of ASCII cells with a depth buffer. The world and the UI are each drawn into
 * one of these grids and painted to the canvas as monospace text.
 */
import { BACKGROUND } from "./shading.js";

export function createScreen(cols, rows) {
  const size = cols * rows;
  return {
    cols,
    rows,
    ch: new Array(size).fill(" "),
    fg: new Array(size).fill(""),
    bg: new Array(size).fill(""),
    depth: new Float32Array(size).fill(-Infinity)
  };
}

export function clearScreen(screen) {
  screen.ch.fill(" ");
  screen.fg.fill("");
  screen.bg.fill("");
  screen.depth.fill(-Infinity);
}

/* Returns false when something nearer already owns the cell. */
export function put(screen, col, row, ch, color, depth = Infinity) {
  if (col < 0 || row < 0 || col >= screen.cols || row >= screen.rows) return true;
  const i = row * screen.cols + col;
  if (depth < screen.depth[i]) return false;
  screen.ch[i] = ch;
  screen.fg[i] = ch === " " ? "" : color;
  screen.depth[i] = depth;
  return true;
}

export function putText(screen, col, row, text, color) {
  for (let i = 0; i < text.length; i++) put(screen, col + i, row, text[i], color);
}

/* Makes cells opaque so nothing painted underneath shows through. */
export function blank(screen, col, row, width, height, color = BACKGROUND) {
  for (let r = Math.max(0, row); r < Math.min(screen.rows, row + height); r++) {
    for (let c = Math.max(0, col); c < Math.min(screen.cols, col + width); c++) {
      put(screen, c, r, " ", "");
      screen.bg[r * screen.cols + c] = color;
    }
  }
}

function paintBackgrounds(ctx, screen, row, x, y, cellW, cellH) {
  const { cols, bg } = screen;
  const start = row * cols;
  let col = 0;
  while (col < cols) {
    const color = bg[start + col];
    let end = col + 1;
    while (end < cols && bg[start + end] === color) end++;
    if (color) {
      ctx.fillStyle = color;
      ctx.fillRect(x + col * cellW, y, (end - col) * cellW, cellH);
    }
    col = end;
  }
}

/* Gaps wider than this start a new string, since long space padding costs more than a call. */
const MAX_GAP = 8;

/* Draws each color's glyphs in a row as strings, padding other colors' cells with spaces. */
function paintGlyphs(ctx, screen, row, x, y, cellW) {
  const { cols, ch, fg } = screen;
  const start = row * cols;
  const runs = new Map();
  const flush = (color, run) => {
    ctx.fillStyle = color;
    ctx.fillText(run.text, x + run.first * cellW, y);
  };
  for (let col = 0; col < cols; col++) {
    const color = fg[start + col];
    if (!color) continue;
    const run = runs.get(color);
    if (run && col - run.last <= MAX_GAP) {
      run.text += " ".repeat(col - run.last - 1) + ch[start + col];
      run.last = col;
      continue;
    }
    if (run) flush(color, run);
    runs.set(color, { first: col, last: col, text: ch[start + col] });
  }
  for (const [color, run] of runs) flush(color, run);
}

export function paint(ctx, screen, cellW, cellH, offsetX = 0, offsetY = 0) {
  for (let row = 0; row < screen.rows; row++) {
    const y = offsetY + row * cellH;
    paintBackgrounds(ctx, screen, row, offsetX, y, cellW, cellH);
    paintGlyphs(ctx, screen, row, offsetX, y, cellW);
  }
}
