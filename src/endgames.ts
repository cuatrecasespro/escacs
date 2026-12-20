// Endgame guide: what kind of ending is on the board, its key ideas, and the
// concrete facts of this position (passed pawns, the square rule, king activity,
// rook placement, bishop colour…). Everything is derived from the position.
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { VALUE, fromSq, other } from './chessca';
import { structure } from './position';

type P = { square: Square; type: PieceSymbol; color: Color };
const all = (b: Chess) => b.board().flat().filter(Boolean) as P[];
const fileIx = (s: string) => s.charCodeAt(0) - 97;
const rankIx = (s: string) => Number(s[1]);
const dist = (a: string, b: string) => Math.max(Math.abs(fileIx(a) - fileIx(b)), Math.abs(rankIx(a) - rankIx(b)));
const light = (s: string) => (fileIx(s) + rankIx(s)) % 2 === 0; // a1 is dark
const centreDist = (s: string) => Math.min(...['d4', 'd5', 'e4', 'e5'].map((c) => dist(s, c)));
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} i ${xs.at(-1)}`);

export type EndgameKind =
  | 'pawns' | 'rooks' | 'queens' | 'bishops-same' | 'bishops-opposite' | 'knights' | 'bishop-knight'
  | 'rook-minor' | 'piece-vs-pawns' | 'mate-queen' | 'mate-rook' | 'mate-bishops' | 'mate-bishop-knight' | 'draw-material' | 'other';

export const KIND_NAME: Record<EndgameKind, string> = {
  pawns: 'final de peons', rooks: 'final de torres', queens: 'final de dames',
  'bishops-same': 'final d’alfils del mateix color', 'bishops-opposite': 'final d’alfils de color contrari',
  knights: 'final de cavalls', 'bishop-knight': 'final d’alfil contra cavall', 'rook-minor': 'final de torre i peça menor',
  'piece-vs-pawns': 'final de peça contra peons', 'mate-queen': 'mat amb dama', 'mate-rook': 'mat amb torre',
  'mate-bishops': 'mat amb dos alfils', 'mate-bishop-knight': 'mat amb alfil i cavall', 'draw-material': 'final sense material per fer mat', other: 'final',
};

/** Non-pawn, non-king pieces of a side. */
const pieces = (b: Chess, c: Color) => all(b).filter((p) => p.color === c && p.type !== 'p' && p.type !== 'k');
const pawns = (b: Chess, c: Color) => all(b).filter((p) => p.color === c && p.type === 'p');

/** It is an endgame when few pieces are left: at most two pieces a side and not too much weight. */
export function isEndgame(fen: string): boolean {
  const b = new Chess(fen);
  const w = pieces(b, 'w'), k = pieces(b, 'b');
  const weight = [...w, ...k].reduce((s, p) => s + VALUE[p.type], 0);
  return w.length <= 2 && k.length <= 2 && weight <= 26;
}

export function endgameKind(fen: string): EndgameKind {
  const b = new Chess(fen);
  const types = (c: Color) => pieces(b, c).map((p) => p.type).sort().join('');
  const tw = types('w'), tb = types('b');
  const pw = pawns(b, 'w').length, pb = pawns(b, 'b').length;
  // A bare king against material.
  for (const [mine, theirs, myPawns, theirPawns] of [[tw, tb, pw, pb], [tb, tw, pb, pw]] as const) {
    if (theirs === '' && theirPawns === 0 && myPawns === 0) {
      if (mine === 'q') return 'mate-queen';
      if (mine === 'r') return 'mate-rook';
      if (mine === 'bb') return 'mate-bishops';
      if (mine === 'bn') return 'mate-bishop-knight';
      if (mine === '' || mine === 'b' || mine === 'n' || mine === 'nn') return 'draw-material';
    }
  }
  if (tw === '' && tb === '') return 'pawns';
  if ((tw === '' && pw > 0) !== (tb === '' && pb > 0) && (tw === '' || tb === '')) return 'piece-vs-pawns';
  if (tw === 'r' && tb === 'r') return 'rooks';
  if (tw === 'q' && tb === 'q') return 'queens';
  if (tw === 'b' && tb === 'b') {
    const [bw] = pieces(b, 'w'), [bb] = pieces(b, 'b');
    return light(bw!.square) === light(bb!.square) ? 'bishops-same' : 'bishops-opposite';
  }
  if (tw === 'n' && tb === 'n') return 'knights';
  if ((tw === 'b' && tb === 'n') || (tw === 'n' && tb === 'b')) return 'bishop-knight';
  if ([tw, tb].every((t) => t.includes('r') && t.length === 2) || (tw.includes('r') && tb.includes('r'))) return 'rook-minor';
  return 'other';
}

/** The key ideas of each kind of ending: short, so a learner can remember them. */
const IDEAS: Record<EndgameKind, string[]> = {
  pawns: [
    'El rei és la peça més important: porta’l al centre i davant dels peons.',
    'Oposició: quan els dos reis queden cara a cara amb una casella entremig, perd terreny el que ha de moure.',
    'Regla del quadrat: si el rei rival no pot entrar al quadrat del teu peó passat, el peó corona sol.',
  ],
  rooks: [
    'La torre va darrere dels peons passats, els teus o els del rival (regla de Tarrasch).',
    'Una torre activa val més que un peó: no la posis a defensar des de davant si la pots fer atacar.',
    'Talla el rei rival: una torre en una columna o fila li impedeix acostar-se als peons.',
  ],
  queens: [
    'Amb dames, el rei està sempre en perill d’escacs continus: mantén-lo a prop de les teves peces o amagat dels escacs.',
    'Un peó passat avançat val molt: la dama l’acompanya fins a coronar.',
    'Si no tens res millor, l’escac continu és una manera de fer taules.',
  ],
  'bishops-same': [
    'Posa els teus peons en caselles del color contrari al del teu alfil: així es complementen.',
    'Els peons del rival en caselles del color del teu alfil són objectius.',
    'El rei actiu decideix molts d’aquests finals.',
  ],
  'bishops-opposite': [
    'Amb alfils de color contrari, fins i tot amb un o dos peons de més, sovint són taules.',
    'Qui defensa bloqueja els peons amb el rei o amb l’alfil en caselles del seu color.',
    'Qui ataca necessita peons passats lluny un de l’altre.',
  ],
  knights: [
    'Els finals de cavalls s’assemblen als de peons: el rei actiu i els peons passats manen.',
    'El cavall costa molt d’aturar un peó de torre (columnes a o h).',
    'El cavall és lent: un peó passat lluny el pot desbordar.',
  ],
  'bishop-knight': [
    'Amb peons a les dues bandes del tauler, l’alfil sol ser millor: arriba lluny ràpid.',
    'Amb tots els peons en un costat o la posició tancada, el cavall pot ser millor.',
    'A qui té l’alfil li convé obrir la posició; a qui té el cavall, tancar-la.',
  ],
  'rook-minor': [
    'Simplifica si vas per davant: canviar les torres sovint fa el final més fàcil de guanyar.',
    'Si vas per darrere, mantén les torres: donen opcions de defensa.',
    'Activa el rei: als finals és una peça d’atac.',
  ],
  'piece-vs-pawns': [
    'La peça ha de vigilar les caselles de coronar abans que els peons hi arribin.',
    'Dos peons passats junts poden ser més forts que una peça.',
    'El rei de qui té la peça ha d’anar a bloquejar els peons.',
  ],
  'mate-queen': [
    'Empeny el rei rival a la vora: la dama a un salt de cavall d’ell li va retallant l’espai.',
    'Compte amb l’ofegat: deixa-li sempre una casella fins al moment del mat.',
    'Al final cal el teu rei: el mat es fa amb rei i dama junts.',
  ],
  'mate-rook': [
    'Fes una «caixa» amb la torre i fes-la petita a poc a poc, sense deixar escapar el rei.',
    'El teu rei s’acosta en oposició al rival; la torre dona l’escac a la vora.',
    'Si la torre és atacada, allunya-la per l’altra banda del tauler.',
  ],
  'mate-bishops': [
    'Els dos alfils junts fan una barrera diagonal: empeny el rei a un racó.',
    'El teu rei ajuda: sense ell no hi ha mat.',
    'Compte amb l’ofegat quan el rei rival ja és al racó.',
  ],
  'mate-bishop-knight': [
    'És el mat bàsic més difícil: s’ha de fer en un racó del color del teu alfil.',
    'Primer porta el rei rival a la vora; després, cap al racó bo.',
    'Tens 50 jugades: treballa amb un pla, no a l’atzar.',
  ],
  'draw-material': [
    'Amb un sol alfil, un sol cavall o dos cavalls no es pot forçar el mat: són taules.',
    'Si et queden peons, la partida segueix: tot depèn de coronar-ne un.',
  ],
  other: [
    'Activa el rei: als finals és una peça d’atac.',
    'Els peons passats manen: empeny-los o atura els del rival.',
    'Si vas per davant, canvia peces però no peons; si vas per darrere, al revés.',
  ],
};

/** Moves a pawn needs to promote, and whether the enemy king can catch it (rule of the square). */
function squareRule(b: Chess, pawn: Square, c: Color, toMove: Color) {
  const promo = `${pawn[0]}${c === 'w' ? 8 : 1}`;
  let steps = Math.abs(rankIx(promo) - rankIx(pawn));
  if (rankIx(pawn) === (c === 'w' ? 2 : 7)) steps--; // double step
  const king = all(b).find((p) => p.type === 'k' && p.color === other(c))!.square;
  const kingSteps = dist(king, promo) - (toMove === other(c) ? 1 : 0);
  return { steps, king, caught: kingSteps <= steps, promo };
}

/** Concrete facts about this position, tied to the kind of ending. */
function facts(fen: string, you: Color, kind: EndgameKind): string[] {
  const b = new Chess(fen);
  const them = other(you);
  const out: string[] = [];
  const mat = (c: Color) => all(b).filter((p) => p.color === c).reduce((s, p) => s + VALUE[p.type], 0);
  const diff = mat(you) - mat(them);
  const noPieces = pieces(b, you).length + pieces(b, them).length === 0;
  if (kind.startsWith('mate') || kind === 'draw-material') { /* the ideas already say it */ }
  else if (noPieces && diff >= 1) out.push(`Tens ${diff === 1 ? 'un peó' : `${diff} peons`} de més: amb el rei davant del peó i l’oposició, normalment guanyes.`);
  else if (noPieces && diff <= -1) out.push(`Tens ${diff === -1 ? 'un peó' : `${-diff} peons`} de menys: el teu rei ha de posar-se davant dels peons del rival per bloquejar-los.`);
  else if (diff >= 1) out.push(`Vas ${diff} ${diff === 1 ? 'punt' : 'punts'} per davant: canvia peces (no peons) i el final serà més fàcil de guanyar.`);
  else if (diff <= -1) out.push(`Vas ${-diff} ${diff === -1 ? 'punt' : 'punts'} per darrere: canvia peons (no peces) i busca les taules si no hi ha res millor.`);

  // Kings.
  const myK = all(b).find((p) => p.type === 'k' && p.color === you)!.square;
  const theirK = all(b).find((p) => p.type === 'k' && p.color === them)!.square;
  if (!kind.startsWith('mate') && kind !== 'draw-material') {
    const mine = centreDist(myK), theirs = centreDist(theirK);
    if (mine >= 3 && mine > theirs) out.push(`El teu rei (${myK}) és lluny del centre i el del rival (${theirK}) més a prop: activa’l, ara és una peça d’atac.`);
    else if (theirs >= 3 && theirs > mine) out.push(`El rei del rival (${theirK}) està més lluny del centre que el teu (${myK}): aprofita-ho per arribar abans als peons.`);
  }

  // Passed pawns (and the rule of the square when the other side has no pieces to stop them).
  for (const c of [you, them]) {
    const passed = structure(b, c).passed.sort((x, y) => (c === 'w' ? rankIx(y) - rankIx(x) : rankIx(x) - rankIx(y)));
    if (!passed.length) continue;
    const lead = passed[0]!;
    const whose = c === you ? 'Tens' : 'El rival té';
    let line = `${whose} ${passed.length === 1 ? 'un peó passat' : `${passed.length} peons passats`} (${list(passed)}).`;
    if (pieces(b, other(c)).length === 0) {
      const r = squareRule(b, lead, c, b.turn());
      const king = other(c) === you ? 'el teu rei' : 'el rei del rival';
      line += r.caught
        ? ` Al peó ${fromSq(lead)} li falten ${r.steps} jugades per coronar, i ${king} (${r.king}) encara arriba a temps a ${r.promo}: és dins el quadrat.`
        : ` Al peó ${fromSq(lead)} li falten ${r.steps} jugades per coronar, i ${king} (${r.king}) no arriba a temps a ${r.promo}: és fora del quadrat${c === you ? ' i el peó corona sol!' : '. Compte: si no l’atures amb una altra cosa, corona!'}`;
    }
    out.push(line);
  }

  // Opposition in pawn endings.
  if (kind === 'pawns' && fileIx(myK) === fileIx(theirK) && Math.abs(rankIx(myK) - rankIx(theirK)) === 2)
    out.push(`Els reis estan en oposició (${myK} i ${theirK}): ${b.turn() === you ? 'et toca moure a tu, i hauràs de cedir terreny si no tens una jugada de peó' : 'li toca moure al rival, i haurà de cedir terreny: tens l’oposició'}.`);

  // Rooks: behind passed pawns? passive?
  if (kind === 'rooks' || kind === 'rook-minor') {
    const rook = pieces(b, you).find((p) => p.type === 'r');
    if (rook) {
      const passedAll = [...structure(b, you).passed.map((s) => [s, you] as const), ...structure(b, them).passed.map((s) => [s, them] as const)];
      for (const [sq, c] of passedAll) {
        if (sq[0] !== rook.square[0]) continue;
        const behind = c === 'w' ? rankIx(rook.square) < rankIx(sq) : rankIx(rook.square) > rankIx(sq);
        out.push(behind ? `La teva torre (${rook.square}) ja és darrere del peó passat ${fromSq(sq)}: ben col·locada.` : `La teva torre (${rook.square}) és davant del peó passat ${fromSq(sq)}: estaria millor darrere seu.`);
      }
      if (!out.some((t) => t.includes('ben col·locada')) && rankIx(rook.square) === (you === 'w' ? 1 : 8) && pawns(b, you).length) out.push(`La teva torre és a la primera fila (${rook.square}): és passiva; busca-li una columna oberta o els peons del rival.`);
    }
  }

  // Bishops: own pawns on the bishop's colour.
  const bishop = pieces(b, you).find((p) => p.type === 'b');
  if (bishop && kind !== 'mate-bishops' && kind !== 'mate-bishop-knight') {
    const mine = pawns(b, you), same = mine.filter((p) => light(p.square) === light(bishop.square));
    if (mine.length >= 3 && same.length * 2 > mine.length)
      out.push(`${same.length} dels teus ${mine.length} peons són en caselles ${light(bishop.square) ? 'blanques' : 'negres'}, com el teu alfil: el limiten. Mira de posar-los a l’altre color.`);
  }
  if (kind === 'bishop-knight') {
    const files = all(b).filter((p) => p.type === 'p').map((p) => fileIx(p.square));
    const both = files.some((f) => f <= 2) && files.some((f) => f >= 5);
    const iHaveBishop = !!bishop;
    out.push(both
      ? `Hi ha peons a les dues bandes: això afavoreix l’alfil${iHaveBishop ? ' (el teu)' : ' (el del rival)'}.`
      : `Els peons són tots en un costat: el cavall${iHaveBishop ? ' del rival' : ' teu'} hi pot competir bé.`);
  }
  return out.slice(0, 4);
}

export interface Guide { title: string; text: string[] }

/** The guide for the ending on the board, or null if it isn't an ending yet. */
export function endgameGuide(fen: string, you: Color): Guide | null {
  if (!isEndgame(fen)) return null;
  const kind = endgameKind(fen);
  const f = facts(fen, you, kind);
  return {
    title: `📘 Guia: ${KIND_NAME[kind]}`,
    text: [
      ...IDEAS[kind].map((t) => `• ${t}`),
      ...(f.length ? [`En aquesta posició: ${f.join(' ')}`] : []),
    ],
  };
}
