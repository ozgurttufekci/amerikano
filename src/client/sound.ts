/**
 * Sound effects, synthesised with the Web Audio API so that there are no
 * audio files to load. Nothing plays until the player has touched the page
 * (browsers require that) or when sound is switched off.
 */

import { usePrefs } from './prefs';

export type SoundName =
  'card' | 'deal' | 'turn' | 'meld' | 'steal' | 'win' | 'lose' | 'error' | 'tick';

let context: AudioContext | null = null;
let unlocked = false;

function audio(): AudioContext | null {
  if (!unlocked) return null;
  if (!context) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    context = new Ctor();
  }
  if (context.state === 'suspended') void context.resume();
  return context;
}

/** Call once; the first tap or key press allows sound. */
export function unlockSoundOnFirstGesture(): void {
  const unlock = (): void => {
    unlocked = true;
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}

function tone(
  ctx: AudioContext,
  freq: number,
  start: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'sine',
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const t0 = ctx.currentTime + start;
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(volume, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

/** A short burst of filtered noise: the flick of a card. */
function flick(ctx: AudioContext, start: number, volume: number, freq = 2400): void {
  const length = Math.floor(ctx.sampleRate * 0.07);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = 0.8;
  const gain = ctx.createGain();
  gain.gain.value = volume;
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(ctx.currentTime + start);
}

export function play(name: SoundName): void {
  if (!usePrefs.getState().sound) return;
  const ctx = audio();
  if (!ctx) return;
  switch (name) {
    case 'card':
      flick(ctx, 0, 0.5);
      break;
    case 'deal':
      for (let i = 0; i < 5; i++) flick(ctx, i * 0.07, 0.35, 2000 + i * 150);
      break;
    case 'turn':
      tone(ctx, 660, 0, 0.18, 0.12);
      tone(ctx, 880, 0.12, 0.28, 0.12);
      break;
    case 'meld':
      flick(ctx, 0, 0.4, 1600);
      tone(ctx, 523, 0.02, 0.2, 0.08, 'triangle');
      tone(ctx, 784, 0.1, 0.25, 0.08, 'triangle');
      break;
    case 'steal':
      tone(ctx, 740, 0, 0.12, 0.1, 'square');
      tone(ctx, 494, 0.1, 0.2, 0.1, 'square');
      break;
    case 'win':
      [523, 659, 784, 1047].forEach((freq, i) => tone(ctx, freq, i * 0.11, 0.4, 0.12, 'triangle'));
      break;
    case 'lose':
      tone(ctx, 392, 0, 0.3, 0.1, 'triangle');
      tone(ctx, 311, 0.2, 0.5, 0.1, 'triangle');
      break;
    case 'error':
      tone(ctx, 160, 0, 0.18, 0.12, 'sawtooth');
      break;
    case 'tick':
      tone(ctx, 1200, 0, 0.05, 0.05);
      break;
  }
}
