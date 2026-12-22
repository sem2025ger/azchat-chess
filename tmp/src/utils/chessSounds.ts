import type { SoundTheme } from '../context/ThemeContext';

export type ChessSoundType = 'move' | 'capture' | 'check';

const SOUND_FILES: Record<ChessSoundType, string> = {
  move: '/sounds/move.mp3',
  capture: '/sounds/capture.mp3',
  check: '/sounds/check.mp3',
};

const THEME_PLAYBACK: Record<
  Exclude<SoundTheme, 'Muted / Off'>,
  { volume: number; playbackRate: number; filter?: { type: BiquadFilterType; frequency: number; Q: number; gain?: number } }
> = {
  Default: {
    volume: 0.85,
    playbackRate: 1.0,
  },
  Soft: {
    volume: 0.45,
    playbackRate: 0.97,
  },
  // Relatives of Soft, made from the same recordings.
  Firm: {
    volume: 0.5,
    playbackRate: 1.08,
    filter: { type: 'peaking', frequency: 2200, Q: 0.8, gain: 5 },
  },
  Smooth: {
    volume: 0.52,
    playbackRate: 0.9,
    filter: { type: 'lowpass', frequency: 2600, Q: 0.6 },
  },
  Velvet: {
    volume: 0.46,
    playbackRate: 0.78,
    filter: { type: 'lowpass', frequency: 1500, Q: 0.6 },
  },
  Felt: {
    volume: 0.4,
    playbackRate: 0.68,
    filter: { type: 'lowpass', frequency: 900, Q: 0.6 },
  },
  Classic: {
    volume: 0.72,
    playbackRate: 0.82,
    filter: { type: 'lowpass', frequency: 1800, Q: 0.7 },
  },
  Wood: {
    volume: 0.20,
    playbackRate: 1.0,
  },
  Crystal: {
    volume: 0.11,
    playbackRate: 1.0,
  },
};

let audioContext: AudioContext | null = null;
let isChessSoundMuted = false;
let playbackGeneration = 0;

const activeSources = new Set<AudioBufferSourceNode>();
const bufferPromises = new Map<ChessSoundType, Promise<AudioBuffer | null>>();

function stopAllActiveSources(): void {
  for (const source of activeSources) {
    try {
      source.stop();
    } catch {
      // Source may already be stopped.
    }

    try {
      source.disconnect();
    } catch {
      // Never affect gameplay.
    }
  }

  activeSources.clear();
}

export function setChessSoundMuted(muted: boolean): void {
  if (isChessSoundMuted === muted) {
    return;
  }

  isChessSoundMuted = muted;
  playbackGeneration += 1;

  if (muted) {
    stopAllActiveSources();
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioContext) {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioContextClass) {
      audioContext = new AudioContextClass();
    }
  }
  return audioContext;
}

function loadBuffer(type: ChessSoundType): Promise<AudioBuffer | null> {
  const ctx = getAudioContext();
  if (!ctx) return Promise.resolve(null);

  if (bufferPromises.has(type)) {
    return bufferPromises.get(type)!;
  }

  const promise = fetch(SOUND_FILES[type])
    .then(response => {
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
      return response.arrayBuffer();
    })
    .then(arrayBuffer => ctx.decodeAudioData(arrayBuffer))
    .catch(() => {
      bufferPromises.delete(type);
      return null;
    });

  bufferPromises.set(type, promise);
  return promise;
}


/**
 * A knock on wood: three short resonances plus a click of contact noise.
 * Everything sits above 400 Hz because laptop and phone speakers barely reproduce lower tones.
 */
function playWoodKnock(ctx: AudioContext, start: number, base: number, level: number): void {
  const partials = [
    { ratio: 1, level: 0.55, decay: 0.085 },
    { ratio: 2.27, level: 0.32, decay: 0.045 },
    { ratio: 3.94, level: 0.14, decay: 0.022 },
  ];
  for (const partial of partials) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base * partial.ratio, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(partial.level * level, start + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + partial.decay);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + partial.decay + 0.01);
  }

  const length = Math.ceil(ctx.sampleRate * 0.012);
  const noise = ctx.createBuffer(1, length, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < length; i += 1) samples[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
  const click = ctx.createBufferSource();
  const band = ctx.createBiquadFilter();
  const clickGain = ctx.createGain();
  click.buffer = noise;
  band.type = 'bandpass';
  band.frequency.setValueAtTime(1700, start);
  band.Q.setValueAtTime(0.8, start);
  clickGain.gain.setValueAtTime(0.5 * level, start);
  click.connect(band);
  band.connect(clickGain);
  clickGain.connect(ctx.destination);
  click.start(start);
}

function playWoodTone(ctx: AudioContext, type: ChessSoundType): void {
  const now = ctx.currentTime;
  if (type === 'capture') {
    // One piece knocks the other off the square.
    playWoodKnock(ctx, now, 560, 0.5);
    playWoodKnock(ctx, now + 0.055, 430, 0.62);
    return;
  }
  playWoodKnock(ctx, now, type === 'check' ? 690 : 500, 0.62);
}

function playCrystalTone(ctx: AudioContext, type: ChessSoundType): void {
  const now = ctx.currentTime;
  const gain = ctx.createGain();
  const primary = ctx.createOscillator();
  const shimmer = ctx.createOscillator();

  const base = type === 'move' ? 760 : type === 'capture' ? 610 : 980;
  const duration = type === 'check' ? 0.19 : 0.15;

  primary.type = 'sine';
  shimmer.type = 'sine';
  primary.frequency.setValueAtTime(base, now);
  shimmer.frequency.setValueAtTime(base * 1.5, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.095, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  primary.connect(gain);
  shimmer.connect(gain);
  gain.connect(ctx.destination);

  primary.start(now);
  shimmer.start(now);
  primary.stop(now + duration + 0.01);
  shimmer.stop(now + duration + 0.01);
}

export function preloadChessSounds(): void {
  if (typeof window === 'undefined') return;
  loadBuffer('move');
  loadBuffer('capture');
  loadBuffer('check');
}

export async function playChessSound(
  type: ChessSoundType,
  theme: SoundTheme
): Promise<void> {
  if (typeof window === 'undefined') return;
  if (theme === 'Muted / Off' || isChessSoundMuted) return;

  const generationAtStart = playbackGeneration;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return;
      }
    }

    if (ctx.state !== 'running') {
      return;
    }

    if (
      isChessSoundMuted ||
      generationAtStart !== playbackGeneration
    ) {
      return;
    }

    if (theme === 'Wood') {
      playWoodTone(ctx, type);
      return;
    }

    if (theme === 'Crystal') {
      playCrystalTone(ctx, type);
      return;
    }

    const buffer = await loadBuffer(type);
    if (!buffer) return;

    if (
      isChessSoundMuted ||
      generationAtStart !== playbackGeneration
    ) {
      return;
    }

    const source = ctx.createBufferSource();
    const gain = ctx.createGain();

    const settings = THEME_PLAYBACK[theme as Exclude<SoundTheme, 'Muted / Off'>];
    source.buffer = buffer;
    source.playbackRate.value = settings.playbackRate;
    gain.gain.value = settings.volume;

    if (settings.filter) {
      const filter = ctx.createBiquadFilter();
      filter.type = settings.filter.type;
      filter.frequency.value = settings.filter.frequency;
      filter.Q.value = settings.filter.Q;
      filter.gain.value = settings.filter.gain ?? 0;
      source.connect(filter);
      filter.connect(gain);
    } else {
      source.connect(gain);
    }
    gain.connect(ctx.destination);

    activeSources.add(source);

    source.onended = () => {
      activeSources.delete(source);
      try {
        source.disconnect();
        gain.disconnect();
      } catch {
        // Never affect gameplay.
      }
    };

    source.start(0);

  } catch {
    // Ignore audio failures to prevent breaking gameplay
  }
}
