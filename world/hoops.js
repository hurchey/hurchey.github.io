/*
 * Free throws at The Court. A power marker sweeps back and forth and releasing near the
 * middle sinks the shot. Ball offsets are kept in base rows and turned into pixels at draw
 * time, so a resize mid-shot keeps the ball on its path.
 */
import { blip, hiss } from "./audio.js";
import { ballHoldPoint, drawOutlined } from "./hero.js";
import { DETAIL } from "./scene.js";
import { blank, putText } from "./screen.js";
import { COLOR, banner, drawBottomPanel } from "./ui.js";

const SWEEP_SPEED = 2.4;
const SWISH_ZONE = 0.06;
const RIM_ZONE = 0.14;
const RISE_TIME = 0.18;
const FLIGHT_TIME = 0.9;
const LOOSE_TIME = 1.6;
const ARC_ROWS = 5;
const GRAVITY = 40;
const CALLOUT_TIME = 1.3;
const BALL = "#ef8a4c";
const PANEL_WIDTH = 52;

/* `end` is where the flight finishes, in rows from the rim center. */
function judge(meter) {
  const miss = meter - 0.5;
  const error = Math.abs(miss);
  const side = Math.sign(miss);
  if (error < SWISH_ZONE) return { made: true, call: "Swish!", end: { x: 0, y: 0 }, bounce: { x: 0, y: 3 } };
  if (error < RIM_ZONE && Math.random() < 0.5) return { made: true, call: "Buckets!", end: { x: side * 0.5, y: -0.2 }, bounce: { x: 0, y: 2 } };
  if (error < RIM_ZONE) return { made: false, call: "Clank!", end: { x: side * 0.9, y: 0 }, bounce: { x: side * 4, y: -6 } };
  if (miss < 0) return { made: false, call: "Airball", end: { x: -1.5, y: 3 }, bounce: { x: -1, y: 2 } };
  return { made: false, call: "Off the glass", end: { x: 1.2, y: -1.6 }, bounce: { x: 3, y: -2 } };
}

function playShotSound(shot) {
  if (shot.call === "Swish!") hiss(0.4, 3200);
  else if (shot.call === "Buckets!") {
    blip(820, 0.1, "square", 0.06);
    hiss(0.3, 2800);
  } else if (shot.call === "Clank!") blip(900, 0.15, "square", 0.08);
  else if (shot.call === "Off the glass") blip(240, 0.12);
}

/* `feet` and `hoop` are in world-screen cells; see HOOP in scene.js. */
export function createHoops(hero, feet, hoop) {
  const stats = { made: 0, taken: 0, streak: 0, best: 0 };
  const floor = (hoop.floorSy - hoop.rim.sy) / DETAIL;
  let phase = "aim";
  let clock = 0;
  let phaseTime = 0;
  let meter = 0;
  let lift = 0;
  let shot = null;
  let ball = null;
  let callout = null;

  function finishFlight() {
    stats.taken += 1;
    stats.streak = shot.made ? stats.streak + 1 : 0;
    stats.made += shot.made ? 1 : 0;
    stats.best = Math.max(stats.best, stats.streak);
    const linsanity = shot.made && stats.streak % 3 === 0;
    callout = { text: linsanity ? "Linsanity!" : shot.call, age: 0 };
    ball = { ...shot.end, vx: shot.bounce.x, vy: shot.bounce.y };
    playShotSound(shot);
  }

  function updateBall(dt) {
    ball.vy += GRAVITY * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    if (ball.y < floor) return;
    ball.y = floor;
    if (ball.vy > 4) blip(110, 0.08, "sine", 0.25);
    ball.vy *= -0.55;
    ball.vx *= 0.8;
  }

  function shoot() {
    if (phase !== "aim") return;
    shot = judge(meter);
    phase = "rise";
    phaseTime = 0;
  }

  function rimPixel(view) {
    return view.toPixel(hoop.rim.sx, hoop.rim.sy);
  }

  function ballPixel(view) {
    const { anchorX, anchorY, cellH } = view;
    const rowPx = cellH * DETAIL;
    switch (phase) {
      case "aim":
      case "rise": {
        const hold = ballHoldPoint(hero, lift, rowPx);
        return { x: anchorX + hold.x, y: anchorY + hold.y };
      }
      case "flight": {
        const hold = ballHoldPoint(hero, 1, rowPx);
        const rim = rimPixel(view);
        const t = phaseTime / FLIGHT_TIME;
        const startX = anchorX + hold.x;
        const startY = anchorY + hold.y;
        const endX = rim.x + shot.end.x * rowPx;
        const endY = rim.y + shot.end.y * rowPx;
        return { x: startX + (endX - startX) * t, y: startY + (endY - startY) * t - ARC_ROWS * rowPx * 4 * t * (1 - t) };
      }
      case "loose": {
        const rim = rimPixel(view);
        return { x: rim.x + ball.x * rowPx, y: rim.y + ball.y * rowPx };
      }
      default:
        throw new Error(`Unknown phase: ${phase}`);
    }
  }

  function drawMeter(screen, col, row, width) {
    const track = width - 2;
    putText(screen, col, row, "[", COLOR.border);
    putText(screen, col + track + 1, row, "]", COLOR.border);
    for (let i = 0; i < track; i++) {
      const error = Math.abs(i / (track - 1) - 0.5);
      const [ch, color] = error < SWISH_ZONE ? ["#", COLOR.title] : error < RIM_ZONE ? ["=", COLOR.link] : ["-", COLOR.dim];
      putText(screen, col + 1 + i, row, ch, color);
    }
    const marker = col + 1 + Math.round(meter * (track - 1));
    putText(screen, marker, row, "|", COLOR.text);
    putText(screen, marker, row + 1, "^", COLOR.text);
  }

  return {
    pose() {
      return phase === "loose" ? null : { kind: "shoot", lift };
    },

    update(dt) {
      clock += dt;
      phaseTime += dt;
      if (callout) callout.age += dt;
      if (callout?.age > CALLOUT_TIME) callout = null;
      switch (phase) {
        case "aim":
          meter = (1 - Math.cos(clock * SWEEP_SPEED)) / 2;
          lift += (0.25 - lift) * Math.min(1, dt * 10);
          return;
        case "rise":
          lift = 0.25 + 0.75 * Math.min(1, phaseTime / RISE_TIME);
          if (phaseTime < RISE_TIME) return;
          phase = "flight";
          phaseTime = 0;
          return;
        case "flight":
          if (phaseTime < FLIGHT_TIME) return;
          finishFlight();
          phase = "loose";
          phaseTime = 0;
          return;
        case "loose":
          updateBall(dt);
          if (phaseTime < LOOSE_TIME) return;
          phase = "aim";
          phaseTime = 0;
          lift = 0;
          return;
        default:
          throw new Error(`Unknown phase: ${phase}`);
      }
    },

    act: shoot,
    tap: shoot,

    keyDown() {
      return false;
    },

    keyUp() {},

    drawWorld(ctx, view) {
      const { x, y } = ballPixel(view);
      drawOutlined(ctx, "@", x, y, BALL, view.cellW, view.cellH);
    },

    drawUi(screen) {
      const { col, row, width, close } = drawBottomPanel(screen, PANEL_WIDTH, 8, "THE COURT");
      const hitboxes = [close];
      putText(screen, col + 2, row + 1, "SHOT POWER", COLOR.meta);
      drawMeter(screen, col + 2, row + 2, width - 4);
      hitboxes.push({ row: row + 2, col0: col + 1, col1: col + width - 1, action: { type: "game", value: null } });
      putText(screen, col + 2, row + 4, `MADE ${stats.made}/${stats.taken}   STREAK ${stats.streak}   BEST ${stats.best}`, COLOR.text);
      putText(screen, col + 2, row + 6, "[E] shoot on the ###   [ESC] leave".slice(0, width - 4), COLOR.meta);
      if (callout) {
        const art = banner(callout.text, screen.cols - 4);
        const artWidth = Math.max(...art.map((line) => line.length));
        const left = Math.floor((screen.cols - artWidth) / 2);
        blank(screen, left - 1, 2, artWidth + 2, art.length);
        art.forEach((line, i) => putText(screen, left, 2 + i, line, callout.text === "Linsanity!" ? COLOR.link : COLOR.title));
      }
      return hitboxes;
    },

    stop() {}
  };
}
