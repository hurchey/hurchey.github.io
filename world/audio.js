/*
 * Tiny synthesized sounds. The AudioContext is created on first use, which always happens
 * inside a key press or tap, so browsers allow it to play.
 */

let context = null;

function audioContext() {
  context ??= new AudioContext();
  if (context.state === "suspended") context.resume();
  return context;
}

/* A short pitched blip that fades out, for rim clanks and ball bounces. */
export function blip(frequency, duration, type = "triangle", volume = 0.15) {
  const ctx = audioContext();
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, now);
  osc.frequency.exponentialRampToValueAtTime(frequency * 0.7, now + duration);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration);
}

/* Band-passed noise, for the net swish. */
export function hiss(duration, frequency, volume = 0.25) {
  const ctx = audioContext();
  const now = ctx.currentTime;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = frequency;
  filter.Q.value = 0.8;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(now);
}

/* A bowed-string voice: two detuned saws through a soft filter with delayed vibrato. */
export function bowedNote(frequency) {
  const ctx = audioContext();
  const now = ctx.currentTime;
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, now);
  out.gain.linearRampToValueAtTime(0.14, now + 0.09);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 2400;
  filter.Q.value = 1.5;
  const vibrato = ctx.createOscillator();
  vibrato.frequency.value = 5.6;
  const depth = ctx.createGain();
  depth.gain.setValueAtTime(0, now);
  depth.gain.linearRampToValueAtTime(frequency * 0.012, now + 0.35);
  vibrato.connect(depth);
  const strings = [-5, 5].map((cents) => {
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = frequency;
    osc.detune.value = cents;
    depth.connect(osc.frequency);
    osc.connect(filter);
    return osc;
  });
  filter.connect(out).connect(ctx.destination);
  const oscillators = [...strings, vibrato];
  oscillators.forEach((osc) => osc.start(now));
  return {
    stop() {
      const t = ctx.currentTime;
      out.gain.cancelScheduledValues(t);
      out.gain.setValueAtTime(out.gain.value, t);
      out.gain.linearRampToValueAtTime(0, t + 0.25);
      oscillators.forEach((osc) => osc.stop(t + 0.3));
    }
  };
}
