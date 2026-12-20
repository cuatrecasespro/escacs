// Turns Stockfish numbers into a coach's judgement. Every sentence is backed by a
// concrete engine line replayed with chess.js; nothing is invented.
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import { PIECE, VALUE, describe, fromSq, lineSan, material, replay, sanCa } from './chessca';
import { controls, goalOf, reasonText, reasons, ref, structure, tactics, undeveloped, type Reason } from './position';

export interface Score { cp?: number; mate?: number }
export interface Line { multipv: number; depth: number; score: Score; uci: string[] }

export type Quality = 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
export const QUALITY: Record<Quality, { label: string; symbol: string }> = {
  best: { label: 'La millor', symbol: '★' },
  excellent: { label: 'Excel·lent', symbol: '✓✓' },
  good: { label: 'Bona', symbol: '✓' },
  inaccuracy: { label: 'Imprecisió', symbol: '?!' },
  mistake: { label: 'Error', symbol: '?' },
  blunder: { label: 'Error greu', symbol: '??' },
};
export const isSlip = (q: Quality) => q === 'inaccuracy' || q === 'mistake' || q === 'blunder';

/** Centipawns with mates mapped far beyond any material score (side-to-move view). */
export function cpOf(score: Score): number {
  if (score.mate !== undefined) {
    if (score.mate === 0) return -10000; // side to move is mated
    return score.mate > 0 ? 10000 - score.mate * 10 : -10000 - score.mate * 10;
  }
  return score.cp ?? 0;
}

/** Expected result in % for the side whose view `cp` is in (Lichess model). */
export const winPercent = (cp: number) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);

/**
 * Judges a move from two lines searched with the same time. Win-% loss decides,
 * but a move that simply drops material is never praised, even in a lost position.
 */
export function judgeMove(fen: string, best: Line, played: Line, lan: string): Quality {
  const q = classify(cpOf(best.score), cpOf(played.score), best.uci[0] === lan);
  if (best.uci[0] === lan) return q;
  // Still mating: never an error, at most slower (material on the way doesn't matter).
  const bm = best.score.mate, pm = played.score.mate;
  if (bm !== undefined && bm > 0 && pm !== undefined && pm > 0) return pm <= bm ? 'excellent' : pm - bm <= 2 ? 'good' : 'inaccuracy';
  const side = fen.split(' ')[1] as Color;
  const drop = materialSwing(fen, replay(fen, best.uci.slice(0, 8)), 4, side) - materialSwing(fen, replay(fen, played.uci.slice(0, 8)), 4, side);
  if (drop >= 5 && q !== 'blunder') return 'blunder';
  if (drop >= 2.5 && (q === 'best' || q === 'excellent' || q === 'good' || q === 'inaccuracy')) return 'mistake';
  return q;
}

export function classify(bestCp: number, playedCp: number, isBest: boolean): Quality {
  if (isBest) return 'best';
  const loss = winPercent(bestCp) - winPercent(playedCp);
  if (loss < 2) return 'excellent';
  if (loss < 5) return 'good';
  if (loss < 10) return 'inaccuracy';
  if (loss < 20) return 'mistake';
  return 'blunder';
}

/** Plain-language assessment. `cp` is from White's view; `you` personalises it. */
export function evalPhrase(score: Score, whiteToMove: boolean, you?: Color): string {
  const pov = whiteToMove ? 1 : -1;
  const side = (white: boolean) => (you ? ((white ? 'w' : 'b') === you ? 'tu' : 'el rival') : white ? 'les blanques' : 'les negres');
  if (score.mate !== undefined && score.mate !== 0) {
    const whiteMates = score.mate * pov > 0;
    const who = side(whiteMates);
    return `${who === 'tu' ? 'Tens' : `${cap(who)} ${who === 'el rival' ? 'té' : 'tenen'}`} mat en ${Math.abs(score.mate)}.`;
  }
  const cp = cpOf(score) * pov;
  const who = side(cp > 0);
  const verb = who === 'tu' ? 'vas' : who === 'el rival' ? 'va' : 'van';
  const a = Math.abs(cp);
  if (a < 40) return 'La posició està igualada.';
  if (a < 120) return `${cap(who)} ${verb} una mica millor.`;
  if (a < 350) return `${cap(who)} ${verb} clarament millor.`;
  return `${cap(who)} ${verb} guanyant.`;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** White-view centipawns of a line evaluated with `fen` to move. */
export const whiteCp = (score: Score, fen: string) => cpOf(score) * (fen.split(' ')[1] === 'w' ? 1 : -1);

export function materialSwing(fen: string, moves: Move[], plies: number, color: Color): number {
  if (!moves.length) return 0;
  const sign = color === 'w' ? 1 : -1;
  // Measure where the line settles: the first position (after at least two plies) not followed by a capture.
  const limit = Math.min(moves.length, Math.max(plies, 8));
  let end = limit - 1;
  for (let i = 1; i < limit; i++) if (!moves[i + 1]?.captured) { end = i; break; }
  return (material(moves[end]!.after) - material(fen)) * sign;
}

/** The mover's next move in a line, unless it is just a recapture. */
export function nextOwn(moves: Move[]): Move | null {
  const [, reply, next] = moves;
  if (!next) return null;
  if (reply?.captured && reply.to === next.to) return null;
  return next;
}

/**
 * Why a move fails: the opponent's best reply line, starting from the position
 * after the questionable move. `you` is the side that made it.
 */
/** Moves shown in a «continuació» line (the coach's level sets it). */
let PLIES = 4;
export const setLinePlies = (n: number) => { PLIES = n; };

/**
 * Tactics that need the line to be seen: deflection (a capture or check drags a defender
 * away, then what it guarded falls) and decoy (a sacrifice lures a piece onto a square
 * where it is then hit). Only when the line really gains material or mates.
 */
export function lineTactic(fen: string, moves: Move[], you: Color): string | null {
  const [m1, r1, m2] = moves;
  if (!m1 || !r1 || !m2) return null;
  const side = m1.color, foe: Color = side === 'w' ? 'b' : 'w';
  const pays = moves.slice(0, 7).some((m) => m.san.endsWith('#') && m.color === side) || (material(moves.slice(0, 7).at(-1)!.after) - material(fen)) * (side === 'w' ? 1 : -1) >= 2;
  if (!pays) return null;
  const piece = (t: PieceSymbol, sq: string) => ref(t, sq, foe, you);
  // Decoy: m1 is a sacrifice, r1 takes it, m2 hits the piece that took.
  const sacrifice = VALUE[m1.piece] > (m1.captured ? VALUE[m1.captured] : 0);
  if (sacrifice && r1.to === m1.to && r1.captured) {
    const hit = new Chess(m2.after).attackers(r1.to as Square, side).includes(m2.to as Square);
    if (hit) {
      const name = tactics(m2, you)[0]?.text.split(':')[0]?.toLowerCase();
      return `Atracció: ${sanCa(m1.san)} és un esquer. Obliga ${piece(r1.piece, r1.from)} a anar a ${r1.to}, i llavors ${sanCa(m2.san)} ${r1.piece === 'k' ? 'hi fa escac' : 'l’ataca'}${name ? ` (${name})` : ''}.`;
    }
  }
  // Deflection: m1 (capture or check) makes the defender move away; m2 takes what it guarded.
  if ((m1.captured || /[+#]$/.test(m1.san)) && m2.captured && r1.from !== m2.to) {
    const guarded = new Chess(m1.after).attackers(m2.to as Square, foe).includes(r1.from as Square);
    const stillGuards = new Chess(r1.after).attackers(m2.to as Square, foe).length > 0;
    if (guarded && !stillGuards)
      return `Desviació: ${sanCa(m1.san)} obliga ${piece(r1.piece, r1.from)} a sortir de ${r1.from}, i ja no defensa ${piece(m2.captured, m2.to)}. Llavors ${sanCa(m2.san)} el guanya.`;
  }
  return null;
}

export function explainRefutation(fenAfter: string, pv: string[], you: Color): string {
  const moves = replay(fenAfter, pv.slice(0, 8));
  const reply = moves[0];
  if (!reply) return 'No he trobat cap resposta concreta del rival.';
  const mateAt = moves.findIndex((m) => m.san.endsWith('#'));
  // The line ends in YOUR mate: the move was only slower, the rival can't mate.
  if (mateAt >= 0 && moves[mateAt]!.color === you) return `Encara tens mat, però més lent: ${lineSan(moves.slice(0, mateAt + 1))}.`;
  if (mateAt >= 0 && mateAt <= 6) {
    const line = moves.slice(0, mateAt + 1);
    return line.length === 1
      ? `El rival fa mat immediatament: ${sanCa(reply.san)}. ${describe(reply)}`
      : `El rival pot fer mat: ${lineSan(line)}.`;
  }
  const lost = -materialSwing(fenAfter, moves, 4, you);
  const why = reasonText(reasons(reply, { you, next: nextOwn(moves) }), 1);
  const trick = lineTactic(fenAfter, moves, you);
  const lead = `El rival respon ${sanCa(reply.san)}. ${why || describe(reply)}${trick ? ` ${trick}` : ''}`;
  if (lost >= 2) {
    const caught = moves.slice(0, 4).filter((m) => m.color !== you && m.captured).map((m) => PIECE[m.captured!][1]);
    const what = caught.length ? ` (${[...new Set(caught)].join(', ')})` : '';
    return `${lead} Després de ${lineSan(moves.slice(0, 4))}, perds material${what}.`;
  }
  if (reply.san.endsWith('+')) return `${lead} Amb aquest escac et pren la iniciativa.`;
  return `${lead} La continuació seria ${lineSan(moves.slice(0, PLIES))}.`;
}

export interface Refutation { uci: string; san: string; mate: boolean }
/** The opponent's best reply after a move, as the coach will name it. */
export function refutationOf(fenAfter: string, pv: string[] | undefined): Refutation | undefined {
  const [reply] = replay(fenAfter, (pv ?? []).slice(0, 1));
  return reply ? { uci: reply.lan, san: reply.san, mate: reply.san.endsWith('#') } : undefined;
}

/** A suggestion and its concrete point. */
/** A piece the moved piece pins: the enemy piece in its line, with the king, queen or rook behind. */
function pinOf(m: Move): { piece: PieceSymbol; sq: Square; behind: PieceSymbol } | null {
  if (!['b', 'r', 'q'].includes(m.piece)) return null;
  const b = new Chess(m.after);
  const dirs = [...(m.piece !== 'r' ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : []), ...(m.piece !== 'b' ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [])];
  for (const [dx, dy] of dirs) {
    let f = m.to.charCodeAt(0) - 97, r = Number(m.to[1]) - 1;
    let first: { piece: PieceSymbol; sq: Square } | null = null;
    for (;;) {
      f += dx!; r += dy!;
      if (f < 0 || f > 7 || r < 0 || r > 7) break;
      const sq = `${String.fromCharCode(97 + f)}${r + 1}` as Square;
      const p = b.get(sq);
      if (!p) continue;
      if (p.color === m.color) break;
      if (!first) { if (p.type === 'k') break; first = { piece: p.type, sq }; continue; }
      if (VALUE[p.type] > VALUE[first.piece] || p.type === 'k') return { ...first, behind: p.type };
      break;
    }
  }
  return null;
}

/**
 * Why the better move beats the one played, side by side: what both do, what only
 * the better one adds (reasons, a pin, a busier piece, material) and how big the gap is.
 */
export function compareMoves(fen: string, bestPv: string[], played: Line | string[], you: Color, best?: Line): string[] {
  const playedPv = Array.isArray(played) ? played : played.uci;
  const [bm] = replay(fen, bestPv.slice(0, 1));
  const pLine = replay(fen, playedPv.slice(0, 8));
  const pm = pLine[0];
  if (!bm || !pm || bm.san === pm.san) return [];
  const them: Color = you === 'w' ? 'b' : 'w';
  const B = sanCa(bm.san), P = sanCa(pm.san);
  const rb = reasons(bm, { you, next: nextOwn(replay(fen, bestPv.slice(0, 3))) }).filter((r) => r.kind !== 'weak');
  const rp = reasons(pm, { you, next: nextOwn(pLine.slice(0, 3)) }).filter((r) => r.kind !== 'weak');
  const out: string[] = [];
  const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
  // What they share.
  const shared = rb.find((r) => rp.some((q) => q.kind === r.kind));
  if (shared && bm.piece === pm.piece) out.push(`Com ${P}, ${B} ${lower(shared.text).replace(/\.$/, '')}.`);
  // What only the better one adds.
  const extra: string[] = [];
  const pin = pinOf(bm);
  if (pin && !pinOf(pm)) {
    const behind = pin.behind === 'k' ? 'el rei' : PIECE[pin.behind][0];
    extra.push(`clava ${ref(pin.piece, pin.sq, them, you)} contra ${behind}`);
  }
  for (const r of rb) if (!rp.some((q) => q.kind === r.kind) && extra.length < 2 && r.kind !== 'develop' && !(pin && r.kind === 'tactic' && r.text.startsWith('Clavada'))) extra.push(lower(r.text).replace(/\.$/, ''));
  if (extra.length) out.push(`${shared && bm.piece === pm.piece ? 'Però a més' : `Però ${B}, a més,`} ${list(extra)}${pin && extra[0]!.startsWith('clava') ? (pin.behind === 'k' ? ': aquesta peça ja no es pot moure' : ': si es mou, el rival perd la peça del darrere') : ''}.`);
  if (bm.piece === pm.piece && bm.piece !== 'p' && bm.piece !== 'k') {
    const cb = controls(new Chess(bm.after), bm.to as Square).length, cp = controls(new Chess(pm.after), pm.to as Square).length;
    if (cb >= cp + 2) out.push(`A ${bm.to} ${PIECE[bm.piece][0]} controla ${cb} caselles; a ${pm.to}, només ${cp}.`);
  }
  else if (!shared) out.push(`${B}: ${lower(reasonText(rb, 1) || describe(bm))}`.replace(/([^.])$/, '$1.'));
  // Material along the two lines.
  if (bestPv.length > 1 && playedPv.length > 1) {
    const gap = materialSwing(fen, replay(fen, bestPv.slice(0, 8)), 4, you) - materialSwing(fen, pLine, 4, you);
    if (gap >= 2) out.push(`Amb ${B} acabes amb més material que amb ${P}.`);
  }
  // How big the difference is.
  if (best && !Array.isArray(played)) {
    const loss = winPercent(cpOf(best.score)) - winPercent(cpOf(played.score));
    if (loss < 5) out.push(`La diferència és petita: ${P} també és jugable, però ${B} aprofita més la posició.`);
    else if (loss < 12) out.push(`La diferència ja es nota: amb ${B} tens més opcions de prendre la iniciativa.`);
  }
  return out;
}

export function explainBest(fen: string, pv: string[], you: Color, refutation?: Refutation, played?: { line: Line | string[]; best?: Line }): string {
  const moves = replay(fen, pv.slice(0, 8));
  const best = moves[0];
  if (!best) return '';
  const why = reasonText(reasons(best, { you, next: nextOwn(moves) }), 2);
  const parts = [`${sanCa(best.san)}: ${why ? why.charAt(0).toLowerCase() + why.slice(1) : describe(best)}`];
  const trick = lineTactic(fen, moves, you);
  if (trick) parts.push(trick);
  if (refutation) {
    const board = new Chess(best.after);
    let again: Move | null = null;
    try { again = board.move({ from: refutation.uci.slice(0, 2), to: refutation.uci.slice(2, 4), promotion: refutation.uci[4] }); } catch { again = null; }
    if (!again) parts.push(`Així evites ${sanCa(refutation.san)}.`);
    else if (refutation.mate && !again.san.endsWith('#')) parts.push(`Així ${sanCa(refutation.san)} ja no és mat.`);
  }
  const mateAt = moves.findIndex((m) => m.san.endsWith('#') && m.color === you);
  if (mateAt >= 0 && mateAt <= 6) parts.push(`Porta a mat: ${lineSan(moves.slice(0, mateAt + 1))}.`);
  else {
    const gain = materialSwing(fen, moves, 4, you);
    if (gain >= 2) parts.push(`Guanya material: ${lineSan(moves.slice(0, 4))}.`);
    else if (moves.length > 1) parts.push(`Una continuació possible: ${lineSan(moves.slice(0, PLIES))}.`);
  }
  // Side by side with what was played: why this one is better.
  if (played) {
    const cmp = compareMoves(fen, pv, played.line, you, played.best);
    if (cmp.length) return [...cmp, parts.slice(1).join(' ')].filter(Boolean).join(' ');
  }
  return parts.join(' ');
}

export interface Threat { text: string; move: Move; kind: 'mate' | 'capture' }
/**
 * What a side would do if it could move again now (`nullFen` has that side to
 * move). Only concrete threats count: mate, or winning a piece / material.
 * Phrased in the third person about the rival when `you` is the other side.
 */
export function explainThreat(nullFen: string, pv: string[], you?: Color): Threat | null {
  const moves = replay(nullFen, pv.slice(0, 6));
  const t = moves[0];
  if (!t) return null;
  const who = you && t.color === you ? 'Tu podries jugar' : 'El rival amenaça';
  // Only a mate by the side that threatens (the line may end in the other side mating).
  const mates = moves.findIndex((m) => m.san.endsWith('#') && m.color === t.color);
  const bigCapture = t.captured && VALUE[t.captured] >= 3;
  const gain = -materialSwing(nullFen, moves, 3, t.color === 'w' ? 'b' : 'w');
  if (mates === 0) return { move: t, kind: 'mate', text: `${who} mat amb ${sanCa(t.san)}. ${describe(t)}`.replace('jugar mat', 'fer mat') };
  if (mates > 0 && mates <= 4) return { move: t, kind: 'mate', text: `${who === 'El rival amenaça' ? 'El rival amenaça un atac de mat' : 'Tu podries començar un atac de mat'} que comença amb ${sanCa(t.san)}.` };
  if (bigCapture || gain >= 2) return { move: t, kind: 'capture', text: `${who} ${sanCa(t.san)}. ${tactics(t, you)[0]?.text ?? describe(t)}` };
  return null;
}

/** The best move took material and the played move didn't: a missed capture or recapture. */
export function missedCapture(fen: string, best: Line, played: Line): Move | null {
  const [bm] = replay(fen, best.uci.slice(0, 1));
  const [pm] = replay(fen, played.uci.slice(0, 1));
  if (!bm?.captured || pm?.captured) return null;
  const side = fen.split(' ')[1] as Color;
  return materialSwing(fen, replay(fen, best.uci.slice(0, 8)), 4, side) - materialSwing(fen, replay(fen, played.uci.slice(0, 8)), 4, side) >= 2 ? bm : null;
}

/** True when the line wins material or mates quickly: «tactics first». */
export function isTactic(fen: string, pv: string[], side: Color): boolean {
  const moves = replay(fen, pv.slice(0, 6));
  const mateAt = moves.findIndex((m) => m.san.endsWith('#'));
  if (mateAt >= 0 && mateAt <= 4 && moves[mateAt]!.color === side) return true;
  return materialSwing(fen, moves, 4, side) >= 2;
}

export const plyLabel = (fen: string) => {
  const [, turn, , , , full] = fen.split(' ');
  return `${full}${turn === 'w' ? '.' : '…'}`;
};

export const legalDests = (fen: string) => {
  const dests = new Map<string, string[]>();
  for (const m of new Chess(fen).moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) ?? []), m.to]);
  return dests;
};
/* ------------------------------------------------- why a good move is good */

const FILES = 'abcdefgh';
const fileIx = (sq: string) => sq.charCodeAt(0) - 97;
const rankIx = (sq: string) => Number(sq[1]);
const dist = (a: string, b: string) => Math.max(Math.abs(fileIx(a) - fileIx(b)), Math.abs(rankIx(a) - rankIx(b)));
const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} i ${xs.at(-1)}`);
const all = (b: Chess) => b.board().flat().filter(Boolean) as { square: Square; type: PieceSymbol; color: Color }[];

/** Squares around the king where it could stand: not own pieces, not attacked. */
function kingRoom(b: Chess, king: Square, c: Color): Square[] {
  const them = c === 'w' ? 'b' : 'w';
  const out: Square[] = [];
  for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) {
    if (!df && !dr) continue;
    const f = fileIx(king) + df, r = rankIx(king) + dr;
    if (f < 0 || f > 7 || r < 1 || r > 8) continue;
    const sq = `${FILES[f]}${r}` as Square;
    const p = b.get(sq);
    if (p && p.color === c) continue;
    // Look at the square as if the king were already there (it no longer shields it).
    const probe = new Chess(b.fen());
    probe.remove(king);
    if (probe.attackers(sq, them).length === 0) out.push(sq);
  }
  return out;
}

/** An enemy rook/bishop/queen that sees the king along a line (with at most one piece in between). */
function lineOnKing(b: Chess, king: Square, c: Color) {
  for (const p of all(b)) {
    if (p.color === c || !'rbq'.includes(p.type)) continue;
    const df = Math.sign(fileIx(king) - fileIx(p.square)), dr = Math.sign(rankIx(king) - rankIx(p.square));
    const straight = df === 0 || dr === 0, diag = Math.abs(fileIx(king) - fileIx(p.square)) === Math.abs(rankIx(king) - rankIx(p.square));
    if (!(straight && 'rq'.includes(p.type)) && !(diag && 'bq'.includes(p.type))) continue;
    if (!straight && !diag) continue;
    let blockers = 0;
    for (let f = fileIx(p.square) + df, r = rankIx(p.square) + dr; `${FILES[f]}${r}` !== king; f += df, r += dr) if (b.get(`${FILES[f]}${r}` as Square)) blockers++;
    if (blockers <= 1) return { piece: p, kind: df === 0 ? 'columna' : dr === 0 ? 'fila' : 'diagonal' };
  }
  return null;
}

/** Rival pawn pushes that would attack `sq` (to chase a piece away). */
function chasers(fen: string, sq: Square, them: Color): Move[] {
  const parts = fen.split(' ');
  parts[1] = them; parts[3] = '-';
  try {
    const b = new Chess(parts.join(' '));
    return b.moves({ verbose: true }).filter((m) => m.piece === 'p' && !m.captured && new Chess(m.after).attackers(sq, them).includes(m.to as Square));
  } catch { return []; }
}

/** Concrete facts about a move that the rule reasons don't cover (quiet king and piece moves). */
function moveFacts(move: Move, you: Color): string[] {
  const before = new Chess(move.before), after = new Chess(move.after);
  const c = move.color, them = c === 'w' ? 'b' : 'w';
  const out: string[] = [];
  if (move.piece === 'k') {
    const line = lineOnKing(before, move.from as Square, c);
    if (line && !lineOnKing(after, move.to as Square, c))
      out.push(`Treu el rei de la ${line.kind} ${line.kind === 'diagonal' ? '' : `${line.kind === 'columna' ? move.from[0] : move.from[1]} `}on ${ref(line.piece.type, line.piece.square, them, you)} li podia fer escacs.`.replace('  ', ' '));
    const was = kingRoom(before, move.from as Square, c).length, now = kingRoom(after, move.to as Square, c).length;
    if (now > was) out.push(`A ${move.to} el rei té ${now} caselles lliures al voltant (a ${move.from} en tenia ${was}): és molt més difícil atrapar-lo amb escacs o fer-li mat.`);
    const heavy = all(after).filter((p) => p.type === 'q').length === 0 || all(after).filter((p) => p.type !== 'p' && p.type !== 'k').length <= 4;
    if (heavy) {
      const targets = all(after).filter((p) => p.type === 'p' && (p.color === them || structure(after, c).passed.includes(p.square)));
      const nearer = targets.filter((p) => dist(move.to, p.square) < dist(move.from, p.square)).sort((x, y) => dist(move.to, x.square) - dist(move.to, y.square))[0];
      if (nearer) out.push(nearer.color === them
        ? `Al final de partida el rei és una peça més: s’acosta al peó ${fromSq(nearer.square)} del rival, que pot acabar guanyant.`
        : `Al final de partida el rei és una peça més: s’acosta al teu peó passat ${fromSq(nearer.square)} per acompanyar-lo fins a coronar.`);
      else if (dist(move.to, 'e4') + dist(move.to, 'd5') < dist(move.from, 'e4') + dist(move.from, 'd5')) out.push('Al final de partida el rei és una peça més: s’apropa al centre, des d’on arriba a tot arreu.');
    }
    return out;
  }
  if (move.piece !== 'p') {
    const name = PIECE[move.piece][0];
    // Why leave the square: it was attacked, or a pawn could chase it away.
    const hitBy = before.attackers(move.from as Square, them).map((s) => ({ s, p: before.get(s)! })).sort((x, y) => VALUE[x.p.type] - VALUE[y.p.type])[0];
    const chase = hitBy ? null : chasers(move.before, move.from as Square, them)[0];
    if (hitBy && !after.attackers(move.to as Square, them).length) out.push(`A ${move.from} ${name} estava atacat per ${ref(hitBy.p.type, hitBy.s, them, you)}; a ${move.to} queda fora de perill.`);
    else if (chase) out.push(`A ${move.from} ${name} es podia quedar sense lloc: el rival el faria fora amb ${sanCa(chase.san)}, guanyant temps. A ${move.to} ja no el poden empaitar així.`);
    // What it looks after now: own pieces it newly defends, the squares around a king.
    const guarded = all(after).filter((p) => p.color === c && p.type !== 'k' && p.square !== move.to && after.attackers(p.square, c).includes(move.to as Square) && !before.attackers(p.square, c).includes(move.from as Square) && before.attackers(p.square, c).length === 0);
    if (guarded[0]) out.push(`Des de ${move.to} defensa ${ref(guarded[0].type, guarded[0].square, c, you)}, que estava sense protecció.`);
    const theirKing = all(after).find((p) => p.type === 'k' && p.color === them)?.square;
    const myKing = all(after).find((p) => p.type === 'k' && p.color === c)?.square;
    const near = (k: string | undefined, sqs: Square[]) => (k ? sqs.filter((s) => s !== k && dist(s, k) <= 1) : []);
    const aimNow = near(theirKing, controls(after, move.to as Square)), aimBefore = near(theirKing, controls(before, move.from as Square));
    const guardNow = near(myKing, controls(after, move.to as Square)), guardBefore = near(myKing, controls(before, move.from as Square));
    if (aimNow.length > aimBefore.length) out.push(`Ara apunta cap al rei del rival: controla ${list(aimNow)}, caselles del voltant del rei.`);
    else if (guardNow.length > guardBefore.length) out.push(`Ara vigila el voltant del teu rei (${list(guardNow)}), per on el rival podria atacar.`);
    const targets = all(after).filter((p) => p.color === them && p.type !== 'k' && after.attackers(p.square, c).includes(move.to as Square) && !before.attackers(p.square, c).includes(move.from as Square));
    if (targets[0]) out.push(`Des de ${move.to} pressiona ${ref(targets[0].type, targets[0].square, them, you)}.`);
    const gain = controls(after, move.to as Square).length - controls(before, move.from as Square).length;
    if (gain > 0) out.push(`${PIECE[move.piece][0].replace(/^./, (x) => x.toUpperCase())} passa de controlar ${controls(before, move.from as Square).length} caselles a ${controls(after, move.to as Square).length}.`);
  } else {
    const ctrl = controls(after, move.to as Square);
    const pieces = ctrl.filter((sq) => after.get(sq)?.color === them).map((sq) => ref(after.get(sq)!.type, sq, them, you));
    if (pieces.length) out.push(`El peó ara toca ${list(pieces)}.`);
    else if (ctrl.length) out.push(`El peó ${fromSq(move.to)} pren les caselles ${list(ctrl)} a les peces del rival.`);
  }
  return out;
}

/** «Per què t’ajuda», tied to this position (squares, pieces, counts), never a general maxim. */
function whyHere(r: Reason, move: Move, you: Color): string | null {
  const after = new Chess(move.after), c = move.color, them = c === 'w' ? 'b' : 'w';
  const sq = r.squares[0];
  switch (r.kind) {
    case 'attack': { const p = sq && after.get(sq); return p ? `ara el rival ha de gastar la jugada salvant ${ref(p.type, sq!, them, you)}, i ets tu qui decideix el ritme.` : null; }
    case 'escape': case 'defend': { const p = sq && after.get(sq); return p ? `${ref(p.type, sq!, c, you)} ja no es pot perdre, i pots pensar en el teu pla.` : null; }
    case 'castle': {
      const k = move.to;
      const shield = all(after).filter((p) => p.type === 'p' && p.color === c && Math.abs(fileIx(p.square) - fileIx(k)) <= 1 && Math.abs(rankIx(p.square) - rankIx(k)) <= 2).map((p) => p.square);
      return shield.length ? `el rei a ${k} queda darrere els peons ${list(shield)}, i la torre ja pot sortir cap al centre.` : `el rei ja no és al centre, on les columnes s’obren, i la torre entra en joc.`;
    }
    case 'develop': {
      const mine = 4 - undeveloped(after, c).filter((s) => 'nb'.includes(after.get(s)?.type ?? '')).length;
      const theirs = 4 - undeveloped(after, them).filter((s) => 'nb'.includes(after.get(s)?.type ?? '')).length;
      // In words: the voice reads «1» as «u», not «una».
      const w = (k: number) => ['cap', 'una', 'dues', 'tres', 'quatre'][k] ?? String(k);
      const n = (k: number) => (k === 1 ? 'una peça menor' : `${w(k)} peces menors`);
      return mine > theirs ? `ja tens ${n(mine)} en joc i el rival ${w(theirs)}: si hi ha lluita, tu hi arribes amb més peces.` : mine >= 3 ? `ja tens ${n(mine)} en joc: falta poc per enrocar i connectar les torres.` : `ja tens ${n(mine)} en joc; com més peces fora, abans podràs enrocar.`;
    }
    case 'centre': { const ctrl = controls(after, move.to as Square).filter((s) => 'cdef'.includes(s[0]) && '3456'.includes(s[1])); return ctrl.length ? `des de ${move.to} controles ${list(ctrl)}, caselles on el rival voldria posar les peces.` : null; }
    case 'file': {
      let far = move.to; const f = move.to[0]; const dir = c === 'w' ? 1 : -1;
      for (let rk = rankIx(move.to) + dir; rk >= 1 && rk <= 8; rk += dir) { const s = `${f}${rk}` as Square; const p = after.get(s); far = s; if (p) break; }
      return `per la columna ${f} pot arribar fins a ${far}, ja dins el camp del rival.`;
    }
    case 'seventh': { const pawns = all(after).filter((p) => p.type === 'p' && p.color === them && p.square[1] === move.to[1]).map((p) => p.square); return pawns.length ? `des de ${move.to} ataca els peons ${list(pawns)}, que el rival haurà de defensar.` : `tanca el rei del rival a la darrera fila.`; }
    case 'outpost': return `cap peó del rival no el pot fer fora de ${move.to}: hi pot quedar fins al final.`;
    case 'passed': return sq ? `cap peó del rival no pot aturar el de ${sq}: el rival haurà de dedicar-hi una peça.` : null;
    case 'line': return sq ? `${PIECE[after.get(sq)?.type ?? 'b'][0]} ${fromSq(sq)} ara controla ${controls(after, sq).length} caselles.` : null;
    case 'king': return 'cada peça que afegeixes a l’atac obliga el rival a defensar el rei en lloc de jugar.';
    default: return null;
  }
}

/**
 * Why a good move is good, all from this position and the engine lines:
 * what it does, the rival threat it stops, why not another natural move
 * (`alt`: an engine line starting with a worse move of the same piece),
 * how the rival's best reply is met, and what it gains here.
 */
export interface Alternatives { worse?: string[]; equal?: string[] }
export function explainGood(fen: string, pv: string[], you: Color, stopped?: Move | null, alts: Alternatives | string[] = {}): string[] {
  const { worse: alt, equal = [] } = Array.isArray(alts) ? { worse: alts } : alts;
  const moves = replay(fen, pv.slice(0, 8));
  const move = moves[0];
  if (!move) return [];
  const reasonsList = move.san.endsWith('#') ? [] : reasons(move, { you, next: nextOwn(moves) });
  const why = reasonText(reasonsList, 2);
  const facts = moveFacts(move, you);
  const out: string[] = [];
  out.push(move.san.endsWith('#') ? `${sanCa(move.san)}: escac i mat.` : why ? `${sanCa(move.san)}: ${lowerFirst(why)}` : facts.length ? `${sanCa(move.san)}: ${lowerFirst(facts.shift()!)}` : describe(move));
  if (!why && facts.length) out.push(facts.shift()!);

  const mateAt = moves.findIndex((m) => m.san.endsWith('#'));
  const gain = materialSwing(fen, moves, 4, you);
  if (move.san.endsWith('#')) { /* already said */ }
  else if (mateAt > 0 && mateAt <= 6 && moves[mateAt]!.color === you) out.push(`Porta a mat: ${lineSan(moves.slice(0, mateAt + 1))}.`);
  else if (gain >= 2) out.push(`Guanya material: ${lineSan(moves.slice(0, 4))}.`);
  else if (move.captured && gain >= 0 && gain < 2) out.push('És un canvi igualat: no perds res.');

  if (stopped) {
    const what = stopped.san.endsWith('#') ? ', que era escac i mat' : stopped.captured ? `, que capturava ${ref(stopped.captured, stopped.to, you, you)}` : '';
    out.push(`Per què t’ajuda: el rival tenia preparat ${sanCa(stopped.san)}${what}, i després de ${sanCa(move.san)} ja no funciona.`);
  } else {
    const altMoves = alt ? replay(fen, alt.slice(0, 8)) : [];
    const top = reasonsList.find((r) => r.kind !== 'weak' && whyHere(r, move, you));
    const altText = altMoves[0] ? whyNotAlt(fen, moves, altMoves, you) : null;
    if (altText) out.push(`Per què aquesta i no ${sanCa(altMoves[0]!.san)}: ${altText}`);
    else if (top) out.push(`Per què t’ajuda: ${whyHere(top, move, you)}`);
  }
  // How the rival's best answer is met.
  const [, reply, answer] = moves;
  if (out.length < 4 && reply && answer && (reply.san.endsWith('+') || reply.captured)) {
    const met = reply.san.endsWith('+') ? (answer.piece === 'k' ? `el rei va a ${answer.to} i queda a recer` : `respons ${sanCa(answer.san)} i l’escac s’acaba`)
      : answer.captured && answer.to === reply.to ? `recuperes amb ${sanCa(answer.san)}` : `respons ${sanCa(answer.san)}`;
    out.push(`Si el rival respon ${sanCa(reply.san)}, ${met}.`);
  }
  if (out.length < 2 && facts[0]) out.push(facts[0]);
  // The idea behind a quiet move: what the engine line goes on to build with it.
  if (out.length < 3 && !stopped && !move.captured && gain < 2 && !(mateAt > 0)) {
    const goal = goalOf(fen, moves.slice(0, 6), you, you);
    if (goal && !['win', 'mate', 'improve'].includes(goal.kind)) out.push(`La idea: ${lowerFirst(goal.title)}. ${goal.why ?? ''}`.trim());
  }
  // Several moves were as good: name them all (the played one too), after the reasons.
  if (out.length < 4 && !stopped && !alt && equal.length && !reasonsList.length) {
    const eq = equal.map((u) => replay(fen, [u])[0]).filter(Boolean).map((m) => sanCa(m!.san)).filter((s) => s !== sanCa(move.san)).slice(0, 2);
    if (eq.length) out.push(`${list([sanCa(move.san), ...eq])} eren igual de bones: no hi havia res urgent, i qualsevol millorava la posició.`);
  }
  // Still only «what it does»: say where the engine line goes next, concretely.
  if (out.length < 2 && reply && answer) {
    const idea = reasonText(reasons(answer, { you }), 1);
    out.push(`El rival segurament respondrà ${sanCa(reply.san)}, i aleshores ${sanCa(answer.san)}${idea ? `: ${lowerFirst(idea)}` : '.'}`);
  }
  return out.slice(0, 4);
}

/** Why the alternative was worse, only when it can be said concretely (mate, material). */
function whyNotAlt(fen: string, moves: Move[], altMoves: Move[], you: Color): string | null {
  const alt = altMoves[0]!;
  const mates = (ms: Move[]) => { const i = ms.findIndex((m) => m.san.endsWith('#')); return i >= 0 && i <= 6 ? ms[i]!.color : null; };
  if (mates(moves) === you && mates(altMoves) !== you) return `${sanCa(alt.san)} deixava escapar el mat.`;
  if (mates(altMoves.slice(1)) && mates(altMoves.slice(1)) !== you) return lowerFirst(explainRefutation(alt.after, altMoves.slice(1).map((m) => m.lan), you));
  const lost = materialSwing(fen, moves, 4, you) - materialSwing(fen, altMoves, 4, you);
  if (lost >= 2) {
    const ref2 = explainRefutation(alt.after, altMoves.slice(1).map((m) => m.lan), you);
    return /perds material/.test(ref2) ? lowerFirst(ref2) : `amb ${sanCa(alt.san)} acabaries amb ${lost} punts menys de material: ${lineSan(altMoves.slice(0, 4))}.`;
  }
  return null;
}

/**
 * «No entenc el perill»: a slower explanation of a rival threat, from the
 * null-move line (what happens if the learner does nothing). Returns the
 * paragraphs and the moves to show on the example board.
 */
export function explainDanger(nullFen: string, pv: string[], you: Color): { text: string[]; moves: Move[] } | null {
  const all = replay(nullFen, pv.slice(0, 6));
  const t = all[0];
  if (!t || t.color === you) return null;
  const rival = t.color;
  const mateAt = all.findIndex((m) => m.san.endsWith('#') && m.color === rival);
  if (mateAt >= 0 && mateAt <= 4) {
    const line = all.slice(0, mateAt + 1);
    return {
      moves: line,
      text: [
        mateAt === 0
          ? `Si ara no fas res, el rival juga ${sanCa(t.san)} i és escac i mat: el teu rei no té cap casella on fugir i no pots tapar ni capturar la peça que fa escac.`
          : `Si ara no fas res, el rival pot jugar ${lineSan(line)} i acaba amb escac i mat.`,
        'Per evitar-ho: dona una casella lliure al teu rei, defensa la casella on arribaria la peça del rival, o fes fora (o captura) la peça que ataca.',
      ],
    };
  }
  if (!t.captured) {
    const moves = all.slice(0, 4);
    const lost = -materialSwing(nullFen, all, 4, you);
    if (lost < 2) return null;
    return { moves, text: [`Si ara no fas res, el rival comença amb ${sanCa(t.san)}. ${describe(t)}`, `La continuació seria ${lineSan(moves)}, i perdries ${points(lost)} de material.`] };
  }
  const b = new Chess(nullFen);
  const defenders = b.attackers(t.to, you).length;
  const text = [`Si ara no fas res, ${ref(t.piece, t.from, rival, you)} captura ${ref(t.captured, t.to, you, you)}.`];
  if (!defenders) text.push('Aquesta peça teva no té cap defensa: la perdries de franc.');
  else if (VALUE[t.piece] < VALUE[t.captured]) text.push(`Encara que la tens defensada, la peça que l’ataca val menys (${VALUE[t.piece]} contra ${VALUE[t.captured]}): el canvi et surt malament.`);
  else text.push('La tens defensada, però no prou: hi ha més peces atacant que defensant.');
  const moves = all.slice(0, 3);
  const lost = -materialSwing(nullFen, all, 4, you);
  if (moves.length > 1) text.push(`Fixa’t en la continuació: ${lineSan(moves)}${lost >= 1 ? `. Perdries ${points(lost)} de material.` : '.'}`);
  const far = 'brq'.includes(t.piece) && Math.max(Math.abs(t.from.charCodeAt(0) - t.to.charCodeAt(0)), Math.abs(Number(t.from[1]) - Number(t.to[1]))) > 1;
  text.push(`Com evitar-ho: mou la peça a una casella segura, defensa-la amb una altra peça${far ? ', o posa una peça al mig per tapar l’atac' : ''}. També pots fer una jugada encara més forta, com un escac o una amenaça més grossa.`);
  return { moves, text };
}
const points = (n: number) => (n === 1 ? '1 punt' : `${n} punts`);
