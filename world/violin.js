/*
 * The violin on The Stage. Eight keys play a D major scale with a bowed synth voice, and
 * each note sends a glyph floating up from the instrument. Held keys sustain; taps play a
 * short note.
 */
import { bowedNote } from "./audio.js";
import { drawOutlined } from "./hero.js";
import { DETAIL } from "./scene.js";
import { blank, putText } from "./screen.js";
import { BACKGROUND } from "./shading.js";
import { COLOR, drawBottomPanel } from "./ui.js";

const NOTES = [
  { key: "a", digit: "1", name: "D", frequency: 293.66 },
  { key: "s", digit: "2", name: "E", frequency: 329.63 },
  { key: "d", digit: "3", name: "F#", frequency: 369.99 },
  { key: "f", digit: "4", name: "G", frequency: 392.0 },
  { key: "g", digit: "5", name: "A", frequency: 440.0 },
  { key: "h", digit: "6", name: "B", frequency: 493.88 },
  { key: "j", digit: "7", name: "C#", frequency: 554.37 },
  { key: "k", digit: "8", name: "D", frequency: 587.33 }
];
const TAP_LENGTH = 0.45;
const NOTE_LIFE = 2.2;
const NOTE_GLYPHS = "dbJ";
const NOTE_COLORS = ["#f08a7e", "#f6c48a", "#e2e6cf"];
const PANEL_WIDTH = 50;
const KEY_SPACING = 5;

const noteIndex = (key) => NOTES.findIndex((note) => note.key === key || note.digit === key);

export function createViolin() {
  /* index -> { voice, until }, where `until` is null while a key is held down */
  const voices = new Map();
  const floating = [];
  let clock = 0;
  let bowPhase = 0;

  function start(index, until) {
    voices.get(index)?.voice.stop();
    voices.set(index, { voice: bowedNote(NOTES[index].frequency), until });
    floating.push({ age: 0, drift: Math.random() * 2 - 1, ch: NOTE_GLYPHS[index % NOTE_GLYPHS.length], color: NOTE_COLORS[index % NOTE_COLORS.length] });
  }

  function release(index) {
    voices.get(index)?.voice.stop();
    voices.delete(index);
  }

  return {
    pose() {
      return { kind: "violin", bow: Math.sin(bowPhase) };
    },

    update(dt) {
      clock += dt;
      if (voices.size > 0) bowPhase += dt * 3.2;
      for (const [index, { until }] of voices) {
        if (until !== null && clock >= until) release(index);
      }
      for (const note of floating) note.age += dt;
      while (floating.length > 0 && floating[0].age > NOTE_LIFE) floating.shift();
    },

    act() {},

    tap(index) {
      start(index, clock + TAP_LENGTH);
    },

    /* Returns true when the key is one of the violin's notes. Repeats keep the held note going. */
    keyDown(key) {
      const index = noteIndex(key);
      if (index < 0) return false;
      if (!voices.has(index)) start(index, null);
      return true;
    },

    keyUp(key) {
      const index = noteIndex(key);
      if (voices.get(index)?.until === null) release(index);
    },

    drawWorld(ctx, view) {
      const { anchorX, anchorY, cellW, cellH } = view;
      const colPx = cellW * DETAIL;
      const rowPx = cellH * DETAIL;
      const originX = anchorX + 1.5 * colPx;
      const originY = anchorY - 6.8 * rowPx;
      ctx.save();
      for (const note of floating) {
        ctx.globalAlpha = 1 - note.age / NOTE_LIFE;
        const x = originX + note.drift * note.age * 2 * colPx + Math.sin(note.age * 4) * 0.6 * colPx;
        const y = originY - note.age * 2.2 * rowPx;
        drawOutlined(ctx, note.ch, x, y, note.color, cellW, cellH);
      }
      ctx.restore();
    },

    drawUi(screen) {
      const { col, row, width, close } = drawBottomPanel(screen, PANEL_WIDTH, 8, "THE STAGE");
      const hitboxes = [close];
      putText(screen, col + 2, row + 1, "PLAY: A S D F G H J K  (or 1-8)".slice(0, width - 4), COLOR.meta);
      const keysLeft = col + Math.floor((width - KEY_SPACING * NOTES.length) / 2) + 1;
      NOTES.forEach((note, i) => {
        const left = keysLeft + i * KEY_SPACING;
        const active = voices.has(i);
        if (active) blank(screen, left, row + 3, 3, 1, COLOR.title);
        putText(screen, left, row + 3, `[${note.key.toUpperCase()}]`, active ? BACKGROUND : COLOR.link);
        putText(screen, left + 1, row + 4, note.name, COLOR.text);
        for (const r of [row + 3, row + 4]) hitboxes.push({ row: r, col0: left, col1: left + 3, action: { type: "game", value: i } });
      });
      putText(screen, col + 2, row + 6, "Try: A A G G H H G   [ESC] leave".slice(0, width - 4), COLOR.meta);
      return hitboxes;
    },

    stop() {
      for (const index of [...voices.keys()]) release(index);
    }
  };
}
