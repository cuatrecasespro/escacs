// Catalan chess vocabulary and board facts derived only from the rules (chess.js).
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';

export const PIECE = {
  p: ['el peó', 'peó'],
  n: ['el cavall', 'cavall'],
  b: ['l’alfil', 'alfil'],
  r: ['la torre', 'torre'],
  q: ['la dama', 'dama'],
  k: ['el rei', 'rei'],
} as const;

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const colorName = (c: Color) => (c === 'w' ? 'les blanques' : 'les negres');
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

const toCa: Record<string, string> = { K: 'R', Q: 'D', R: 'T', B: 'A', N: 'C' };
const fromCa: Record<string, string> = { R: 'K', D: 'Q', T: 'R', A: 'B', C: 'N' };

/** English SAN → Catalan algebraic notation (R rei, D dama, T torre, A alfil, C cavall). */
export const sanCa = (san: string) => san.replace(/[KQRBN]/g, (c) => toCa[c]!);

/** Square with the right Catalan article: «d’e4», «de c3». */
export const fromSq = (sq: string) => (/^[aeh]/.test(sq) ? `d’${sq}` : `de ${sq}`);

/** Parse a move typed by the user: Catalan SAN, English SAN or coordinates (e2e4). */
export function parseMove(fen: string, text: string): Move | null {
  const raw = text.trim().replace(/[!?]+$/, '').replace(/0-0-0/g, 'O-O-O').replace(/0-0/g, 'O-O');
  if (!raw) return null;
  const attempts = [raw.replace(/[RDTAC]/g, (c) => fromCa[c]!), raw];
  const coords = raw.toLowerCase().match(/^([a-h][1-8])\s*-?\s*([a-h][1-8])([qrbn])?$/);
  for (const san of attempts) {
    try { return new Chess(fen).move(san); } catch { /* try the next reading */ }
  }
  if (coords) {
    try { return new Chess(fen).move({ from: coords[1]!, to: coords[2]!, promotion: coords[3] ?? 'q' }); } catch { return null; }
  }
  return null;
}

/** A spoken Catalan sentence for a move. */
export function describe(move: Move): string {
  let phrase: string;
  if (move.isKingsideCastle()) phrase = 'Enroc curt';
  else if (move.isQueensideCastle()) phrase = 'Enroc llarg';
  else {
    const subject = PIECE[move.piece][0];
    const piece = subject.charAt(0).toUpperCase() + subject.slice(1);
    phrase = move.captured
      ? `${piece} ${fromSq(move.from)} captura${move.isEnPassant() ? ' al pas' : ''} ${PIECE[move.captured][0]} a ${move.to}`
      : `${piece} va ${fromSq(move.from)} a ${move.to}`;
    if (move.promotion) phrase += ` i es converteix en ${PIECE[move.promotion][1]}`;
  }
  const check = move.san.endsWith('#') ? ' Escac i mat.' : move.san.endsWith('+') ? ' Escac.' : '';
  return `${phrase}.${check}`;
}

/** Plays UCI moves from a position, keeping the legal prefix. */
export function replay(fen: string, uci: readonly string[]): Move[] {
  const moves: Move[] = [];
  try {
    const board = new Chess(fen);
    for (const token of uci) {
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(token)) break;
      const move = board.move({ from: token.slice(0, 2), to: token.slice(2, 4), promotion: token[4] });
      if (move.lan !== token) break;
      moves.push(move);
    }
  } catch { /* illegal: keep prefix */ }
  return moves;
}

export const lineSan = (moves: readonly Move[]) => moves.map((m) => sanCa(m.san)).join(' ');

/** Material balance from White's point of view. */
export function material(fen: string): number {
  let total = 0;
  for (const row of new Chess(fen).board()) for (const p of row) if (p) total += (p.color === 'w' ? 1 : -1) * VALUE[p.type];
  return total;
}

export interface Danger { square: Square; type: PieceSymbol; attackers: Square[]; defended: boolean }

/** Pieces of `color` that can be taken with profit: undefended, or attacked by something cheaper. */
export function hanging(fen: string, color: Color): Danger[] {
  const board = new Chess(fen);
  const found: Danger[] = [];
  for (const row of board.board()) for (const p of row) {
    if (!p || p.color !== color || p.type === 'k') continue;
    const attackers = board.attackers(p.square, other(color));
    if (!attackers.length) continue;
    const defended = board.attackers(p.square, color).length > 0;
    const cheapest = Math.min(...attackers.map((s) => VALUE[board.get(s)!.type] || 100));
    if (!defended || cheapest < VALUE[p.type]) found.push({ square: p.square, type: p.type, attackers, defended });
  }
  return found.sort((a, b) => VALUE[b.type] - VALUE[a.type]);
}

/** The same position with the other side to move («què faria el rival si tornés a jugar?»). */
export function nullMove(fen: string): string | null {
  const board = new Chess(fen);
  if (board.inCheck()) return null;
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  const flipped = parts.join(' ');
  try {
    const test = new Chess(flipped);
    return test.inCheck() ? null : flipped;
  } catch { return null; }
}

export function dangerText(list: Danger[]): string {
  const names = list.slice(0, 2).map((d) => `${PIECE[d.type][0]} ${fromSq(d.square)}`);
  return names.join(' i ');
}
