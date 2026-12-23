import type { SoundTheme } from '../context/ThemeContext';

export type ChessSoundType = 'move' | 'capture' | 'check';

type Recording = 'standard' | 'wood' | 'soft/full' | 'soft/deep' | 'soft/smooth';

const soundFile = (recording: Recording, type: ChessSoundType) =>
  recording === 'standard' ? `/sounds/${type}.mp3` : `/sounds/${recording}/${type}.mp3`;

const THEME_PLAYBACK: Record<
  Exclude<SoundTheme, 'Muted / Off'>,
  { volume: number; playbackRate: number; filter?: { type: BiquadFilterType; frequency: number; Q: number; gain?: number }; recording?: Recording }
> = {
  Default: {
    volume: 0.85,
    playbackRate: 1.0,
  },
  Soft: {
    volume: 0.45,
    playbackRate: 0.97,
  },
  // Fuller relatives of Soft: a lower tone and a longer, smoother tail (public/sounds/soft).
  'Soft Full': {
    volume: 0.35,
    playbackRate: 1.0,
    recording: 'soft/full',
  },
  'Soft Deep': {
    volume: 0.31,
    playbackRate: 1.0,
    recording: 'soft/deep',
  },
  'Soft Smooth': {
    volume: 0.28,
    playbackRate: 1.0,
    recording: 'soft/smooth',
  },
  Classic: {
    volume: 0.72,
    playbackRate: 0.82,
    filter: { type: 'lowpass', frequency: 1800, Q: 0.7 },
  },
  // Recorded wood (public/sounds/wood); the variants change only pitch and tone.
  Wood: {
    volume: 0.58,
    playbackRate: 1.0,
    recording: 'wood',
  },
  'Wood Soft': {
    volume: 0.5,
    playbackRate: 0.88,
    filter: { type: 'lowpass', frequency: 1500, Q: 0.5 },
    recording: 'wood',
  },
  'Wood Crisp': {
    volume: 0.58,
    playbackRate: 1.22,
    filter: { type: 'peaking', frequency: 2600, Q: 0.7, gain: 5 },
    recording: 'wood',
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
const bufferPromises = new Map<string, Promise<AudioBuffer | null>>();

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

function loadBuffer(type: ChessSoundType, recording: Recording = 'standard'): Promise<AudioBuffer | null> {
  const ctx = getAudioContext();
  if (!ctx) return Promise.resolve(null);

  const file = soundFile(recording, type);
  const cached = bufferPromises.get(file);
  if (cached) return cached;

  const promise = fetch(file)
    .then(response => {
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
      return response.arrayBuffer();
    })
    .then(arrayBuffer => ctx.decodeAudioData(arrayBuffer))
    .catch(() => {
      bufferPromises.delete(file);
      return null;
    });

  bufferPromises.set(file, promise);
  return promise;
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

    if (theme === 'Crystal') {
      playCrystalTone(ctx, type);
      return;
    }

    const settings = THEME_PLAYBACK[theme as Exclude<SoundTheme, 'Muted / Off'>] ?? THEME_PLAYBACK.Default;
    const buffer = await loadBuffer(type, settings.recording);
    if (!buffer) return;

    if (
      isChessSoundMuted ||
      generationAtStart !== playbackGeneration
    ) {
      return;
    }

    const source = ctx.createBufferSource();
    const gain = ctx.createGain();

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
