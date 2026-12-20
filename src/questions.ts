// Multiple-choice questions built only from verifiable facts: the right option
// is true in the position, the distractors are checked to be false.
import { Chess, type Color, type Move, type Square } from 'chess.js';
import type { Threat } from './analysis';
import { PIECE, fromSq, hanging, other, sanCa } from './chessca';
import { reasonText, reasons, ref, type Reason } from './position';

export interface Option { label: string; correct: boolean }
export interface Quiz { prompt: string; options: Option[]; answer: string; squares: Square[] }

const shuffle = <T>(xs: T[], rnd: () => number) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
};
const strip = (s: string) => s.replace(/\.$/, '');

/**
 * Answer options are the learner's own words: their pieces are «meves».
 * «la teva torre de d8» → «la meva torre de d8», «el rei teu» → «el meu rei».
 */
export function firstPerson(label: string): string {
  return label
    .replace(/\bel rei teu\b/g, 'el meu rei')
    .replace(/(^|[^\p{L}])(T|t)e(u|va|us|ves)(?![\p{L}])/gu, (_, pre: string, t: string, end: string) => `${pre}${t === 'T' ? 'M' : 'm'}e${end}`);
}
const mine = (options: Option[]) => options.map((o) => ({ ...o, label: firstPerson(o.label) }));

/** «Què vol el rival amb …?» */
export function rivalIdeaQuiz(move: Move, you: Color, threat: Threat | null, prevents: Move | null, rnd = Math.random, level = 0): Quiz | null {
  const after = new Chess(move.after);
  // Club and up: a piece simply attacking one of yours is obvious (the coach already warns): don't quiz it.
  if (level >= 1 && threat && threat.kind !== 'mate' && threat.move.from === move.to && !prevents) return null;
  const why = reasons(move, { you }).filter((r) => r.kind !== 'weak' && r.kind !== 'check');
  let right: string | null = null;
  const squares: Square[] = [];
  if (threat) {
    right = threat.kind === 'mate' ? 'Vol fer-me mat'
      : threat.move.captured ? `Vol capturar ${ref(threat.move.captured, threat.move.to, you, you)}` : 'Vol guanyar material';
    squares.push(threat.move.from as Square, threat.move.to as Square);
  } else if (prevents) {
    right = `Impedeix la meva jugada ${sanCa(prevents.san)}`;
  } else if (why[0]) {
    right = strip(why[0].text);
    squares.push(...why[0].squares);
  }
  if (!right) return null;

  // Candidate false statements, each checked against the position.
  const kinds = new Set(why.map((r: Reason) => r.kind));
  const myPieces = after.board().flat().filter((p) => p && p.color === you && p.type !== 'k' && p.type !== 'p') as { square: Square; type: Move['piece']; color: Color }[];
  const attacked = (s: Square) => after.attackers(s, move.color).length > 0;
  const falses: string[] = [];
  if (level >= 1) {
    // Plausible decoys: pieces it does hit but can't win (defended), and real-looking plans that are false here.
    const them = move.color;
    for (const p of myPieces) {
      if (!after.attackers(p.square, them).includes(move.to as Square)) continue;
      if (hanging(move.after, you).some((h) => h.square === p.square)) continue;
      falses.push(`Vol capturar ${ref(p.type, p.square, you, you)}`);
    }
    if (!kinds.has('file') && move.piece === 'r') falses.push('Vol ocupar una columna oberta');
    if (!kinds.has('king') && (move.piece === 'q' || move.piece === 'n')) falses.push('Prepara un atac contra el meu rei');
    if (!kinds.has('castle') && move.piece !== 'k') falses.push('Prepara l’enroc');
  }
  if ((!threat || threat.kind !== 'mate') && level === 0) falses.push('Vol fer-me mat');
  const queen = myPieces.find((p) => p.type === 'q');
  if (queen && !attacked(queen.square)) falses.push(`Ataca ${ref('q', queen.square, you, you)}`);
  for (const p of shuffle(myPieces.filter((x) => x.type !== 'q' && !attacked(x.square)), rnd).slice(0, 2)) falses.push(`Ataca ${ref(p.type, p.square, you, you)}`);
  if (!kinds.has('develop') && !kinds.has('castle')) falses.push('Treu una peça al joc');
  if (!kinds.has('defend') && !kinds.has('escape')) falses.push('Defensa una peça que estava atacada');
  if (!kinds.has('centre')) falses.push('Guanya espai al centre');
  if (!move.captured && level === 0) falses.push('Vol canviar peces');
  // Harder levels: the plausible decoys first, and one more option.
  const uniq = [...new Set(falses)].filter((f) => f !== right);
  const plausible = level >= 1 ? uniq.filter((f) => /capturar|columna|atac|enroc|centre|Defensa/.test(f)) : [];
  const pool = [...shuffle(plausible, rnd), ...shuffle(uniq.filter((f) => !plausible.includes(f)), rnd)].slice(0, level >= 2 ? 3 : 2);
  if (pool.length < 2) return null;

  const answer = [threat?.text, prevents ? `Impedeix ${sanCa(prevents.san)}, que t’anava bé.` : '', reasonText(why, 2)].filter(Boolean).join(' ');
  return {
    prompt: `Què vol el rival amb ${sanCa(move.san)}?`,
    options: mine(shuffle([{ label: right, correct: true }, ...pool.map((label) => ({ label, correct: false }))], rnd)),
    answer,
    squares,
  };
}

/** «Abans de moure: hi ha alguna peça que es pugui perdre o guanyar?» Only asked when something really is. */
export function dangerQuiz(fen: string, you: Color, rnd = Math.random, winnable: (sq: Square) => boolean = () => true): Quiz | null {
  const yours = hanging(fen, you), theirs = hanging(fen, other(you)).filter((d) => winnable(d.square));
  if (!yours.length && !theirs.length) return null;
  const b = new Chess(fen);
  const opts: Option[] = [];
  if (yours[0]) opts.push({ label: `Sí: ${ref(yours[0].type, yours[0].square, you, you)} està en perill`, correct: true });
  if (theirs[0]) opts.push({ label: `Sí: puc guanyar ${ref(theirs[0].type, theirs[0].square, other(you), you)}`, correct: true });
  opts.push({ label: 'No, tot està tranquil', correct: false });
  const safe = b.board().flat().filter((p) => p && p.color === you && p.type !== 'k' && !yours.some((d) => d.square === p.square)) as { square: Square; type: Move['piece'] }[];
  const decoy = shuffle(safe.filter((p) => p.type !== 'p'), rnd)[0];
  if (decoy && opts.length < 3) opts.push({ label: `Sí: ${ref(decoy.type, decoy.square, you, you)} està en perill`, correct: false });
  const f = (t: Move['piece']) => t === 'q' || t === 'r';
  const state = (d: { type: Move['piece']; defended: boolean }) => (f(d.type) ? (d.defended ? 'atacada i mal defensada' : 'atacada i sense defensa') : (d.defended ? 'atacat i mal defensat' : 'atacat i sense defensa'));
  const answer = [
    yours[0] ? `${cap(ref(yours[0].type, yours[0].square, you, you))} està ${state(yours[0])}.` : '',
    theirs[0] ? `${cap(ref(theirs[0].type, theirs[0].square, other(you), you))} està ${state(theirs[0])}: mira si la pots guanyar, però comprova abans què passa després.` : '',
  ].filter(Boolean).join(' ');
  return {
    prompt: 'Abans de moure: hi ha alguna peça que es pugui perdre o guanyar?',
    options: mine(shuffle(opts, rnd)),
    answer,
    squares: [...yours.slice(0, 1), ...theirs.slice(0, 1)].map((d) => d.square),
  };
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const pieceWord = (t: Move['piece']) => PIECE[t][1];

/* ------------------------------------------------------ «Troba la jugada» */

export interface Candidate { move: Move; win: number }

/** Short label for a move option: «Cxe5 (el cavall captura el peó d’e5)». */
export function moveLabel(m: Move): string {
  const what = m.captured ? `${PIECE[m.piece][0]} captura ${PIECE[m.captured][0]} ${fromSq(m.to)}` : `${PIECE[m.piece][0]} a ${m.to}`;
  // No «+»/«#» and no «mat»: that would give the answer away.
  return `${sanCa(m.san).replace(/[+#]$/, '')} (${what})`;
}

/**
 * Club and Fort: instead of «is something hanging?», ask for the move itself.
 * `best` wins material or mates (checked by the engine); the decoys are tempting
 * moves (captures, checks, attacks) that the engine shows are clearly worse.
 */
export function findMoveQuiz(fen: string, best: Candidate, others: Candidate[], gainText: string, level: number, rnd = Math.random, wrong = level >= 2 ? 3 : 2): Quiz | null {
  const n = wrong;
  const decoys = others.filter((c) => c.move.lan !== best.move.lan && best.win - c.win >= 15)
    // The most tempting first: captures and checks, then the ones the engine likes most.
    .sort((a, b) => Number(!!b.move.captured || b.move.san.includes('+')) - Number(!!a.move.captured || a.move.san.includes('+')) || b.win - a.win)
    .slice(0, n);
  if (decoys.length < n) return null;
  const mateNow = best.move.san.endsWith('#');
  const mate = mateNow || /mat/.test(gainText);
  // Say plainly what's there (mate now, a mating attack, material), not «wins the game».
  const prompt = level >= 2
    ? 'Aquí tens una jugada molt forta. La veus?'
    : mateNow ? 'Pots fer escac i mat ara mateix. Amb quina jugada?'
      : mate ? 'Tens un atac que acaba en mat. Amb quina jugada comença?'
        : 'Pots guanyar material. Amb quina jugada?';
  return {
    prompt,
    options: shuffle([{ label: moveLabel(best.move), correct: true }, ...decoys.map((c) => ({ label: moveLabel(c.move), correct: false }))], rnd),
    answer: `${sanCa(best.move.san)}. ${gainText} Juga-la al tauler.`,
    squares: [best.move.from as Square, best.move.to as Square],
  };
}
