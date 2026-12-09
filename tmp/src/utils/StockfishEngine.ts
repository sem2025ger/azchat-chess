// Stockfish Engine – Real UCI integration via Web Worker
// Loads Stockfish.js from CDN, communicates over standard UCI protocol.

export interface EngineLine {
  multipv: number;
  evaluation: number;
  mate?: number;
  depth: number;
  pv: string[];
}

export interface EngineResult {
  evaluation: number; // in pawns, + is white advantage
  bestMove: string;
  depth: number;
  mate?: number; // moves to mate if detected
  continuation?: string[]; // array of moves in the main line
  lines?: EngineLine[];
  analyzedFen?: string;
  final?: boolean; // true only for the UCI bestmove response
}

export type PracticeLevel = number | 'max';
export const PRACTICE_LEVELS = [
  [1400, 'beginner'], [1700, 'amateur'], [2000, 'club'], [2400, 'strong'], ['max', 'max'],
] as const satisfies readonly (readonly [PracticeLevel, string])[];
export type PracticeStrength = typeof PRACTICE_LEVELS[number][0];

const LIMITED_PRACTICE_MS = 1000;
const MAX_PRACTICE_MS = 1500;
export type PracticeRating = { elo: PracticeLevel; min: number; max: number };

export type MoveQuality = 'best' | 'excellent' | 'good' | 'inaccurate' | 'mistake' | 'blunder' | 'book';


export class StockfishEngine {
  private _worker: Worker | null = null;
  private onResultCallback: ((result: EngineResult) => void) | null = null;
  private onErrorCallback: (() => void) | null = null;
  private onReadyCallback: ((rating: PracticeRating | null) => void) | null = null;
  private _practiceLevel: PracticeLevel | undefined;
  private readonly _legacyPracticeTiming: boolean;
  private _practiceRange: { min: number; max: number } | null = null;
  private _hasLimitStrength = false;
  private _practiceRating: PracticeRating | null = null;
  private ready: boolean = false;
  private _initFailed: boolean = false;
  private _searching: boolean = false;
  private _pending: { fen: string; depth: number; multiPv: number } | null = null;
  private _initTimer: ReturnType<typeof setTimeout> | null = null;
  private _resultTimer: ReturnType<typeof setTimeout> | null = null;

  // Accumulated UCI info state
  private _depth = 0;
  private _eval = 0;
  private _mate: number | undefined = undefined;
  private _pv: string[] = [];
  private _lastGoodPv: string[] = [];
  private _lines: Record<number, EngineLine> = {};
  private _lastGoodLines: Record<number, EngineLine> = {};
  private _multiPv = 3;
  private _rootBlackToMove = false;
  private _analyzedFen = '';
  private _queuedAnalysis: { fen?: string; depth: number; multiPv: number } | null = null;
  private _stoppingForRestart = false;

  constructor(options?: { practiceLevel: PracticeLevel; legacyPracticeTiming?: boolean }) {
    this._practiceLevel = options?.practiceLevel;
    this._legacyPracticeTiming = options?.legacyPracticeTiming ?? false;
    this.initWorker();
  }

  /* ------------------------------------------------------------------ */
  /*  Initialisation                                                     */
  /* ------------------------------------------------------------------ */

  private initWorker(): void {
    try {
      console.log('Engine: Creating Stockfish worker…');
      this._worker = new Worker('/stockfish-19-lite-single.js');
      this._worker.onmessage = (e: MessageEvent) => this.onUCI(String(e.data));
      this._worker.onerror = (err) => {
        console.error('Engine worker error:', err);
        this.markFailed();
      };
      this.send('uci');

      // Timeout: if engine is not ready within 15s, mark as failed
      this._initTimer = setTimeout(() => {
        if (!this.ready) this.markFailed();
      }, 15_000);
    } catch (err) {
      console.error('Engine: Init failed:', err);
      this.markFailed();
    }
  }

  private markFailed(): void {
    if (this._initFailed) return;
    this._initFailed = true;
    this.ready = false;
    this._searching = false;
    this._pending = null;
    this.clearResultTimer();
    console.error('Engine: Stockfish failed to initialize');
    this.onErrorCallback?.();
  }

  /* ------------------------------------------------------------------ */
  /*  UCI message handling                                               */
  /* ------------------------------------------------------------------ */

  private send(cmd: string): void {
    this._worker?.postMessage(cmd);
  }

  private onUCI(line: string): void {
    // The default analysis worker keeps its existing UCI initialization.
    if (this._practiceLevel !== undefined && line.startsWith('option name ')) {
      if (/^option name UCI_LimitStrength type check(?:\s|$)/i.test(line)) this._hasLimitStrength = true;
      const limits = line.match(/^option name UCI_Elo type spin\b.*?\bmin\s+(\d+)\s+max\s+(\d+)(?:\s|$)/i);
      if (limits) {
        const min = Number(limits[1]);
        const max = Number(limits[2]);
        if (Number.isSafeInteger(min) && Number.isSafeInteger(max) && min <= max) {
          this._practiceRange = { min, max };
        }
      }
      return;
    }
    if (line === 'uciok') {
      if (this._practiceLevel === undefined) {
        this.send('setoption name MultiPV value 3');
      } else {
        const range = this._practiceRange;
        if (!this._hasLimitStrength || !range ||
          (this._practiceLevel !== 'max' && !Number.isFinite(this._practiceLevel))) {
          this.markFailed();
          return;
        }
        const elo = this._practiceLevel === 'max'
          ? 'max'
          : Math.min(range.max, Math.max(range.min, Math.round(this._practiceLevel)));
        this._practiceRating = { elo, ...range };
        this._multiPv = 1;
        this.send('setoption name MultiPV value 1');
        this.send(`setoption name UCI_LimitStrength value ${elo !== 'max'}`);
        if (elo !== 'max') this.send(`setoption name UCI_Elo value ${elo}`);
      }
      this.send('isready');
      return;
    }
    if (line === 'readyok') {
      if (this._practiceLevel !== undefined && !this._practiceRating) return;
      this.ready = true;
      this._initFailed = false;
      if (this._initTimer) { clearTimeout(this._initTimer); this._initTimer = null; }
      console.log('Engine: UCI ready');
      if (this._pending) {
        const { fen, depth, multiPv } = this._pending;
        this._pending = null;
        this.analyze(fen, depth, multiPv);
      }
      this.onReadyCallback?.(this._practiceRating);
      return;
    }

    // Search info lines
    if (line.startsWith('info') && line.includes('depth') && this._searching) {
      if (this._stoppingForRestart) return;
      this.parseInfo(line);
    }

    // Final bestmove
    if (line.startsWith('bestmove') && this._searching) {
      if (this._stoppingForRestart) {
        this._searching = false;
        this._stoppingForRestart = false;
        const queued = this._queuedAnalysis;
        this._queuedAnalysis = null;
        if (queued) this.beginSearch(queued.fen, queued.depth, queued.multiPv);
        return;
      }
      const m = line.match(/^bestmove\s+(\S+)/);
      const best = m?.[1] || this._pv[0] || '';
      this._searching = false;
      this.clearResultTimer();
      const isUsablePv = (pvArr: string[], mateScore: number | undefined) => pvArr.length > 1 || (mateScore != null && pvArr.length > 0);
      const finalPv = isUsablePv(this._pv, this._mate) ? this._pv : (isUsablePv(this._lastGoodPv, this._mate) ? this._lastGoodPv : this._pv);
      this.onResultCallback?.({
        evaluation: this._eval,
        bestMove: best,
        depth: this._depth,
        mate: this._mate,
        continuation: finalPv.length > 1 ? finalPv.slice(1) : undefined,
        lines: this.getStableLines(),
        analyzedFen: this._analyzedFen,
        final: true,
      });
    }
  }

  private parseInfo(line: string): void {
    if (line.includes(' string ')) return;

    const mpvM = line.match(/\bmultipv\s+(\d+)/);
    const multipv = mpvM ? parseInt(mpvM[1], 10) : 1;
    if (multipv < 1 || multipv > this._multiPv) return;

    const dM = line.match(/\bdepth\s+(\d+)/);
    if (dM && multipv === 1) this._depth = parseInt(dM[1], 10);

    const depth = dM ? parseInt(dM[1], 10) : (this._lines[multipv]?.depth || this._depth);

    let evalCp = this._lines[multipv]?.evaluation || 0;
    let mate: number | undefined = this._lines[multipv]?.mate;

    const cpM = line.match(/\bscore\s+cp\s+(-?\d+)/);
    if (cpM) {
      const rawCp = parseInt(cpM[1], 10) / 100;
      evalCp = this._rootBlackToMove ? -rawCp : rawCp;
      mate = undefined;
    }

    const mtM = line.match(/\bscore\s+mate\s+(-?\d+)/);
    if (mtM) {
      const rawMate = parseInt(mtM[1], 10);
      mate = this._rootBlackToMove ? -rawMate : rawMate;
      evalCp = mate > 0 ? 100 : -100;
    }

    const pvM = line.match(/\bpv\s+(.+)$/);
    let pv = this._lines[multipv]?.pv || [];
    if (pvM) {
      pv = pvM[1].trim().split(/\s+/);
    }

    const isUsablePv = (pvArr: string[], mateScore: number | undefined) => pvArr.length > 1 || (mateScore != null && pvArr.length > 0);

    this._lines[multipv] = { multipv, evaluation: evalCp, mate, depth, pv };
    if (isUsablePv(pv, mate)) {
      this._lastGoodLines[multipv] = { ...this._lines[multipv] };
    }

    if (multipv === 1) {
      if (cpM) { this._eval = evalCp; this._mate = undefined; }
      if (mtM) { this._mate = mate; this._eval = evalCp; }
      if (pvM) {
        this._pv = pv;
        if (isUsablePv(this._pv, this._mate)) {
          this._lastGoodPv = [...this._pv];
        }
      }
    }

    // Emit intermediate results from depth 5+
    if (this._depth >= 5 && this._pv.length > 0 && this._searching) {
      // Coalesce the three MultiPV streams. SAN formatting/rendering on the UI thread
      // must not run for every worker message while the user is moving a piece.
      if (this._resultTimer === null) {
        this._resultTimer = setTimeout(() => {
          this._resultTimer = null;
          if (!this._searching || this._stoppingForRestart) return;
          this.onResultCallback?.({
            evaluation: this._eval,
            bestMove: this._pv[0],
            depth: this._depth,
            mate: this._mate,
            continuation: this._pv.length > 1 ? this._pv.slice(1) : undefined,
            lines: this.getStableLines(),
            analyzedFen: this._analyzedFen,
          });
        }, 80);
      }
    }
  }

  private getStableLines(): EngineLine[] {
    const out: EngineLine[] = [];
    const isUsableLine = (line?: EngineLine) =>
      !!line && (line.pv.length > 1 || (line.mate != null && line.pv.length > 0));

    for (let i = 1; i <= this._multiPv; i++) {
      const line = this._lines[i];
      const goodLine = this._lastGoodLines[i];
      if (isUsableLine(line)) {
        out.push(line!);
      } else if (isUsableLine(goodLine)) {
        out.push(goodLine!);
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /*  Public API  (same contract as before)                              */
  /* ------------------------------------------------------------------ */

  public onResult(callback: (result: EngineResult) => void): void {
    this.onResultCallback = callback;
  }

  public onError(callback: () => void): void {
    this.onErrorCallback = callback;
  }

  /** Used by a dedicated practice session to start only after options are verified. */
  public onReady(callback: (rating: PracticeRating | null) => void): void {
    this.onReadyCallback = callback;
    if (this.ready) callback(this._practiceRating);
  }

  public analyze(fen: string, depth: number = 18, requestedLines: number = 3): void {
    const multiPv = this._practiceLevel !== undefined ? 1 : Number.isFinite(requestedLines) ? Math.max(1, Math.min(5, Math.round(requestedLines))) : 3;
    if (!this._worker) return;
    if (!this.ready) { this._pending = { fen, depth, multiPv }; return; }

    if (this._searching) {
      this.clearResultTimer();
      this._queuedAnalysis = { fen, depth, multiPv };
      this._stoppingForRestart = true;
      this.send('stop');
      return;
    }

    this.beginSearch(fen, depth, multiPv);
  }

  private beginSearch(fen?: string, depth = 18, multiPv = 3): void {
    if (this._multiPv !== multiPv) {
      this._multiPv = multiPv;
      this.send(`setoption name MultiPV value ${multiPv}`);
    }
    this.clearResultTimer();
    this._searching = true;
    this._depth = 0;
    this._eval = 0;
    this._mate = undefined;
    this._pv = [];
    this._lastGoodPv = [];
    this._lines = {};
    this._lastGoodLines = {};

    const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    this._analyzedFen = (!fen || fen === 'startpos') ? START_FEN : fen;
    this._rootBlackToMove = this._analyzedFen.split(' ')[1] === 'b';

    const pos = (!fen || fen === 'startpos') ? 'position startpos' : `position fen ${fen}`;
    this.send(pos);
    if (this._practiceRating) {
      const fullStrength = this._practiceRating.elo === 'max';
      // Do not change computer practice opened from a finished multiplayer game.
      if (this._legacyPracticeTiming) this.send(fullStrength ? 'go depth 16' : 'go movetime 800');
      else this.send(`go movetime ${fullStrength ? MAX_PRACTICE_MS : LIMITED_PRACTICE_MS}`);
    } else {
      this.send(`go depth ${depth}`);
    }
  }

  public stop(): void {
    this.clearResultTimer();
    this._queuedAnalysis = null;
    // UCI stop is asynchronous. Consume the old bestmove before starting another
    // position, otherwise it can be misreported as the new position's result.
    if (this._searching && !this._stoppingForRestart) {
      this._stoppingForRestart = true;
      this.send('stop');
    }
  }

  public destroy(): void {
    this.stop();
    if (this._initTimer) { clearTimeout(this._initTimer); this._initTimer = null; }
    this._worker?.terminate();
    this._worker = null;
    this.ready = false;
    this._searching = false;
    this._stoppingForRestart = false;
  }

  public isReady(): boolean {
    return this.ready;
  }

  public hasFailed(): boolean {
    return this._initFailed;
  }

  private clearResultTimer(): void {
    if (this._resultTimer !== null) clearTimeout(this._resultTimer);
    this._resultTimer = null;
  }
}
