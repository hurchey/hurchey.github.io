/*
 * The island: terrain, buildings, props, and collision.
 * World coordinates are tiles. +x runs down-right on screen, +y runs down-left.
 * All rects are half-open: [x0, x1) x [y0, y1). Heights are in screen rows.
 */
import { hash } from "./shading.js";

const WORLD_SIZE = 44;
export const SPAWN = { x: 21.5, y: 20.5 };

const AREAS = [
  ["road", 4, 13, 39, 15],
  ["road", 20, 15, 22, 17],
  ["plaza", 17, 17, 25, 23],
  ["road", 13, 19, 17, 21],
  ["road", 13, 21, 15, 31],
  ["road", 25, 21, 33, 23],
  ["road", 31, 23, 33, 32],
  ["road", 28, 30, 31, 32],
  ["road", 20, 23, 22, 26],
  ["court", 18, 26, 25, 32],
  ["stage", 10, 31, 16, 34]
];

/*
 * A box covers tiles [x0, x0 + w) x [y0, y0 + d) and rises `h` rows from `z0` (0 on the
 * ground, higher for setbacks and cantilevers). Its `roof` is "flat" | "garden" | "gable"; a
 * gable's ridge runs along `ridge` ("x" | "y") and rises `peak` rows above the walls.
 * "left" is the face on the y = y1 side, "right" is the face on the x = x1 side.
 */
function box(part) {
  return { type: "box", z0: 0, ...part, x1: part.x0 + part.w, y1: part.y0 + part.d };
}

/*
 * A cylinder of radius `r` tiles centered on (cx, cy) with a "dome", "cone", or "flat" cap
 * rising `capRise` rows. `stilts` stands it on legs down to that height, like a water tower.
 * Facades wrap around it, so `w` and `d` are the visible half of its circumference.
 */
function cylinder(part) {
  const { cx, cy, r } = part;
  return { type: "cylinder", z0: 0, ...part, x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r, w: Math.PI * r, d: Math.PI * r };
}

function waterTower(cx, cy, roof) {
  return cylinder({ cx, cy, r: 0.6, z0: roof + 3, h: 4, wall: "barrel", cap: "cone", capRise: 3, capMaterial: "wood", stilts: roof });
}

/* Each block of a cantilevered stack shifts off the one below it. */
const JENGA_SHIFTS = [
  [0, 0],
  [0.4, -0.3],
  [-0.3, 0.4],
  [0.5, -0.2],
  [-0.4, 0.3],
  [0.2, -0.4]
];

/*
 * The NYC-style skyline behind Memory Lane and along the east shore. These towers have no
 * door or page; `beacon` blinks an aviation light on top of the highest part.
 */
export const SKYLINE = [
  {
    id: "deco",
    parts: [
      box({ x0: 8, y0: 4, w: 2, d: 3, h: 34, wall: "deco", roof: "flat" }),
      box({ x0: 8.3, y0: 4.3, w: 1.4, d: 2.4, z0: 34, h: 8, wall: "deco", roof: "flat" }),
      cylinder({ cx: 9, cy: 5.5, r: 0.65, z0: 42, h: 2, wall: "deco", cap: "cone", capRise: 18, capMaterial: "glow" })
    ]
  },
  {
    id: "setback",
    parts: [
      box({ x0: 11, y0: 4, w: 3, d: 3, h: 22, wall: "curtain", roof: "flat" }),
      box({ x0: 11.5, y0: 4.5, w: 2, d: 2, z0: 22, h: 18, wall: "curtain", roof: "flat" }),
      box({ x0: 12, y0: 5, w: 1, d: 1, z0: 40, h: 12, wall: "curtain", roof: "flat" }),
      cylinder({ cx: 12.5, cy: 5.5, r: 0.12, z0: 52, h: 16, wall: "curtain", cap: "flat" })
    ],
    beacon: true
  },
  {
    id: "jenga",
    parts: JENGA_SHIFTS.map(([dx, dy], i) => box({ x0: 15 + dx, y0: 4.25 + dy, w: 2, d: 2.5, z0: i * 8, h: 8, wall: "balcony", roof: "flat" }))
  },
  {
    id: "pencil",
    parts: [box({ x0: 18.5, y0: 4.5, w: 1.5, d: 1.5, h: 84, wall: "grid", roof: "flat" })],
    beacon: true
  },
  {
    id: "rings",
    parts: [
      cylinder({ cx: 22.5, cy: 5.5, r: 1.5, h: 28, wall: "curtain", cap: "flat" }),
      cylinder({ cx: 22.5, cy: 5.5, r: 1.15, z0: 28, h: 18, wall: "curtain", cap: "flat" }),
      cylinder({ cx: 22.5, cy: 5.5, r: 0.8, z0: 46, h: 14, wall: "curtain", cap: "dome", capRise: 3, capMaterial: "glass" })
    ],
    beacon: true
  },
  {
    id: "edge",
    parts: [
      box({ x0: 25, y0: 4, w: 3, d: 3, h: 26, wall: "curtain", roof: "flat" }),
      box({ x0: 25.5, y0: 4.5, w: 2, d: 2, z0: 26, h: 12, wall: "curtain", roof: "garden" }),
      box({ x0: 27.5, y0: 5, w: 1.6, d: 1, z0: 34, h: 2, wall: "curtain", roof: "flat" })
    ]
  },
  {
    id: "loft",
    parts: [box({ x0: 29, y0: 4, w: 3, d: 3, h: 18, wall: "brick", roof: "flat" }), waterTower(30.5, 5.5, 18)]
  },
  {
    id: "east-loft",
    parts: [box({ x0: 37, y0: 9, w: 2, d: 3, h: 16, wall: "brick", roof: "flat" }), waterTower(38, 10.5, 16)]
  },
  {
    id: "vanderbilt",
    parts: [
      box({ x0: 38.6, y0: 15, w: 1.8, d: 1.8, h: 30, wall: "curtain", roof: "flat" }),
      box({ x0: 38.9, y0: 15.3, w: 1.2, d: 1.2, z0: 30, h: 20, wall: "curtain", roof: "flat" }),
      box({ x0: 39.2, y0: 15.6, w: 0.6, d: 0.6, z0: 50, h: 12, wall: "curtain", roof: "flat" }),
      cylinder({ cx: 39.5, cy: 15.9, r: 0.1, z0: 62, h: 10, wall: "curtain", cap: "flat" })
    ],
    beacon: true
  },
  {
    id: "brownstones",
    parts: [
      box({ x0: 37, y0: 19, w: 2, d: 1, h: 12, wall: "brownstone", roof: "flat" }),
      box({ x0: 37, y0: 20, w: 2, d: 1, h: 13, wall: "brownstone", roof: "flat" }),
      box({ x0: 37, y0: 21, w: 2, d: 1, h: 11, wall: "brownstone", roof: "flat" })
    ]
  }
];

/*
 * Each building is a group of parts; exactly one part has a door.
 * `tag` is the short line under a place's name plate. `wall` names a facade in scene.js.
 * `door.at` counts tiles from the face's left end on screen; cylinders use face "left".
 */
export const BUILDINGS = [
  {
    id: "brandeis",
    name: "BRANDEIS U",
    tag: "education",
    parts: [
      box({ x0: 5, y0: 8, w: 2, d: 5, h: 20, wall: "ivy", roof: "flat" }),
      box({ x0: 7, y0: 7, w: 3, d: 6, h: 32, wall: "ivy", roof: "flat", door: { face: "left", at: 1 } }),
      box({ x0: 10, y0: 8, w: 2, d: 5, h: 20, wall: "ivy", roof: "flat" })
    ]
  },
  {
    id: "genpulse",
    name: "GENPULSE",
    tag: "work history",
    parts: [cylinder({ cx: 15, cy: 10.5, r: 2, h: 26, wall: "clinic", cap: "dome", capMaterial: "stone", door: { face: "left", at: 2 } })]
  },
  {
    id: "gain",
    name: "GAIN",
    tag: "work history",
    parts: [
      box({ x0: 19, y0: 10, w: 4, d: 3, h: 10, wall: "brick", roof: "flat", door: { face: "left", at: 2 } }),
      box({ x0: 19, y0: 8, w: 4, d: 3, h: 28, wall: "media", roof: "flat" })
    ]
  },
  {
    id: "kairo",
    name: "KAIRO",
    tag: "co-founder",
    parts: [
      box({ x0: 25, y0: 8, w: 4, d: 5, h: 12, wall: "arc", roof: "flat", door: { face: "left", at: 2 } }),
      box({ x0: 25, y0: 8, w: 4, d: 3, h: 24, wall: "arc", roof: "flat" }),
      box({ x0: 26, y0: 8, w: 3, d: 2, h: 36, wall: "arc", roof: "flat" })
    ]
  },
  {
    id: "theron",
    name: "THERON",
    tag: "current role",
    parts: [
      box({ x0: 31, y0: 9, w: 6, d: 4, h: 14, wall: "armor", roof: "flat", door: { face: "left", at: 3 } }),
      box({ x0: 33, y0: 6, w: 3, d: 3, h: 40, wall: "armor", roof: "flat" })
    ]
  },
  {
    id: "home",
    name: "ERIC'S HOUSE",
    tag: "about me",
    parts: [box({ x0: 8, y0: 18, w: 5, d: 5, h: 10, wall: "cottage", roof: "gable", ridge: "x", peak: 8, door: { face: "right", at: 2 } })]
  },
  {
    id: "skills",
    name: "SKILLS LIBRARY",
    tag: "tech stack",
    parts: [
      box({ x0: 8, y0: 25, w: 5, d: 4, h: 16, wall: "library", roof: "flat", door: { face: "right", at: 1 } }),
      cylinder({ cx: 9.6, cy: 26.6, r: 1.5, h: 26, wall: "library", cap: "dome", capMaterial: "glass" })
    ]
  },
  {
    id: "workshop",
    name: "PROJECT WORKSHOP",
    tag: "projects",
    parts: [
      box({ x0: 29, y0: 17, w: 6, d: 4, h: 14, wall: "factory", roof: "flat", door: { face: "left", at: 3 } }),
      cylinder({ cx: 34.2, cy: 17.8, r: 0.55, h: 30, wall: "brick", cap: "flat" })
    ]
  },
  {
    id: "post",
    name: "POST OFFICE",
    tag: "contact",
    parts: [box({ x0: 27, y0: 26, w: 4, d: 4, h: 10, wall: "airmail", roof: "gable", ridge: "y", peak: 8, door: { face: "left", at: 2 } })]
  }
];

export const PARTS = [...BUILDINGS, ...SKYLINE].flatMap((building) => building.parts);

/* Street lamps along Memory Lane, the plaza corners, and the side roads, in tile coordinates. */
export const LAMPS = [
  [7.5, 15.3],
  [13.5, 15.3],
  [25.5, 15.3],
  [31.5, 15.3],
  [36.5, 15.3],
  [17.3, 17.3],
  [24.7, 17.3],
  [17.3, 22.7],
  [24.7, 22.7],
  [15.3, 23.5],
  [15.3, 29.5],
  [27.5, 23.3]
];

/* Manholes that let off steam, in tile coordinates on the roads. */
export const VENTS = [
  [10.5, 14],
  [23.5, 13.8],
  [29.5, 22],
  [14, 25]
];

export function doorPart(building) {
  return building.parts.find((part) => part.door);
}

/* Angle around a cylinder at arc position `u`; arcs run left to right across its front. */
export function cylinderAngle(part, u) {
  return (3 * Math.PI) / 4 - u / part.r;
}

/* Prop art is drawn for DETAIL 1.5: about 1.5 cells for every base cell. */
const SIGN_ART = [
  " .-----------------------.",
  " | .-------------------. |",
  " | |                   | |",
  " | |    WELCOME  TO    | |",
  " | |   ASCII  ISLAND   | |",
  " | |                   | |",
  " | |  >>   README  <<  | |",
  " | |                   | |",
  " | '-------------------' |",
  " '-----------------------'",
  "       ||         ||",
  "       ||         ||",
  "       ||         ||",
  "     __||_________||__"
];

const BILLBOARD_ART = [
  ".--------------------------------.",
  "| .----------------------------. |",
  "| |                            | |",
  "| |     W H A T ' S   N E W    | |",
  "| |                            | |",
  "| |      >>    2026    <<      | |",
  "| |                            | |",
  "| |    BUILDING  NOW . . .     | |",
  "| |                            | |",
  "| '----------------------------' |",
  "'--------------------------------'",
  "   ||                        ||",
  "   ||                        ||",
  "   ||                        ||",
  "   ||                        ||",
  "  _||_                      _||_"
];

const MONUMENT_ART = [
  "        /\\",
  "       /  \\",
  "      / /\\ \\",
  "     /______\\",
  "     |      |",
  "     | MEMO |",
  "     |  RY  |",
  "     | LANE |",
  "     |      |",
  "     | <--> |",
  "     |      |",
  "     |      |",
  "     |      |",
  "   __|______|__",
  "  /____________\\",
  " /______________\\"
];

const HOOP_ART = [
  " .--------------------.",
  " |                    |",
  " |      .------.      |",
  " |      |      |      |",
  " |      |      |      |",
  " '------|______|------'",
  "        ========",
  "         \\####/",
  "          \\##/",
  "           ##",
  "           ||",
  "           ||",
  "           ||",
  "           ||",
  "           ||",
  "           ||",
  "       ____||____"
];

const VIOLIN_ART = [
  "         @",
  "         |",
  "        |=|",
  "        |=|",
  "        |=|",
  "        |=|",
  "     .--|=|--.",
  "    /   |=|   \\",
  "   (    |=|    )",
  "    )   |=|   (",
  "   /    |=|    \\",
  "  (     |=|     )",
  "  (     |=|     )",
  "   \\    '-'    /",
  "    '---------'"
];

/*
 * `material` shades the structure; letters and digits are always drawn as bright ink.
 * `accents` maps specific glyphs to another material. The top `solidRows` rows of the art
 * are opaque between their outer edges, so the ground can't show through a panel's face.
 */
export const PROPS = [
  { id: "welcome", name: "WELCOME", tag: "start here", x: 19, y: 18, spot: [19, 19], art: SIGN_ART, solidRows: 10, material: "wood", accents: {} },
  { id: "now", name: "WHAT'S NEW", tag: "right now", x: 23, y: 18, spot: [23, 19], art: BILLBOARD_ART, solidRows: 11, material: "wood", accents: { ">": "accent", "<": "accent" } },
  { id: "story", name: "MY STORY", tag: "timeline", x: 19, y: 15, spot: [20, 15], art: MONUMENT_ART, solidRows: MONUMENT_ART.length, material: "stone", accents: { "<": "accent", ">": "accent", "-": "accent" } },
  { id: "court", name: "THE COURT", tag: "shoot hoops", x: 21, y: 26, spot: [21, 27], art: HOOP_ART, solidRows: 6, material: "stone", accents: { "=": "accent", "#": "ink" } },
  { id: "stage", name: "THE STAGE", tag: "play violin", x: 13, y: 32, spot: [13, 33], art: VIOLIN_ART, solidRows: VIOLIN_ART.length, material: "wood", accents: { "=": "ink", "@": "wood" } }
];

function doorSpot({ x0, x1, y1, door }) {
  switch (door.face) {
    case "left":
      return [x0 + door.at, y1];
    case "right":
      return [x1, y1 - 1 - door.at];
    default:
      throw new Error(`Unknown door face: ${door.face}`);
  }
}

/* The tile just outside a cylinder's door. */
function cylinderDoorSpot(part) {
  const angle = cylinderAngle(part, part.door.at + 0.5);
  const reach = part.r + 0.9;
  return [Math.floor(part.cx + reach * Math.cos(angle)), Math.floor(part.cy + reach * Math.sin(angle))];
}

const TOUR = ["welcome", "story", "brandeis", "genpulse", "gain", "kairo", "theron", "now", "workshop", "skills", "home", "court", "stage", "post"];

const PLACES = [
  ...BUILDINGS.map((building) => {
    const part = doorPart(building);
    return { id: building.id, name: building.name, spot: part.type === "cylinder" ? cylinderDoorSpot(part) : doorSpot(part) };
  }),
  ...PROPS.map((prop) => ({ id: prop.id, name: prop.name, spot: prop.spot }))
];

export const LOCATIONS = TOUR.map((id) => PLACES.find((place) => place.id === id));

function islandTerrain(x, y) {
  const nx = (x + 0.5 - 22) / 19;
  const ny = (y + 0.5 - 20) / 17;
  const r = nx ** 4 + ny ** 4 + 0.08 * Math.sin(x * 1.3) * Math.cos(y * 1.1);
  if (r >= 1) return "water";
  return r > 0.72 ? "sand" : "grass";
}

const terrain = [];
const solid = [];
for (let y = 0; y < WORLD_SIZE; y++) {
  for (let x = 0; x < WORLD_SIZE; x++) {
    const area = AREAS.findLast(([, x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1);
    terrain.push(area ? area[0] : islandTerrain(x, y));
    solid.push(terrain.at(-1) === "water");
  }
}

const index = (x, y) => y * WORLD_SIZE + x;
const inWorld = (x, y) => x >= 0 && y >= 0 && x < WORLD_SIZE && y < WORLD_SIZE;

for (const part of PARTS.filter((p) => p.z0 === 0)) {
  for (let y = Math.floor(part.y0); y < Math.ceil(part.y1); y++) {
    for (let x = Math.floor(part.x0); x < Math.ceil(part.x1); x++) {
      const inside = part.type === "box" || Math.hypot(x + 0.5 - part.cx, y + 0.5 - part.cy) < part.r + 0.25;
      if (inside) solid[index(x, y)] = true;
    }
  }
}
for (const { x, y } of PROPS) solid[index(x, y)] = true;

function isOpenGrass(x, y) {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const i = index(x + dx, y + dy);
      if (!inWorld(x + dx, y + dy) || terrain[i] !== "grass" || solid[i]) return false;
    }
  }
  return true;
}

/* `kind` is "round" | "pine"; `size` scales the canopy. */
export const TREES = [];
for (let y = 0; y < WORLD_SIZE; y++) {
  for (let x = 0; x < WORLD_SIZE; x++) {
    if (hash(x, y) >= 0.12 || !isOpenGrass(x, y)) continue;
    TREES.push({ x, y, kind: hash(y, x) < 0.4 ? "pine" : "round", size: 0.85 + hash(x + 7, y + 3) * 0.45 });
  }
}
for (const { x, y } of TREES) solid[index(x, y)] = true;

export const LAND_TILES = [];
for (let y = 0; y < WORLD_SIZE; y++) {
  for (let x = 0; x < WORLD_SIZE; x++) {
    if (terrain[index(x, y)] !== "water") LAND_TILES.push([x, y]);
  }
}

export function terrainAt(x, y) {
  return inWorld(x, y) ? terrain[index(x, y)] : "water";
}

export function isSolid(x, y) {
  return !inWorld(x, y) || solid[index(x, y)];
}
