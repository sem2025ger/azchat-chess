import { Chess } from 'chess.js';
import { StockfishEngine, type PracticeLevel, type PracticeRating, type PracticeStrength } from './StockfishEngine.ts';
import { appendMultiverseMove, createMultiverseBranch, type MultiverseBranch } from './multiverse.ts';

export interface RatedPracticeOptions {
  elo: PracticeLevel;
  legacyTiming?: boolean;
  onRating?: (elo: PracticeLevel, range: { min: number; max: number }) => void;
  onThinking?: (thinking: boolean) => void;
}

/** Own worker: never shares analysis-engine callbacks or UCI searches. */
export class MultiverseComputerSession {
  private engine: StockfishEngine | null = null;
  private branch: MultiverseBranch;
  private human: 'w' | 'b';
  private depth: number;
  private pending = false;
  private starting = false;
  private closed = false;
  private onChange: (branch: MultiverseBranch) => void;
  private onFailure: () => void;
  private practice?: RatedPracticeOptions;
  private rating: PracticeRating | null = null;
  private failed = false;
  private redoTurns: { moves: string[]; positions: string[]; failed: boolean }[] = [];

  constructor(fen: string, human: 'w' | 'b', depth: number, onChange: (branch: MultiverseBranch) => void, onFailure: () => void, practice?: RatedPracticeOptions) {
    if (!Number.isInteger(depth) || depth < 1 || depth > 20) throw new Error('Invalid computer level');
    this.branch = createMultiverseBranch(fen, 'Computer practice', 'computer');
    if (new Chess(this.branch.rootFen).isGameOver()) throw new Error('Position is already finished');
    this.human = human;
    this.depth = depth;
    this.onChange = onChange;
    this.onFailure = onFailure;
    this.practice = practice && { ...practice };
    this.startEngine();
  }

  private setWaiting(starting: boolean, pending: boolean): void {
    const wasWaiting = this.isComputerThinking();
    this.starting = starting;
    this.pending = pending;
    const waiting = this.isComputerThinking();
    if (wasWaiting !== waiting) this.practice?.onThinking?.(waiting);
  }

  private startEngine(): void {
    if (this.practice) this.setWaiting(true, false);
    const engine = this.practice ? new StockfishEngine({ practiceLevel: this.practice.elo, legacyPracticeTiming: this.practice.legacyTiming }) : new StockfishEngine();
    this.engine = engine;
    const fail = () => {
      if (this.closed || engine !== this.engine || this.failed) return;
      this.failed = true;
      this.setWaiting(false, false);
      this.onFailure();
    };
    engine.onResult(result => {
      if (this.closed || engine !== this.engine || !this.pending || result.analyzedFen !== this.currentFen() || !result.final) return;
      try {
        this.branch = appendMultiverseMove(this.branch, result.bestMove);
        this.setWaiting(false, false);
        this.onChange(this.branch);
      } catch { fail(); }
    });
    engine.onError(fail);
    if (!this.practice) {
      this.nextComputerMove();
      return;
    }
    if (engine.hasFailed()) {
      fail();
      return;
    }
    engine.onReady(rating => {
      if (this.closed || engine !== this.engine || this.failed || !this.starting || !rating) return;
      this.rating = rating;
      this.practice?.onRating?.(rating.elo, { min: rating.min, max: rating.max });
      this.nextComputerMove();
    });
  }

  private currentFen(): string { return this.branch.positions[this.branch.positions.length - 1]; }
  private nextComputerMove(): void {
    if (this.closed || this.failed) return;
    const game = new Chess(this.currentFen());
    const waiting = !game.isGameOver() && game.turn() !== this.human;
    this.setWaiting(false, waiting);
    if (waiting) this.engine?.analyze(game.fen(), this.depth, 1);
  }

  setLevel(elo: PracticeStrength): void {
    if (!this.practice || this.closed || this.practice.elo === elo) return;
    this.practice.elo = elo;
    // Negotiate on a fresh worker, replacing any in-flight search without accepting its result.
    this.replaceWorker();
    this.startEngine();
  }

  private replaceWorker(): void {
    const previous = this.engine;
    this.engine = null;
    previous?.destroy();
    this.failed = false;
    this.rating = null;
  }

  move(uci: string): boolean {
    if (this.closed || this.isComputerThinking() || this.failed) return false;
    const game = new Chess(this.currentFen());
    if (game.isGameOver() || game.turn() !== this.human) return false;
    try {
      this.branch = appendMultiverseMove(this.branch, uci);
      this.redoTurns = [];
      this.onChange(this.branch);
      this.nextComputerMove();
      return true;
    } catch { return false; }
  }

  private latestHumanPly(): number {
    for (let i = this.branch.moves.length - 1; i >= 0; i--) {
      if (this.branch.positions[i].split(' ')[1] === this.human) return i;
    }
    return -1;
  }

  canTakeback(): boolean {
    return Boolean(this.practice) && !this.closed && !this.isComputerThinking() && this.latestHumanPly() >= 0;
  }

  takeback(): boolean {
    if (!this.canTakeback()) return false;
    const ply = this.latestHumanPly();
    this.redoTurns.push({
      moves: this.branch.moves.slice(ply),
      positions: this.branch.positions.slice(ply + 1),
      failed: this.failed,
    });
    this.branch = { ...this.branch, moves: this.branch.moves.slice(0, ply), positions: this.branch.positions.slice(0, ply + 1) };
    // A user can replay the same move immediately; ignore replies from the old worker.
    this.replaceWorker();
    this.onChange(this.branch);
    this.startEngine();
    return true;
  }

  canRedo(): boolean {
    return Boolean(this.practice) && !this.closed && !this.isComputerThinking() && this.redoTurns.length > 0;
  }

  redo(): boolean {
    if (!this.canRedo()) return false;
    const turn = this.redoTurns.pop();
    if (!turn) return false;
    const wasFailed = this.failed;
    this.failed ||= turn.failed;
    this.branch = {
      ...this.branch,
      moves: [...this.branch.moves, ...turn.moves],
      positions: [...this.branch.positions, ...turn.positions],
    };
    // Restore the exact cached reply (or unanswered terminal/error ply), not another search.
    this.onChange(this.branch);
    if (!wasFailed && this.failed) this.onFailure();
    return true;
  }

  getBranch(): MultiverseBranch { return this.branch; }
  getRating(): PracticeRating | null { return this.rating; }
  isComputerThinking(): boolean { return this.starting || this.pending; }
  stop(): void {
    if (this.closed) return;
    this.closed = true;
    this.starting = false;
    this.pending = false;
    this.redoTurns = [];
    this.engine?.destroy();
    this.engine = null;
  }
}
