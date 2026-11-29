/*
 * A landmark on every building that ties it to its story, drawn into the world grid each
 * frame so it animates and still sorts by depth with everything else.
 * Positions are world-screen cells: sx = columns, sy = rows.
 */
import { BUILDINGS, cylinderAngle, doorPart } from "./map.js";
import { DETAIL, DOOR_HEIGHT, project, roofHeight } from "./scene.js";
import { put } from "./screen.js";
import { CREAM, DIM, GLOW, SALMON, TEAL, WOOD, hash } from "./shading.js";

const TECH_STACK = ` ${window.PORTFOLIO_CONTENT.skills.flatMap((group) => group.items).join("  *  ")}  * `;
const KAIRO_LINES = ["> plan my career arc", "> resume: grounded", "> cover letter: ready", "> outreach: drafted"];
const PULSE = "______/\\__/\\________^v^________";
const MARQUEE_WIDTH = 22;
/* Tiles from Theron's center at which its turret locks onto the player. */
const TRACKING_RANGE = 7;

/*
 * A point on a part's roof at fractions (u, v) of its plan extent. Its depth matches the
 * part's front corner so rooftop pieces sit in front of every roof cell they overlap.
 */
function roofTop(part, u = 0.5, v = 0.5) {
  const x = part.x0 + (part.x1 - part.x0) * u;
  const y = part.y0 + (part.y1 - part.y0) * v;
  const { sx, sy } = project(x, y);
  return { sx, sy: sy - roofHeight(part, x, y) * DETAIL, depth: part.x1 + part.y1 };
}

/*
 * A point on a box wall, `u` tiles from the face's left end on screen and `z` rows up. The
 * depth margin covers the 1/8 tile a wall cell can sit off from the exact point after rounding.
 */
function wallPoint(part, face, u, z) {
  const [x, y] = face === "left" ? [part.x0 + u, part.y1] : [part.x1, part.y1 - u];
  const { sx, sy } = project(x, y);
  return { sx, sy: sy - z * DETAIL, depth: x + y + 0.2 };
}

/* The same for a cylinder, with `u` measured along its visible arc. */
function ringPoint(part, u, z) {
  const angle = cylinderAngle(part, u);
  const x = part.cx + part.r * Math.cos(angle);
  const y = part.cy + part.r * Math.sin(angle);
  const { sx, sy } = project(x, y);
  return { sx, sy: sy - z * DETAIL, depth: x + y + 0.2 };
}

export function painter(screen, left, top) {
  const glyph = (sx, sy, ch, color, depth) => put(screen, Math.round(sx) - left, Math.round(sy) - top, ch, color, depth);
  return {
    glyph,
    /*
     * Draws `lines` with their bottom row centered on (sx, sy). Spaces between a line's first
     * and last glyph are opaque so signs read as solid boards. Returns the top-left cell.
     */
    art(lines, sx, sy, depth, colorOf) {
      const width = Math.max(...lines.map((line) => line.length));
      const artLeft = Math.round(sx - width / 2);
      const artTop = Math.round(sy) - lines.length;
      lines.forEach((line, r) => {
        const first = line.search(/\S/);
        if (first < 0) return;
        for (let k = first; k < line.trimEnd().length; k++) glyph(artLeft + k, artTop + r, line[k], colorOf(line[k], r, k), depth);
      });
      return { left: artLeft, top: artTop };
    },
    /* Runs along a wall from `from` to `to` tiles, one glyph per screen column. */
    along(pointAt, from, to, glyphAt) {
      const step = 1 / (8 * DETAIL);
      for (let j = 0; from + j * step <= to; j++) {
        const p = pointAt(from + j * step);
        const [ch, color] = glyphAt(j);
        glyph(p.sx, p.sy, ch, color, p.depth);
      }
    }
  };
}

function smoke(paint, from, time, rate) {
  for (let k = 0; k < 6; k++) {
    const age = (time * rate + k / 6) % 1;
    const ch = age < 0.3 ? "o" : age < 0.6 ? "O" : age < 0.85 ? "~" : ".";
    paint.glyph(from.sx + (age * 5 + Math.sin(age * 7 + k) * 1.2) * DETAIL, from.sy - age * 9 * DETAIL, ch, age < 0.5 ? CREAM : DIM, from.depth);
  }
}

function brandeis(paint, b, time) {
  const hall = doorPart(b);
  for (const u of [0.55, 0.9, 2.1, 2.45]) {
    for (let z = 0.5; z < 12; z += 1 / DETAIL) {
      const p = wallPoint(hall, "left", u, z);
      paint.glyph(p.sx, p.sy, "|", CREAM, p.depth);
    }
  }
  paint.along((u) => wallPoint(hall, "left", u, 12.5), 0.4, 2.6, () => ["=", CREAM]);
  for (let k = 0; k < 3; k++) {
    const from = wallPoint(hall, "left", 0.55 + k * 0.3, 13.5 + k);
    const to = wallPoint(hall, "left", 2.45 - k * 0.3, 13.5 + k);
    paint.glyph(from.sx, from.sy, "/", CREAM, from.depth);
    paint.glyph(to.sx, to.sy, "\\", CREAM, to.depth);
  }
  const hand = "|/-\\"[Math.floor(time) % 4];
  const flag = Math.floor(time * 3) % 2 ? "|>" : "|)";
  const top = roofTop(hall);
  paint.art(
    [`     ${flag}`, "      |", "     /^\\", "    /   \\", "   /_____\\", "   | .-. |", `   |( ${hand} )|`, "   | '-' |", "   |_____|", "  /_______\\"],
    top.sx,
    top.sy,
    top.depth,
    (ch) => (ch === ">" || ch === ")" ? SALMON : ch === hand ? GLOW : CREAM)
  );
}

function genpulse(paint, b, time) {
  const tower = b.parts[0];
  const z = tower.h - 6;
  const shift = Math.floor(time * 10);
  const arc = tower.w - 0.2;
  paint.along((u) => ringPoint(tower, u, z + 1), 0.2, arc, () => ["-", DIM]);
  paint.along((u) => ringPoint(tower, u, z), 0.2, arc, (j) => {
    const ch = PULSE[(j + shift) % PULSE.length];
    return [ch, ch === "_" ? DIM : SALMON];
  });
  paint.along((u) => ringPoint(tower, u, z - 1), 0.2, arc, () => ["-", DIM]);
  const core = ["(  )", "(<>)", "(())", "(<>)"][Math.floor(time * 4) % 4];
  const apex = roofTop(tower);
  paint.art(["|", core], apex.sx, apex.sy, apex.depth, (ch) => (ch === "|" ? CREAM : SALMON));
}

function gain(paint, b, time) {
  const top = roofTop(b.parts[1]);
  const board = [
    ".------------------.",
    "|  LIVE AD SPEND   |",
    "|                  |",
    "|                  |",
    "|                  |",
    "|   G     M     T  |",
    "'------------------'",
    "   ||          ||"
  ];
  const origin = paint.art(board, top.sx, top.sy, top.depth, (ch) => (/[A-Z]/.test(ch) ? CREAM : WOOD));
  [SALMON, CREAM, TEAL].forEach((color, i) => {
    const height = 1 + Math.round(2 * (0.5 + 0.5 * Math.sin(time * 1.7 + i * 2.1)));
    for (let r = 0; r < height; r++) {
      for (const dx of [3, 4]) paint.glyph(origin.left + dx + i * 6, origin.top + 4 - r, "#", color, top.depth);
    }
  });
}

function kairo(paint, b, time) {
  const cycle = 3.2;
  const line = KAIRO_LINES[Math.floor(time / cycle) % KAIRO_LINES.length];
  const typed = line.slice(0, Math.floor((time % cycle) * 14));
  const cursor = Math.floor(time * 3) % 2 ? "_" : " ";
  const top = roofTop(b.parts[2]);
  paint.art(
    [".------------------------.", `| ${(typed + cursor).padEnd(22)} |`, "'-----------.  .---------'", "             \\ |", "              \\|"],
    top.sx,
    top.sy,
    top.depth,
    (ch, r) => (r === 1 && ch !== "|" ? GLOW : CREAM)
  );
}

function turretHead(dx, dy) {
  const angle = Math.atan2(dy, dx * 0.5);
  if (Math.sin(angle) > 0.75) return "[(@)]";
  if (Math.sin(angle) < -0.75) return "[===]";
  return Math.cos(angle) >= 0 ? "[==o>" : "<o==]";
}

function theron(paint, b, time, player) {
  const [hangar, tower] = b.parts;
  const top = roofTop(tower);
  paint.art(["  ||  ", "_/  \\_", "|____|"], top.sx, top.sy, top.depth, () => CREAM);
  const headX = top.sx;
  const headY = top.sy - 4;
  const target = project(player.x, player.y);
  const tracking = Math.hypot(player.x - (hangar.x0 + hangar.x1) / 2, player.y - (hangar.y0 + hangar.y1) / 2) < TRACKING_RANGE;
  const dx = tracking ? target.sx - headX : Math.cos(time * 0.8) * 10 * DETAIL;
  const dy = tracking ? target.sy - 6 * DETAIL - headY : 1;
  paint.art([turretHead(dx, dy)], headX, headY + 1, top.depth, (ch) => ("@o<>".includes(ch) ? SALMON : CREAM));
  paint.art([tracking ? "[TRACKING]" : "[SCANNING]"], headX, headY - 1, top.depth, () => (tracking ? SALMON : DIM));

  for (let k = 0; k < 6; k++) {
    const a = time * 4 - k * 0.25;
    paint.glyph(headX + Math.cos(a) * 10 * DETAIL, headY + Math.sin(a) * 3 * DETAIL, ".", k < 2 ? SALMON : DIM, top.depth);
  }
  if (!tracking) return;
  const steps = Math.floor(Math.max(Math.abs(dx), Math.abs(dy) * 2) / 3);
  for (let k = 2; k < steps; k++) paint.glyph(headX + (dx * k) / steps, headY + (dy * k) / steps, ".", SALMON, Infinity);
}

function home(paint, b, time) {
  const house = b.parts[0];
  const chimney = roofTop(house, 0.25, 0.3);
  paint.art([" ___", "|===|", "|   |"], chimney.sx, chimney.sy, chimney.depth, () => WOOD);
  smoke(paint, { ...chimney, sy: chimney.sy - 4 }, time, 0.5);
  const pole = roofTop(house, 0.75, 0.7);
  const tip = Math.floor(time * 3) % 2 ? ">" : "/";
  paint.art([`|NYK${tip}`, "|", "|", "|"], pole.sx + 2, pole.sy, pole.depth, (ch) => (ch === "|" ? WOOD : ch === tip ? TEAL : SALMON));
}

function skills(paint, b, time) {
  const hall = doorPart(b);
  const shift = Math.floor(time * 8);
  let visible = "";
  for (let j = 0; j < MARQUEE_WIDTH; j++) visible += TECH_STACK[(j + shift) % TECH_STACK.length];
  const over = wallPoint(hall, hall.door.face, hall.door.at + 0.5, DOOR_HEIGHT + 4);
  const edge = "-".repeat(MARQUEE_WIDTH);
  const flatSignDepth = hall.x1 + hall.y1;
  paint.art([`.${edge}.`, `|${visible}|`, `'${edge}'`], over.sx, over.sy, flatSignDepth, (ch, r) => (r === 1 && ch !== "|" ? GLOW : WOOD));
  const top = roofTop(hall, 0.8, 0.5);
  paint.art([".---------.", "|  < / >  |", "'---------'", "   |   |"], top.sx, top.sy, top.depth, (ch) =>
    "</>".includes(ch) ? SALMON : WOOD
  );
}

function gear(paint, cx, cy, rx, ry, spin, depth) {
  const teeth = 16;
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const tooth = (i + Math.floor(spin)) % 2 === 0;
    paint.glyph(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, tooth ? "#" : "o", tooth ? CREAM : TEAL, depth);
  }
  paint.glyph(cx, cy, "@", SALMON, depth);
  for (let r = 1; r <= ry + 1; r++) paint.glyph(cx, cy + ry + r, "|", WOOD, depth);
}

function workshop(paint, b, time) {
  const [hall, stack] = b.parts;
  const top = roofTop(hall, 0.4, 0.5);
  gear(paint, top.sx - 5 * DETAIL, top.sy - 5 * DETAIL, 6 * DETAIL, 3 * DETAIL, time * 6, top.depth);
  gear(paint, top.sx + 7 * DETAIL, top.sy - 3 * DETAIL, 3.5 * DETAIL, 1.8 * DETAIL, -time * 10, top.depth);
  smoke(paint, roofTop(stack), time, 0.35);
  const step = Math.floor(time * 12);
  for (let k = 0; k < 4; k++) {
    if (hash(k, step) < 0.5) continue;
    const p = wallPoint(hall, "left", hall.door.at + 0.2 + hash(step, k) * 0.6, 1 + hash(k + 9, step) * 8);
    paint.glyph(p.sx, p.sy, hash(k, step + 1) < 0.5 ? "*" : "+", GLOW, p.depth);
  }
}

function post(paint, b, time) {
  const office = b.parts[0];
  const top = roofTop(office);
  const tip = Math.floor(time * 3) % 2 ? ">" : "/";
  paint.art([`|==${tip}`, "|", "|", "|"], top.sx, top.sy, top.depth, (ch) => (ch === "|" ? WOOD : SALMON));
  for (let k = 0; k < 4; k++) {
    const age = (time * 0.3 + k / 4) % 1;
    const sx = top.sx + (age * 16 + Math.sin(age * 9 + k) * 1.5 - 3) * DETAIL;
    const sy = top.sy - (2 + age * 10) * DETAIL;
    paint.art(["[=]"], sx, sy, top.depth, () => (age < 0.6 ? CREAM : DIM));
  }
}

const LANDMARKS = { brandeis, genpulse, gain, kairo, theron, home, skills, workshop, post };

/* Draws every landmark into `screen`, whose top-left cell is world-screen (left, top). */
export function drawLandmarks(screen, left, top, time, player) {
  const paint = painter(screen, left, top);
  for (const b of BUILDINGS) LANDMARKS[b.id](paint, b, time, player);
}
