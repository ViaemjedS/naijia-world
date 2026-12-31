// 生成奶歌内置原创曲库：
// 1) web/public/assets/music/naige/*.mp3（纯代码合成的器乐伴奏，22050Hz 单声道 48kbps）
// 2) server/src/data/songCatalog.ts（运行时曲库与歌词时间轴）
// 用法：npm run songs:build

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SONG_DEFS } from './naige-song-defs.mjs';

const require = createRequire(import.meta.url);
const { Mp3Encoder } = require('lamejs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO_DIR = path.join(ROOT, 'web/public/assets/music/naige');
const CATALOG_FILE = path.join(ROOT, 'server/src/data/songCatalog.ts');
const SR = 22050;

const NOTE_PC = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};
const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
};
const QUALITIES = {
  '': [0, 4, 7],
  maj: [0, 4, 7],
  m: [0, 3, 7],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  '7': [0, 4, 7, 10],
};

function parseChord(name) {
  const match = /^([A-G][#b]?)(maj7|m7|m|7|maj)?$/.exec(name);
  if (!match) throw new Error(`无法解析和弦：${name}`);
  const pc = NOTE_PC[match[1]];
  const quality = match[2] || '';
  const intervals = QUALITIES[quality];
  if (pc === undefined || !intervals) throw new Error(`无法解析和弦：${name}`);
  return { pc, intervals, name };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const midiToFreq = (midi) => 440 * 2 ** ((midi - 69) / 12);

function addTone(mix, startSec, durSec, freq, amp, kind = 'sine', opts = {}) {
  const { attack = 0.012, release = 0.12, decay = 0, vibrato = 0, vibratoRate = 5.2, detune = 0 } = opts;
  const start = Math.max(0, Math.round(startSec * SR));
  const len = Math.max(1, Math.round(durSec * SR));
  if (start >= mix.length) return;
  const end = Math.min(mix.length, start + len);
  const f = freq * 2 ** (detune / 1200);
  const inc = (f / SR) * 2 * Math.PI;
  let phase = 0;
  const vibInc = (vibratoRate / SR) * 2 * Math.PI;
  for (let i = 0, n = end - start; i < n; i += 1) {
    const t = i / SR;
    let env = 1;
    if (attack > 0 && t < attack) env *= t / attack;
    const left = durSec - t;
    if (release > 0 && left < release) env *= Math.max(0, left / release);
    if (decay > 0) env *= Math.exp(-t / decay);
    let value;
    const x = vibrato ? phase + vibrato * Math.sin(t * vibInc) : phase;
    switch (kind) {
      case 'triangle': {
        const s = Math.sin(x);
        value = (2 / Math.PI) * Math.asin(s);
        break;
      }
      case 'piano': {
        value = Math.sin(x) * 0.78 + Math.sin(x * 2) * 0.22 * Math.exp(-t / 0.6) + Math.sin(x * 3) * 0.08 * Math.exp(-t / 0.25);
        break;
      }
      case 'musicbox': {
        value = Math.sin(x) * 0.8 + Math.sin(x * 3.01) * 0.2 * Math.exp(-t / 0.12) + Math.sin(x * 5.4) * 0.06 * Math.exp(-t / 0.05);
        break;
      }
      default:
        value = Math.sin(x);
    }
    mix[start + i] += value * env * amp;
    phase += inc;
  }
}

function noiseGen(seed) {
  const rng = mulberry32(seed);
  let prev = 0;
  return () => {
    const white = rng() * 2 - 1;
    const hp = white - prev * 0.86;
    prev = white;
    return hp;
  };
}

function addKick(mix, startSec, amp, rng) {
  const start = Math.round(startSec * SR);
  const len = Math.round(0.34 * SR);
  let phase = 0;
  for (let i = 0; i < len && start + i < mix.length; i += 1) {
    const t = i / SR;
    const freq = 46 + 95 * Math.exp(-t / 0.035);
    phase += (freq / SR) * 2 * Math.PI;
    const env = Math.exp(-t / 0.13);
    const click = (rng() * 2 - 1) * Math.exp(-t / 0.0035) * 0.2;
    mix[start + i] += Math.sin(phase) * env * amp + click * amp;
  }
}

function addSnare(mix, startSec, amp, rng) {
  const start = Math.round(startSec * SR);
  const len = Math.round(0.2 * SR);
  const noise = noiseGen(Math.floor(rng() * 1e9));
  for (let i = 0; i < len && start + i < mix.length; i += 1) {
    const t = i / SR;
    const body = Math.sin((185 - 40 * t) * t * 2 * Math.PI) * Math.exp(-t / 0.05) * 0.35;
    const air = noise() * Math.exp(-t / 0.075) * 0.65;
    mix[start + i] += (body + air) * amp;
  }
}

function addHat(mix, startSec, amp, rng, open = false) {
  const start = Math.round(startSec * SR);
  const dur = open ? 0.16 : 0.05;
  const len = Math.round(dur * SR);
  const noise = noiseGen(Math.floor(rng() * 1e9));
  for (let i = 0; i < len && start + i < mix.length; i += 1) {
    const t = i / SR;
    mix[start + i] += noise() * Math.exp(-t / (open ? 0.06 : 0.016)) * amp;
  }
}

function addShaker(mix, startSec, amp, rng) {
  addHat(mix, startSec, amp * 0.55, rng, false);
}

const RHYTHM_TEMPLATES = {
  citypop: [
    [[0, 0.5], [0.5, 0.5], [1, 0.75], [1.75, 0.25], [2, 0.5], [2.5, 0.5], [3, 0.75]],
    [[0, 0.75], [0.75, 0.75], [1.5, 0.5], [2, 0.5], [2.5, 1.4]],
    [[0, 0.5], [0.5, 0.25], [0.75, 0.25], [1, 0.5], [1.5, 0.5], [2, 1], [3.25, 0.6]],
    [[0, 1], [1.25, 0.5], [1.75, 0.25], [2, 0.5], [2.5, 0.5], [3, 0.8]],
  ],
  indie: [
    [[0, 0.5], [0.5, 0.5], [1, 0.5], [1.5, 0.5], [2, 0.75], [2.75, 0.25], [3, 0.5], [3.5, 0.5]],
    [[0, 1], [1, 0.5], [1.5, 0.5], [2, 0.5], [2.5, 0.5], [3, 1]],
    [[0, 0.5], [0.5, 0.5], [1, 1], [2, 0.5], [2.5, 0.5], [3, 0.5], [3.5, 0.5]],
    [[0, 0.75], [0.75, 0.25], [1, 0.5], [1.5, 0.5], [2, 1], [3, 0.5], [3.5, 0.5]],
  ],
  synthwave: [
    [[0, 1], [1, 0.5], [1.5, 0.5], [2, 1], [3, 0.5], [3.5, 0.5]],
    [[0, 1.5], [1.5, 0.5], [2, 0.5], [2.5, 0.5], [3, 1]],
    [[0, 0.5], [0.5, 0.5], [1, 1], [2, 0.5], [2.5, 0.5], [3, 1]],
    [[0, 2], [2, 0.5], [2.5, 0.5], [3, 0.5], [3.5, 0.5]],
  ],
  lofi: [
    [[0, 1], [1.5, 0.5], [2, 1], [3, 0.8]],
    [[0, 0.75], [0.75, 0.75], [1.5, 1], [2.75, 0.5], [3.25, 0.5]],
    [[0, 1.5], [2, 0.5], [2.5, 0.5], [3, 0.9]],
    [[0, 0.5], [0.5, 0.5], [1.25, 0.75], [2, 0.75], [2.75, 0.25], [3, 0.9]],
  ],
  lullaby: [
    [[0, 0.5], [0.5, 0.5], [1, 0.5], [1.5, 0.5], [2, 0.5], [2.5, 0.5], [3, 0.9]],
    [[0, 1], [1, 0.5], [1.5, 0.5], [2, 1], [3, 0.9]],
    [[0, 0.5], [0.5, 0.5], [1, 1], [2, 0.5], [2.5, 0.5], [3, 0.9]],
    [[0, 1.5], [2, 0.5], [2.5, 0.5], [3, 0.9]],
  ],
  ballad: [
    [[0, 1.5], [1.5, 0.5], [2, 1.5], [3.5, 0.5]],
    [[0, 1], [1, 1], [2, 1.5], [3.5, 0.5]],
    [[0, 2], [2, 1], [3, 1]],
    [[0, 0.75], [0.75, 0.75], [1.5, 0.5], [2, 1.5], [3.5, 0.5]],
  ],
};

const STYLE = {
  citypop: { pad: 0.062, bass: 0.2, arp: 0.07, lead: 0.13, kick: 0.42, snare: 0.2, hat: 0.075, leadKind: 'triangle', arpPattern: [0, 1, 2, 3, 2, 1, 2, 1] },
  indie: { pad: 0.05, bass: 0.18, arp: 0.085, lead: 0.125, kick: 0.36, snare: 0.17, hat: 0.075, leadKind: 'triangle', arpPattern: [0, 2, 1, 3, 2, 1, 3, 2] },
  synthwave: { pad: 0.062, bass: 0.22, arp: 0.08, lead: 0.12, kick: 0.42, snare: 0.2, hat: 0.07, leadKind: 'triangle', arpPattern: [0, 1, 2, 3, 2, 3, 1, 2] },
  lofi: { pad: 0.068, bass: 0.17, arp: 0.05, lead: 0.095, kick: 0.34, snare: 0.12, hat: 0.05, leadKind: 'sine', arpPattern: [0, 2, 3, 1, 2, 0, 3, 1] },
  lullaby: { pad: 0.052, bass: 0.13, arp: 0.1, lead: 0.12, kick: 0.16, snare: 0.04, hat: 0.035, leadKind: 'musicbox', arpPattern: [0, 1, 2, 3, 2, 1, 2, 3] },
  ballad: { pad: 0.068, bass: 0.15, arp: 0.045, lead: 0.145, kick: 0.26, snare: 0.11, hat: 0.035, leadKind: 'piano', arpPattern: [0, 1, 2, 3, 2, 1, 0, 1] },
};

function chordToneDegrees(chord, keyRootPc, scale) {
  const pcs = new Set(chord.intervals.map((iv) => (chord.pc + iv) % 12));
  const degrees = [];
  for (let d = 0; d <= 9; d += 1) {
    const pc = (keyRootPc + scale[d % 7] + 12 * Math.floor(d / 7)) % 12;
    if (pcs.has(pc)) degrees.push(d);
  }
  return degrees;
}

function buildMelodyMotif(def, chordAtBar, rng) {
  const scale = SCALES[def.key.scale];
  const keyRootPc = NOTE_PC[def.key.root];
  const templates = RHYTHM_TEMPLATES[def.style];
  const bars = [];
  let degree = 3;
  for (let bar = 0; bar < 8; bar += 1) {
    const chord = chordAtBar(bar);
    const tones = chordToneDegrees(chord, keyRootPc, scale);
    const shape = templates[(bar + def.seed) % templates.length];
    const notes = [];
    for (const [beat, dur] of shape) {
      let next;
      if (rng() < 0.68 && tones.length) {
        const sorted = tones.slice().sort((a, b) => Math.abs(a - degree) - Math.abs(b - degree));
        next = sorted[Math.floor(rng() * Math.min(2, sorted.length))];
        if (next === degree && sorted.length > 1 && rng() < 0.5) next = sorted[1];
      } else {
        const step = rng() < 0.5 ? -1 : 1;
        next = Math.max(0, Math.min(9, degree + step));
      }
      degree = next;
      notes.push({ beat, dur, degree });
    }
    bars.push(notes);
  }
  return bars;
}

function renderSong(def) {
  const beatSec = 60 / def.bpm;
  const barSec = beatSec * 4;
  const totalBars = def.introBars + def.lyrics.length * def.lineBars + def.outroBars;
  const totalSec = totalBars * barSec;
  const totalSamples = Math.round(totalSec * SR);
  const mix = new Float32Array(totalSamples);
  const style = STYLE[def.style];
  const prog = def.progression.map(parseChord);
  const keyRootPc = NOTE_PC[def.key.root];
  const scale = SCALES[def.key.scale];
  const chordAtBar = (bar) => prog[((bar % prog.length) + prog.length) % prog.length];
  const rng = mulberry32(def.seed * 7919 + 13);
  const noiseRng = mulberry32(def.seed * 104729 + 7);
  const motif = buildMelodyMotif(def, chordAtBar, rng);
  const liftBar = def.introBars + def.liftLine * def.lineBars;
  const leadBase = 60 + keyRootPc;
  const degreeToMidi = (degree, octaveShift = 0) =>
    leadBase + scale[degree % 7] + 12 * Math.floor(degree / 7) + 12 * octaveShift;

  for (let bar = 0; bar < totalBars; bar += 1) {
    const barStart = bar * barSec;
    const chord = chordAtBar(bar);
    const lifted = bar >= liftBar;
    const isIntro = bar < def.introBars;
    const outroIndex = bar - (totalBars - def.outroBars);
    const inOutro = outroIndex >= 0;
    const sectionGain = isIntro ? 0.82 : lifted ? 1 : 0.9;
    const chordMidiBase = 48 + chord.pc;

    // 和弦铺底：两把略微失谐的三角波
    for (let vi = 0; vi < chord.intervals.length; vi += 1) {
      const midi = chordMidiBase + chord.intervals[vi];
      const freq = midiToFreq(midi);
      addTone(mix, barStart, barSec * 1.02, freq, style.pad * sectionGain, 'triangle', {
        attack: 0.35, release: 0.6, detune: -4,
      });
      addTone(mix, barStart, barSec * 1.02, freq, style.pad * 0.55 * sectionGain, 'sine', {
        attack: 0.5, release: 0.7, detune: 5,
      });
    }

    // 贝斯
    let bassPattern;
    switch (def.style) {
      case 'citypop':
      case 'synthwave':
        bassPattern = [[0, 0.44], [0.5, 0.44], [1, 0.44], [1.5, 0.44], [2, 0.44], [2.5, 0.44], [3, 0.44], [3.5, 0.44]];
        break;
      case 'indie':
        bassPattern = [[0, 0.85], [1.5, 0.4], [2, 0.85], [3.5, 0.4]];
        break;
      case 'lofi':
        bassPattern = [[0, 1.35], [2, 0.6], [2.75, 0.9]];
        break;
      case 'lullaby':
      case 'ballad':
        bassPattern = [[0, 1.85], [2, 1.8]];
        break;
      default:
        bassPattern = [[0, 1.8], [2, 1.8]];
    }
    const bassMidi = chordMidiBase - 12;
    for (let pi = 0; pi < bassPattern.length; pi += 1) {
      const [beat, dur] = bassPattern[pi];
      const useFifth = (def.style === 'citypop' || def.style === 'indie') && pi === bassPattern.length - 1;
      const midi = bassMidi + (useFifth ? 7 : 0);
      const freq = midiToFreq(midi);
      const amp = style.bass * sectionGain * (isIntro ? 0.85 : 1);
      addTone(mix, barStart + beat * beatSec, dur * beatSec, freq, amp, 'triangle', { attack: 0.015, release: 0.08, decay: dur * beatSec * 0.9 });
      addTone(mix, barStart + beat * beatSec, dur * beatSec, freq, amp * 0.55, 'sine', { attack: 0.012, release: 0.08 });
    }

    // 琶音 / 分解和弦
    if (!isIntro || bar >= 2) {
      const arpStartBeat = 0;
      const step = def.style === 'synthwave' && lifted ? 0.25 : 0.5;
      const stepsPerBar = Math.round(4 / step);
      const pattern = style.arpPattern;
      for (let s = 0; s < stepsPerBar; s += 1) {
        const beat = arpStartBeat + s * step;
        const toneIndex = pattern[s % pattern.length] % chord.intervals.length;
        const midi = chordMidiBase + 12 + chord.intervals[toneIndex];
        const amp = style.arp * sectionGain * (lifted ? 1.15 : 0.9) * (inOutro ? 0.8 : 1);
        addTone(mix, barStart + beat * beatSec, step * beatSec * 1.6, midiToFreq(midi), amp, def.style === 'lullaby' ? 'musicbox' : 'triangle', {
          attack: 0.006, release: 0.09, decay: 0.18,
        });
      }
    }

    // 主旋律（含前奏/间奏的器乐旋律）
    const notes = motif[bar % motif.length];
    for (const note of notes) {
      const midi = degreeToMidi(note.degree);
      const freq = midiToFreq(midi);
      const start = barStart + note.beat * beatSec;
      const dur = Math.max(0.16, note.dur * beatSec * 0.92);
      let amp = style.lead * (lifted ? 1.05 : 0.95);
      if (inOutro) amp *= 0.85;
      const opts = { attack: 0.02, release: def.style === 'lullaby' ? 0.25 : 0.14, vibrato: def.style === 'ballad' ? 0.004 : 0.0025, vibratoRate: 5 };
      if (def.style === 'ballad' || def.style === 'lullaby') opts.decay = 0.75;
      else if (def.style === 'lofi') opts.decay = 0.9;
      addTone(mix, start, dur, freq, amp, style.leadKind, {
        ...opts,
        detune: def.style === 'synthwave' ? -5 : 0,
      });
      if (def.style === 'synthwave') {
        addTone(mix, start, dur, freq, amp * 0.45, 'triangle', { ...opts, detune: 6 });
      }
      if (lifted && !inOutro && def.style !== 'lullaby') {
        const harmMidi = degreeToMidi(Math.min(9, note.degree + 2), 0);
        addTone(mix, start, dur, midiToFreq(harmMidi), amp * 0.32, 'sine', { attack: 0.03, release: 0.15 });
      }
    }

    // 打击乐
    const drumGain = sectionGain * (isIntro ? 0.72 : 1);
    const hit = (beat, ampMul, openHat = false) => addHat(mix, barStart + beat * beatSec, style.hat * ampMul * drumGain, noiseRng, openHat);
    const kickAt = (beat) => addKick(mix, barStart + beat * beatSec, style.kick * drumGain, noiseRng);
    const snareAt = (beat) => addSnare(mix, barStart + beat * beatSec, style.snare * drumGain, noiseRng);
    if (inOutro && outroIndex === def.outroBars - 1) {
      // 最后一小节只保留尾音
    } else {
      switch (def.style) {
        case 'citypop':
          kickAt(0); kickAt(2); if (lifted) kickAt(2.75);
          snareAt(1); snareAt(3);
          for (let h = 0; h < 8; h += 1) hit(h * 0.5, h % 2 === 0 ? 0.9 : 0.55);
          if (lifted) hit(3.5, 0.8, true);
          break;
        case 'indie':
          kickAt(0); kickAt(2.5);
          snareAt(1); snareAt(3);
          for (let h = 0; h < 8; h += 1) hit(h * 0.5, h % 2 === 0 ? 0.8 : 0.5);
          break;
        case 'synthwave':
          for (let k = 0; k < 4; k += 1) kickAt(k);
          snareAt(1); snareAt(3);
          for (let h = 0; h < 16; h += 1) hit(h * 0.25, lifted ? (h % 4 === 2 ? 0.85 : 0.45) : 0.35);
          if (lifted) hit(3.5, 0.7, true);
          break;
        case 'lofi':
          kickAt(0); kickAt(2.5);
          snareAt(1); snareAt(3);
          hit(0.5, 0.55); hit(1.5, 0.5); hit(2.5, 0.55); hit(3.5, 0.45);
          break;
        case 'lullaby':
          if (lifted) {
            kickAt(0); kickAt(2);
            addShaker(mix, barStart + 1 * beatSec, style.hat * 2.2 * drumGain, noiseRng);
            addShaker(mix, barStart + 3 * beatSec, style.hat * 2.2 * drumGain, noiseRng);
          } else if (bar % 2 === 0) {
            addShaker(mix, barStart, style.hat * 2 * drumGain, noiseRng);
          }
          break;
        case 'ballad':
          kickAt(0); kickAt(2);
          addSnare(mix, barStart + 1 * beatSec, style.snare * 0.75 * drumGain, noiseRng);
          addSnare(mix, barStart + 3 * beatSec, style.snare * 0.85 * drumGain, noiseRng);
          if (lifted) for (let h = 0; h < 8; h += 1) hit(h * 0.5, 0.45);
          break;
        default:
          break;
      }
    }
  }

  // 主输出：淡入、淡出、归一化
  const fadeIn = Math.min(totalSamples, Math.round(0.9 * SR));
  const fadeOut = Math.min(totalSamples, Math.round(2.4 * SR));
  let peak = 0;
  for (let i = 0; i < totalSamples; i += 1) {
    let g = 1;
    if (i < fadeIn) g *= i / fadeIn;
    const tail = totalSamples - 1 - i;
    if (tail < fadeOut) g *= Math.max(0, tail / fadeOut);
    mix[i] *= g;
    const abs = Math.abs(mix[i]);
    if (abs > peak) peak = abs;
  }
  const normalize = peak > 0 ? 0.88 / peak : 1;
  for (let i = 0; i < totalSamples; i += 1) {
    const clipped = Math.tanh(mix[i] * normalize * 1.02) / Math.tanh(1.02);
    mix[i] = clipped * 0.9;
  }

  const durationMs = Math.round(totalSec * 1000);
  const lyrics = def.lyrics.map((text, index) => ({
    t: Math.round((def.introBars + index * def.lineBars) * barSec * 1000),
    text,
  }));
  return { mix, durationMs, lyrics, totalBars };
}

function encodeMp3(mix) {
  const encoder = new Mp3Encoder(1, SR, 48);
  const blockSize = 1152;
  const pcm = new Int16Array(mix.length);
  for (let i = 0; i < mix.length; i += 1) {
    const s = Math.max(-1, Math.min(1, mix[i]));
    pcm[i] = Math.round(s * 32767);
  }
  const chunks = [];
  for (let i = 0; i < pcm.length; i += blockSize) {
    const slice = pcm.subarray(i, Math.min(pcm.length, i + blockSize));
    const buf = encoder.encodeBuffer(slice);
    if (buf.length) chunks.push(Buffer.from(buf));
  }
  const end = encoder.flush();
  if (end.length) chunks.push(Buffer.from(end));
  return Buffer.concat(chunks);
}

function buildCatalog(songs) {
  const header = `// 此文件由 scripts/generate-naige-songs.mjs 自动生成，请不要手动修改。\n// 重新生成：npm run songs:build\n\n`;
  const types = `export interface SongLyricLine {\n  t: number;\n  text: string;\n}\n\nexport interface SongPalette {\n  bg: string;\n  accent: string;\n  ink: string;\n  soft: string;\n}\n\nexport type SongSource = 'builtin' | 'netease' | 'qq' | 'kugou' | 'kuwo';\n\nexport interface SongDef {\n  id: string;\n  source: SongSource;\n  title: string;\n  artist: string;\n  album: string;\n  tags: string[];\n  icon: string;\n  palette: SongPalette;\n  bpm: number;\n  durationMs: number;\n  audioUrl: string;\n  coverUrl: string;\n  lyrics: SongLyricLine[];\n}\n\n`;
  const list = songs.map((song) => ({
    id: song.id,
    source: 'builtin',
    title: song.title,
    artist: song.artist,
    album: song.album,
    tags: song.tags,
    icon: song.icon,
    palette: song.palette,
    bpm: song.bpm,
    durationMs: song.durationMs,
    audioUrl: `/assets/music/naige/${song.id}.mp3`,
    coverUrl: '',
    lyrics: song.lyrics,
  }));
  return `${header}${types}export const SONG_CATALOG: SongDef[] = ${JSON.stringify(list, null, 2)};\n`;
}

fs.mkdirSync(AUDIO_DIR, { recursive: true });
fs.mkdirSync(path.dirname(CATALOG_FILE), { recursive: true });
const generated = [];
for (const def of SONG_DEFS) {
  const started = Date.now();
  const { mix, durationMs, lyrics, totalBars } = renderSong(def);
  const mp3 = encodeMp3(mix);
  const file = path.join(AUDIO_DIR, `${def.id}.mp3`);
  fs.writeFileSync(file, mp3);
  generated.push({ ...def, durationMs, lyrics });
  console.log(`♪ ${def.title}  ${(durationMs / 1000).toFixed(1)}s  ${totalBars} 小节  ${(mp3.length / 1024).toFixed(0)} KB  (${Date.now() - started}ms)`);
}
fs.writeFileSync(CATALOG_FILE, buildCatalog(generated));
console.log(`曲库已生成：${SONG_DEFS.length} 首 → ${path.relative(ROOT, AUDIO_DIR)} / ${path.relative(ROOT, CATALOG_FILE)}`);
