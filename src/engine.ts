// A persistent local Stockfish (WASM, single thread) driven over UCI.
import type { Move } from 'chess.js';
import type { Line, Score } from './analysis';

export const toUci = (m: Move) => m.from + m.to + (m.promotion || '');

/** Parses a complete (non-bound) `info … pv …` line. Score is from the side to move. */
export function readInfo(message: string): Line | null {
  const m = message.match(/^info .*?\bdepth (\d+)\b.*?\bscore (cp|mate) (-?\d+)( (?:lower|upper)bound)?.*? pv (.+)$/);
  if (!m || m[4]) return null;
  const multipv = Number(message.match(/\bmultipv (\d+)/)?.[1] ?? 1);
  const n = Number(m[3]);
  const score: Score = m[2] === 'mate' ? { mate: n } : { cp: n };
  const uci = m[5]!.trim().split(/\s+/);
  if (!uci.every((x) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(x))) return null;
  return { multipv, depth: Number(m[1]), score, uci };
}

export interface SearchOptions {
  movetime?: number;
  depth?: number;
  multipv?: number;
  searchmoves?: string[];
  /** Playing strength: Skill Level 0–20, or an Elo (1320+) with UCI_LimitStrength. */
  skill?: number;
  elo?: number;
}
export interface SearchResult { best: string | null; lines: Line[] }

export class Engine {
  private worker: Worker;
  private handlers = new Set<(line: string) => void>();
  private ready: Promise<void>;
  private chain: Promise<unknown> = Promise.resolve();
  private options = new Map<string, string>();

  constructor() {
    this.worker = new Worker(new URL(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`, location.href));
    this.worker.onmessage = ({ data }) => {
      if (typeof data !== 'string') return;
      for (const line of data.split(/\r?\n/)) for (const h of [...this.handlers]) h(line);
    };
    this.ready = (async () => {
      await this.until('uciok', () => this.post('uci'), 30000);
      this.post('setoption name Hash value 16');
      await this.until('readyok', () => this.post('isready'), 30000);
    })();
  }

  private post(cmd: string) { this.worker.postMessage(cmd); }

  private until(token: string, send: () => void, timeout: number) {
    return new Promise<void>((resolve, reject) => {
      const done = (line: string) => {
        if (line.trim() !== token) return;
        this.handlers.delete(done); clearTimeout(timer); resolve();
      };
      const timer = setTimeout(() => { this.handlers.delete(done); reject(new Error('Stockfish no respon.')); }, timeout);
      this.handlers.add(done);
      send();
    });
  }

  private async set(name: string, value: string | number | boolean) {
    const v = String(value);
    if (this.options.get(name) === v) return;
    this.options.set(name, v);
    this.post(`setoption name ${name} value ${v}`);
  }

  /** Searches are queued: one at a time, in order. */
  search(fen: string, o: SearchOptions = {}): Promise<SearchResult> {
    const run = async (): Promise<SearchResult> => {
      await this.ready;
      await this.set('MultiPV', o.multipv ?? 1);
      await this.set('UCI_LimitStrength', o.elo !== undefined);
      if (o.elo !== undefined) await this.set('UCI_Elo', o.elo);
      await this.set('Skill Level', o.skill ?? 20);
      await this.until('readyok', () => this.post('isready'), 15000);
      const lines = new Map<number, Line>();
      return new Promise<SearchResult>((resolve) => {
        const movetime = o.movetime ?? 800;
        const guard = setTimeout(() => this.post('stop'), movetime + 10000);
        const listen = (line: string) => {
          if (line.startsWith('info ')) {
            const info = readInfo(line);
            if (info) lines.set(info.multipv, info);
          } else if (line.startsWith('bestmove')) {
            this.handlers.delete(listen); clearTimeout(guard);
            const best = line.split(/\s+/)[1];
            resolve({ best: best && best !== '(none)' ? best : null, lines: [...lines.values()].sort((a, b) => a.multipv - b.multipv) });
          }
        };
        this.handlers.add(listen);
        this.post(`position fen ${fen}`);
        const parts = ['go', ...(o.depth ? ['depth', String(o.depth)] : []), 'movetime', String(movetime)];
        if (o.searchmoves?.length) parts.push('searchmoves', ...o.searchmoves);
        this.post(parts.join(' '));
      });
    };
    const job = this.chain.then(run, run);
    this.chain = job.catch(() => undefined);
    return job;
  }

  /** Ends the running search early (its promise still resolves). */
  stop() { this.post('stop'); }
}

let shared: { coach?: Engine; rival?: Engine } = {};
/** The coach analyses at full strength; the rival plays at the chosen level. */
export const engines = () => {
  shared.coach ??= new Engine();
  shared.rival ??= new Engine();
  return shared as { coach: Engine; rival: Engine };
};
