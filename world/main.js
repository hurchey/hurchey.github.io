import { FIGURE_SCALE, createHero, drawHero, faceToward, figureHeight, heroGlyphs, updateHero } from "./hero.js";
import { createHoops } from "./hoops.js";
import { createIntro, drawLoading, enterIntro, isFinished, isLoading, revealWorld } from "./intro.js";
import { drawLandmarks } from "./landmarks.js";
import { drawStreet, pedestrians } from "./street.js";
import { LOCATIONS, SPAWN, isSolid } from "./map.js";
import { PAGES } from "./pages.js";
import { DETAIL, HOOP, LABELS, drawWorld, project } from "./scene.js";
import { clearScreen, createScreen, paint } from "./screen.js";
import { BACKGROUND } from "./shading.js";
import { drawDialog, drawHud, drawLabel, drawPrompt, drawSpeech, linkAction } from "./ui.js";
import { createViolin } from "./violin.js";

const FONT_FAMILY = 'ui-monospace, Menlo, Monaco, Consolas, "Courier New", monospace';
const SPEED = 3.4;
const PLAYER_RADIUS = 0.25;
const REACH = 1;
/* Where the player's feet sit on screen, as a fraction of the height. */
const ANCHOR_Y = 0.62;
/* Pedestrians within this many tiles of the player talk, changing lines every LINE_SECONDS. */
const TALK_RANGE = 4;
const LINE_SECONDS = 3.5;
const FREE_THROW = { x: 21.5, y: 28.8 };
const HOOP_CENTER = { x: 21.5, y: 26.5 };
const STAGE_SPOT = { x: 13.5, y: 33.5 };

const DIRECTIONS = { up: [-1, -1], down: [1, 1], left: [-1, 1], right: [1, -1] };
const KEYS = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  w: "up",
  a: "left",
  s: "down",
  d: "right",
  e: "act",
  Enter: "act",
  " ": "act",
  m: "map",
  Escape: "back"
};

const canvas = document.getElementById("world");
const ctx = canvas.getContext("2d");

const state = {
  intro: createIntro(),
  player: { x: SPAWN.x, y: SPAWN.y },
  hero: createHero(),
  dialog: null,
  game: null,
  visited: new Set(),
  held: new Set(),
  hitboxes: [],
  maxScroll: 0
};

/* The world is drawn in small cells for detail; the UI uses larger, readable cells. */
const layers = { world: null, figure: null, ui: null };

function measure(fontSize, lineHeight) {
  ctx.font = `${fontSize}px ${FONT_FAMILY}`;
  return { font: ctx.font, cellW: ctx.measureText("M").width, cellH: Math.round(fontSize * lineHeight) };
}

function resize() {
  const dpr = window.devicePixelRatio;
  const { clientWidth: width, clientHeight: height } = canvas;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textBaseline = "top";

  const worldFont = Math.max(8, Math.min(12, Math.round(width / 150))) / DETAIL;
  const world = measure(worldFont, 1.1);
  layers.figure = { ...measure(worldFont * FIGURE_SCALE, 1.1), unit: world.cellH * DETAIL };
  const ui = measure(Math.max(10, Math.min(15, Math.floor(width / 95))), 1.15);
  const worldCols = Math.ceil(width / world.cellW);
  const worldRows = Math.ceil(height / world.cellH);
  layers.world = { ...world, cols: worldCols, rows: worldRows, screen: createScreen(worldCols + 1, worldRows + 1) };
  layers.ui = { ...ui, screen: createScreen(Math.floor(width / ui.cellW), Math.floor(height / ui.cellH)) };
}

function nearbyLocation() {
  const { x, y } = state.player;
  let nearest = null;
  let nearestDistance = REACH;
  for (const location of LOCATIONS) {
    const distance = Math.hypot(location.spot[0] + 0.5 - x, location.spot[1] + 0.5 - y);
    if (distance < nearestDistance) {
      nearest = location;
      nearestDistance = distance;
    }
  }
  return nearest;
}

function openLocation(location) {
  state.visited.add(location.id);
  state.dialog = { kind: "pages", pages: PAGES[location.id], page: 0, scroll: 0 };
}

function travel(index) {
  const [x, y] = LOCATIONS[index].spot;
  state.player.x = x + 0.5;
  state.player.y = y + 0.5;
  state.dialog = null;
}

function openLink(url) {
  if (/^(mailto|tel):/.test(url)) window.location.href = url;
  else window.open(url, "_blank", "noopener");
}

function startGame(name) {
  state.dialog = null;
  state.held.clear();
  switch (name) {
    case "hoops":
      Object.assign(state.player, FREE_THROW);
      faceToward(state.hero, HOOP_CENTER.x - FREE_THROW.x, HOOP_CENTER.y - FREE_THROW.y);
      state.game = createHoops(state.hero, project(FREE_THROW.x, FREE_THROW.y), HOOP);
      return;
    case "violin":
      Object.assign(state.player, STAGE_SPOT);
      state.hero.facing = Math.PI / 2;
      state.game = createViolin();
      return;
    default:
      throw new Error(`Unknown game: ${name}`);
  }
}

function leaveGame() {
  state.game.stop();
  state.game = null;
}

function pressInWorld(action) {
  if (action === "map") state.dialog = { kind: "menu", index: 0 };
  if (action !== "act") return;
  const location = nearbyLocation();
  if (location) openLocation(location);
}

function pressInMenu(menu, action) {
  const count = LOCATIONS.length;
  if (action === "up") menu.index = (menu.index - 1 + count) % count;
  else if (action === "down") menu.index = (menu.index + 1) % count;
  else if (action === "act") travel(menu.index);
  else if (action === "map" || action === "back") state.dialog = null;
}

function pressInPages(reader, action) {
  if (action === "up") reader.scroll = Math.max(0, Math.min(reader.scroll, state.maxScroll) - 1);
  else if (action === "down") reader.scroll = Math.min(state.maxScroll, reader.scroll + 1);
  else if (action === "left" || action === "right") {
    const step = action === "left" ? -1 : 1;
    reader.page = (reader.page + step + reader.pages.length) % reader.pages.length;
    reader.scroll = 0;
  } else if (action === "map") state.dialog = { kind: "menu", index: 0 };
  else if (action === "act" || action === "back") state.dialog = null;
}

/* Routes a control (key, touch button, or prompt tap) to whatever has focus. */
function press(action) {
  if (state.intro) return enterIntro(state.intro);
  if (state.game) {
    if (action === "act") state.game.act();
    if (action === "back" || action === "map") leaveGame();
    return;
  }
  const { dialog } = state;
  if (!dialog) return pressInWorld(action);
  switch (dialog.kind) {
    case "menu":
      return pressInMenu(dialog, action);
    case "pages":
      return pressInPages(dialog, action);
    default:
      throw new Error(`Unknown dialog kind: ${dialog.kind}`);
  }
}

function runAction(action) {
  switch (action.type) {
    case "link":
      return openLink(action.url);
    case "play":
      return startGame(action.game);
    case "travel":
      return travel(action.index);
    case "game":
      return state.game.tap(action.value);
    case "close":
      if (state.game) leaveGame();
      else state.dialog = null;
      return;
    case "act":
      return press("act");
    default:
      throw new Error(`Unknown action: ${action.type}`);
  }
}

function canStand(x, y) {
  return [-1, 1].every((sx) =>
    [-1, 1].every((sy) => !isSolid(Math.floor(x + sx * PLAYER_RADIUS), Math.floor(y + sy * PLAYER_RADIUS)))
  );
}

function update(dt) {
  if (state.intro) {
    state.intro.time += dt;
    if (!isFinished(state.intro)) return;
    state.intro = null;
    openLocation(LOCATIONS[0]);
  }
  state.game?.update(dt);
  const { player } = state;
  let dx = 0;
  let dy = 0;
  if (!state.dialog && !state.game) {
    for (const action of state.held) {
      dx += DIRECTIONS[action][0];
      dy += DIRECTIONS[action][1];
    }
  }
  const length = Math.hypot(dx, dy);
  const startX = player.x;
  const startY = player.y;
  if (length > 0) {
    const step = (SPEED * dt) / length;
    if (canStand(player.x + dx * step, player.y)) player.x += dx * step;
    if (canStand(player.x, player.y + dy * step)) player.y += dy * step;
  }
  updateHero(state.hero, player.x - startX, player.y - startY, dt);
}

/* World-screen coordinates of the canvas's top-left corner, kept fractional for smooth scrolling. */
function cameraOrigin() {
  const { cols, rows } = layers.world;
  const { sx, sy } = project(state.player.x, state.player.y);
  return { x: sx - cols / 2, y: sy - rows * ANCHOR_Y };
}

function drawWorldLayer(time) {
  const { screen, cellW, cellH, font } = layers.world;
  const origin = cameraOrigin();
  const left = Math.floor(origin.x);
  const top = Math.floor(origin.y);
  const dpr = window.devicePixelRatio;
  const offsetX = Math.round((left - origin.x) * cellW * dpr) / dpr;
  const offsetY = Math.round((top - origin.y) * cellH * dpr) / dpr;
  const toPixel = (sx, sy) => ({ x: (sx - origin.x) * cellW, y: (sy - origin.y) * cellH });
  const feet = project(state.player.x, state.player.y);
  const { x: anchorX, y: anchorY } = toPixel(feet.sx, feet.sy);

  drawWorld(screen, left, top, time);
  drawLandmarks(screen, left, top, time, state.player);
  drawStreet(screen, left, top, time);
  if (state.intro) revealWorld(screen, state.intro, cellW, cellH, anchorX - offsetX, anchorY - offsetY);
  ctx.font = font;
  paint(ctx, screen, cellW, cellH, offsetX, offsetY);

  const hiddenBehind = (depth) => (px, py) => {
    const col = Math.floor((px - offsetX) / cellW);
    const row = Math.floor((py - offsetY) / cellH);
    return screen.depth[row * screen.cols + col] > depth;
  };
  const player = { ...state.player, hero: state.hero, isPlayer: true };
  const walkers = pedestrians(time);
  const figures = [...walkers, player].sort((a, b) => a.x + a.y - (b.x + b.y));
  const grid = layers.figure;
  ctx.font = `bold ${grid.font}`;
  for (const figure of figures) {
    const at = project(figure.x, figure.y);
    const { x, y } = toPixel(at.sx, at.sy);
    if (x < -50 || y < -50 || x > canvas.clientWidth + 50 || y > canvas.clientHeight + 200) continue;
    const isHidden = hiddenBehind(figure.x + figure.y);
    if (figure.isPlayer) {
      const pose = state.game?.pose() ?? null;
      drawHero(ctx, heroGlyphs(state.hero, time, grid, pose), x, y, grid, isHidden);
    } else {
      drawHero(ctx, heroGlyphs(figure.hero, time, grid, null, figure.look), x, y, grid, isHidden, null);
    }
  }
  ctx.font = `bold ${font}`;
  state.game?.drawWorld(ctx, { anchorX, anchorY, cellW, cellH, toPixel });
  return { anchorX, headY: anchorY - figureHeight() * grid.unit, toPixel, speaker: speakerNear(walkers, time, toPixel) };
}

/* The pedestrian nearest the player within talking range, with where and what they say. */
function speakerNear(walkers, time, toPixel) {
  const distance = (walker) => Math.hypot(walker.x - state.player.x, walker.y - state.player.y);
  const near = walkers.filter((walker) => distance(walker) < TALK_RANGE);
  if (near.length === 0) return null;
  const who = near.reduce((best, walker) => (distance(walker) < distance(best) ? walker : best));
  const feet = project(who.x, who.y);
  const { x, y } = toPixel(feet.sx, feet.sy);
  const text = who.lines[Math.floor(time / LINE_SECONDS) % who.lines.length];
  return { x, y: y - figureHeight(who.look) * layers.figure.unit, name: who.name, text };
}

function drawLabels(view) {
  const { screen, cellW, cellH } = layers.ui;
  for (const label of LABELS) {
    const { x, y } = view.toPixel(label.sx, label.sy);
    drawLabel(screen, Math.round(x / cellW), Math.floor(y / cellH), label.name, label.tag, state.visited.has(label.id));
  }
}

function drawUiLayer(view) {
  const { screen, cellW, cellH, font } = layers.ui;
  clearScreen(screen);
  state.hitboxes = [];
  if (!state.intro) {
    drawLabels(view);
    const { speaker } = view;
    if (speaker && !state.dialog && !state.game) drawSpeech(screen, Math.round(speaker.x / cellW), Math.floor(speaker.y / cellH), speaker.name, speaker.text);
    const nearby = state.dialog || state.game ? null : nearbyLocation();
    if (nearby) state.hitboxes.push(drawPrompt(screen, Math.round(view.anchorX / cellW), Math.floor(view.headY / cellH), `[E] ${nearby.name}`));
    drawHud(screen, state.visited.size, LOCATIONS.length);
    if (state.game) state.hitboxes.push(...state.game.drawUi(screen));
    if (state.dialog) {
      const result = drawDialog(screen, state.dialog, LOCATIONS, state.visited);
      state.hitboxes = result.hitboxes;
      state.maxScroll = result.maxScroll;
    }
  }
  ctx.font = font;
  paint(ctx, screen, cellW, cellH);
}

function draw(time) {
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);
  if (state.intro && isLoading(state.intro)) {
    const { screen, cellW, cellH, font } = layers.ui;
    drawLoading(screen, state.intro);
    ctx.font = font;
    paint(ctx, screen, cellW, cellH);
    return;
  }
  drawUiLayer(drawWorldLayer(time));
}

function hitboxAt(event) {
  const { cellW, cellH } = layers.ui;
  const rect = canvas.getBoundingClientRect();
  const col = Math.floor((event.clientX - rect.left) / cellW);
  const row = Math.floor((event.clientY - rect.top) / cellH);
  return state.hitboxes.find((box) => box.row === row && col >= box.col0 && col < box.col1);
}

/* Letters are matched lowercase so Shift or Caps Lock don't change the controls. */
function keyOf(event) {
  return event.key.length === 1 ? event.key.toLowerCase() : event.key;
}

window.addEventListener("keydown", (event) => {
  if (state.intro) return enterIntro(state.intro);
  const key = keyOf(event);
  if (state.game?.keyDown(key)) {
    event.preventDefault();
    return;
  }
  if (state.dialog?.kind === "pages" && /^[1-9]$/.test(key)) {
    const link = state.dialog.pages[state.dialog.page].links[Number(key) - 1];
    if (link) runAction(linkAction(link));
    return;
  }
  const action = KEYS[key];
  if (!action) return;
  event.preventDefault();
  if (DIRECTIONS[action]) state.held.add(action);
  if (event.repeat && !DIRECTIONS[action]) return;
  press(action);
});

window.addEventListener("keyup", (event) => {
  const key = keyOf(event);
  state.game?.keyUp(key);
  state.held.delete(KEYS[key]);
});

window.addEventListener("blur", () => state.held.clear());
window.addEventListener("resize", resize);

canvas.addEventListener("click", (event) => {
  if (state.intro) return enterIntro(state.intro);
  const hit = hitboxAt(event);
  if (hit) runAction(hit.action);
});

canvas.addEventListener("mousemove", (event) => {
  canvas.style.cursor = hitboxAt(event) ? "pointer" : "default";
});

for (const button of document.querySelectorAll("[data-action]")) {
  const { action } = button.dataset;
  const release = () => state.held.delete(action);
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    if (DIRECTIONS[action]) state.held.add(action);
    press(action);
  });
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("pointerleave", release);
}

resize();

let last = performance.now();
function frame(now) {
  update(Math.min(0.05, (now - last) / 1000));
  last = now;
  draw(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
