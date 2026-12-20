// A full game against Stockfish. The rival plays; the coach sits beside the
// learner, judges every move with full-strength Stockfish, asks questions
// (answered with options or on the board) and explains plans.
import { Chess, type Color, type Move, type Square } from 'chess.js';
import {
  QUALITY, classify, cpOf, winPercent, materialSwing, evalPhrase, explainDanger, explainGood, type Alternatives, judgeMove, missedCapture, explainBest, explainRefutation, explainThreat, isSlip, isTactic, nextOwn, refutationOf, setLinePlies, whiteCp,
  type Line, type Quality, type Threat,
} from './analysis';
import { PIECE, describe, fromSq, hanging, lineSan, nullMove, other, replay, sanCa } from './chessca';
import { engines, toUci, type SearchResult } from './engine';
import { KIND_NAME, endgameGuide, endgameKind, isEndgame, type EndgameKind } from './endgames';
import { newId, saveGame } from './library';
import { findPlan, planText } from './plans';
import { reasonText, reasons } from './position';
import { stop as stopVoice } from './audio';
import { coachFor, freshLines, trimText } from './coach';
import { dangerQuiz, findMoveQuiz, rivalIdeaQuiz, type Quiz } from './questions';
import {
  CORRECT, RETRY, arrow, board, button, clearChat, hurryRival, renderMoves, revealBoard, readPause, say, setActions, setOptions, setEval, setPlayers, setToolbar, youSay,
  type Action, type Choice, type Tone,
} from './ui';

export interface Level { name: string; desc: string; elo?: number; skill?: number; movetime: number }
export const LEVELS: Level[] = [
  { name: 'Aprenent', desc: 'S’equivoca sovint. L’entrenador et guia pas a pas, amb pistes clares.', skill: 3, movetime: 250 },
  { name: 'Club', desc: 'Com un jugador de club (≈1500 Elo). Preguntes i explicacions completes.', elo: 1500, movetime: 450 },
  { name: 'Fort', desc: 'Un rival sòlid de torneig (≈1900 Elo). Preguntes més difícils, pistes generals.', elo: 1900, movetime: 700 },
  { name: 'Expert', desc: 'Un rival molt fort (≈2300 Elo). L’entrenador només t’atura als errors greus.', elo: 2300, movetime: 1000 },
];

export interface Settings { color: Color | 'r'; level: number; stop: boolean; ask: boolean }
const defaults: Settings = { color: 'w', level: 1, stop: true, ask: true };
const clampLevel = (s: Settings): Settings => ({ ...s, level: Math.max(0, Math.min(LEVELS.length - 1, Number(s.level) || 0)) });
export const loadSettings = (): Settings => clampLevel({ ...defaults, ...JSON.parse(localStorage.getItem('escac.settings') ?? '{}') });

/** The coach always analyses at full strength, with equal time for every comparison. */
const COACH_MS = 1000;
const VERIFY_MS = 2200;
/** How long «El rival està pensant» stays once the learner has reached it (`?pausa=0` for tests). */
const RIVAL_PAUSE = Number(new URLSearchParams(location.search).get('pausa') ?? 2500);

type Phase = 'you' | 'checking' | 'paused' | 'question' | 'rival' | 'over';

let game = new Chess();
let you: Color = 'w';
let settings = loadSettings();
let quality: (Quality | null)[] = [];
let phase: Phase = 'you';
let token = 0;
let current: Promise<SearchResult> | null = null; // the coach's analysis of the position you face
let hint = 0;
let busy = false; // a coach request (plan, hint) is running
/** Advice already given in this game (see `freshLines`): reset with every new game. */
let told = new Set<string>();
let asked = 0; // rival moves since the last «què busca el rival?» question
let lastDangerPly = -9;
let lastReview: { fen: string; best: Line; q: Quality } | null = null;
let onReview: (pgn: string, you: Color) => void = () => {};
let openDialog: () => void = () => {};
let onLibrary: () => void = () => {};

const level = () => LEVELS[settings.level] ?? LEVELS[1]!;
/** How the coach talks at this level. */
const style = () => coachFor(settings.level);
const history = () => game.history({ verbose: true });
const live = (t: number) => () => t === token;

export function initPlay(hooks: { review: (pgn: string, you: Color) => void; newGame: () => void; library: () => void }) {
  onReview = hooks.review;
  openDialog = hooks.newGame;
  onLibrary = hooks.library;
}

/* ---------------------------------------------------------------- state */

function save() {
  localStorage.setItem('escac.game', JSON.stringify({ pgn: game.pgn(), you, quality, settings, over: phase === 'over', id: gameId }));
  // Every game also goes to the library on this device (updated move by move).
  if (history().length) saveGame({ id: gameId, pgn: withHeaders(), you, source: 'played' });
}
let gameId = newId();
let resigned = false;

export function resumePlay(): boolean {
  const raw = localStorage.getItem('escac.game');
  if (!raw) return false;
  try {
    const s = JSON.parse(raw);
    if (s.over) return false;
    const g = new Chess();
    g.loadPgn(s.pgn);
    game = g; you = s.you; quality = s.quality ?? []; settings = clampLevel({ ...defaults, ...s.settings });
    gameId = s.id ?? newId(); resigned = false;
    board.orientation = you;
    clearChat();
    renderAll();
    if (game.turn() === you) yourTurn({ title: 'Continuem la partida', text: 'Et toca a tu.' });
    else void rivalMove();
    return true;
  } catch { return false; }
}

export function enterPlay() {
  board.orientation = you;
  renderAll();
  if (phase === 'over' || game.isGameOver()) finish();
  else if (game.turn() === you) yourTurn({ title: 'Tornem a la partida', text: 'Et toca a tu.' });
  else void rivalMove();
}

/** Leaving the play tab cancels pending engine work. */
export function leavePlay() { token++; }

export function startGame(s: Settings, fen?: string) {
  settings = clampLevel(s);
  localStorage.setItem('escac.settings', JSON.stringify(settings));
  token++;
  game = new Chess(fen);
  you = s.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : s.color;
  quality = [];
  gameId = newId();
  resigned = false;
  lastReview = null;
  asked = 0;
  lastDangerPly = -9;
  askedAbout = new Set();
  told = new Set();
  lastEndgame = null;
  board.orientation = you;
  clearChat();
  renderAll();
  setLinePlies(style().plies);
  const intro = `Jugues amb ${you === 'w' ? 'blanques' : 'negres'} contra Stockfish de nivell ${level().name.toLowerCase()}. Jo seré al teu costat. ${style().intro}`;
  if (game.turn() === you) yourTurn({ title: 'Comencem!', text: [intro, 'Mou una peça al tauler o escriu la jugada.'] });
  else { say({ title: 'Comencem!', text: [intro, 'Comença el rival.'], status: 'Pensant' }); void rivalMove(); }
}

function renderAll(shapes = [] as ReturnType<typeof arrow>[], movable = false, marks: Partial<Record<Square, string>> = {}) {
  const moves = history();
  board.show({ fen: game.fen(), lastMove: moves.at(-1) ?? null, movable: movable ? you : null, onMove: movable ? userMove : undefined, shapes, marks });
  renderMoves(moves, quality, moves.length);
  youToMove = movable;
  renderPlayers();
  toolbar();
}
/** Colour of a slip: an inaccuracy is a warning (amber), a mistake or blunder an error (red). */
const slipTone = (q: Quality): Tone => (q === 'inaccuracy' ? 'warn' : 'bad');
/** The board accepts your move right now (shown next to «Tu»). */
let youToMove = false;

/** Names around the board; while the rival searches, dots next to its name. */
function renderPlayers() {
  const rival = `Stockfish · ${level().name}`;
  const top = board.orientation === you;
  const busy = rivalThinking === token && phase === 'rival' ? (top ? 'top' : 'bottom') : null;
  const turn = youToMove && phase === 'you' ? (top ? 'bottom' : 'top') : null;
  if (top) setPlayers(rival, 'Tu', busy, turn); else setPlayers('Tu', rival, busy, turn);
}
/** Token of the rival search in progress (stale after a new game/undo). */
let rivalThinking = -1;

/** «Desfer jugades» is opt-in (menu switch, off by default): without it the learner lives with each move. */
const canUndo = () => localStorage.getItem('escac.undo') === '1';
/** Drops the undo buttons when undo is off; if the main button went with them, the next one takes its place. */
function undoable(actions: Action[]): Action[] {
  if (canUndo()) return actions;
  const kept = actions.filter((a) => !a.undo);
  if (actions.some((a) => a.undo && a.kind === 'primary') && kept[0]) kept[0] = { ...kept[0], kind: 'primary' };
  return kept;
}
/** The menu switch changed: show or hide «↶ Desfés» in the help. */
export function undoChanged() { turnBox(); }

/* No toolbar while playing: «Nova partida», «Gira» and «Abandona» live in the menu; «Desfés» (opt-in) in the help. */
function toolbar() { setToolbar([]); }
export function flipBoard() { board.flip(); setEval(null); }
/** A game is under way (something to resign). */
export const inProgress = () => phase !== 'over';
export function resignGame() { if (phase !== 'over') resign(); }

/* ----------------------------------------------------------- your turn */

const turnActions = (): Action[] => [
  { label: '💡 Una pista', run: () => void giveHint(), kind: 'help', id: 'hint' },
  { label: '🧭 Quin pla tinc?', run: () => void myPlan(), kind: 'help', id: 'my-plan' },
  { label: '👀 Què busca el rival?', run: () => void rivalPlan(), kind: 'help', id: 'rival-plan' },
  ...(isEndgame(game.fen()) ? [{ label: '📘 Com es juga aquest final?', run: showGuide, kind: 'help' as const, id: 'endgame-guide' }] : []),
  ...(canUndo() && history().length >= (game.turn() === you ? 2 : 1) ? [{ label: '↶ Desfés', run: takeBack, kind: 'help' as const, id: 'undo' }] : []),
];

/** The endgame guide for the pieces left on the board. */
function showGuide() {
  youSay('Com es juga aquest final?');
  const g = endgameGuide(game.fen(), you);
  if (g) say({ title: g.title, text: g.text, tone: 'neutral', tag: 'Guia de finals' });
  turnBox();
}
let lastEndgame: EndgameKind | null = null;
/** The first time a kind of ending appears, the coach says so and offers the guide (optional). */
function announceEndgame() {
  const fen = game.fen();
  if (!isEndgame(fen)) { lastEndgame = null; return; }
  const kind = endgameKind(fen);
  if (kind === lastEndgame) return;
  lastEndgame = kind;
  say({ title: `Som en un ${KIND_NAME[kind]}`, text: 'Els finals tenen idees pròpies. Toca «📘 Com es juga aquest final?» i t’explico les claus d’aquest.', tone: 'neutral' });
}
/** «Et toca a tu» and the optional help, together in one dashed box under the conversation. */
// The buttons are short; the chat echoes them as natural phrases («Dona’m una pista»…).
function turnBox() { if (phase === 'you') setActions(turnActions(), undefined, 'turn', 'Si t’encalles:'); }

function analyseCurrent() {
  const t = token;
  const fen = game.fen();
  current = engines().coach.search(fen, { movetime: COACH_MS });
  void current.then((r) => { if (t === token && game.fen() === fen && r.lines[0]) setEval(whiteCp(r.lines[0].score, fen)); });
}

/** Hands the board to the learner. A message is optional (the previous one may already say it). */
function yourTurn(msg?: { title: string; text?: string | string[]; tone?: 'neutral' | 'good' | 'warn' | 'question'; badge?: Quality; options?: Choice[] }, shapes: ReturnType<typeof arrow>[] = [], quiet = false) {
  phase = 'you';
  hint = 0;
  analyseCurrent();
  renderAll(shapes, true);
  if (msg) say({ ...msg, badge: msg.badge ? { label: QUALITY[msg.badge].label, quality: msg.badge } : undefined });
  announceEndgame();
  turnBox();
  save();
  // A safety check before moving, only when something really is in danger and Stockfish agrees it matters.
  const ply = history().length;
  if (!settings.ask || quiet || ply - lastDangerPly < 4) return;
  const t = token, fen = game.fen();
  void current!.then((r) => {
    if (t !== token || phase !== 'you' || game.fen() !== fen || busy) return;
    const [best] = replay(fen, r.lines[0]?.uci.slice(0, 1) ?? []);
    if (settings.level >= 1) { void findMoveCheck(fen, ply, r.lines[0], t); return; }
    const quiz = dangerQuiz(fen, you, Math.random, (sq) => !!best && best.to === sq && !!best.captured);
    if (!quiz || quiz.squares.every((s) => askedAbout.has(s))) return;
    lastDangerPly = ply;
    askedAbout = new Set(quiz.squares);
    ask(quiz, () => {}, true);
  });
}

/**
 * Club and Fort: when the engine finds a move that wins material or mates, ask
 * the learner to find it among tempting moves that are clearly worse.
 * Fort skips the obvious case of simply taking an undefended piece.
 */
async function findMoveCheck(fen: string, ply: number, top: Line | undefined, t: number) {
  if (!top) return;
  const line = replay(fen, top.uci.slice(0, 8));
  const best = line[0];
  if (!best) return;
  const mateAt = line.findIndex((m) => m.san.endsWith('#'));
  const mates = mateAt >= 0 && mateAt <= 6 && line[mateAt]!.color === you;
  const gain = materialSwing(fen, line, 4, you);
  if (!mates && gain < 2) return;
  if (settings.level >= 2 && best.captured && hanging(fen, other(you)).some((h) => h.square === best.to && !h.defended)) return;
  if (askedAbout.has(best.lan)) return;
  const b = new Chess(fen);
  const tempting = b.moves({ verbose: true }).filter((m) => m.lan !== best.lan && (m.captured || m.san.includes('+') || attacksSomething(m))).map(toUci).slice(0, 10);
  if (tempting.length < 2) return;
  const r = await engines().coach.search(fen, { movetime: 800, multipv: tempting.length, searchmoves: tempting });
  if (t !== token || phase !== 'you' || game.fen() !== fen || busy) return;
  const others = r.lines.map((l) => ({ move: replay(fen, l.uci.slice(0, 1))[0]!, win: winPct(l) })).filter((c) => c.move);
  const gainText = mates ? `Porta a mat: ${lineSan(line.slice(0, mateAt + 1))}.` : `Guanya material: ${lineSan(line.slice(0, 4))}.`;
  const quiz = findMoveQuiz(fen, { move: best, win: winPct(top) }, others, gainText, settings.level, Math.random, style().decoys);
  if (!quiz) return;
  lastDangerPly = ply;
  askedAbout = new Set([best.lan]);
  ask(quiz, () => {}, true);
}
/** The move puts a piece of more value (or an undefended one) under attack. */
function attacksSomething(m: Move): boolean {
  const after = new Chess(m.after);
  return hanging(m.after, other(m.color)).some((h) => after.attackers(h.square, m.color).includes(m.to as Square));
}
let askedAbout = new Set<string>();

/** Shows a multiple-choice question. `keepBoard` lets the learner move instead of answering. */
function ask(q: Quiz, then: (ok: boolean) => void, keepBoard = false) {
  let tries = 0;
  const marks: Partial<Record<Square, string>> = {};
  const choose = (correct: boolean) => {
    if (correct) {
      for (const s of q.squares) marks[s] = 'target';
      if (keepBoard) board.annotate([], marks);
      say({ title: 'Exacte!', text: q.answer, tone: 'question', tag: CORRECT, options: [] });
      then(true);
      if (keepBoard) turnBox();
    } else if (++tries < style().tries) {
      say({ title: 'No ben bé. Torna-hi.', tone: 'question', tag: RETRY, options: choices() });
    } else {
      for (const s of q.squares) marks[s] = 'target';
      if (keepBoard) board.annotate([], marks);
      say({ title: 'Mira-ho així', text: q.answer, tone: 'question', tag: 'Resposta', options: [] });
      then(false);
      if (keepBoard) turnBox();
    }
  };
  const choices = (): Choice[] => [
    ...q.options.map((o) => ({ label: o.label, run: () => choose(o.correct) })),
    { label: 'No ho sé', run: () => { tries = 99; choose(false); } },
  ];
  say({ title: q.prompt, text: keepBoard ? 'Pots respondre, o moure directament si ja ho tens clar.' : undefined, tone: 'question', options: choices() });
}

async function giveHint(fromChip = false) {
  const t = token;
  hint = Math.min(hint + 1, 3);
  if (!fromChip) youSay('Dona’m una pista');
  const r = await current!;
  if (t !== token || phase !== 'you') return;
  const best = r.lines[0];
  if (!best) return;
  const fen = game.fen();
  const [move] = replay(fen, best.uci.slice(0, 1));
  if (!move) return;
  if (hint === 1) {
    const mine = hanging(fen, you);
    const general = style().hint === 'general';
    const text = /[+#]$/.test(move.san) || move.captured
      ? (general ? 'Busca jugades forçants.' : 'Hi ha una jugada forçant. Repassa tots els escacs i totes les captures que tens.')
      : mine.length ? (general ? 'Alguna cosa teva està en perill.' : `Compte: ${PIECE[mine[0]!.type][0]} ${fromSq(mine[0]!.square)} pot caure. Protegeix-ho o fes alguna cosa més forta.`)
      : general ? 'No hi ha res urgent: millora la posició.' : 'No hi ha res urgent. Pensa un pla: quina peça fa menys feina, i on estaria millor?';
    say({ title: 'Pista 1', text, tone: 'neutral', tag: 'Pista' });
    turnBox();
  } else if (hint === 2) {
    if (style().markHint) {
      board.annotate([], { [move.from]: 'hint' });
      say({ title: 'Pista 2', text: `Fixa’t en ${PIECE[move.piece][0]} ${fromSq(move.from)}. On pot anar que faci més feina?`, tone: 'neutral', tag: 'Pista' });
    } else say({ title: 'Pista 2', text: `La jugada es fa amb ${({ p: 'un peó', n: 'un cavall', b: 'un alfil', r: 'una torre', q: 'la dama', k: 'el rei' })[move.piece]}. Busca on fa més feina.`, tone: 'neutral', tag: 'Pista' });
    turnBox();
  } else {
    board.annotate([arrow(move.from, move.to, 'green')], {});
    say({ title: 'La meva proposta', text: explainBest(fen, best.uci, you), tone: 'neutral', tag: 'Proposta' });
    turnBox();
  }
}

async function myPlan() {
  if (phase !== 'you' || busy) return;
  busy = true;
  try { await myPlanInner(); } finally { busy = false; }
}
async function myPlanInner() {
  const t = token;
  const fen = game.fen();
  youSay('Quin pla tinc?');
  say({ title: 'Penso en un pla…', tone: 'thinking', quiet: true });
  const best = (await current!).lines[0];
  if (t !== token) return;
  if (best && isTactic(fen, best.uci, you)) {
    say({
      title: 'Abans de cap pla, mira bé',
      text: 'Hi ha una jugada que guanya material ara mateix. Busca escacs, captures i amenaces.',
      tone: 'question',
      options: [
        { label: 'Dona’m una pista', run: () => { hint = 0; void giveHint(true); } },
        { label: 'Vull el pla igualment', run: () => { busy = true; void showPlan(fen, you, t).finally(() => { busy = false; }); } },
      ],
    });
    return;
  }
  await showPlan(fen, you, t);
}

async function rivalPlan() {
  if (phase !== 'you' || busy) return;
  busy = true;
  try { await rivalPlanInner(); } finally { busy = false; }
}
async function rivalPlanInner() {
  const t = token;
  const fen = game.fen();
  youSay('Què busca el rival?');
  const nf = nullMove(fen);
  if (!nf) { say({ title: 'Estàs en escac', text: 'Primer de tot has de sortir de l’escac.', tone: 'warn' }); return; }
  say({ title: 'Miro què faria el rival si tornés a jugar…', tone: 'thinking', quiet: true });
  const r = await engines().coach.search(nf, { movetime: 700 });
  if (t !== token) return;
  const threat = explainThreat(nf, r.lines[0]?.uci ?? [], you);
  if (threat) {
    const arrows = [arrow(threat.move.from, threat.move.to, 'red')];
    board.annotate(arrows);
    say({ title: 'Compte: hi ha una amenaça', text: [threat.text, 'Com ho pots evitar?'], tone: 'warn', options: dangerChoices(nf, r.lines[0]?.uci ?? [], arrows) });
    turnBox();
    return;
  }
  await showPlan(fen, other(you), t);
}

async function showPlan(fen: string, side: Color, t: number) {
  say({ title: side === you ? 'Busco un pla per a tu…' : 'Busco el pla del rival…', tone: 'thinking', quiet: true });
  const plan = await findPlan(engines().coach, fen, side, you, live(t));
  if (t !== token || game.fen() !== fen) return;
  if (!plan) { say({ title: 'No he trobat cap pla clar', text: 'Millora la peça que fa menys feina i vigila les amenaces.', tone: 'neutral' }); turnBox(); return; }
  const colours = side === you ? (['green', 'blue', 'yellow', 'yellow'] as const) : (['red', 'yellow', 'yellow', 'yellow'] as const);
  board.annotate(plan.steps.map((s, i) => arrow(s.move.from, s.move.to, colours[i]!)));
  say({
    title: side === you ? `El teu pla: ${lower(plan.goal.title)}` : `Pla del rival: ${lower(plan.goal.title)}`,
    text: planText(plan, you),
    // Help the learner asked for: neutral, recognisable by its tag (same icon as the button).
    tone: 'neutral',
    tag: side === you ? 'El teu pla' : 'Pla del rival',
  });
  turnBox();
}
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/* -------------------------------------------------------- after your move */

export function playTyped(text: string, parse: (fen: string, t: string) => Move | null): boolean {
  if (phase !== 'you') return false;
  const m = parse(game.fen(), text);
  if (!m) return false;
  userMove(m);
  return true;
}

async function judge(before: string, lan: string, ms: number, pre?: Promise<SearchResult> | null) {
  const best = (await (pre ?? engines().coach.search(before, { movetime: ms }))).lines[0];
  const played = best && best.uci[0] === lan ? best : (await engines().coach.search(before, { movetime: ms, searchmoves: [lan] })).lines[0];
  return { best, played };
}

async function userMove(move: Move) {
  if (phase !== 'you') return;
  const t = token;
  const before = game.fen();
  const pre = current;
  game.move(move.san);
  phase = 'checking';
  renderAll();
  youSay(`Jugo ${sanCa(move.san)}`);
  say({ title: 'Miro la teva jugada…', tone: 'thinking', quiet: true, status: 'Pensant', actions: [] });
  const lan = toUci(move);
  let { best, played } = await judge(before, lan, COACH_MS, pre);
  if (t !== token) return;
  if (!best || !played) { await rivalMove(); return; }
  let q = judgeMove(before, best, played, lan);
  if (q === 'mistake' || q === 'blunder') {
    // Before stopping the learner, check again with more time.
    ({ best, played } = await judge(before, lan, VERIFY_MS));
    if (t !== token) return;
    if (!best || !played) { await rivalMove(); return; }
    q = judgeMove(before, best, played, lan);
  }
  quality[history().length - 1] = q;
  lastReview = { fen: before, best, q };
  renderMoves(history(), quality, history().length);
  save();
  if (game.isGameOver()) { finish(); return; }
  if (settings.stop && style().stopOn.includes(q)) { pause(move, before, best, played, q); return; }

  const why = reasonText(reasons(move, { you, next: nextOwn(replay(before, played.uci.slice(0, 3))) }), 2);
  const badge = { label: QUALITY[q].label, quality: q };
  if (q === 'inaccuracy' && !style().askOnInaccuracy) {
    // Aprenent: just a short note, no stop (one thing at a time).
    const better = replay(before, best.uci.slice(0, 1))[0];
    say({ title: 'Jugable, però hi havia una cosa millor', badge, tone: 'warn', text: better ? `Era millor ${sanCa(better.san)}. Ho mirarem a la revisió.` : undefined });
    await rivalMove();
    return;
  }
  if (q === 'inaccuracy') {
    say({
      title: 'Jugable, però hi havia una cosa millor', badge, tone: 'warn', status: 'Pregunta',
      text: why ? `${sanCa(move.san)}: ${lower(why)}` : undefined,
      options: [
        { label: 'Ensenya-me-la', run: () => lesson(move, before, best!, explainBest(before, best!.uci, you, refutationOf(game.fen(), played!.uci.slice(1)), { line: played!, best: best! }), 'warn') },
        { label: 'Segueix', run: () => void rivalMove() },
      ],
    });
    return;
  }
  const praise: Record<Quality, string> = {
    best: 'És la millor jugada.', excellent: 'Molt bona jugada.', good: 'Bona jugada.',
    inaccuracy: '', mistake: 'Aquesta jugada et costa avantatge.', blunder: 'Aquesta jugada et pot sortir cara.',
  };
  if (isSlip(q)) {
    say({ title: praise[q], text: explainRefutation(game.fen(), played.uci.slice(1), you), badge, tone: slipTone(q) });
  } else if (q === 'good' && !style().explainGood) {
    // Expert: a good move needs no lesson.
    say({ title: praise[q], badge, tone: 'good' });
  } else {
    // Why it is good: what it does, the rival threat it stops, and the idea to reuse.
    const threatBefore = nullMove(before);
    const th = threatBefore ? explainThreat(threatBefore, (await engines().coach.search(threatBefore, { movetime: 400 })).lines[0]?.uci ?? [], you) : null;
    if (t !== token) return;
    const stopped = th ? prevented(th, game.fen()) : null;
    // Why this move and not another one of the same piece: the worst alternative the engine finds.
    const alt = stopped ? {} : await worseAlternative(before, move, played);
    if (t !== token) return;
    say({ title: praise[q], text: trimText(freshLines(explainGood(before, played.uci, you, stopped, alt), told), style()), badge, tone: 'good' });
  }
  await rivalMove();
}

/** Another move of the same piece that would have been a real mistake here, with the engine line that shows why. */
async function worseAlternative(before: string, move: Move, played: Line): Promise<Alternatives> {
  const others = new Chess(before).moves({ square: move.from as Square, verbose: true }).filter((m) => m.to !== move.to).map(toUci).slice(0, 8);
  if (!others.length) return {};
  const r = await engines().coach.search(before, { movetime: 700, multipv: others.length, searchmoves: others });
  const base = winPct(played);
  // The most tempting mistake: clearly worse, but the closest to the played move (not a silly blunder).
  // Skip moves that just leave the piece to be taken: comparing with those teaches nothing.
  const hangs = (l: Line) => l.uci[1]?.slice(2, 4) === l.uci[0]!.slice(2, 4);
  const tempting = r.lines.filter((l) => l.uci.length > 1 && !hangs(l) && base - winPct(l) >= 15).sort((x, y) => winPct(y) - winPct(x))[0];
  const equal = r.lines.filter((l) => Math.abs(base - winPct(l)) < 4).map((l) => l.uci[0]!);
  return { worse: tempting?.uci, equal };
}
const winPct = (l: Line) => winPercent(cpOf(l.score));

function pause(move: Move, before: string, best: Line, played: Line, q: Quality) {
  const missed = missedCapture(before, best, played);
  if (missed) { pauseMissed(move, before, best, missed, q); return; }
  const after = game.fen();
  const refutation = played.uci.slice(1);
  const [reply] = replay(after, refutation.slice(0, 1));
  if (!reply) { void rivalMove(); return; }
  let tries = 0;
  const badge = { label: QUALITY[q].label, quality: q };
  const reveal = (found: boolean) => {
    phase = 'paused';
    board.show({ fen: after, lastMove: move, shapes: [arrow(reply.from, reply.to, 'red')] });
    // The answer and the move are judged apart: a right answer is green even if the move was bad.
    if (found) say({ title: 'Exacte, ho has vist!', tone: 'question', tag: CORRECT, quiet: true });
    say({
      title: found ? 'Per això era un error' : 'Mira què pot fer el rival',
      text: [explainRefutation(after, refutation, you), ...(style().evaluation ? [evalPhrase(played.score, before.split(' ')[1] === 'w', you)] : [])],
      tone: slipTone(q), badge,
      actions: undoable([
        { label: 'Desfés i busca una altra jugada', run: () => takeBackOne(reply), kind: 'primary', id: 'retry', undo: true },
        { label: 'Què era millor?', run: () => { youSay('Què era millor?'); showBest(); }, kind: 'secondary' },
        { label: 'Continua igualment', run: () => void rivalMove(), kind: 'quiet' },
      ]),
    });
  };
  const showBest = () => lesson(move, before, best, explainBest(before, best.uci, you, refutationOf(after, refutation), { line: played, best }), slipTone(q));
  phase = 'question';
  board.show({
    fen: after, lastMove: move,
    onSquare: (sq) => {
      if (phase !== 'question') return;
      youSay(`Toco ${sq}`);
      if (sq === reply.from || sq === reply.to) { reveal(true); return; }
      if (++tries >= style().tries) { reveal(false); return; }
      board.annotate([], { [sq]: 'wrong' });
      say({ title: 'No és aquesta', text: style().retryTip ? 'Busca una peça del rival que pugui capturar, fer escac o atacar alguna cosa grossa. Prova-ho una altra vegada.' : 'Prova-ho una altra vegada.', tone: 'question', tag: RETRY });
    },
  });
  say({
    title: q === 'blunder' ? 'Atura’t un moment!' : 'Espera, pensa-ho un moment',
    text: [`Has jugat ${sanCa(move.san)}. Abans que el rival respongui: què creus que pot fer ara?`, 'Toca la peça que mouria el rival, o la casella on aniria.'],
    tone: 'question', badge, status: 'Pregunta',
    options: [{ label: 'No ho sé', run: () => reveal(false) }],
    actions: undoable([
      { label: 'Desfés-la', run: () => takeBackOne(reply), kind: 'secondary', undo: true },
      { label: 'Continua igualment', run: () => void rivalMove(), kind: 'quiet' },
    ]),
  });
  revealBoard();
}

/** The mistake was not seeing a capture (often a recapture): ask for it on the position before the move. */
function pauseMissed(move: Move, before: string, best: Line, missed: Move, q: Quality) {
  let tries = 0;
  const badge = { label: QUALITY[q].label, quality: q };
  const target = `${PIECE[missed.captured!][0]} ${fromSq(missed.to)}`;
  const reveal = (found: boolean) => {
    phase = 'paused';
    board.show({ fen: before, shapes: [arrow(missed.from, missed.to, 'green')] });
    if (found) say({ title: 'Exacte, aquesta!', tone: 'question', tag: CORRECT, quiet: true });
    say({
      title: found ? 'Era la captura que et deixaves' : 'Mira-ho',
      text: [`${sanCa(missed.san)} capturava ${target}.`, explainBest(before, best.uci, you)],
      tone: slipTone(q), badge,
      actions: undoable([
        { label: 'Desfés i juga-la', run: () => takeBackOne(null, [arrow(missed.from, missed.to, 'green')]), kind: 'primary', id: 'retry', undo: true },
        { label: canUndo() ? 'Continua igualment' : 'Continua', run: () => void rivalMove(), kind: 'quiet' },
      ]),
    });
  };
  phase = 'question';
  board.show({
    fen: before,
    onSquare: (sq) => {
      if (phase !== 'question') return;
      youSay(`Toco ${sq}`);
      if (sq === missed.to || sq === missed.from) { reveal(true); return; }
      if (++tries >= style().tries) { reveal(false); return; }
      board.annotate([], { [sq]: 'wrong' });
      say({ title: 'No és aquesta', text: style().retryTip ? 'Mira quines peces del rival estan atacades i no tenen prou defensa.' : 'Prova-ho una altra vegada.', tone: 'question', tag: RETRY });
    },
  });
  say({
    title: 'Atura’t un moment!',
    text: [`Has jugat ${sanCa(move.san)}. Abans de seguir, torna a mirar la posició d’abans: hi havia alguna cosa per capturar?`, 'Toca la peça que podies capturar.'],
    tone: 'question', badge, status: 'Pregunta',
    options: [{ label: 'No ho sé', run: () => reveal(false) }],
    actions: undoable([
      { label: 'Desfés-la', run: () => takeBackOne(null), kind: 'secondary', undo: true },
      { label: 'Continua igualment', run: () => void rivalMove(), kind: 'quiet' },
    ]),
  });
  revealBoard();
}

/* ------------------------------------------------- the example board */

/*
 * When the coach shows something that is not the real game (going back in
 * time, what the rival could do), the board turns pastel with a banner on top.
 */
let demoGen = 0;
function demo(start: string, moves: Move[], banner: string, end: ReturnType<typeof arrow>[], done: () => void) {
  const g = ++demoGen;
  const step = (i: number) => {
    if (g !== demoGen) return;
    const shown = moves.slice(0, i);
    const next = moves[i];
    board.show({
      fen: shown.at(-1)?.after ?? start, lastMove: shown.at(-1) ?? null, lesson: banner,
      shapes: next ? [arrow(next.from, next.to, next.color === you ? 'green' : 'red')] : end,
    });
    if (next) setTimeout(() => step(i + 1), i === 0 ? 1600 : 1300);
    else done();
  };
  step(0);
  return () => { if (g === demoGen) step(0); };
}

/**
 * «Ensenya-me-la»: go back in time on the board to the position before the
 * learner's move and play the better line slowly, with arrows. The rival only
 * answers once the learner presses «Entès».
 */
function lesson(played: Move, before: string, best: Line, explanation: string | string[], tone: Tone = 'neutral') {
  const t = ++token;
  phase = 'paused';
  const moves = replay(before, best.uci.slice(0, 3));
  const first = moves[0];
  if (!first) { void rivalMove(); return; }
  say({ title: `Era millor ${sanCa(first.san)}`, text: explanation, tone, tag: 'Lliçó · tauler d’exemple', actions: [], options: [] });
  revealBoard();
  const again = demo(before, moves, `⏪ Tornem enrere: abans de ${sanCa(played.san)}`, [arrow(first.from, first.to, 'green')], () => setActions(undoable([
    { label: 'Entès', run: () => { if (t !== token) return; demoGen++; youSay('Entès'); renderAll(); void rivalMove(); }, kind: 'primary', id: 'understood' },
    { label: 'Torna-la a veure', run: () => { if (t !== token) return; setActions([]); again(); }, kind: 'secondary' },
    { label: 'Desfés i juga-la', run: () => {
      token++; demoGen++;
      game.undo();
      quality.length = history().length;
      youSay('La desfaig');
      yourTurn({ title: 'Torna-hi', text: `Juga ${sanCa(first.san)} i mira què passa.` }, [arrow(first.from, first.to, 'green')]);
    }, kind: 'quiet', undo: true },
  ]), 'Mira-ho al tauler. Quan ho tinguis, prem «Entès» i jugarà el rival.'));
}

/** Answers to a «Compte» warning: «Ho veig» or a slower explanation shown on the example board. */
function dangerChoices(nf: string, pv: string[], arrows: ReturnType<typeof arrow>[]): Choice[] {
  return [
    { label: 'Ho veig', run: () => say({ title: 'Perfecte', text: 'Pensa com evitar-ho i mou quan ho tinguis.', tone: 'question', tag: 'Resposta' }) },
    { label: 'No entenc el perill', run: () => showDanger(nf, pv, arrows) },
  ];
}

function showDanger(nf: string, pv: string[], arrows: ReturnType<typeof arrow>[]) {
  const d = explainDanger(nf, pv, you);
  if (!d || phase !== 'you') { say({ title: 'Mira la fletxa vermella', text: 'Mostra la jugada que el rival prepara. Pensa què passaria després.', tone: 'warn' }); return; }
  const t = token, fen = game.fen();
  phase = 'paused';
  say({ title: 'T’ho ensenyo al tauler', text: d.text, tone: 'warn', tag: 'Explicació · tauler d’exemple', actions: [] });
  revealBoard();
  const back = () => {
    if (t !== token || game.fen() !== fen) return;
    demoGen++;
    phase = 'you';
    renderAll(arrows, true);
    turnBox();
  };
  const again = demo(nf, d.moves, '👁 Exemple: si no fas res…', arrows, () => setActions([
    { label: 'Entès', run: () => { youSay('Entès'); back(); }, kind: 'primary', id: 'understood' },
    { label: 'Torna-ho a veure', run: () => { setActions([]); again(); }, kind: 'secondary' },
  ], 'Mira-ho al tauler. Quan ho tinguis, prem «Entès» i tornem a la partida.'));
}

function takeBackOne(reply: Move | null, shapes: ReturnType<typeof arrow>[] = []) {
  token++;
  game.undo();
  quality.length = history().length;
  youSay('La desfaig');
  yourTurn({ title: 'Torna-hi', text: reply ? [`Busca una jugada que no permeti ${sanCa(reply.san)}.`, 'Abans de moure, pensa: què pot fer el rival després?'] : ['Abans de moure, repassa totes les captures que tens.'] }, shapes);
}

function takeBack() {
  if (phase !== 'you') return;
  token++;
  game.undo();
  if (game.turn() !== you) game.undo();
  quality.length = history().length;
  lastReview = null;
  yourTurn({ title: 'Jugada desfeta', text: 'Torna-ho a provar.' });
}

function resign() {
  token++;
  // Stop reading the game being abandoned; only the closing message is read.
  stopVoice();
  phase = 'over';
  resigned = true;
  save();
  finish('Has abandonat. Mirem què ha passat?');
}

/* ------------------------------------------------------------ rival turn */

/** Did the rival's move stop something you wanted to do? */
function prevented(yourIdea: Threat | null, fen: string): Move | null {
  if (!yourIdea) return null;
  const [again] = replay(fen, [yourIdea.move.lan]);
  if (!again) return yourIdea.move;
  if (yourIdea.kind === 'mate' && !again.san.endsWith('#') && yourIdea.move.san.endsWith('#')) return yourIdea.move;
  if (yourIdea.move.captured && again.captured !== yourIdea.move.captured) return yourIdea.move;
  return null;
}

async function rivalMove() {
  const t = ++token;
  phase = 'rival';
  renderAll();
  const thinking = say({ title: 'El rival està pensant', tone: 'thinking', quiet: true, actions: [] });
  // Don't want to wait for the reading pause or the voice: the rival moves as soon as it has a move.
  const hurry = button('⏩ Que mogui ja', () => { hurry.remove(); hurryRival(); }, 'primary', 'hurry');
  thinking.append(hurry);
  const lv = level();
  const before = game.fen();
  // Also next to the rival's name: the chat line may be scrolled out of sight.
  rivalThinking = t;
  renderPlayers();
  // The engine searches while the learner finishes reading; the move comes after both.
  let r;
  try {
    [r] = await Promise.all([
      engines().rival.search(before, { movetime: lv.movetime, skill: lv.skill, elo: lv.elo }),
      readPause(thinking, live(t), RIVAL_PAUSE),
    ]);
  } finally {
    if (rivalThinking === t) rivalThinking = -1;
    if (t === token) renderPlayers();
  }
  if (t !== token || !r.best) return;
  const m = game.move({ from: r.best.slice(0, 2), to: r.best.slice(2, 4), promotion: r.best[4] });
  quality[history().length - 1] = null;
  renderAll();
  save();
  if (game.isGameOver()) { finish(); return; }

  // The coach reads the rival's move: its threat now, and what it prevents.
  say({ title: 'Miro què prepara el rival…', tone: 'thinking', quiet: true, status: 'Pensant' });
  const nf = nullMove(game.fen());
  const threatPv = nf ? (await engines().coach.search(nf, { movetime: 600 })).lines[0]?.uci ?? [] : [];
  const threat = nf ? explainThreat(nf, threatPv, you) : null;
  if (t !== token) return;
  const mine = nullMove(before);
  const idea = mine ? explainThreat(mine, (await engines().coach.search(mine, { movetime: 400 })).lines[0]?.uci ?? [], you) : null;
  if (t !== token) return;
  const stopped = prevented(idea, game.fen());
  const why = reasonText(reasons(m, { you }), 2);
  // A threat that was already there before this move is not this move's idea: remind, don't quiz it.
  const [old] = threat ? replay(before, [threat.move.lan]) : [];
  const lingering = !!threat && !!old && old.captured === threat.move.captured && threat.move.from !== m.to;
  const fresh = lingering ? null : threat;

  asked++;
  const arrows = threat ? [arrow(threat.move.from, threat.move.to, 'red')] : [];
  const title = `El rival ha jugat ${sanCa(m.san)}`;
  const text = [why || describe(m)];
  if (stopped) text.push(`També impedeix ${sanCa(stopped.san)}, que t’anava bé.`);
  // Questions off: the coach just tells the threat.
  if (threat && !settings.ask) {
    text.push(lingering ? `L’amenaça d’abans continua. ${threat.text}` : threat.text, 'Com t’hi defenses?');
    yourTurn({ title, text, tone: 'warn', options: dangerChoices(nf!, threatPv, arrows) }, arrows);
    return;
  }
  // A threat is never told: a generic question first (see `seeThreat`).
  if (threat) {
    asked = 0;
    // Only the question: the move's description («ataca el teu cavall…») would give the answer away.
    yourTurn({ title, text: Q_RIVAL, tone: 'question', options: seeThreat(threat, nf!, threatPv, arrows) }, [], true);
    return;
  }
  // No threat: an opportunity for the learner, the rival's idea, or now and then a trick question.
  const chance = settings.ask ? await opportunity(game.fen(), m) : null;
  if (t !== token) return;
  if (chance) {
    asked = 0;
    yourTurn({ title, text: Q_CHANCE, tone: 'question', options: seeChance(chance) }, [], true);
    return;
  }
  const quiz = settings.ask && !m.captured && asked >= 3 ? rivalIdeaQuiz(m, you, null, stopped, Math.random, settings.level) : null;
  if (quiz) {
    asked = 0;
    phase = 'question';
    say({ title, text: describe(m), tone: 'neutral', status: 'Pregunta' });
    revealBoard();
    ask(quiz, () => yourTurn(undefined, [], true));
    return;
  }
  const trickRate = TRICK ?? style().trick;
  if (settings.ask && (asked >= 2 || trickRate >= 1) && Math.random() < trickRate) {
    asked = 0;
    const rival = Math.random() < 0.5;
    // Worded exactly like a real question: nothing tells them apart.
    yourTurn({ title, text: rival ? Q_RIVAL : Q_CHANCE, tone: 'question', options: trick(rival) }, [], true);
    return;
  }
  yourTurn({ title, text, tone: 'neutral' });
}

/* ------------------------------------------- questions after the rival's move */

/* Generic on purpose: the wording never says whether there is something to find. */
const Q_RIVAL = 'Abans de moure: què prepara el rival ara?';
const Q_CHANCE = 'Abans de moure: tens alguna jugada forta?';
/** How often a question comes when there is nothing to find (`?trampa=0` for tests). */
const TRICK_PARAM = new URLSearchParams(location.search).get('trampa');
/** The level sets it (`coach.ts`); the URL can force it. */
const TRICK = TRICK_PARAM === null ? null : Number(TRICK_PARAM);

/** A concrete win for the learner now (mate, or material), not just taking back what the rival took. */
async function opportunity(fen: string, rivalMove: Move): Promise<Threat | null> {
  const pv = (await engines().coach.search(fen, { movetime: 600 })).lines[0]?.uci ?? [];
  const chance = explainThreat(fen, pv, you);
  if (!chance || (chance.kind === 'capture' && rivalMove.captured && chance.move.to === rivalMove.to)) return null;
  return chance;
}

/** «No ho veig» → a hint (where to look); «Encara no» → shown on the board. */
function stepwise(seen: () => void, hint: () => string, show: () => void, none: string): Choice[] {
  const giveHint = (prefix?: string) => say({
    title: 'Una pista', text: prefix ? [prefix, hint()] : hint(), tone: 'question',
    options: [{ label: 'Ara ho veig', run: seen }, { label: 'Encara no', run: show }],
  });
  return [
    { label: 'Ho veig', run: seen },
    { label: 'No ho veig', run: () => giveHint() },
    { label: none, run: () => giveHint('Mira-ho millor: n’hi ha.') },
  ];
}

/**
 * After the rival's move: let the learner find the threat. «Ho veig» ends it; «No ho veig» gives a hint
 * (where to look); only if they still don't see it, the threat is shown on the board and explained.
 */
function seeThreat(threat: Threat, nf: string, pv: string[], arrows: ReturnType<typeof arrow>[]): Choice[] {
  return stepwise(
    () => say({ title: 'Perfecte', text: 'Pensa com evitar-ho i mou quan ho tinguis.', tone: 'question', tag: 'Resposta' }),
    () => {
      const c = threat.move.captured;
      if (style().hint === 'general') return threat.kind === 'mate' ? 'Mira la seguretat del teu rei.' : 'Repassa les captures i els atacs que té el rival.';
      return threat.kind === 'mate'
        ? 'Mira el teu rei. Quines peces del rival s’hi poden acostar, i amb quina jugada?'
        : c ? `Fixa’t en ${PIECE[c][0]} ${fromSq(threat.move.to)}. Està segur? Mira quines peces del rival hi poden arribar.`
          : `Fixa’t en ${PIECE[threat.move.piece][0]} ${fromSq(threat.move.from)} del rival. On pot anar?`;
    },
    () => {
      if (phase === 'you') renderAll(arrows, true);
      say({ title: 'Mira la fletxa vermella', text: [threat.text, 'Com ho pots evitar?'], tone: 'warn', options: dangerChoices(nf, pv, arrows) });
    },
    'No hi veig cap perill',
  );
}

/** The same steps for a chance of the learner's own (green arrow at the end). */
function seeChance(chance: Threat): Choice[] {
  const c = chance.move.captured;
  return stepwise(
    () => say({ title: 'Perfecte', text: 'Comprova-la bé i juga-la.', tone: 'question', tag: 'Resposta' }),
    () => style().hint === 'general' ? (chance.kind === 'mate' ? 'Mira la seguretat del rei del rival.' : 'Repassa les teves jugades forçants: escacs, captures i atacs.')
      : chance.kind === 'mate'
      ? 'Mira el rei del rival. Quines de les teves peces s’hi poden acostar? Comença pels escacs.'
      : c ? `Fixa’t en ${PIECE[c][0]} ${fromSq(chance.move.to)} del rival. Està ben defensat?`
        : `Fixa’t en ${PIECE[chance.move.piece][0]} ${fromSq(chance.move.from)}. On pot anar que faci més mal?`,
    () => {
      if (phase === 'you') renderAll([arrow(chance.move.from, chance.move.to, 'green')], true);
      say({ title: 'Mira la fletxa verda', text: [chance.text, 'Pensa per què funciona i juga-la.'], tone: 'question', tag: 'Resposta' });
    },
    'No n’hi ha cap',
  );
}

/** A trick question: this time there is nothing to find, and «no n'hi ha cap» is the right answer. */
function trick(rival: boolean): Choice[] {
  const nothing = rival ? 'Aquesta vegada el rival no amenaça res concret.' : 'Aquesta vegada no hi ha cap jugada que guanyi res.';
  return [
    { label: 'Ho veig', run: () => say({ title: 'Mira-ho bé', text: [nothing, 'Saber veure que no hi ha res també compta. Juga amb calma.'], tone: 'question', tag: 'Resposta' }) },
    { label: 'No ho veig', run: () => say({ title: 'Normal', text: [nothing, 'Juga amb calma: millora una peça.'], tone: 'question', tag: 'Resposta' }) },
    { label: rival ? 'No hi veig cap perill' : 'No n’hi ha cap', run: () => say({ title: 'Exacte!', text: nothing, tone: 'question', tag: CORRECT }) },
  ];
}

/* ----------------------------------------------------------------- end */

function finish(custom?: string) {
  phase = 'over';
  token++;
  renderAll();
  let title = 'Partida acabada';
  let text = custom ?? '';
  if (!custom) {
    if (game.isCheckmate()) {
      const youWon = game.turn() !== you;
      title = youWon ? 'Escac i mat! Has guanyat!' : 'Escac i mat. Ha guanyat el rival.';
      text = youWon ? 'Enhorabona! Repassem la partida per veure els moments clau?' : 'Repassem la partida: hi trobarem on es va decidir.';
    } else if (game.isStalemate()) { title = 'Taules per ofegat'; text = 'El rei no té cap jugada legal i no està en escac.'; }
    else if (game.isThreefoldRepetition()) title = 'Taules per repetició';
    else if (game.isInsufficientMaterial()) title = 'Taules: no queda material per fer mat';
    else if (game.isDraw()) title = 'Taules';
  }
  save();
  const pgn = withHeaders();
  say({
    title, text, tone: 'neutral', status: 'Final',
    actions: [
      { label: 'Revisa aquesta partida', run: () => onReview(pgn, you), kind: 'primary' },
      { label: 'Nova partida', run: () => openDialog(), kind: 'secondary' },
      { label: '📚 Les meves partides', run: () => onLibrary(), kind: 'secondary' },
    ],
  });
  toolbar();
}

function withHeaders() {
  const g = new Chess();
  g.loadPgn(game.pgn());
  g.setHeader('Event', 'Partida contra Stockfish (Escacs)');
  g.setHeader('Date', new Date().toISOString().slice(0, 10).replace(/-/g, '.'));
  g.setHeader('White', you === 'w' ? 'Tu' : `Stockfish ${level().name}`);
  g.setHeader('Black', you === 'b' ? 'Tu' : `Stockfish ${level().name}`);
  const result = resigned ? (you === 'w' ? '0-1' : '1-0')
    : game.isCheckmate() ? (game.turn() === 'w' ? '0-1' : '1-0') : game.isDraw() ? '1/2-1/2' : '*';
  g.setHeader('Result', result);
  return g.pgn();
}

export const currentGame = () => ({ pgn: withHeaders(), you, moves: history().length });
