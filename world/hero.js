/*
 * People: a jointed figure posed every frame from a walk cycle. The pose is fleshed out
 * into solid body parts (tapered limbs, torso, head) that are shaded and sampled on a grid
 * finer than the world's, then drawn as ASCII glyphs at sub-pixel positions so the figure
 * moves continuously. Poses are in pixels relative to the feet, with y pointing down.
 * U is one base row of the world, scaled by the figure's size.
 *
 * Pose = null | { kind: "shoot", lift: 0..1 } | { kind: "violin", bow: -1..1 }
 */
import { BACKGROUND } from "./shading.js";

/* Tiles walked per full step cycle. */
export const STRIDE = 2;
/* Figure glyphs are this fraction of the world's glyph size. */
export const FIGURE_SCALE = 0.55;
const TURN_RATE = 12;
const BLEND_RATE = 10;

const HIP = 3.3;
const TORSO = 2.4;
const NECK = 0.4;
const HEAD = 0.55;

const HIDDEN = "#55736a";
const VIOLIN = "#c98a4a";
const BOW = "#efe6cf";
const EYE = "#7a5444";
const FILL = ":-=+*#";

/*
 * Colors are [far side, near side] where a figure has two, and `rim` outlines the whole
 * figure. Optional: `scarf` and `belt` colors, `coat` (the tunic runs to the knees),
 * `shorts` and `shortSleeves` (bare shins and forearms), `hat` { kind, color } where kind
 * is a key of HATS, and `carry` { kind, color } where kind is a key of CARRIED.
 */
const PLAYER_LOOK = {
  scale: 1.3,
  rim: "#f08a7e",
  skin: "#f2e6cc",
  hair: "#b0604f",
  tunic: ["#9fbcaa", "#e2e6cf"],
  pants: ["#5d8c7a", "#86ad98"],
  boots: ["#80634a", "#a88563"],
  scarf: ["#c4585a", "#f08a7e"],
  belt: "#c9a86a"
};

/* Base rows from the feet to just above the head (and any hat). */
export function figureHeight(look = PLAYER_LOOK) {
  return (HIP + TORSO + NECK + HEAD + 1.4) * look.scale;
}

export function createHero() {
  return { facing: Math.PI / 2, phase: 0, walk: 0 };
}

/* `dx`, `dy` are this frame's movement in world tiles. */
export function updateHero(hero, dx, dy, dt) {
  const distance = Math.hypot(dx, dy);
  hero.walk += ((distance > 0 ? 1 : 0) - hero.walk) * Math.min(1, dt * BLEND_RATE);
  if (distance === 0) return;
  hero.phase += (distance / STRIDE) * Math.PI * 2;
  faceToward(hero, dx, dy, Math.min(1, dt * TURN_RATE));
}

/* Turns toward world direction (dx, dy); `amount` 1 snaps straight to it. */
export function faceToward(hero, dx, dy, amount = 1) {
  const target = Math.atan2(dx + dy, dx - dy);
  const turn = Math.atan2(Math.sin(target - hero.facing), Math.cos(target - hero.facing));
  hero.facing += turn * amount;
}

const add = (...points) => points.reduce((sum, p) => ({ x: sum.x + p.x, y: sum.y + p.y }), { x: 0, y: 0 });
const up = (len) => ({ x: 0, y: -len });

function axes(facing) {
  const cos = Math.cos(facing);
  const sin = Math.sin(facing);
  return {
    cos,
    sin,
    forward: (len) => ({ x: cos * len, y: sin * len * 0.5 }),
    across: (len) => ({ x: -sin * len, y: cos * len * 0.5 })
  };
}

/* Where a held basketball sits relative to the player's feet, in pixels; `unit` is one base row. */
export function ballHoldPoint(hero, lift, unit) {
  const U = unit * PLAYER_LOOK.scale;
  const { forward } = axes(hero.facing);
  return add(forward(0.35 * U), up((HIP + TORSO + NECK + HEAD + 0.35 + lift * 1.3) * U));
}

/* Middle joint of a two-bone limb from `a` to `c`, pushed along `toward` as it bends. */
function bend(a, c, length, toward) {
  const reach = Math.hypot(c.x - a.x, c.y - a.y);
  const lift = Math.sqrt(Math.max(0, (length / 2) ** 2 - (reach / 2) ** 2));
  return { x: (a.x + c.x) / 2 + toward.x * lift, y: (a.y + c.y) / 2 + toward.y * lift };
}

function strokeChar(dx, dy) {
  if (Math.abs(dx) < Math.abs(dy) * 0.4) return "|";
  if (Math.abs(dy) < Math.abs(dx) * 0.4) return "-";
  return dx * dy > 0 ? "\\" : "/";
}

/* Lays glyphs along a polyline, one per cell of travel, each slanted to match its segment. */
function chain(glyphs, points, color, cellW, cellH) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const dx = points[i].x - a.x;
    const dy = points[i].y - a.y;
    const steps = Math.max(1, Math.round(Math.max(Math.abs(dx) / cellW, Math.abs(dy) / cellH)));
    const ch = strokeChar(dx / cellW, dy / cellH);
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) glyphs.push({ x: a.x + (dx * k) / steps, y: a.y + (dy * k) / steps, ch, color });
  }
}

const shadeCache = new Map();

/* Four shades of a "#rrggbb" color, darkest first. */
function shadesOf(hex) {
  let shades = shadeCache.get(hex);
  if (!shades) {
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    shades = [0.5, 0.7, 0.9, 1.12].map((f) => `rgb(${rgb.map((c) => Math.min(255, Math.round(c * f))).join(",")})`);
    shadeCache.set(hex, shades);
  }
  return shades;
}

/* Light on a rounded surface with normal (nx, ny, nz), where nz faces the viewer. */
function lighting(nx, ny, nz) {
  return Math.min(1, Math.max(0, 0.05 + 0.95 * (-0.55 * nx - 0.35 * ny + 0.75 * nz)));
}

/*
 * Body parts. `hit(x, y)` returns the light on the part at a pixel, or null when the pixel
 * is outside it. `edge` is the stroke glyph when the part is one cell wide, and `contour`,
 * when present, holds its left and right outline glyphs.
 */

/* A limb segment from `a` (radius ra) to `b` (radius rb). */
function capsule(a, b, ra, rb, color) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = Math.max(1e-6, dx * dx + dy * dy);
  const r = Math.max(ra, rb);
  return {
    color,
    edge: strokeChar(dx, dy),
    box: { x0: Math.min(a.x, b.x) - r, x1: Math.max(a.x, b.x) + r, y0: Math.min(a.y, b.y) - r, y1: Math.max(a.y, b.y) + r },
    hit(x, y) {
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length2));
      const radius = ra + (rb - ra) * t;
      const ox = x - (a.x + dx * t);
      const oy = y - (a.y + dy * t);
      const d = Math.hypot(ox, oy);
      return d < radius ? lighting(ox / radius, oy / radius, Math.sqrt(1 - (d / radius) ** 2)) : null;
    }
  };
}

/* The torso: a rounded column from shoulders to hips, narrowing toward the waist. */
function trunk(top, bottom, topHalf, bottomHalf, color) {
  return {
    color,
    edge: "|",
    contour: "||",
    box: { x0: Math.min(top.x, bottom.x) - topHalf, x1: Math.max(top.x, bottom.x) + topHalf, y0: top.y, y1: bottom.y },
    hit(x, y) {
      const t = (y - top.y) / (bottom.y - top.y);
      if (t < 0 || t > 1) return null;
      const shoulder = t < 0.15 ? 0.7 + 2 * t : 1;
      const half = (topHalf + (bottomHalf - topHalf) * t) * shoulder;
      const nx = (x - (top.x + (bottom.x - top.x) * t)) / half;
      return Math.abs(nx) < 1 ? lighting(nx, -0.3 * (1 - t), Math.sqrt(1 - nx * nx)) : null;
    }
  };
}

/* The head: skin with hair on top (and behind, in profile), and eyes turned toward `cos`. */
function headShape(head, U, cos, sin, look, grid) {
  const facingAway = sin < -0.3;
  const eyeY = head.y + 0.05 * U;
  return {
    ...capsule(add(head, up(0.16 * U)), add(head, up(-0.16 * U)), 0.48 * U, 0.48 * U, look.skin),
    contour: "()",
    paint(x, y) {
      const hx = (x - head.x) / (0.48 * U);
      const hy = (y - head.y) / (0.64 * U);
      if (facingAway || hy < -0.35 || hx * cos < -0.45) return look.hair;
      for (const side of [-1, 1]) {
        if (Math.abs(cos) > 0.6 && side * cos < 0) continue;
        const eyeX = head.x + cos * 0.2 * U + side * 0.2 * U;
        if (Math.abs(x - eyeX) < grid.cellW / 2 && Math.abs(y - eyeY) < grid.cellH / 2) return EYE;
      }
      return look.skin;
    }
  };
}

/*
 * Outline glyph for a cell whose left or right neighbor is "empty" or "behind" (owned by a
 * farther part), or null to shade it. A part one cell wide is drawn as a stroke. Parts with
 * a contour outline both kinds of side; limbs outline only where they cross a part behind.
 */
function outlineChar(part, left, right) {
  const stroke = part.edge === "-" ? null : part.edge;
  if (left && right) return stroke;
  if (!left && !right) return null;
  if (part.contour) return part.contour[left ? 0 : 1];
  return (left ?? right) === "behind" ? stroke : null;
}

/*
 * Samples parts (listed back to front) at cell centers on the figure grid. Each cell shows
 * its nearest part, shaded by its light. Cells on the silhouette's sides become outline
 * glyphs, and cells bordering a part behind them are darkened so overlaps stay visible.
 */
function rasterize(parts, grid) {
  const { cellW, cellH } = grid;
  const x0 = Math.floor(Math.min(...parts.map((p) => p.box.x0)) / cellW);
  const x1 = Math.ceil(Math.max(...parts.map((p) => p.box.x1)) / cellW);
  const y0 = Math.floor(Math.min(...parts.map((p) => p.box.y0)) / cellH);
  const y1 = Math.ceil(Math.max(...parts.map((p) => p.box.y1)) / cellH);
  const cols = x1 - x0 + 1;
  const rows = y1 - y0 + 1;
  const owner = new Int16Array(cols * rows).fill(-1);
  const light = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = (col + x0) * cellW;
      const y = (row + y0) * cellH;
      for (let p = parts.length - 1; p >= 0; p--) {
        const { box } = parts[p];
        if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) continue;
        const lit = parts[p].hit(x, y);
        if (lit === null) continue;
        owner[row * cols + col] = p;
        light[row * cols + col] = lit;
        break;
      }
    }
  }
  const ownerAt = (col, row) => (col < 0 || row < 0 || col >= cols || row >= rows ? -1 : owner[row * cols + col]);
  const glyphs = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const p = ownerAt(col, row);
      if (p < 0) continue;
      const part = parts[p];
      const x = (col + x0) * cellW;
      const y = (row + y0) * cellH;
      const neighbors = [ownerAt(col - 1, row), ownerAt(col + 1, row), ownerAt(col, row - 1), ownerAt(col, row + 1)];
      const sides = neighbors.map((n) => (n < 0 ? "empty" : n < p ? "behind" : null));
      const lit = light[row * cols + col] * (sides.includes("behind") ? 0.6 : 1);
      const base = part.paint?.(x, y) ?? part.color;
      const outline = outlineChar(part, sides[0], sides[1]);
      const color = base === EYE ? EYE : shadesOf(base)[Math.min(3, Math.floor(lit * 4))];
      const ch = base === EYE ? "o" : outline ?? FILL[Math.min(FILL.length - 1, Math.floor(lit * FILL.length))];
      glyphs.push({ x, y, ch, color });
    }
  }
  return glyphs;
}

/* Violin under the chin on the left shoulder, with the bow drawn across it by the right hand. */
function violinGeometry(shoulder, bow, U, { forward, across }) {
  const body = add(shoulder, across(-0.7 * U), up(0.15 * U), forward(0.25 * U));
  const scroll = add(body, across(-1.9 * U), up(0.5 * U), forward(0.4 * U));
  const bowHand = add(body, across((1.6 + bow * 0.9) * U), up(-0.6 * U), forward(0.3 * U));
  const bowTip = add(bowHand, across(-3 * U), up(0.3 * U));
  return { body, scroll, bowHand, bowTip };
}

/* `isNear` picks the near or far color from each of the look's color pairs. */
function armParts(arm, look, isNear, U) {
  const [shoulder, elbow, hand] = arm;
  const sleeve = look.tunic[isNear ? 1 : 0];
  return [
    capsule(shoulder, elbow, 0.22 * U, 0.17 * U, sleeve),
    capsule(elbow, hand, 0.17 * U, 0.13 * U, look.shortSleeves ? look.skin : sleeve),
    capsule(hand, hand, 0.16 * U, 0.16 * U, look.skin)
  ];
}

function legParts(leg, look, isNear, U, forward) {
  const [hip, knee, foot] = leg;
  const ankle = add(foot, up(0.2 * U));
  const pants = look.pants[isNear ? 1 : 0];
  return [
    capsule(hip, knee, 0.27 * U, 0.21 * U, pants),
    capsule(knee, ankle, 0.21 * U, 0.16 * U, look.shorts ? look.skin : pants),
    capsule(ankle, add(foot, forward(0.35 * U)), 0.18 * U, 0.15 * U, look.boots[isNear ? 1 : 0])
  ];
}

/* A horizontal bar on screen centered at `at`, `half` wide, for brims, boxes, and bands. */
function bar(at, half, radius, color) {
  return capsule({ x: at.x - half, y: at.y }, { x: at.x + half, y: at.y }, radius, radius, color);
}

/* Hats sit on the head center `head`; each returns its parts. */
const HATS = {
  cap: (head, U, color, { forward }) => [
    bar(add(head, up(0.45 * U)), 0.18 * U, 0.32 * U, color),
    capsule(add(head, up(0.2 * U)), add(head, up(0.2 * U), forward(0.6 * U)), 0.1 * U, 0.08 * U, color)
  ],
  beanie: (head, U, color) => [bar(add(head, up(0.5 * U)), 0.16 * U, 0.35 * U, color), capsule(add(head, up(0.95 * U)), add(head, up(0.95 * U)), 0.12 * U, 0.12 * U, color)],
  hardhat: (head, U, color) => [bar(add(head, up(0.45 * U)), 0.18 * U, 0.36 * U, color), bar(add(head, up(0.18 * U)), 0.6 * U, 0.08 * U, color)],
  bucket: (head, U, color) => [bar(add(head, up(0.42 * U)), 0.18 * U, 0.34 * U, color), bar(add(head, up(0.12 * U)), 0.55 * U, 0.07 * U, color)],
  flatcap: (head, U, color, { forward }) => [
    bar(add(head, up(0.42 * U)), 0.2 * U, 0.3 * U, color),
    capsule(add(head, up(0.25 * U)), add(head, up(0.25 * U), forward(0.4 * U)), 0.09 * U, 0.07 * U, color)
  ],
  headband: (head, U, color) => [bar(add(head, up(0.28 * U)), 0.45 * U, 0.07 * U, color)]
};

/*
 * Things a figure carries. `hand` is the near hand, `hip` the near hip, and `strap` the far
 * shoulder for bags slung across the body. Drawn after the torso, before the near arm.
 */
const CARRIED = {
  briefcase: ({ hand }, U, color) => [bar(add(hand, up(-0.4 * U)), 0.28 * U, 0.24 * U, color)],
  box: ({ hand }, U, color) => [bar(add(hand, up(0.15 * U)), 0.6 * U, 0.12 * U, color)],
  cup: ({ hand }, U, color) => [capsule(add(hand, up(0.12 * U)), add(hand, up(0.34 * U)), 0.13 * U, 0.15 * U, color)],
  paper: ({ hand }, U, color) => [capsule(add(hand, up(0.15 * U)), add(hand, up(0.15 * U), { x: 0.45 * U, y: -0.1 * U }), 0.1 * U, 0.1 * U, color)],
  camera: ({ chest }, U, color) => [bar(chest, 0.2 * U, 0.17 * U, color)],
  bag: ({ hip, strap }, U, color) => [capsule(strap, hip, 0.07 * U, 0.07 * U, color), capsule(add(hip, up(0.1 * U)), add(hip, up(-0.35 * U)), 0.3 * U, 0.28 * U, color)]
};

/*
 * Returns the figure { glyphs, rim }, with glyphs { x, y, ch, color } relative to the feet.
 * `grid` holds the figure cell size and `unit`, the pixel height of one world base row.
 */
export function heroGlyphs(hero, time, grid, pose, look = PLAYER_LOOK) {
  const U = grid.unit * look.scale;
  const { phase, walk } = hero;
  const frame = axes(hero.facing);
  const { cos, sin, forward, across } = frame;

  const breathe = Math.sin(time * 2.2) * 0.08 * U * (1 - walk);
  const hip = add(up(HIP * U - walk * 0.25 * U * Math.abs(Math.sin(phase))), forward(walk * 0.15 * U));
  const shoulder = add(hip, up(TORSO * U + breathe), forward(walk * 0.25 * U));
  const neck = add(shoulder, up(NECK * U));
  const head = add(neck, up(HEAD * U));
  const violin = pose?.kind === "violin" ? violinGeometry(shoulder, pose.bow, U, frame) : null;
  const ball = pose?.kind === "shoot" ? ballHoldPoint(hero, pose.lift, grid.unit) : null;

  const sides = [-1, 1].map((side) => {
    const stepPhase = phase + (side > 0 ? 0 : Math.PI);
    const swing = Math.sin(stepPhase) * walk;
    const hipJoint = add(hip, across(side * 0.4 * U));
    const foot = add(across(side * 0.45 * U), forward(swing * 1.2 * U), up(Math.max(0, Math.cos(stepPhase)) * 0.7 * U * walk));
    const knee = bend(hipJoint, foot, 3.5 * U, forward(1));
    const shoulderJoint = add(shoulder, across(side * 0.72 * U));
    const restingHand = add(shoulderJoint, up(-2.3 * U), forward(-swing * U), across(-side * 0.1 * U));
    const posedHand = violin ? (side < 0 ? violin.scroll : violin.bowHand) : ball ? add(ball, up(-0.35 * U), across(side * 0.45 * U)) : null;
    const hand = posedHand ?? restingHand;
    const elbow = bend(shoulderJoint, hand, 2.5 * U, posedHand ? across(side) : forward(-0.6));
    return { side, leg: [hipJoint, knee, foot], arm: [shoulderJoint, elbow, hand], isNear: side * cos >= 0 };
  });
  const [far, near] = sides[0].isNear ? [sides[1], sides[0]] : sides;

  const scarfPoints = [add(neck, forward(-0.25 * U))];
  for (let k = 1; k <= 5; k++) {
    const flutter = Math.sin(time * 7 - k * 1.1) * 0.12 * U * k * (0.3 + walk);
    scarfPoints.push(add(scarfPoints[0], forward(-k * 0.55 * U * (0.3 + 0.7 * walk)), up(-k * 0.35 * U * (1 - 0.7 * walk) + flutter)));
  }
  const scarf = look.scarf
    ? scarfPoints.slice(1).map((p, k) => capsule(scarfPoints[k], p, (0.2 - k * 0.025) * U, (0.175 - k * 0.025) * U, look.scarf[sin > 0 ? 0 : 1]))
    : [];

  const breadth = Math.abs(sin);
  const hem = look.coat ? add(hip, up(-1.5 * U)) : hip;
  const hemHalf = (look.coat ? 0.42 + 0.26 * breadth : 0.32 + 0.22 * breadth) * U;
  const holds = {
    hand: near.arm[2],
    hip: add(hip, across(near.side * 0.55 * U)),
    strap: far.arm[0],
    chest: add(shoulder, up(-0.75 * U), forward(0.2 * U))
  };
  const parts = [
    ...(sin > 0 ? scarf : []),
    ...armParts(far.arm, look, false, U),
    ...legParts(far.leg, look, false, U, forward),
    capsule(far.leg[0], near.leg[0], 0.3 * U, 0.3 * U, look.pants[1]),
    ...legParts(near.leg, look, true, U, forward),
    trunk(add(shoulder, up(0.15 * U)), hem, (0.34 + 0.36 * breadth) * U, hemHalf, look.tunic[1]),
    ...(look.belt ? [capsule(add(hip, across(-0.6 * U)), add(hip, across(0.6 * U)), 0.13 * U, 0.13 * U, look.belt)] : []),
    capsule(shoulder, neck, 0.17 * U, 0.15 * U, look.skin),
    headShape(head, U, cos, sin, look, grid),
    ...(look.hat ? HATS[look.hat.kind](head, U, look.hat.color, frame) : []),
    ...(violin ? [capsule(add(violin.body, across(0.2 * U)), add(violin.body, across(-0.25 * U)), 0.3 * U, 0.22 * U, VIOLIN)] : []),
    ...(look.carry ? CARRIED[look.carry.kind](holds, U, look.carry.color) : []),
    ...armParts(near.arm, look, true, U),
    ...(sin > 0 ? [] : scarf)
  ];
  const glyphs = rasterize(parts, grid);
  if (violin) {
    chain(glyphs, [violin.body, violin.scroll], VIOLIN, grid.cellW, grid.cellH);
    chain(glyphs, [violin.bowHand, violin.bowTip], BOW, grid.cellW, grid.cellH);
  }
  return { glyphs, rim: look.rim };
}

/* Draws one glyph centered on (x, y) with a dark outline so it reads on any texture. */
export function drawOutlined(ctx, ch, x, y, color, cellW, cellH) {
  ctx.lineWidth = 3;
  ctx.strokeStyle = BACKGROUND;
  ctx.strokeText(ch, x - cellW / 2, y - cellH / 2);
  ctx.fillStyle = color;
  ctx.fillText(ch, x - cellW / 2, y - cellH / 2);
}

/*
 * Draws a figure from `heroGlyphs` with its feet at (anchorX, anchorY), over a dark plate
 * in the shape of its body edged with a thin line of its rim color, so the silhouette reads
 * on any texture. `isHidden(x, y)` reports when something nearer covers a pixel; those
 * glyphs are drawn in `hiddenColor` without a plate, or skipped when it is null.
 */
export function drawHero(ctx, { glyphs, rim }, anchorX, anchorY, grid, isHidden, hiddenColor = HIDDEN) {
  const { cellW, cellH, unit } = grid;
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = BACKGROUND;
  ctx.beginPath();
  ctx.ellipse(anchorX, anchorY, 1.6 * unit, 0.45 * unit, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const visible = [];
  for (const glyph of glyphs) {
    const x = anchorX + glyph.x - cellW / 2;
    const y = anchorY + glyph.y - cellH / 2;
    const hidden = isHidden(anchorX + glyph.x, anchorY + glyph.y);
    if (hidden && !hiddenColor) continue;
    visible.push({ x, y, ch: glyph.ch, color: hidden ? hiddenColor : glyph.color, plate: !hidden });
  }
  const plates = visible.filter((glyph) => glyph.plate);
  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.fillStyle = rim;
  for (const { x, y } of plates) ctx.fillRect(x - 2, y - 2, cellW + 4, cellH + 4);
  ctx.restore();
  ctx.fillStyle = BACKGROUND;
  for (const { x, y } of plates) ctx.fillRect(x - 1, y - 1, cellW + 2, cellH + 2);
  for (const glyph of visible) {
    ctx.fillStyle = glyph.color;
    ctx.fillText(glyph.ch, glyph.x, glyph.y);
  }
}
