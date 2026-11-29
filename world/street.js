/*
 * City life: taxis and cars on Memory Lane, steam from manholes, the ferry off the south
 * shore, aviation beacons on the skyline, and pedestrians. Everything moves as a pure
 * function of time, so nothing needs saving between frames.
 */
import { STRIDE } from "./hero.js";
import { painter } from "./landmarks.js";
import { SKYLINE, VENTS } from "./map.js";
import { DETAIL, highestPeak, project } from "./scene.js";
import { CREAM, DIM, GLOW as TAXI, SALMON, TEAL } from "./shading.js";

/* Memory Lane's two lanes, in tile coordinates; cars wrap from one end to the other. */
const LANES = [
  { y: 13.45, from: 3.5, to: 39.5, direction: 1 },
  { y: 14.55, from: 3.5, to: 39.5, direction: -1 }
];

const CARS = [
  { lane: 0, offset: 0, speed: 3.2, color: TAXI, taxi: true },
  { lane: 0, offset: 13, speed: 2.6, color: CREAM, taxi: false },
  { lane: 0, offset: 24, speed: 3.6, color: TAXI, taxi: true },
  { lane: 1, offset: 5, speed: 3, color: TAXI, taxi: true },
  { lane: 1, offset: 19, speed: 2.4, color: TEAL, taxi: false },
  { lane: 1, offset: 30, speed: 3.4, color: TAXI, taxi: true }
];

const FERRY_ART = ["        _|_", "     __|___|__", "  __|_________|__", " \\  o  o  o  o  /", "  \\____________/"];
const FERRY = { y: 39, from: 8, to: 36, speed: 0.6 };

/* Back and forth along a span: returns the position and the direction of travel. */
function pingPong(distance, length) {
  const lap = distance % (2 * length);
  return lap < length ? { at: lap, direction: 1 } : { at: 2 * length - lap, direction: -1 };
}

function carArt(car, direction) {
  const sign = car.taxi ? "     [TAXI]" : "";
  return direction > 0
    ? [sign, "   .--------.", "  /  |  |    \\_", " |============|>", "  '-(o)----(o)-'"]
    : [sign, "   .--------.", " _/    |  |  \\", "<|============|", "  '-(o)----(o)-'"];
}

function drawCars(paint, time) {
  for (const car of CARS) {
    const lane = LANES[car.lane];
    const length = lane.to - lane.from;
    const travelled = (time * car.speed + car.offset) % length;
    const x = lane.direction > 0 ? lane.from + travelled : lane.to - travelled;
    const { sx, sy } = project(x, lane.y);
    const art = carArt(car, lane.direction);
    paint.art(art, sx, sy, x + lane.y + 0.3, (ch, row) => {
      if (/[A-Z]/.test(ch) || ch === ">" || ch === "<") return CREAM;
      if (row === art.length - 1) return ch === "o" ? CREAM : DIM;
      return car.color;
    });
  }
}

function drawSteam(paint, time) {
  for (const [x, y] of VENTS) {
    const { sx, sy } = project(x, y);
    paint.glyph(sx, sy, "=", DIM, x + y);
    for (let k = 0; k < 5; k++) {
      const age = (time * 0.6 + k / 5 + x) % 1;
      const ch = age < 0.4 ? "o" : age < 0.75 ? "~" : ".";
      paint.glyph(sx + (Math.sin(age * 5 + k) * 1.5 + age * 2) * DETAIL, sy - (1 + age * 6) * DETAIL, ch, age < 0.5 ? CREAM : DIM, x + y + 0.5);
    }
  }
}

function drawFerry(paint, time) {
  const { at, direction } = pingPong(time * FERRY.speed, FERRY.to - FERRY.from);
  const x = FERRY.from + at;
  const { sx, sy } = project(x, FERRY.y);
  paint.art(FERRY_ART, sx, sy, x + FERRY.y, (ch) => (ch === "o" ? CREAM : SALMON));
  for (let k = 0; k < 6; k++) paint.glyph(sx - direction * (7 + k * 2) * DETAIL, sy - 0.5 + (k % 2), "~", CREAM, x + FERRY.y);
}

function drawBeacons(paint, time) {
  if (time % 1.4 > 0.5) return;
  for (const tower of SKYLINE.filter((t) => t.beacon)) {
    const peak = highestPeak(tower.parts);
    paint.glyph(peak.sx, peak.sy - 1, "*", SALMON, Infinity);
  }
}

/* Draws traffic, steam, the ferry, and beacons into `screen`, whose top-left is (left, top). */
export function drawStreet(screen, left, top, time) {
  const paint = painter(screen, left, top);
  drawCars(paint, time);
  drawSteam(paint, time);
  drawFerry(paint, time);
  drawBeacons(paint, time);
}

const SKIN = ["#f2e6cc", "#d9b48f", "#a8785a"];

const BLACK = ["#1f1813", "#2b211a"];
const WHITE = ["#d8d8d0", "#ffffff"];

/*
 * The island's New Yorkers. Each walks back and forth along `route` (tile coordinates) and
 * says `lines` in turn when the player comes near. Looks are described in hero.js.
 */
const WALKERS = [
  {
    name: "PRIYA",
    route: [[5, 14.85], [37, 14.85]],
    speed: 1.9,
    offset: 0,
    look: { scale: 1.02, rim: "#ff6fa8", skin: SKIN[2], hair: "#1f1813", tunic: ["#d6457e", "#ff6fa8"], pants: ["#2b2b3a", "#3b3b52"], boots: WHITE, shorts: true, shortSleeves: true, hat: { kind: "headband", color: "#ffd23f" } },
    lines: ["Six miles round the reservoir!", "Can't stop, I'm on PR pace.", "On your left!"]
  },
  {
    name: "DANA",
    route: [[37, 13.15], [5, 13.15]],
    speed: 1.2,
    offset: 9,
    look: { scale: 1.05, rim: "#e0aa6a", skin: SKIN[0], hair: "#3b2b24", tunic: ["#b8864f", "#e0aa6a"], pants: ["#20243a", "#2e3452"], boots: BLACK, coat: true, carry: { kind: "briefcase", color: "#7a4a2a" } },
    lines: ["TAXI! ...ugh, off duty.", "Late for a 9am in Midtown.", "Walk faster, hon. It's New York."]
  },
  {
    name: "GARY",
    route: [[17.6, 17.6], [24.4, 17.6], [24.4, 22.4], [17.6, 22.4], [17.6, 17.6]],
    speed: 0.6,
    offset: 3,
    look: { scale: 1.1, rim: "#ffffff", skin: "#f0c9a8", hair: "#c9a86a", tunic: WHITE, pants: ["#9c8a5a", "#c2ad76"], boots: ["#5f4836", "#80634a"], shorts: true, shortSleeves: true, belt: "#5f4836", hat: { kind: "bucket", color: "#7fb3e0" }, carry: { kind: "camera", color: "#2b2b2b" } },
    lines: ["Which way to Times Square?", "Is this the REAL Memory Lane?", "Everybody here walks so fast!"]
  },
  {
    name: "VINNIE",
    route: [[20.5, 15.5], [20.5, 22]],
    speed: 0.6,
    offset: 2,
    look: { scale: 1.04, rim: "#d9b48f", skin: SKIN[1], hair: "#9a9a9a", tunic: ["#5a4636", "#7a5f48"], pants: ["#2b2b2b", "#3d3d3d"], boots: BLACK, coat: true, hat: { kind: "flatcap", color: "#8a8a8a" }, carry: { kind: "paper", color: "#e8e4d4" } },
    lines: ["Ayy, I'm walkin' here!", "Fuhgeddaboudit.", "Back in my day the subway took tokens."]
  },
  {
    name: "KEISHA",
    route: [[13.6, 20], [13.6, 30.5]],
    speed: 1.5,
    offset: 5,
    look: { scale: 1.02, rim: "#ffd23f", skin: SKIN[2], hair: "#1f1813", tunic: ["#d9a600", "#ffd23f"], pants: ["#2c3e50", "#3d5770"], boots: ["#e84a5f", "#ff6b7d"], hat: { kind: "beanie", color: "#e84a5f" }, carry: { kind: "bag", color: "#2b2b2b" } },
    lines: ["Package for 5th and Broadway.", "The L train is down. Again.", "Mail goes out from the Post Office, southeast."]
  },
  {
    name: "MARCO",
    route: [[25.5, 21.8], [32, 21.8], [32, 30.5]],
    speed: 1.2,
    offset: 1,
    look: { scale: 1.08, rim: "#ff5a4a", skin: SKIN[1], hair: "#2b211a", tunic: ["#c0392b", "#e74c3c"], pants: ["#2b2b3a", "#3b3b52"], boots: BLACK, shortSleeves: true, belt: "#1f1813", hat: { kind: "cap", color: "#ffffff" }, carry: { kind: "box", color: "#e6c28a" } },
    lines: ["Large pie for the third floor!", "Dollar slice? It's a buck fifty now, pal.", "You fold it. That's how you eat it."]
  },
  {
    name: "TONY",
    route: [[19, 31], [24, 31]],
    speed: 0.8,
    offset: 4,
    look: { scale: 1.15, rim: "#ff8c1a", skin: SKIN[1], hair: "#2b211a", tunic: ["#e06c00", "#ff8c1a"], pants: ["#2f5d8a", "#4a7fb5"], boots: ["#6b4a2a", "#8a6136"], belt: "#6b4a2a", hat: { kind: "hardhat", color: "#ffd23f" } },
    lines: ["Watch the scaffolding, boss.", "This block's been under construction since '09.", "Eric's Workshop is east. Real nice builds."]
  },
  {
    name: "LUIS",
    route: [[18, 20], [24, 20]],
    speed: 0.7,
    offset: 7,
    look: { scale: 1.06, rim: "#b07bd8", skin: SKIN[1], hair: "#1f1813", tunic: ["#6a3fa0", "#8e5cd1"], pants: ["#3a3a3a", "#505050"], boots: WHITE, carry: { kind: "cup", color: "#ffffff" } },
    lines: ["Bacon, egg, and cheese. Salt, pepper, ketchup.", "The bodega cat says hi.", "Read the sign by the plaza, it's a good start."]
  }
];

function routeLength(route) {
  let total = 0;
  for (let i = 1; i < route.length; i++) total += Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]);
  return total;
}

/* Position and heading `distance` tiles along a route. */
function alongRoute(route, distance) {
  let left = distance;
  for (let i = 1; i < route.length; i++) {
    const [x0, y0] = route[i - 1];
    const dx = route[i][0] - x0;
    const dy = route[i][1] - y0;
    const length = Math.hypot(dx, dy);
    if (left <= length || i === route.length - 1) {
      const t = Math.min(1, left / length);
      return { x: x0 + dx * t, y: y0 + dy * t, dx: dx / length, dy: dy / length };
    }
    left -= length;
  }
  throw new Error("Route needs at least two points");
}

/* Every pedestrian's spot, name, look, lines, and walk-cycle state at `time`. */
export function pedestrians(time) {
  return WALKERS.map((walker) => {
    const travelled = time * walker.speed + walker.offset;
    const { at, direction } = pingPong(travelled, routeLength(walker.route));
    const { x, y, dx, dy } = alongRoute(walker.route, at);
    const facing = Math.atan2((dx + dy) * direction, (dx - dy) * direction);
    const hero = { facing, phase: (travelled / STRIDE) * Math.PI * 2, walk: 1 };
    return { x, y, name: walker.name, look: walker.look, lines: walker.lines, hero };
  });
}
