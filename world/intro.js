/*
 * The loading screen: the title decodes out of scrambled glyphs while a boot log builds
 * the island, then any key reveals the world in a widening circle around the player.
 */
import { blank, put, putText } from "./screen.js";
import { hash } from "./shading.js";
import { COLOR, banner } from "./ui.js";

const LOAD_TIME = 2.8;
const REVEAL_TIME = 1.1;
const SCRAMBLE = "#%&@*+=-:.";
const SPINNER = "|/-\\";
const STEPS = [
  "charting the coastline",
  "laying cobblestones",
  "raising memory lane",
  "lighting the windows",
  "planting the trees",
  "tuning the violin",
  "pumping up the basketball"
];

export function createIntro() {
  return { time: 0, enteredAt: null };
}

export function enterIntro(intro) {
  intro.enteredAt ??= intro.time;
}

export function isLoading(intro) {
  return intro.enteredAt === null;
}

export function isFinished(intro) {
  return intro.enteredAt !== null && intro.time - intro.enteredAt >= REVEAL_TIME;
}

function scrambled(seed, time) {
  return SCRAMBLE[Math.floor(hash(seed, Math.floor(time * 18)) * SCRAMBLE.length)];
}

function centered(screen, row, text, color) {
  putText(screen, Math.max(0, Math.floor((screen.cols - text.length) / 2)), row, text.slice(0, screen.cols), color);
}

function drawTitle(screen, row, time) {
  const title = banner("ASCII Island", screen.cols - 4);
  const left = Math.floor((screen.cols - Math.max(...title.map((line) => line.length))) / 2);
  title.forEach((line, r) => {
    for (let c = 0; c < line.length; c++) {
      if (line[c] === " ") continue;
      const settled = time >= 0.2 + hash(r * 131 + c, 7) * 1.4;
      put(screen, left + c, row + r, settled ? line[c] : scrambled(r * 997 + c, time), settled ? COLOR.title : COLOR.dim);
    }
  });
  return title.length;
}

function drawLog(screen, left, row, width, time) {
  STEPS.forEach((step, i) => {
    const shownAt = 0.4 + i * 0.3;
    if (time < shownAt) return;
    const done = time >= shownAt + 0.25;
    const status = done ? "[ OK ]" : `[ ${SPINNER[Math.floor(time * 12) % SPINNER.length]}  ]`;
    const label = `> ${step} `;
    putText(screen, left, row + i, `${label}${".".repeat(Math.max(2, width - label.length - status.length - 1))}`, COLOR.meta);
    putText(screen, left + width - status.length, row + i, status, done ? COLOR.link : COLOR.text);
  });
}

function drawProgress(screen, left, row, width, time) {
  const progress = Math.min(1, time / LOAD_TIME);
  const track = width - 7;
  const filled = Math.round(progress * track);
  putText(screen, left, row, "[", COLOR.border);
  putText(screen, left + 1, row, "#".repeat(filled), COLOR.title);
  putText(screen, left + 1 + filled, row, "-".repeat(track - filled), COLOR.dim);
  putText(screen, left + track + 1, row, "]", COLOR.border);
  putText(screen, left + track + 3, row, `${Math.round(progress * 100)}%`.padStart(4), COLOR.text);
}

function drawWaves(screen, time) {
  for (let r = 0; r < 3; r++) {
    const row = screen.rows - 4 + r;
    for (let c = 0; c < screen.cols; c++) {
      const v = Math.sin(c * 0.22 - time * 2.4 + r * 1.3) + Math.sin(c * 0.07 + time * 0.8);
      if (v > 1.2) put(screen, c, row, "~", COLOR.heading);
      else if (v > 0.4) put(screen, c, row, "-", COLOR.border);
      else if (v > -0.4) put(screen, c, row, ".", COLOR.dim);
    }
  }
}

export function drawLoading(screen, intro) {
  const { time } = intro;
  blank(screen, 0, 0, screen.cols, screen.rows);
  const width = Math.min(54, screen.cols - 2);
  const left = Math.floor((screen.cols - width) / 2);
  const titleRows = banner("ASCII Island", screen.cols - 4).length;
  const blockRows = titleRows + STEPS.length + 9;
  let row = Math.max(1, Math.floor((screen.rows - blockRows) / 2) - 2);
  row += drawTitle(screen, row, time) + 1;
  centered(screen, row, "ERIC HURCHEY  //  A PORTFOLIO YOU CAN WALK AROUND", COLOR.text);
  row += 3;
  drawLog(screen, left, row, width, time);
  row += STEPS.length + 1;
  drawProgress(screen, left, row, width, time);
  if (time >= LOAD_TIME && Math.floor(time * 2.2) % 2 === 0) centered(screen, row + 3, "PRESS ANY KEY OR TAP TO START", COLOR.link);
  drawWaves(screen, time);
}

/*
 * Hides world cells outside a circle that grows from (centerX, centerY), with a band of
 * scrambled glyphs at its edge. Coordinates are pixels from the screen's first cell.
 */
export function revealWorld(screen, intro, cellW, cellH, centerX, centerY) {
  const t = Math.min(1, (intro.time - intro.enteredAt) / REVEAL_TIME);
  const radius = (1 - (1 - t) ** 3) * Math.hypot(screen.cols * cellW, screen.rows * cellH);
  const band = 5 * cellH;
  for (let row = 0; row < screen.rows; row++) {
    for (let col = 0; col < screen.cols; col++) {
      const distance = Math.hypot((col + 0.5) * cellW - centerX, (row + 0.5) * cellH - centerY);
      if (distance < radius - band) continue;
      const i = row * screen.cols + col;
      const hidden = distance > radius;
      screen.ch[i] = hidden ? " " : scrambled(col * 7919 + row, intro.time);
      screen.fg[i] = hidden ? "" : COLOR.heading;
    }
  }
}
