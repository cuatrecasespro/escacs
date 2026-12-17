// Multiple-choice questions built only from verifiable facts: the right option
// is true in the position, the distractors are checked to be false.
import { Chess, type Color, type Move, type Square } from 'chess.js';
import type { Threat } from './analysis';
import { PIECE, hanging, other, sanCa } from './chessca';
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
export function rivalIdeaQuiz(move: Move, you: Color, threat: Threat | null, prevents: Move | null, rnd = Math.random): Quiz | null {
  const after = new Chess(move.after);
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
  if (!threat || threat.kind !== 'mate') falses.push('Vol fer-me mat');
  const queen = myPieces.find((p) => p.type === 'q');
  if (queen && !attacked(queen.square)) falses.push(`Ataca ${ref('q', queen.square, you, you)}`);
  for (const p of shuffle(myPieces.filter((x) => x.type !== 'q' && !attacked(x.square)), rnd).slice(0, 2)) falses.push(`Ataca ${ref(p.type, p.square, you, you)}`);
  if (!kinds.has('develop') && !kinds.has('castle')) falses.push('Treu una peça al joc');
  if (!kinds.has('defend') && !kinds.has('escape')) falses.push('Defensa una peça que estava atacada');
  if (!kinds.has('centre')) falses.push('Guanya espai al centre');
  if (!move.captured) falses.push('Vol canviar peces');
  const pool = shuffle([...new Set(falses)].filter((f) => f !== right), rnd).slice(0, 2);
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
