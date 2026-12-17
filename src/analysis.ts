// Turns Stockfish numbers into a coach's judgement. Every sentence is backed by a
// concrete engine line replayed with chess.js; nothing is invented.
import { Chess, type Color, type Move } from 'chess.js';
import { PIECE, VALUE, describe, lineSan, material, replay, sanCa } from './chessca';
import { reasonText, reasons, ref, type ReasonKind } from './position';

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

function materialSwing(fen: string, moves: Move[], plies: number, color: Color): number {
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
export function explainRefutation(fenAfter: string, pv: string[], you: Color): string {
  const moves = replay(fenAfter, pv.slice(0, 8));
  const reply = moves[0];
  if (!reply) return 'No he trobat cap resposta concreta del rival.';
  const mateAt = moves.findIndex((m) => m.san.endsWith('#'));
  if (mateAt >= 0 && mateAt <= 6) {
    const line = moves.slice(0, mateAt + 1);
    return line.length === 1
      ? `El rival fa mat immediatament: ${sanCa(reply.san)}. ${describe(reply)}`
      : `El rival pot fer mat: ${lineSan(line)}.`;
  }
  const lost = -materialSwing(fenAfter, moves, 4, you);
  const why = reasonText(reasons(reply, { you, next: nextOwn(moves) }), 1);
  const lead = `El rival respon ${sanCa(reply.san)}. ${why || describe(reply)}`;
  if (lost >= 2) {
    const caught = moves.slice(0, 4).filter((m) => m.color !== you && m.captured).map((m) => PIECE[m.captured!][1]);
    const what = caught.length ? ` (${[...new Set(caught)].join(', ')})` : '';
    return `${lead} Després de ${lineSan(moves.slice(0, 4))}, perds material${what}.`;
  }
  if (reply.san.endsWith('+')) return `${lead} Amb aquest escac et pren la iniciativa.`;
  return `${lead} La continuació seria ${lineSan(moves.slice(0, 4))}.`;
}

export interface Refutation { uci: string; san: string; mate: boolean }
/** The opponent's best reply after a move, as the coach will name it. */
export function refutationOf(fenAfter: string, pv: string[] | undefined): Refutation | undefined {
  const [reply] = replay(fenAfter, (pv ?? []).slice(0, 1));
  return reply ? { uci: reply.lan, san: reply.san, mate: reply.san.endsWith('#') } : undefined;
}

/** A suggestion and its concrete point. */
export function explainBest(fen: string, pv: string[], you: Color, refutation?: Refutation): string {
  const moves = replay(fen, pv.slice(0, 8));
  const best = moves[0];
  if (!best) return '';
  const why = reasonText(reasons(best, { you, next: nextOwn(moves) }), 2);
  const parts = [`${sanCa(best.san)}: ${why ? why.charAt(0).toLowerCase() + why.slice(1) : describe(best)}`];
  if (refutation) {
    const board = new Chess(best.after);
    let again: Move | null = null;
    try { again = board.move({ from: refutation.uci.slice(0, 2), to: refutation.uci.slice(2, 4), promotion: refutation.uci[4] }); } catch { again = null; }
    if (!again) parts.push(`Així evites ${sanCa(refutation.san)}.`);
    else if (refutation.mate && !again.san.endsWith('#')) parts.push(`Així ${sanCa(refutation.san)} ja no és mat.`);
  }
  const mateAt = moves.findIndex((m) => m.san.endsWith('#'));
  if (mateAt >= 0 && mateAt <= 6) parts.push(`Porta a mat: ${lineSan(moves.slice(0, mateAt + 1))}.`);
  else {
    const gain = materialSwing(fen, moves, 4, you);
    if (gain >= 2) parts.push(`Guanya material: ${lineSan(moves.slice(0, 4))}.`);
    else if (moves.length > 1) parts.push(`Una continuació possible: ${lineSan(moves.slice(0, 4))}.`);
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
  const mates = moves.findIndex((m) => m.san.endsWith('#'));
  const bigCapture = t.captured && VALUE[t.captured] >= 3;
  const gain = -materialSwing(nullFen, moves, 3, t.color === 'w' ? 'b' : 'w');
  if (mates === 0) return { move: t, kind: 'mate', text: `${who} mat amb ${sanCa(t.san)}. ${describe(t)}`.replace('jugar mat', 'fer mat') };
  if (mates > 0 && mates <= 4) return { move: t, kind: 'mate', text: `${who === 'El rival amenaça' ? 'El rival amenaça un atac de mat' : 'Tu podries començar un atac de mat'} que comença amb ${sanCa(t.san)}.` };
  if (bigCapture || gain >= 2) return { move: t, kind: 'capture', text: `${who} ${sanCa(t.san)}. ${describe(t)}` };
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
/** Why a kind of move helps, as a lasting idea the learner can reuse. */
const PRINCIPLE: Partial<Record<ReasonKind, string>> = {
  castle: 'Amb el rei a recer pots pensar en el teu joc sense ensurts, i la torre entra en joc.',
  develop: 'Cada peça que treus és una peça més que juga: qui desenvolupa abans té més opcions.',
  attack: 'Atacar obliga el rival a defensar-se, i així ets tu qui marca el ritme.',
  escape: 'El primer de tot, a cada jugada, és no deixar peces penjades.',
  defend: 'El primer de tot, a cada jugada, és no deixar peces penjades.',
  prepare: 'Pensar una jugada més enllà és el que converteix una bona posició en un guany.',
  outpost: 'Una peça en una casella d’on no la poden fer fora treballa tota la partida.',
  seventh: 'A la setena fila la torre ataca peons i tanca el rei rival.',
  file: 'Les torres i la dama són fortes a les columnes obertes: hi poden entrar al camp rival.',
  passed: 'Un peó passat és una amenaça constant de coronar: el rival haurà de vigilar-lo sempre.',
  centre: 'Qui domina el centre mou les peces amb més llibertat cap a qualsevol banda.',
  line: 'Les peces actives, que controlen moltes caselles, valen més que les passives.',
  king: 'Com més peces a prop del rei rival, més opcions d’atac.',
};

/**
 * Why a good move is good, grounded in the engine line it starts:
 * what it does (rules), what it stops (the rival's threat), where the line
 * goes (material, mate) and the idea behind it, to reuse in other games.
 * `stopped` is a rival threat from before the move that no longer works after it.
 */
export function explainGood(fen: string, pv: string[], you: Color, stopped?: Move | null): string[] {
  const moves = replay(fen, pv.slice(0, 8));
  const move = moves[0];
  if (!move) return [];
  const list = reasons(move, { you, next: nextOwn(moves) });
  const why = reasonText(list, 2);
  const out: string[] = [];
  out.push(why ? `${sanCa(move.san)}: ${why.charAt(0).toLowerCase()}${why.slice(1)}` : `${describe(move)}`);
  if (stopped) out.push(`A més, evita ${sanCa(stopped.san)}, que el rival tenia preparat.`);
  const mateAt = moves.findIndex((m) => m.san.endsWith('#'));
  const gain = materialSwing(fen, moves, 4, you);
  if (mateAt >= 0 && mateAt <= 6 && moves[mateAt]!.color === you) out.push(`Porta a mat: ${lineSan(moves.slice(0, mateAt + 1))}.`);
  else if (gain >= 2) out.push(`Guanya material: ${lineSan(moves.slice(0, 4))}.`);
  else if (move.captured && gain >= 0 && gain < 2) out.push('És un canvi igualat: no perds res i la posició queda bé.');
  const top = list.find((r) => r.kind !== 'weak' && PRINCIPLE[r.kind]);
  if (stopped) out.push('Per què t’ajuda: abans de seguir el teu pla, mira sempre què vol fer el rival.');
  else if (top) out.push(`Per què t’ajuda: ${PRINCIPLE[top.kind]!.charAt(0).toLowerCase()}${PRINCIPLE[top.kind]!.slice(1)}`);
  else if (out.length < 2) {
    if (moves.length > 1) out.push(`Manté la posició sòlida. Una continuació possible: ${lineSan(moves.slice(0, 4))}.`);
    out.push('Per què t’ajuda: no totes les bones jugades fan coses espectaculars; millorar sense crear debilitats també és jugar bé.');
  }
  return out.slice(0, 3);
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
  const mateAt = all.findIndex((m) => m.san.endsWith('#'));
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
