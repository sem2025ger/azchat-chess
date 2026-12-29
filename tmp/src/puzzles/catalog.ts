import type { Level, PuzzlePool } from './core';

// Bundled, immutable datasets. Vite gives each a content-hashed same-origin URL.
// Only Start requests a level; failed network requests can be retried.
const urls = {
  beginner: new URL('./data/beginner.json', import.meta.url).href,
  medium: new URL('./data/medium.json', import.meta.url).href,
  professional: new URL('./data/professional.json', import.meta.url).href,
};
const cache = new Map<Level, Promise<PuzzlePool>>();
export async function loadPuzzlePool(level: Level): Promise<PuzzlePool> {
  let loading = cache.get(level);
  if (!loading) {
    loading = fetch(urls[level]).then(async response => {
      if (!response.ok) throw new Error('Puzzle data request failed');
      return await response.json() as PuzzlePool;
    }).catch(error => { cache.delete(level); throw error; });
    cache.set(level, loading);
  }
  return loading;
}
