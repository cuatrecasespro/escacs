import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.brown.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import './style.css';
import type { Color } from 'chess.js';
import { parseMove } from './chessca';
import { LEVELS, currentGame, enterPlay, flipBoard, inProgress, leavePlay, initPlay, loadSettings, playTyped, resignGame, resumePlay, startGame, undoChanged, type Settings } from './play';
import { enterReview, hasReview, leaveReview, load, navigate, reviewTyped, showLoader } from './review';
import { deleteGame, download, fileName, listGames, newId, outcome, saveGame, splitPgn } from './library';
import { board, initChat, listen, mountBoard, say, userActed, voice } from './ui';
import { primeVoice, stop as stopVoice, unlockOnTap } from './audio';

unlockOnTap();

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Mode = 'play' | 'review';
let mode: Mode = 'play';

mountBoard();
initChat();

/* ---------------------------------------------------------------- modes */

function setMode(next: Mode) {
  if (next === mode && document.body.dataset.mode === next) return;
  stopVoice();
  if (mode === 'review' && next !== 'review') leaveReview();
  if (mode === 'play' && next !== 'play') leavePlay();
  mode = next;
  document.body.dataset.mode = next;
  syncTabs();
  $('move-input').setAttribute('placeholder', next === 'play' ? 'Per exemple: Cf3, e4, 0-0' : 'Prova una jugada: Cf3, e4…');
  if (next === 'play') enterPlay(); else enterReview();
}
for (const b of document.querySelectorAll<HTMLButtonElement>('.modes button')) b.addEventListener('click', () => setMode(b.dataset.mode as Mode));

/* ------------------------------------------------------------ new game */

const dialog = $<HTMLDialogElement>('new-game');
const levelChoices = $('level-choices');
levelChoices.replaceChildren(...LEVELS.map((l, i) => {
  const label = document.createElement('label');
  label.innerHTML = `<input type="radio" name="level" value="${i}"><span><strong>${l.name}</strong><small>${l.desc}</small></span>`;
  return label;
}));

function openNewGame() {
  const s = loadSettings();
  const form = dialog.querySelector('form')!;
  (form.elements.namedItem('color') as RadioNodeList).value = s.color;
  (form.elements.namedItem('level') as RadioNodeList).value = String(s.level);
  (form.elements.namedItem('stop') as HTMLInputElement).checked = s.stop;
  (form.elements.namedItem('ask') as HTMLInputElement).checked = s.ask;
  (form.elements.namedItem('voice') as HTMLInputElement).checked = voice.auto;
  dialog.showModal();
}
// «Comença» is a tap: wake the voice right there (iPad/iPhone only let a page talk from a tap).
dialog.querySelector<HTMLButtonElement>('button[value="ok"]')!.addEventListener('click', () => {
  if ((dialog.querySelector('form')!.elements.namedItem('voice') as HTMLInputElement).checked) primeVoice();
});
dialog.addEventListener('close', () => {
  if (dialog.returnValue !== 'ok') return;
  const form = dialog.querySelector('form')!;
  setAutoVoice((form.elements.namedItem('voice') as HTMLInputElement).checked);
  const s: Settings = {
    color: (form.elements.namedItem('color') as RadioNodeList).value as Settings['color'],
    level: Number((form.elements.namedItem('level') as RadioNodeList).value),
    stop: (form.elements.namedItem('stop') as HTMLInputElement).checked,
    ask: (form.elements.namedItem('ask') as HTMLInputElement).checked,
  };
  if (mode !== 'play') { mode = 'play'; document.body.dataset.mode = 'play'; syncTabs(); }
  startGame(s, new URLSearchParams(location.search).get('fen') ?? undefined);
});
function syncTabs() {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.modes button')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $('mode-name').textContent = mode === 'play' ? 'Juga' : 'Revisa';
}

initPlay({
  newGame: openNewGame,
  review: (pgn: string, you: Color) => { setMode('review'); void load(pgn, you); },
  library: () => openLibrary(),
});

/* -------------------------------------------------------------- library */

const library = $<HTMLDialogElement>('library');
function openLibrary() {
  renderLibrary();
  if (!library.open) library.showModal();
}
window.addEventListener('open-library', openLibrary);
library.addEventListener('click', (e) => { if (e.target === library) library.close(); });

const MONTHS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
const when = (iso: string) => { const t = new Date(iso); return `${t.getDate()} ${MONTHS[t.getMonth()]} ${t.getFullYear()} · ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`; };
function renderLibrary() {
  const games = listGames();
  const list = $('library-list');
  ($('lib-export') as HTMLButtonElement).disabled = !games.length;
  if (!games.length) {
    list.innerHTML = '<li class="library-empty">Encara no hi ha cap partida. Quan juguis, es guardaran aquí soles.</li>';
    return;
  }
  list.replaceChildren(...games.map((g) => {
    const li = document.createElement('li');
    li.className = 'game';
    const o = outcome(g);
    const rival = g.you === 'w' ? g.black : g.white;
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'game-open';
    head.setAttribute('aria-label', `Repassa la partida contra ${rival}`);
    head.innerHTML = `<span class="game-top"><span class="result ${o.tone}"></span><small class="when"></small></span><strong></strong><small class="meta"></small>`;
    head.querySelector('.result')!.textContent = o.text;
    head.querySelector('.when')!.textContent = when(g.date);
    head.querySelector('strong')!.textContent = g.source === 'imported' ? `${g.white} – ${g.black}` : `Amb ${g.you === 'w' ? 'blanques' : 'negres'} contra ${rival}`;
    head.querySelector('.meta')!.textContent = `${Math.ceil(g.moves / 2)} jugades${g.source === 'imported' ? ' · importada' : ''}`;
    head.addEventListener('click', () => { library.close(); setMode('review'); void load(g.pgn, g.you); });
    const tools = document.createElement('div');
    tools.className = 'game-tools';
    const dl = document.createElement('button');
    dl.type = 'button'; dl.className = 'btn tool'; dl.textContent = '⬇ .pgn'; dl.setAttribute('aria-label', 'Descarrega el fitxer PGN');
    dl.addEventListener('click', () => download(fileName(g), g.pgn));
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'btn tool'; del.textContent = '🗑'; del.setAttribute('aria-label', 'Esborra la partida');
    del.addEventListener('click', () => { if (confirm('Vols esborrar aquesta partida del dispositiu?')) { deleteGame(g.id); renderLibrary(); } });
    const go = document.createElement('button');
    go.type = 'button'; go.className = 'btn primary'; go.textContent = 'Repassa ›';
    go.addEventListener('click', () => head.click());
    tools.append(del, dl, go);
    li.append(head, tools);
    return li;
  }));
}
$('lib-export').addEventListener('click', () => {
  const games = listGames();
  if (games.length) download(`escacs-partides-${new Date().toISOString().slice(0, 10)}.pgn`, games.map((g) => g.pgn.trim()).join('\n\n') + '\n');
});
$('lib-import').addEventListener('click', () => $<HTMLInputElement>('lib-file').click());
$<HTMLInputElement>('lib-file').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  let added = 0;
  for (const f of input.files ?? []) for (const pgn of splitPgn(await f.text())) {
    if (saveGame({ id: newId(), pgn, you: /\[Black "Tu"\]/.test(pgn) ? 'b' : 'w', source: 'imported' })) added++;
  }
  input.value = '';
  renderLibrary();
  if (!added) alert('No he trobat cap partida que pugui llegir en aquest fitxer.');
});
$('lib-paste').addEventListener('click', () => { library.close(); setMode('review'); showLoader(); });

/* ------------------------------------------------------- voice & input */

/* Menu: modes and options live here, so on a phone the top bar stays small. */
const menu = $<HTMLDialogElement>('menu');
$('menu-btn').addEventListener('click', () => {
  // «Torna a la partida» only makes sense when you are reviewing; «Nova partida» always starts one.
  $('menu-back').hidden = mode === 'play';
  // Game actions only while playing; «Abandona» only with a game under way.
  $('menu-game').hidden = mode !== 'play';
  $('menu-resign').hidden = !inProgress();
  const n = listGames().length;
  $('menu-count').textContent = n ? `${n} ${n === 1 ? 'partida guardada' : 'partides guardades'} en aquest dispositiu` : 'Encara no n’hi ha cap';
  menu.showModal();
});
$('menu-version').textContent = `Escacs ${__APP_VERSION__}`;
menu.addEventListener('click', (e) => { if (e.target === menu) menu.close(); });
for (const b of menu.querySelectorAll<HTMLButtonElement>('[data-open]')) b.addEventListener('click', () => {
  menu.close();
  if (b.dataset.open === 'library') openLibrary();
  else $<HTMLDialogElement>(b.dataset.open!).showModal();
});
$('legend-dialog').addEventListener('click', (e) => { if (e.target === e.currentTarget) ($('legend-dialog') as HTMLDialogElement).close(); });
for (const b of menu.querySelectorAll<HTMLButtonElement>('[data-go]')) b.addEventListener('click', () => {
  menu.close();
  const go = b.dataset.go;
  if (go === 'new') openNewGame();
  else if (go === 'flip') flipBoard();
  else if (go === 'resign') { if (confirm('Segur que vols abandonar la partida?')) resignGame(); }
  else if (go === 'pgn') { setMode('review'); showLoader(); }
  else setMode(go as Mode);
});

const typing = $<HTMLInputElement>('typing');
const applyTyping = (on: boolean) => { document.body.dataset.typing = on ? '1' : '0'; };
const storedTyping = localStorage.getItem('escac.typing');
// Default: on with a keyboard and mouse, off on touch screens (moving on the board is easier there).
typing.checked = storedTyping ? storedTyping === '1' : !matchMedia('(pointer: coarse)').matches;
applyTyping(typing.checked);
typing.addEventListener('change', () => { localStorage.setItem('escac.typing', typing.checked ? '1' : '0'); applyTyping(typing.checked); });

const showMoves = $<HTMLInputElement>('show-moves');
const applyShowMoves = (on: boolean) => { document.body.dataset.moves = on ? '1' : '0'; };
// Default: shown. Hiding it only affects play mode: in review the list is how you navigate.
showMoves.checked = localStorage.getItem('escac.showMoves') !== '0';
applyShowMoves(showMoves.checked);
showMoves.addEventListener('change', () => { localStorage.setItem('escac.showMoves', showMoves.checked ? '1' : '0'); applyShowMoves(showMoves.checked); });

const allowUndo = $<HTMLInputElement>('allow-undo');
// Default: off. The learner plays each move for real; the teacher can turn undo on.
allowUndo.checked = localStorage.getItem('escac.undo') === '1';
allowUndo.addEventListener('change', () => { localStorage.setItem('escac.undo', allowUndo.checked ? '1' : '0'); if (mode === 'play') undoChanged(); });

/* Theme: automatic (follows the device), light or dark. */
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme(t: string) {
  document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && darkQuery.matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1a221e' : '#1f4a3a');
}
const theme = localStorage.getItem('escac.theme') || 'auto';
for (const r of document.querySelectorAll<HTMLInputElement>('input[name="theme"]')) {
  r.checked = r.value === theme;
  r.addEventListener('change', () => { localStorage.setItem('escac.theme', r.value); applyTheme(r.value); });
}
applyTheme(theme);
darkQuery.addEventListener('change', () => applyTheme(document.documentElement.dataset.theme ?? 'auto'));

const auto = $<HTMLInputElement>('auto-voice');
auto.checked = voice.auto;
document.body.dataset.voice = voice.auto ? '1' : '0';
function setAutoVoice(on: boolean) {
  voice.auto = on;
  auto.checked = on;
  document.body.dataset.voice = on ? '1' : '0';
  localStorage.setItem('escac.voice', on ? '1' : '0');
}
auto.addEventListener('change', () => {
  setAutoVoice(auto.checked);
  if (auto.checked) listen(); else stopVoice();
});

$('move-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('move-input');
  const text = input.value.trim();
  if (!text) return;
  userActed(); // before the move: its comment must not be cut
  const square = text.toLowerCase().match(/^[a-h][1-8]$/);
  const s = board.state;
  let ok = false;
  if (square && s.onSquare && !s.movable) { s.onSquare(square[0] as never); ok = true; }
  else ok = mode === 'play' ? playTyped(text, parseMove) : reviewTyped(text, parseMove);
  input.setCustomValidity(ok ? '' : 'No és una jugada legal en aquesta posició.');
  if (ok) input.value = ''; else input.reportValidity();
});
$('move-input').addEventListener('input', (e) => (e.target as HTMLInputElement).setCustomValidity(''));

document.addEventListener('keydown', (e) => {
  if (mode !== 'review' || (e.target as HTMLElement).closest('input, textarea, dialog')) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); navigate(1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); navigate(-1); }
});

/* ---------------------------------------------------------------- start */

document.body.dataset.mode = 'play';
const fen = new URLSearchParams(location.search).get('fen');
if (fen) startGame({ ...loadSettings(), color: fen.split(' ')[1] === 'b' ? 'b' : 'w' }, fen);
else if (!resumePlay()) {
  board.show({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' });
  say({
    title: 'Hola! Juguem una partida?',
    text: [
      'Jugaràs contra Stockfish. Jo t’aniré entrenant: t’aturaré quan t’equivoquis, et preguntaré què planejo i t’explicaré les jugades.',
      'També pots carregar una partida teva i la revisarem pas a pas.',
    ],
    actions: [
      { label: 'Nova partida', run: openNewGame, kind: 'primary', id: 'start' },
      { label: 'Revisa una partida', run: () => setMode('review'), kind: 'secondary' },
    ],
    quiet: true,
  });
}
void currentGame; void hasReview;
