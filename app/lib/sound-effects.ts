"use client";

import { getUiPrefsSnapshot, type SoundStyle } from "./ui-prefs";

export type SoundEffect =
  | "complete"
  | "uncomplete"
  | "add"
  | "income"
  | "expense"
  | "drop"
  | "copy"
  | "send"
  | "reply"
  | "trash"
  | "restore";

let sharedAudioCtx: AudioContext | null = null;
let lastPlayedAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === "suspended") {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

interface ToneSpec {
  freq: number;
  endFreq?: number;
  delay?: number;
  duration: number;
  gain: number;
  type?: OscillatorType;
}

function scheduleTones(
  ctx: AudioContext,
  tones: ToneSpec[],
  masterVolume: number
) {
  const baseTime = ctx.currentTime + 0.004;
  for (const tone of tones) {
    const start = baseTime + (tone.delay ?? 0);
    const end = start + tone.duration;
    const peakGain = Math.max(0.0001, tone.gain * masterVolume);

    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    osc.type = tone.type ?? "sine";
    osc.frequency.setValueAtTime(tone.freq, start);
    if (tone.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, tone.endFreq),
        end
      );
    }

    gainNode.gain.setValueAtTime(0.0001, start);
    gainNode.gain.linearRampToValueAtTime(peakGain, start + 0.008);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(gainNode);
    gainNode.connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.01);
  }
}

function getSoundTones(effect: SoundEffect, style: SoundStyle): ToneSpec[] {
  const melodic = style === "melodic";

  switch (effect) {
    case "complete":
      return melodic
        ? [
            { freq: 523.25, duration: 0.1, gain: 0.16, type: "sine" },
            { freq: 659.25, delay: 0.055, duration: 0.12, gain: 0.17, type: "sine" },
            { freq: 783.99, delay: 0.11, duration: 0.18, gain: 0.16, type: "triangle" },
          ]
        : [
            { freq: 540, endFreq: 760, duration: 0.075, gain: 0.15, type: "sine" },
            { freq: 880, delay: 0.045, duration: 0.09, gain: 0.13, type: "triangle" },
          ];

    case "uncomplete":
      return melodic
        ? [
            { freq: 520, endFreq: 392, duration: 0.1, gain: 0.11, type: "sine" },
          ]
        : [
            { freq: 440, endFreq: 310, duration: 0.065, gain: 0.1, type: "sine" },
          ];

    case "add":
      return melodic
        ? [
            { freq: 440, endFreq: 587.33, duration: 0.085, gain: 0.11, type: "sine" },
          ]
        : [
            { freq: 480, endFreq: 620, duration: 0.05, gain: 0.1, type: "triangle" },
          ];

    case "income":
      return melodic
        ? [
            { freq: 587.33, duration: 0.1, gain: 0.15, type: "sine" },
            { freq: 880, delay: 0.065, duration: 0.2, gain: 0.16, type: "triangle" },
          ]
        : [
            { freq: 620, duration: 0.07, gain: 0.13, type: "sine" },
            { freq: 930, delay: 0.05, duration: 0.12, gain: 0.12, type: "sine" },
          ];

    case "expense":
      return melodic
        ? [
            { freq: 440, duration: 0.08, gain: 0.12, type: "sine" },
            { freq: 392, delay: 0.055, duration: 0.11, gain: 0.11, type: "sine" },
          ]
        : [
            { freq: 390, endFreq: 330, duration: 0.07, gain: 0.12, type: "triangle" },
          ];

    case "drop":
      return melodic
        ? [
            { freq: 340, endFreq: 420, duration: 0.06, gain: 0.1, type: "triangle" },
          ]
        : [
            { freq: 290, endFreq: 210, duration: 0.045, gain: 0.11, type: "triangle" },
          ];

    case "copy":
      return [
        { freq: 780, endFreq: 960, duration: 0.04, gain: 0.08, type: "sine" },
      ];

    case "send":
      return melodic
        ? [
            { freq: 392, endFreq: 587.33, duration: 0.09, gain: 0.11, type: "sine" },
          ]
        : [
            { freq: 360, endFreq: 560, duration: 0.065, gain: 0.1, type: "sine" },
          ];

    case "reply":
      return melodic
        ? [
            { freq: 523.25, duration: 0.11, gain: 0.12, type: "sine" },
            { freq: 783.99, delay: 0.08, duration: 0.18, gain: 0.12, type: "sine" },
          ]
        : [
            { freq: 600, duration: 0.075, gain: 0.1, type: "sine" },
            { freq: 750, delay: 0.06, duration: 0.11, gain: 0.09, type: "sine" },
          ];

    case "trash":
      return melodic
        ? [
            { freq: 330, endFreq: 196, duration: 0.13, gain: 0.12, type: "sine" },
          ]
        : [
            { freq: 260, endFreq: 150, duration: 0.095, gain: 0.12, type: "triangle" },
          ];

    case "restore":
      return melodic
        ? [
            { freq: 392, duration: 0.09, gain: 0.12, type: "sine" },
            { freq: 523.25, delay: 0.06, duration: 0.14, gain: 0.13, type: "sine" },
          ]
        : [
            { freq: 360, endFreq: 580, duration: 0.09, gain: 0.11, type: "sine" },
          ];
  }
}

/**
 * Plays a subtle synthesized UI sound effect using the Web Audio API.
 * Respects user preferences in `ui-prefs` (default enabled at 45% volume, tactile style).
 */
export function playSound(
  effect: SoundEffect,
  options?: { force?: boolean; styleOverride?: SoundStyle; volumeOverride?: number }
) {
  if (typeof window === "undefined") return;
  const prefs = getUiPrefsSnapshot();
  const enabled = prefs.soundEnabled ?? true;
  if (!enabled && !options?.force) return;

  const volume = options?.volumeOverride ?? prefs.soundVolume ?? 0.45;
  if (volume <= 0) return;

  // Coalesce burst calls within 25ms so stacked state updates don't double-fire.
  const now = performance.now();
  if (!options?.force && now - lastPlayedAt < 25) return;
  lastPlayedAt = now;

  const ctx = getAudioContext();
  if (!ctx) return;

  const style = options?.styleOverride ?? prefs.soundStyle ?? "tactile";
  try {
    scheduleTones(ctx, getSoundTones(effect, style), volume);
  } catch {
    // Never let audio errors interrupt user actions
  }
}
