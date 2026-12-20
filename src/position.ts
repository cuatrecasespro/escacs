// Positional facts derived from the rules alone (no engine): structure, files,
// outposts, development, king safety, and what a move changes. Everything here
// is deterministic and unit-tested; the coach combines it with Stockfish lines.
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import { PIECE, VALUE, fromSq, hanging, other, sanCa } from './chessca';

const FILES = 'abcdefgh';
const fileOf = (s: string) => s.charCodeAt(0) - 97;
const rankOf = (s: string) => Number(s[1]);
const at = (f: number, r: number) => `${FILES[f]}${r}` as Square;
const onBoard = (f: number, r: number) => f >= 0 && f < 8 && r >= 1 && r <= 8;
/** Rank seen from `c`'s side (1 = own back rank). */
const rel = (c: Color, r: number) => (c === 'w' ? r : 9 - r);
const CENTRE: Square[] = ['d4', 'e4', 'd5', 'e5'];

type Piece = { square: Square; type: PieceSymbol; color: Color };
const pieces = (b: Chess, c?: Color, t?: PieceSymbol): Piece[] => {
  const out: Piece[] = [];
  for (const row of b.board()) for (const p of row) if (p && (!c || p.color === c) && (!t || p.type === t)) out.push(p);
  return out;
};

/** «el teu cavall de c3» / «l’alfil de c8 del rival» / neutral «el cavall de c3». */
export function ref(type: PieceSymbol, square: string, color: Color, you?: Color): string {
  if (!you) return `${PIECE[type][0]} ${fromSq(square)}`;
  if (color === you) return `${type === 'q' || type === 'r' ? 'la teva' : 'el teu'} ${PIECE[type][1]} ${fromSq(square)}`;
  return `${PIECE[type][0]} ${fromSq(square)} del rival`;
}

/* ------------------------------------------------------------- geometry */

const DIRS: Record<string, [number, number][]> = {
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  q: [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]],
  n: [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]],
  k: [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]],
};

/** Squares a piece controls (attacks or defends), stopping at the first blocker. */
export function controls(b: Chess, square: Square): Square[] {
  const p = b.get(square);
  if (!p) return [];
  const f = fileOf(square), r = rankOf(square);
  if (p.type === 'p') {
    const d = p.color === 'w' ? 1 : -1;
    return [[f - 1, r + d], [f + 1, r + d]].filter(([x, y]) => onBoard(x!, y!)).map(([x, y]) => at(x!, y!));
  }
  const out: Square[] = [];
  const slide = p.type === 'b' || p.type === 'r' || p.type === 'q';
  for (const [dx, dy] of DIRS[p.type]!) {
    let x = f + dx, y = r + dy;
    while (onBoard(x, y)) {
      out.push(at(x, y));
      if (!slide || b.get(at(x, y))) break;
      x += dx; y += dy;
    }
  }
  return out;
}

/* ------------------------------------------------------------ structure */

const pawnRanks = (b: Chess, c: Color) => {
  const files: number[][] = Array.from({ length: 8 }, () => []);
  for (const p of pieces(b, c, 'p')) files[fileOf(p.square)]!.push(rankOf(p.square));
  return files;
};

export interface Structure { isolated: Square[]; doubled: string[]; passed: Square[]; backward: Square[] }

export function structure(b: Chess, c: Color): Structure {
  const own = pawnRanks(b, c), enemy = pawnRanks(b, other(c));
  const d = c === 'w' ? 1 : -1;
  const s: Structure = { isolated: [], doubled: [], passed: [], backward: [] };
  for (let f = 0; f < 8; f++) {
    if (own[f]!.length > 1) s.doubled.push(FILES[f]!);
    for (const r of own[f]!) {
      const sq = at(f, r);
      const adj = [f - 1, f + 1].filter((x) => x >= 0 && x < 8);
      if (adj.every((x) => own[x]!.length === 0)) s.isolated.push(sq);
      const ahead = (er: number) => (c === 'w' ? er > r : er < r);
      if ([f, ...adj].every((x) => !enemy[x]!.some(ahead))) s.passed.push(sq);
      // Backward: no friendly pawn level or behind on adjacent files, and the stop square is hit by an enemy pawn.
      const support = adj.some((x) => own[x]!.some((or) => (c === 'w' ? or <= r : or >= r)));
      const stop = r + d;
      const hit = adj.some((x) => enemy[x]!.includes(stop + d));
      if (!support && !s.isolated.includes(sq) && hit && onBoard(f, stop) && !b.get(at(f, stop))) s.backward.push(sq);
    }
  }
  return s;
}

export const fileState = (b: Chess, f: number, c: Color): 'open' | 'half' | 'closed' => {
  const own = pawnRanks(b, c)[f]!.length, enemy = pawnRanks(b, other(c))[f]!.length;
  if (!own && !enemy) return 'open';
  return own ? 'closed' : 'half';
};

/** A square in the opponent's half, covered by an own pawn, that no enemy pawn can ever attack. */
export function isOutpost(b: Chess, square: Square, c: Color): boolean {
  const f = fileOf(square), r = rankOf(square);
  if (rel(c, r) < 4 || rel(c, r) > 6) return false;
  const d = c === 'w' ? 1 : -1;
  const covered = [f - 1, f + 1].some((x) => onBoard(x, r - d) && b.get(at(x, r - d))?.type === 'p' && b.get(at(x, r - d))?.color === c);
  if (!covered) return false;
  const enemy = pawnRanks(b, other(c));
  return [f - 1, f + 1].every((x) => x < 0 || x > 7 || !enemy[x]!.some((er) => (c === 'w' ? er > r : er < r)));
}

/** Squares in `c`'s camp that its pawns can no longer guard, and that the opponent is using. */
export function holes(b: Chess, c: Color): Square[] {
  const own = pawnRanks(b, c);
  const out: Square[] = [];
  for (let f = 1; f < 7; f++) for (const rr of [3, 4]) {
    const r = c === 'w' ? rr : 9 - rr;
    const guardable = [f - 1, f + 1].some((x) => own[x]!.some((or) => (c === 'w' ? or < r : or > r)));
    if (guardable) continue;
    const sq = at(f, r);
    const occupant = b.get(sq);
    const used = (occupant && occupant.color !== c && occupant.type !== 'p')
      || b.attackers(sq, other(c)).some((s) => b.get(s)?.type === 'n');
    if (used) out.push(sq);
  }
  return out;
}

const HOME: Record<Color, Record<string, PieceSymbol>> = {
  w: { b1: 'n', g1: 'n', c1: 'b', f1: 'b' },
  b: { b8: 'n', g8: 'n', c8: 'b', f8: 'b' },
};
export const undeveloped = (b: Chess, c: Color): Square[] =>
  Object.entries(HOME[c]).filter(([s, t]) => b.get(s as Square)?.type === t && b.get(s as Square)?.color === c).map(([s]) => s as Square);

const kingSquare = (b: Chess, c: Color) => pieces(b, c, 'k')[0]?.square;
export const castled = (b: Chess, c: Color) => {
  const k = kingSquare(b, c);
  return !!k && rel(c, rankOf(k)) === 1 && 'bcgh'.includes(k[0]!);
};

/** Pieces of `c` pressing on the squares around the enemy king. */
export function kingPressure(b: Chess, c: Color): number {
  const k = kingSquare(b, other(c));
  if (!k) return 0;
  const zone = new Set([k, ...controls(b, k)]);
  return pieces(b, c).filter((p) => p.type !== 'k' && p.type !== 'p' && controls(b, p.square).some((s) => zone.has(s))).length;
}

/* -------------------------------------------------------------- features */

export interface Feature { key: string; color: Color; good: boolean; text: string; squares: Square[] }

/** Static features of the position, phrased for the learner (`you`). */
export function features(fen: string, you?: Color): Feature[] {
  const b = new Chess(fen);
  const out: Feature[] = [];
  const full = Number(fen.split(' ')[5] ?? 1);
  for (const c of ['w', 'b'] as Color[]) {
    const who = you ? (c === you ? 'Tu' : 'El rival') : c === 'w' ? 'Les blanques' : 'Les negres';
    const st = structure(b, c);
    const lazy = undeveloped(b, c);
    if (lazy.length && full >= 6) out.push({ key: 'undeveloped', color: c, good: false, squares: lazy,
      text: `${who} ${you && c !== you ? 'té' : you ? 'tens' : 'tenen'} ${lazy.length === 1 ? 'una peça menor' : `${['', '', 'dues', 'tres', 'quatre'][lazy.length] ?? lazy.length} peces menors`} sense treure (${lazy.map((s) => `${PIECE[b.get(s)!.type][1]} ${fromSq(s)}`).join(', ')}).` });
    const k = kingSquare(b, c);
    if (k && !castled(b, c) && k[0] === 'e' && full >= 8 && pieces(b, other(c), 'q').length)
      out.push({ key: 'king-centre', color: c, good: false, squares: [k], text: `${kingRef(c, you)} encara és al centre.` });
    if (k && castled(b, c)) {
      const files = 'fgh'.includes(k[0]!) ? [5, 6, 7] : [0, 1, 2];
      const shield = files.filter((f) => pawnRanks(b, c)[f]!.some((r) => rel(c, r) <= 3)).length;
      if (shield <= 1) out.push({ key: 'king-shield', color: c, good: false, squares: [k], text: `${kingRef(c, you)} té pocs peons al davant: està exposat.` });
    }
    for (const s of st.isolated) out.push({ key: 'isolated', color: c, good: false, squares: [s], text: `${cap(ref('p', s, c, you))} està aïllat: cap altre peó el pot defensar.` });
    for (const f of st.doubled) out.push({ key: 'doubled', color: c, good: false, squares: pieces(b, c, 'p').filter((p) => p.square[0] === f).map((p) => p.square), text: `${who} ${you && c === you ? 'tens' : you ? 'té' : 'tenen'} peons doblats a la columna ${f}.` });
    for (const s of st.backward) out.push({ key: 'backward', color: c, good: false, squares: [s], text: `${cap(ref('p', s, c, you))} és endarrerit: cap altre peó no el pot ajudar.` });
    for (const s of st.passed) out.push({ key: 'passed', color: c, good: true, squares: [s], text: `${cap(ref('p', s, c, you))} és passat: només el poden aturar les peces.` });
    for (const s of holes(b, c)) out.push({ key: 'hole', color: c, good: false, squares: [s], text: `${s} és un forat ${you ? (c === you ? 'al teu camp' : 'al camp del rival') : ''}: cap peó no hi pot fer fora una peça.`.replace(' :', ':') });
    for (const p of pieces(b, c).filter((x) => (x.type === 'n' || x.type === 'b') && isOutpost(b, x.square, c)))
      out.push({ key: 'outpost', color: c, good: true, squares: [p.square], text: `${ref(p.type, p.square, c, you)[0]!.toUpperCase()}${ref(p.type, p.square, c, you).slice(1)} és en una casella forta: cap peó no el pot fer fora.` });
    for (const p of pieces(b, c).filter((x) => x.type === 'r')) {
      const fs = fileState(b, fileOf(p.square), c);
      if (rel(c, rankOf(p.square)) === 7) out.push({ key: 'seventh', color: c, good: true, squares: [p.square], text: `${cap(ref('r', p.square, c, you))} és a la setena fila, on ataca els peons de l’altre bàndol.` });
      else if (fs !== 'closed') out.push({ key: 'rook-file', color: c, good: true, squares: [p.square], text: `${cap(ref('r', p.square, c, you))} controla una columna ${fs === 'open' ? 'oberta' : 'semioberta'}.` });
    }
    const bishops = pieces(b, c, 'b').length, theirs = pieces(b, other(c), 'b').length;
    if (bishops >= 2 && theirs < 2) out.push({ key: 'bishop-pair', color: c, good: true, squares: pieces(b, c, 'b').map((p) => p.square), text: `${who} ${you && c === you ? 'tens' : you ? 'té' : 'tenen'} la parella d’alfils, que controla caselles dels dos colors.` });
    const centre = pieces(b, c, 'p').filter((p) => CENTRE.includes(p.square));
    if (centre.length >= 2) out.push({ key: 'centre', color: c, good: true, squares: centre.map((p) => p.square), text: `${who} ${you && c === you ? 'domines' : you ? 'domina' : 'dominen'} el centre amb els peons de ${centre.map((p) => p.square).join(' i ')}.` });
  }
  return out;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const kingRef = (c: Color, you?: Color) => (you ? (c === you ? 'El teu rei' : 'El rei del rival') : `El rei ${c === 'w' ? 'blanc' : 'negre'}`);

/* ------------------------------------------------------- what a move does */

export type ReasonKind = 'tactic' | 'castle' | 'capture' | 'attack' | 'escape' | 'defend' | 'prepare' | 'outpost' | 'file' | 'seventh'
  | 'passed' | 'develop' | 'centre' | 'line' | 'king' | 'check' | 'weak';
export interface Reason { kind: ReasonKind; text: string; squares: Square[]; weight: number }

const WEIGHT: Record<ReasonKind, number> = {
  tactic: 14,
  castle: 9, capture: 9, attack: 8, escape: 8, defend: 7, prepare: 7, outpost: 6, seventh: 6, file: 5,
  passed: 6, develop: 5, centre: 4, line: 3, king: 4, check: 2, weak: 1,
};

const lineReach = (b: Chess, s: Square) => controls(b, s).length;

/** The first two pieces along a ray from `from`. */
function ray(b: Chess, from: Square, dx: number, dy: number): Piece[] {
  const out: Piece[] = [];
  let x = fileOf(from) + dx, y = rankOf(from) + dy;
  while (onBoard(x, y) && out.length < 2) {
    const p = b.get(at(x, y));
    if (p) out.push({ ...p, square: at(x, y) });
    x += dx; y += dy;
  }
  return out;
}

const listCa = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} i ${xs.at(-1)}`);

/**
 * Tactical patterns a move creates, by name: double attack (fork), pin,
 * skewer / x-ray, discovered attack and double check. Strongest first.
 */
export function tactics(move: Move, you?: Color): Reason[] {
  const before = new Chess(move.before), after = new Chess(move.after);
  const c = move.color, them = other(c);
  const out: Reason[] = [];
  const add = (text: string, squares: Square[], bonus: number) => out.push({ kind: 'tactic', text, squares, weight: WEIGHT.tactic + bonus });
  const name = (p: Piece) => ref(p.type, p.square, p.color, you);
  const defended = (b: Chess, sq: Square, col: Color) => b.attackers(sq, col).length > 0;
  const mover = VALUE[move.piece];
  const to = move.to as Square;
  const king = pieces(after, them, 'k')[0];
  const check = after.inCheck();
  // Worth attacking: the king, a piece worth more than the attacker, or one with no defence.
  const target = (p: Piece) => p.type === 'k' || (p.type !== 'p' && (VALUE[p.type] > mover || !defended(after, p.square, them)));
  const hits = (sq: Square) => pieces(after, them).filter((p) => after.attackers(p.square, c).includes(sq) && target(p));
  const subject = PIECE[move.piece][0];

  // Discovered attack / double check: another piece of ours now hits something through the square left.
  const disc = pieces(after, c).filter((p) => p.square !== to && ['b', 'r', 'q'].includes(p.type)).flatMap((s) =>
    pieces(after, them).filter((p) => after.attackers(p.square, c).includes(s.square) && !before.attackers(p.square, c).includes(s.square) && (p.type === 'k' || VALUE[p.type] >= 3 || !defended(after, p.square, them)))
      .map((p) => ({ by: s, p })));
  const direct = hits(to);
  const checkers = king ? after.attackers(king.square, c) : [];
  if (check && checkers.length >= 2) add(`Escac doble: ${subject} i ${PIECE[after.get(checkers.find((s) => s !== to) ?? to)!.type][0]} fan escac alhora. L’únic recurs és moure el rei.`, [...checkers], 3);
  else if (disc[0]) {
    const d = disc[0];
    add(`Atac a la descoberta: en moure ${subject}, ${PIECE[d.by.type][0]} ${fromSq(d.by.square)} queda lliure i ${d.p.type === 'k' ? 'fa escac' : `ataca ${name(d.p)}`}.${direct.length ? ` I ${subject} ataca ${listCa(direct.map(name))}: dues amenaces alhora.` : ''}`, [d.p.square, ...direct.map((p) => p.square)], 2);
  }

  // Trapped piece: attacked, not safely defended, and every square it can go to loses it too.
  const cheapestOn = (b: Chess, sq: Square, col: Color) => Math.min(...b.attackers(sq, col).map((s) => VALUE[b.get(s)!.type]));
  const lostOn = (b: Chess, sq: Square, value: number, col: Color) =>
    b.attackers(sq, other(col)).length > 0 && (!b.attackers(sq, col).length || cheapestOn(b, sq, other(col)) < value);
  for (const p of pieces(after, them)) {
    if (check || p.type === 'k' || p.type === 'p' || VALUE[p.type] < 3 || after.turn() !== them) continue;
    if (!lostOn(after, p.square, VALUE[p.type], them) || lostOn(before, p.square, VALUE[p.type], them) && before.attackers(p.square, c).length === after.attackers(p.square, c).length) continue;
    const escapes = after.moves({ square: p.square, verbose: true });
    const safe = escapes.some((e) => {
      if (e.captured && VALUE[e.captured] >= VALUE[p.type]) return true;
      const b = new Chess(e.after);
      return !lostOn(b, e.to as Square, VALUE[p.type], them);
    });
    if (!safe) { add(`Peça atrapada: ${name(p)} està atacat${p.type === 'q' || p.type === 'r' ? 'da' : ''} i no té cap casella segura on anar.`, [p.square], 1.5); break; }
  }

  // Overload: one defender is the only guard of two attacked pieces; it can't do both jobs.
  const overloaded = (b: Chess) => {
    for (const d of pieces(b, them)) {
      if (d.type === 'k') continue;
      const jobs = pieces(b, them).filter((t) => t.square !== d.square && t.type !== 'k' && VALUE[t.type] >= 3
        && b.attackers(t.square, c).length > 0 && b.attackers(t.square, them).length === 1 && b.attackers(t.square, them)[0] === d.square);
      if (jobs.length >= 2) return { d, jobs };
    }
    return null;
  };
  const ov = overloaded(after);
  const ovBefore = overloaded(before);
  if (ov && !(ovBefore && ovBefore.d.square === ov.d.square)) {
    add(`Sobrecàrrega: ${name(ov.d)} és l’única defensa de ${listCa(ov.jobs.slice(0, 2).map(name))}. No pot fer les dues feines alhora.`, [ov.d.square, ...ov.jobs.map((j) => j.square)], 1);
  }

  // Fork: one piece, two or more targets.
  if (direct.length >= 2) {
    const k = direct.find((p) => p.type === 'k');
    const rest = direct.filter((p) => p.type !== 'k').sort((a, b) => VALUE[b.type] - VALUE[a.type]);
    const what = k ? `fa escac i alhora ataca ${listCa(rest.map(name))}` : `ataca alhora ${listCa(rest.map(name))}`;
    const why = 'Un atac doble és perillós perquè només es pot moure una peça per jugada.';
    add(`Atac doble: ${subject} ${what}. ${why}`, direct.map((p) => p.square), 2);
  }

  // Pin and skewer / x-ray along the moved piece's lines.
  if (['b', 'r', 'q'].includes(move.piece)) {
    for (const [dx, dy] of DIRS[move.piece]!) {
      const [first, second] = ray(after, to, dx, dy);
      if (!first || !second || first.color !== them || second.color !== them) continue;
      const big = (p: Piece) => (p.type === 'k' ? 100 : VALUE[p.type]);
      if (big(second) > big(first) && first.type !== 'k' && (second.type === 'k' || VALUE[second.type] >= 5)) {
        const absolute = second.type === 'k';
        add(`Clavada: ${subject} clava ${name(first)} contra ${second.type === 'k' ? 'el rei' : PIECE[second.type][0]}. ${absolute ? 'Aquesta peça no es pot moure.' : `Si es mou, cau ${PIECE[second.type][0]}.`}`, [first.square, second.square], 1);
        break;
      }
      if (big(first) > big(second) && (first.type === 'k' || VALUE[first.type] >= 5) && second.type !== 'p' && (big(first) > mover || first.type === 'k')) {
        add(`Raig X (enfilada): ${subject} ataca ${name(first)} i, darrere, ${name(second)}. Quan ${first.type === 'k' ? 'el rei' : PIECE[first.type][0]} s’aparti, cau ${PIECE[second.type][0]}.`, [first.square, second.square], 1);
        break;
      }
    }
  }
  return out.sort((a, b) => b.weight - a.weight);
}

/**
 * Why a move matters, from the rules: what it develops, attacks, defends,
 * opens or weakens. `you` personalises piece references; `next` is the
 * mover's following move in the engine line (for «prepara …»).
 */
export function reasons(move: Move, opts: { you?: Color; next?: Move | null } = {}): Reason[] {
  const before = new Chess(move.before), after = new Chess(move.after);
  const c = move.color, them = other(c), you = opts.you;
  const out: Reason[] = [];
  const add = (kind: ReasonKind, text: string, squares: Square[] = [], bonus = 0) => out.push({ kind, text, squares, weight: WEIGHT[kind] + bonus });

  if (move.isKingsideCastle() || move.isQueensideCastle()) add('castle', 'Posa el rei a recer i treu la torre.', [move.to as Square]);
  if (move.captured) add('capture', `Captura ${ref(move.captured, move.to, them, you)}.`, [move.to as Square], VALUE[move.captured] / 3);
  const home = HOME[c][move.from];
  if (home && home === move.piece) add('develop', `Treu ${PIECE[move.piece][0]} al joc.`, [move.to as Square]);

  // Named tactical patterns first; their single attacks aren't repeated below.
  const tac = tactics(move, you);
  out.push(...tac.slice(0, 1));
  const covered = new Set(tac.slice(0, 1).flatMap((t) => t.squares));
  // New attacks on enemy pieces.
  for (const p of pieces(after, them)) {
    if (p.type === 'k' || covered.has(p.square)) continue;
    const now = after.attackers(p.square, c).length, was = before.attackers(p.square, c).length;
    if (now <= was) continue;
    const defended = after.attackers(p.square, them).length > 0;
    const cheaper = after.attackers(p.square, c).some((s) => VALUE[after.get(s)!.type] < VALUE[p.type]);
    if (!defended || cheaper || VALUE[p.type] >= 5)
      add('attack', `Ataca ${ref(p.type, p.square, them, you)}${defended ? '' : ', que no té defensa'}.`, [p.square], VALUE[p.type] / 3 + (defended ? 0 : 1));
  }
  // Pieces made safe.
  const wasHanging = hanging(move.before, c), nowHanging = new Set(hanging(move.after, c).map((d) => d.square));
  for (const d of wasHanging) {
    if (d.square === move.from) { if (!nowHanging.has(move.to as Square)) add('escape', `Posa ${PIECE[move.piece][0]} a recer.`, [move.to as Square], VALUE[d.type] / 3); }
    else if (!nowHanging.has(d.square)) add('defend', `Defensa ${ref(d.type, d.square, c, you)}.`, [d.square], VALUE[d.type] / 3);
  }
  if (opts.next && opts.next.color === c && (opts.next.captured || /[+#]$/.test(opts.next.san)))
    add('prepare', `Prepara ${sanCa(opts.next.san)}.`, [opts.next.to as Square]);

  if ((move.piece === 'n' || move.piece === 'b') && isOutpost(after, move.to as Square, c))
    add('outpost', `Instal·la ${PIECE[move.piece][0]} a ${move.to}, una casella forta on cap peó no el pot fer fora.`, [move.to as Square]);
  if (move.piece === 'r' || move.piece === 'q') {
    const f = fileOf(move.to), fs = fileState(after, f, c);
    if (rel(c, rankOf(move.to)) === 7 && move.piece === 'r') add('seventh', `Porta la torre a la setena fila.`, [move.to as Square]);
    else if (fs !== 'closed' && fileOf(move.from) !== f) add('file', `Porta ${PIECE[move.piece][0]} a la columna ${fs === 'open' ? 'oberta' : 'semioberta'} ${FILES[f]}.`, [move.to as Square]);
  }
  if (move.piece === 'p' && pieces(after, c, 'r').length) {
    const f = fileOf(move.from);
    if (fileState(before, f, c) === 'closed' && fileState(after, f, c) !== 'closed') add('file', `Obre la columna ${FILES[f]} per a les torres.`, []);
  }
  const passedBefore = new Set(structure(before, c).passed);
  const passedAfter = structure(after, c).passed;
  for (const s of passedAfter) if (!passedBefore.has(s) && !(move.piece === 'p' && passedBefore.has(move.from as Square) && s === move.to))
    add('passed', `Crea un peó passat a ${s}.`, [s]);
  if (move.piece === 'p' && passedBefore.has(move.from as Square)) add('passed', `Avança el peó passat.`, [move.to as Square], -1);

  const centreNow = CENTRE.filter((s) => controls(after, move.to as Square).includes(s));
  if (move.piece === 'p' && CENTRE.includes(move.to as Square)) add('centre', `Ocupa el centre amb el peó ${fromSq(move.to)}.`, [move.to as Square]);
  else if (centreNow.length >= 2 && 'nbp'.includes(move.piece)) add('centre', `Controla el centre (${centreNow.join(', ')}).`, centreNow);

  // Lines opened for other own pieces (bishops, rooks, queen) by moving out of the way.
  const opened = pieces(after, c).filter((x) => 'brq'.includes(x.type) && x.square !== move.to)
    .map((p) => ({ p, gain: lineReach(after, p.square) - lineReach(before, p.square) - (p.type === 'q' ? 2 : 0) }))
    .filter((x) => x.gain >= 2).sort((x, y) => y.gain - x.gain);
  for (const { p } of opened.slice(0, 1)) add('line', `Obre línia per a ${PIECE[p.type][0]} ${fromSq(p.square)}.`, [p.square]);
  if (kingPressure(after, c) > kingPressure(before, c) && kingPressure(after, c) >= 2)
    add('king', `Suma una peça a l’atac contra el rei ${you ? (them === you ? 'teu' : 'del rival') : 'contrari'}.`, []);
  // Pawn moves that take squares in the opponent's half; pieces that newly protect friends.
  if (move.piece === 'p' && !out.some((r) => r.kind === 'centre')) {
    const gained = controls(after, move.to as Square).filter((s) => (rel(c, rankOf(s)) >= 5 || CENTRE.includes(s)) && !controls(before, move.from as Square).includes(s));
    if (gained.length) add('centre', `Controla ${gained.join(' i ')}.`, gained, -1);
  }
  if (move.piece !== 'p' && move.piece !== 'k') {
    const guarded = pieces(after, c).filter((p) => p.type !== 'k' && p.type !== 'p' && p.square !== move.to
      && controls(after, move.to as Square).includes(p.square) && before.attackers(p.square, c).length < after.attackers(p.square, c).length);
    if (guarded[0]) add('defend', `Reforça ${ref(guarded[0].type, guarded[0].square, c, you)}.`, [guarded[0].square], -2);
  }
  if (/[+#]$/.test(move.san) && !out.length) add('check', 'Fa escac.', []);
  if (!out.length && 'nbrq'.includes(move.piece)) {
    const gain = controls(after, move.to as Square).length - controls(before, move.from as Square).length;
    if (gain >= 2) add('line', `Activa ${PIECE[move.piece][0]}: a ${move.to} controla més caselles.`, [move.to as Square]);
  }

  // Weaknesses it creates for the mover.
  const sb = structure(before, c), sa = structure(after, c);
  for (const s of sa.isolated) if (!sb.isolated.includes(s) && s !== move.to) add('weak', `Però deixa aïllat el peó ${fromSq(s)}.`, [s]);
  for (const f of sa.doubled) if (!sb.doubled.includes(f)) add('weak', `Però dobla els peons a la columna ${f}.`, []);
  const k = kingSquare(after, c);
  if (move.piece === 'p' && k && castled(after, c) && Math.abs(fileOf(move.from) - fileOf(k)) <= 1 && rel(c, rankOf(move.from)) === 2)
    add('weak', 'Però afebleix els peons que protegeixen el rei.', [k]);

  const seen = new Set<string>();
  return out.filter((r) => (seen.has(r.text) ? false : (seen.add(r.text), true))).sort((a, b) => b.weight - a.weight);
}

/** One or two sentences, best first; weaknesses kept as a caveat at the end. */
export function reasonText(list: Reason[], max = 2): string {
  const good = list.filter((r) => r.kind !== 'weak').slice(0, max);
  const weak = list.filter((r) => r.kind === 'weak').slice(0, 1);
  if (!good.length && weak[0]) return weak[0].text.replace(/^Però (\w)/, (_, c: string) => c.toUpperCase());
  return [...good, ...weak].map((r) => r.text).join(' ');
}

/* ------------------------------------------------------------ plan goals */

export interface Goal { kind: string; title: string; why?: string }

/** Names what a sequence of the planner's own moves achieved. */
export function goalOf(startFen: string, moves: Move[], c: Color, you?: Color): Goal | null {
  if (!moves.length) return null;
  const start = new Chess(startFen);
  const end = new Chess(moves.at(-1)!.after);
  const mine = moves.filter((m) => m.color === c);
  if (end.isCheckmate()) return { kind: 'mate', title: 'Fer escac i mat' };
  const capture = mine.find((m) => m.captured);
  if (capture) {
    const target = ref(capture.captured!, capture.to, other(c), you);
    const undefended = new Chess(capture.before).attackers(capture.to as Square, other(c)).length === 0;
    return { kind: 'win', title: `Guanyar ${target}`, why: undefended ? 'No té cap defensa. Busca sempre primer les peces i els peons sense defensa: són els més fàcils de guanyar.' : undefined };
  }
  const outpost = mine.find((m) => (m.piece === 'n' || m.piece === 'b') && isOutpost(end, m.to as Square, c) && end.get(m.to as Square)?.type === m.piece);
  if (outpost) return { kind: 'outpost', title: `Instal·lar ${PIECE[outpost.piece][0]} a ${outpost.to}`, why: 'Allà cap peó no el podrà fer fora, i des d’allà pressiona el camp del rival.' };
  const seventh = mine.find((m) => m.piece === 'r' && rel(c, rankOf(m.to)) === 7);
  if (seventh) return { kind: 'seventh', title: 'Entrar amb la torre a la setena fila', why: 'Des d’allà ataca els peons que no s’han mogut i tanca el rei.' };
  const rookFile = mine.find((m) => (m.piece === 'r' || m.piece === 'q') && fileState(end, fileOf(m.to), c) !== 'closed' && fileOf(m.from) !== fileOf(m.to));
  if (rookFile) return { kind: 'file', title: `Prendre la columna ${rookFile.to[0]}`, why: 'Una columna sense peons propis és una autopista per a les torres.' };
  const newPassed = structure(end, c).passed.filter((s) => !structure(start, c).passed.includes(s));
  if (newPassed.length) return { kind: 'passed', title: `Crear un peó passat a ${newPassed[0]}`, why: 'Un peó passat només es pot aturar amb peces, i això les lliga.' };
  if (kingPressure(end, c) >= kingPressure(start, c) + 2) return { kind: 'king', title: 'Portar peces cap al rei', why: 'Compta atacants i defensors al voltant del rei: ataca quan en tens més.' };
  const castles = mine.some((m) => m.isKingsideCastle() || m.isQueensideCastle());
  const devBefore = undeveloped(start, c).length, devAfter = undeveloped(end, c).length;
  if (castles || devAfter < devBefore) return {
    kind: 'develop', title: castles && devAfter === 0 ? 'Acabar el desenvolupament i enrocar' : castles ? 'Enrocar i connectar les torres' : 'Treure les peces que falten',
    why: 'Treu totes les peces abans de començar un atac: cada peça que no juga és una peça de menys.',
  };
  const centreGain = pieces(end, c, 'p').filter((p) => CENTRE.includes(p.square)).length > pieces(start, c, 'p').filter((p) => CENTRE.includes(p.square)).length;
  if (centreGain) return { kind: 'centre', title: 'Guanyar espai al centre', why: 'Els peons centrals treuen caselles a les peces del rival.' };
  const last = mine.at(-1)!;
  return { kind: 'improve', title: `Millorar ${PIECE[last.piece][0]}`, why: 'Quan no hi ha res urgent, millora la peça que fa menys feina.' };
}
