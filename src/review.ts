// Step-by-step review of a loaded PGN, pausing at key moments to ask questions.
import { Chess, type Color, type Move } from 'chess.js';
import {
  QUALITY, classify, cpOf, evalPhrase, judgeMove, explainBest, explainRefutation, isSlip, nextOwn, plyLabel, refutationOf, whiteCp,
  type Line, type Quality,
} from './analysis';
import { PIECE, dangerText, describe, fromSq, hanging, replay, sanCa } from './chessca';
import { findPlan, planText } from './plans';
import { reasonText, reasons } from './position';
import { engines, toUci } from './engine';
import { newId, saveGame } from './library';
import { RETRY, arrow, board, button, clearChat, renderChart, renderMoves, revealBoard, say, setEval, setPlayers, setToolbar, youSay, type Action } from './ui';

interface Loaded {
  moves: Move[];
  fens: string[];
  lines: (Line | null)[];
  quality: (Quality | null)[];
  you: Color;
  names: { w: string; b: string };
  /** Plies where the coach stops to ask before showing the game move. */
  stops: Set<number>;
  answered: Set<number>;
}

let data: Loaded | null = null;
let index = 0;
let token = 0;
let draft = { pgn: '', you: 'w' as Color };

const terminal = (fen: string): Line | null => {
  const b = new Chess(fen);
  if (b.isCheckmate()) return { multipv: 1, depth: 0, score: { mate: 0 }, uci: [] };
  if (b.isGameOver()) return { multipv: 1, depth: 0, score: { cp: 0 }, uci: [] };
  return null;
};

export function enterReview() {
  if (data) goTo(index); else showLoader();
}

export function leaveReview() { token++; }
const openLibrary = () => window.dispatchEvent(new Event('open-library'));

/* --------------------------------------------------------------- loading */

export function showLoader(message?: string) {
  token++;
  data = null;
  clearChat();
  board.orientation = draft.you;
  board.show({ fen: new Chess().fen() });
  setEval(null);
  setPlayers('', '');
  renderMoves([], [], 0);
  renderChart([], [], 0, () => {});
  setToolbar([]);

  const form = document.createElement('div');
  form.className = 'loader';
  const area = document.createElement('textarea');
  area.id = 'pgn-input';
  area.rows = 6;
  area.placeholder = '[Event "Partida al club"]\n1. e4 e5 2. Cf3 Cc6 3. Ab5 …';
  area.value = draft.pgn;
  area.setAttribute('aria-label', 'Text PGN de la partida');
  area.addEventListener('input', () => { draft.pgn = area.value; });

  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.pgn,text/plain,application/x-chess-pgn';
  file.hidden = true;
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (f) { area.value = draft.pgn = await f.text(); }
  });

  const colours = document.createElement('div');
  colours.className = 'choices two';
  colours.setAttribute('role', 'radiogroup');
  colours.setAttribute('aria-label', 'Amb quin color jugaves?');
  for (const [value, label] of [['w', 'Jo duia blanques'], ['b', 'Jo duia negres']] as const) {
    const l = document.createElement('label');
    l.innerHTML = `<input type="radio" name="review-colour" value="${value}"${draft.you === value ? ' checked' : ''}><span>${label}</span>`;
    l.querySelector('input')!.addEventListener('change', () => { draft.you = value; board.orientation = value; board.show({ fen: new Chess().fen() }); });
    colours.append(l);
  }
  const row = document.createElement('div');
  row.className = 'loader-row';
  row.append(button('Obre un fitxer .pgn', () => file.click(), 'quiet'), file);
  form.append(area, row, colours);

  say({
    title: 'Revisa una partida',
    text: [message ?? 'Enganxa el PGN d’una partida que hagis jugat, o obre’n el fitxer.', 'Analitzaré cada jugada amb Stockfish i m’aturaré als moments clau per fer-te pensar.'],
    tone: message ? 'warn' : 'neutral',
    extra: form,
    actions: [
      { label: 'Analitza la partida', run: () => void load(draft.pgn, draft.you, true), kind: 'primary', id: 'analyse' },
      { label: '📚 Les meves partides', run: openLibrary, kind: 'secondary' },
    ],
    quiet: !!message,
  });
}

export async function load(pgn: string, you: Color, keep = false) {
  draft = { pgn, you };
  const g = new Chess();
  try { g.loadPgn(pgn.trim()); } catch {
    showLoader('No he pogut llegir aquest PGN. Comprova que el text sigui complet.');
    return;
  }
  const moves = g.history({ verbose: true });
  if (!moves.length) { showLoader('Aquesta partida no té cap jugada.'); return; }
  // A PGN brought from elsewhere also goes to the library.
  if (keep) saveGame({ id: newId(), pgn: pgn.trim(), you, source: 'imported' });
  const headers = g.getHeaders();
  const fens = [moves[0]!.before, ...moves.map((m) => m.after)];
  const t = ++token;
  clearChat();
  board.orientation = you;
  board.show({ fen: fens[0]! });
  const nm = (v: string | undefined, fallback: string) => (v && v !== '?' ? v : fallback);
  const white = `${nm(headers.White, 'Blanques')}${you === 'w' ? ' (tu)' : ''}`;
  const black = `${nm(headers.Black, 'Negres')}${you === 'b' ? ' (tu)' : ''}`;
  setPlayers(you === 'w' ? black : white, you === 'w' ? white : black);
  renderMoves(moves, [], 0);
  setToolbar([]);
  const lines: (Line | null)[] = [];
  const progress = document.createElement('div');
  progress.className = 'progress';
  progress.innerHTML = '<div class="progress-fill"></div>';
  const fill = progress.firstElementChild as HTMLElement;
  for (let i = 0; i < fens.length; i++) {
    if (t !== token) return;
    fill.style.width = `${(i / fens.length) * 100}%`;
    say({
      title: 'Analitzant la partida…', text: `Jugada ${Math.ceil(i / 2) || 1} de ${Math.ceil(moves.length / 2)}. Pots anar fent un cafè, és ràpid.`,
      tone: 'thinking', quiet: true, extra: progress, status: `${Math.round((i / fens.length) * 100)} %`,
      actions: [{ label: 'Cancel·la', run: () => showLoader(), kind: 'quiet' }],
    });
    const end = terminal(fens[i]!);
    lines.push(end ?? (await engines().coach.search(fens[i]!, { movetime: 320 })).lines[0] ?? null);
  }
  if (t !== token) return;

  const quality = moves.map((m, i) => {
    const best = lines[i], after = lines[i + 1];
    if (!best || !after) return null;
    // The played line = the game move + the best line after it, scored from the mover's side.
    const played: Line = { ...best, score: { cp: -cpOf(after.score) }, uci: [toUci(m), ...after.uci] };
    return judgeMove(fens[i]!, best, played, toUci(m));
  });
  const mine = moves.map((m, i) => (m.color === you ? i : -1)).filter((i) => i >= 0);
  let keys = mine.filter((i) => quality[i] === 'mistake' || quality[i] === 'blunder');
  if (!keys.length) keys = mine.filter((i) => quality[i] === 'inaccuracy');
  // Also ask after an opponent's error: can you punish it?
  const chances = mine.filter((i) => i > 0 && (quality[i - 1] === 'mistake' || quality[i - 1] === 'blunder'));
  data = {
    moves, fens, lines, quality, you,
    names: { w: white, b: black },
    stops: new Set([...keys, ...chances]), answered: new Set(),
  };
  summary();
}

/* --------------------------------------------------------------- summary */

const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
const keyList = () => [...data!.stops].sort((a, b) => a - b);

function summary() {
  const d = data!;
  index = 0;
  token++;
  clearChat();
  draw();
  const count = (q: Quality) => d.quality.filter((x, i) => x === q && d.moves[i]!.color === d.you).length;
  const keys = keyList();
  say({
    title: 'Revisió a punt',
    text: [
      `Jugaves amb ${d.you === 'w' ? 'blanques' : 'negres'}. La partida té ${Math.ceil(d.moves.length / 2)} jugades.`,
      `Les teves jugades: ${n(count('best') + count('excellent'), 'molt bona', 'molt bones')}, ${n(count('good'), 'bona', 'bones')}, ${n(count('inaccuracy'), 'imprecisió', 'imprecisions')}, ${n(count('mistake'), 'error', 'errors')} i ${n(count('blunder'), 'error greu', 'errors greus')}.`,
      keys.length ? `M’aturaré en ${keys.length} ${keys.length === 1 ? 'moment clau' : 'moments clau'} per fer-te una pregunta abans de mostrar què vas jugar.` : 'No hi ha cap moment clau: has jugat molt bé!',
    ],
    tone: 'neutral',
    actions: [
      ...(keys.length ? [{ label: 'Ves al primer moment clau', run: () => goTo(keys[0]!), kind: 'primary' as const, id: 'first-key' }] : []),
      { label: 'Repassa-la des del principi', run: () => goTo(0), kind: keys.length ? 'secondary' : 'primary' },
    ],
  });
}

/* ------------------------------------------------------------ navigation */

function draw(shapes: ReturnType<typeof arrow>[] = [], marks = {}, movable = false, onMove?: (m: Move) => void) {
  const d = data!;
  board.show({ fen: d.fens[index]!, lastMove: d.moves[index - 1] ?? null, shapes, marks, movable: movable ? d.you : null, onMove });
  const l = d.lines[index];
  setEval(l ? whiteCp(l.score, d.fens[index]!) : null);
  renderMoves(d.moves, d.quality, index, (ply) => goTo(ply));
  const cps = d.lines.map((x, i) => (x ? whiteCp(x.score, d.fens[i]!) : null));
  renderChart(cps, keyList(), index, (ply) => goTo(ply));
  const nextKey = keyList().find((k) => k > index);
  setToolbar([
    { label: 'Inici', icon: '⏮', run: () => goTo(0), disabled: index === 0 },
    { label: 'Jugada anterior', icon: '◀', run: () => goTo(index - 1), disabled: index === 0 },
    { label: 'Jugada següent', icon: '▶', run: next, disabled: index >= d.moves.length },
    { label: 'Final', icon: '⏭', run: () => goTo(d.moves.length), disabled: index >= d.moves.length },
    { label: 'Següent moment clau', icon: '★ Clau', run: () => nextKey !== undefined && goTo(nextKey), disabled: nextKey === undefined },
    { label: 'Gira el tauler', icon: '⇅', run: () => board.flip() },
    { label: 'Les meves partides', icon: '📚 Partides', run: openLibrary },
  ]);
}

export function navigate(step: -1 | 1) {
  if (!data) return;
  if (step === 1) next(); else goTo(index - 1);
}

function next() {
  const d = data!;
  if (index >= d.moves.length) return;
  if (d.stops.has(index) && !d.answered.has(index)) { ask(index); return; }
  goTo(index + 1);
}

/** Show the position after `ply` moves and comment the last move. */
export function goTo(ply: number) {
  const d = data!;
  token++;
  index = Math.max(0, Math.min(ply, d.moves.length));
  clearChat();
  if (d.stops.has(index) && !d.answered.has(index) && index < d.moves.length) { ask(index); return; }
  draw();
  if (index === 0) {
    say({ title: 'Posició inicial', text: 'Avança amb ▶ o amb la fletxa dreta del teclat.', actions: [{ label: 'Següent ▶', run: next, kind: 'primary' }] });
    return;
  }
  comment(index - 1);
}

function comment(i: number) {
  const d = data!;
  const m = d.moves[i]!;
  const q = d.quality[i];
  const mine = m.color === d.you;
  const best = d.lines[i];
  const after = d.lines[i + 1];
  const evalText = after ? evalPhrase(after.score, d.fens[i + 1]!.split(' ')[1] === 'w', d.you) : '';
  const why = reasonText(reasons(m, { you: d.you, next: best ? replayNext(d.fens[i]!, best.uci, m) : null }), 2);
  const text: string[] = [why || describe(m)];
  const shapes: ReturnType<typeof arrow>[] = [];
  if (mine) {
    if (q === 'best' || q === 'excellent') text.push('Jugada exacta.');
    else if (q === 'good') text.push('Correcta.');
    else if (q && isSlip(q) && best) {
      if (after?.uci.length) text.push(explainRefutation(d.fens[i + 1]!, after.uci, d.you));
      text.push(`Millor era ${explainBest(d.fens[i]!, best.uci, d.you, refutationOf(d.fens[i + 1]!, after?.uci), { line: [m.lan] })}`);
      const b = best.uci[0]!;
      shapes.push(arrow(b.slice(0, 2), b.slice(2, 4), 'green'));
    }
  } else if (q === 'mistake' || q === 'blunder') {
    text.push('El rival s’equivoca aquí. Tenies una oportunitat!');
  }
  if (evalText) text.push(evalText);
  if (shapes.length) draw(shapes);
  say({
    title: `${plyLabel(m.before)} ${sanCa(m.san)}${mine ? '' : ' · el rival'}`,
    text,
    badge: q ? { label: QUALITY[q].label, quality: q } : undefined,
    // Your moves coloured by how they went: good green, inaccuracy amber, mistake/blunder red.
    tone: !q || !mine ? 'neutral' : !isSlip(q) ? 'good' : q === 'inaccuracy' ? 'warn' : 'bad',
    actions: [
      ...(index < d.moves.length ? [{ label: 'Següent ▶', run: next, kind: 'primary' as const, id: 'next' }] : [{ label: 'Torna al resum', run: summary, kind: 'primary' as const }]),
      { label: 'Quin pla hi havia?', run: () => void planHere(), kind: 'quiet', id: 'plan-here' },
    ],
  });
}

/** The plan in the shown position, for whoever is to move. */
async function planHere() {
  const d = data!;
  const fen = d.fens[index]!;
  const side = fen.split(' ')[1] as Color;
  const t = ++token;
  youSay('Quin pla hi havia?');
  say({ title: 'Busco el pla…', tone: 'thinking', quiet: true });
  const plan = await findPlan(engines().coach, fen, side, d.you, () => t === token);
  if (t !== token) return;
  if (!plan) { say({ title: 'No he trobat cap pla clar', tone: 'neutral' }); return; }
  draw(plan.steps.map((s, k) => arrow(s.move.from, s.move.to, (['green', 'blue', 'yellow', 'yellow'] as const)[k]!)));
  const yours = side === d.you;
  const goal = plan.goal.title.charAt(0).toLowerCase() + plan.goal.title.slice(1);
  say({ title: yours ? `El pla: ${goal}` : `El rival volia ${goal}`, text: planText(plan, d.you).filter((x) => x !== 'Com ho pots impedir?'), tone: 'neutral', tag: yours ? 'El teu pla' : 'Pla del rival' });
}

const replayNext = (fen: string, uci: string[], m: Move) => (uci[0] === toUci(m) ? nextOwn(replay(fen, uci.slice(0, 3))) : null);

/* ------------------------------------------------------------- questions */

function ask(i: number) {
  const d = data!;
  index = i;
  const m = d.moves[i]!;
  const best = d.lines[i];
  const key = d.quality[i] !== null && isSlip(d.quality[i]!);
  let tries = 0;
  let hints = 0;
  const fen = d.fens[i]!;
  const t = ++token;
  // Re-check the best move with the same thinking time used for the learner's tries.
  const fresh = engines().coach.search(fen, { movetime: 600 });

  const actions = (): Action[] => [
    { label: 'Dona’m una pista', run: hint, kind: 'secondary' },
    { label: 'Mostra què vaig jugar', run: () => { d.answered.add(i); goTo(i + 1); }, kind: 'quiet' },
    { label: 'Mostra la millor', run: reveal, kind: 'quiet' },
  ];
  const prompt = key
    ? [`A la partida vas jugar ${sanCa(m.san)}. ${best ? evalPhrase(best.score, fen.split(' ')[1] === 'w', d.you) : ''}`, 'Ho tornaries a fer? Mou una peça al tauler per provar una jugada millor.']
    : ['El rival s’acaba d’equivocar.', 'Troba la jugada que ho aprofita. Mou una peça al tauler.'];

  draw([], {}, true, tryMove);
  say({ title: key ? `Moment clau · ${plyLabel(fen)}` : 'Una oportunitat', text: prompt, tone: 'question', actions: actions(), status: 'Pregunta' });
  revealBoard();

  function hint() {
    hints++;
    if (!best) return;
    const bm = new Chess(fen).move({ from: best.uci[0]!.slice(0, 2), to: best.uci[0]!.slice(2, 4), promotion: best.uci[0]![4] });
    let text: string;
    if (hints === 1) {
      const mine = hanging(fen, d.you);
      text = bm.san.includes('+') || bm.captured ? 'Hi ha una jugada forçant: revisa els escacs i les captures.'
        : mine.length ? `Atenció: ${dangerText(mine)} està en perill.`
        : 'No hi ha res urgent: busca millorar una peça o preparar un pla.';
      draw([], {}, true, tryMove);
    } else {
      text = `Mira ${PIECE[bm.piece][0]} ${fromSq(bm.from)}.`;
      draw([], { [bm.from]: 'hint' }, true, tryMove);
    }
    say({ title: `Pista ${hints}`, text, tone: 'neutral', tag: 'Pista', actions: actions() });
  }

  function reveal() {
    if (!best) return;
    d.answered.add(i);
    const b = best.uci[0]!;
    draw([arrow(b.slice(0, 2), b.slice(2, 4), 'green')]);
    say({
      title: 'La millor jugada', text: [explainBest(fen, best.uci, d.you, refutationOf(d.fens[i + 1]!, d.lines[i + 1]?.uci), { line: [m.lan] }), `A la partida vas jugar ${sanCa(m.san)}.`], tone: 'question', tag: 'Resposta',
      actions: [{ label: 'Mostra què vaig jugar ▶', run: () => goTo(i + 1), kind: 'primary', id: 'next' }],
    });
  }

  async function tryMove(move: Move) {
    const lan = toUci(move);
    youSay(`Provo ${sanCa(move.san)}`);
    const after = move.after;
    if (lan === toUci(m) && key) {
      draw([arrow(move.from, move.to, 'red')], {}, true, tryMove);
      const reply = d.lines[i + 1];
      say({
        title: 'Aquesta és la de la partida',
        text: [reply?.uci.length ? explainRefutation(after, reply.uci, d.you) : 'Aquesta jugada no era la millor.', 'Busca’n una altra.'],
        tone: 'question', tag: RETRY, actions: actions(),
      });
      return;
    }
    board.show({ fen: after, lastMove: move });
    say({ title: 'Comprovant la teva idea…', text: `${sanCa(move.san)}. ${describe(move)}`, tone: 'thinking', quiet: true });
    const top = (await fresh).lines[0] ?? best;
    const line = top && top.uci[0] === lan ? top : (await engines().coach.search(fen, { movetime: 600, searchmoves: [lan] })).lines[0];
    if (t !== token || !line || !top) return;
    const q = classify(cpOf(top.score), cpOf(line.score), top.uci[0] === lan);
    if (!isSlip(q)) {
      d.answered.add(i);
      draw([arrow(move.from, move.to, 'green')]);
      const same = lan === toUci(m);
      say({
        title: same ? 'Exacte, i és el que vas jugar!' : q === 'best' ? 'Perfecte! És la millor.' : 'Molt bé! Aquesta funciona.',
        text: [explainBest(fen, line.uci, d.you, same ? undefined : refutationOf(d.fens[i + 1]!, d.lines[i + 1]?.uci)), ...(same ? [] : [`A la partida vas jugar ${sanCa(m.san)}.`])],
        badge: { label: QUALITY[q].label, quality: q }, tone: 'good',
        actions: [
          { label: same ? 'Continua ▶' : 'Mostra què vaig jugar ▶', run: () => goTo(i + 1), kind: 'primary', id: 'next' },
          ...(q !== 'best' ? [{ label: 'Hi havia res millor?', run: reveal, kind: 'quiet' as const }] : []),
        ],
      });
      return;
    }
    tries++;
    draw([arrow(move.from, move.to, 'red')], {}, true, tryMove);
    say({
      title: tries >= 2 ? 'Tampoc. Te l’ensenyo?' : 'Aquesta tampoc',
      text: [explainRefutation(after, line.uci.slice(1), d.you), 'Torna-ho a provar.'],
      badge: { label: QUALITY[q].label, quality: q }, tone: 'question', tag: RETRY, actions: actions(),
    });
  }
}

export const reviewTyped = (text: string, parse: (fen: string, t: string) => Move | null) => {
  if (!data || board.state.movable == null || !board.state.onMove) return false;
  const m = parse(board.state.fen, text);
  if (!m) return false;
  board.state.onMove(m);
  return true;
};

export const hasReview = () => !!data;
