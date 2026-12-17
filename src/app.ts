import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.brown.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import './style.css';
import type { Color } from 'chess.js';
import { parseMove } from './chessca';
import { LEVELS, currentGame, enterPlay, leavePlay, initPlay, loadSettings, playTyped, resumePlay, startGame, type Settings } from './play';
import { enterReview, hasReview, leaveReview, load, navigate, reviewTyped } from './review';
import { board, initChat, listen, mountBoard, say, voice } from './ui';
import { stop as stopVoice } from './audio';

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
  dialog.showModal();
}
dialog.addEventListener('close', () => {
  if (dialog.returnValue !== 'ok') return;
  const form = dialog.querySelector('form')!;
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
});

/* ------------------------------------------------------- voice & input */

/* Menu: modes and options live here, so on a phone the top bar stays small. */
const menu = $<HTMLDialogElement>('menu');
$('menu-btn').addEventListener('click', () => menu.showModal());
menu.addEventListener('click', (e) => { if (e.target === menu) menu.close(); });
for (const b of menu.querySelectorAll<HTMLButtonElement>('[data-go]')) b.addEventListener('click', () => {
  menu.close();
  const go = b.dataset.go;
  if (go === 'new') openNewGame();
  else setMode(go as Mode);
});

const typing = $<HTMLInputElement>('typing');
const applyTyping = (on: boolean) => { document.body.dataset.typing = on ? '1' : '0'; };
const storedTyping = localStorage.getItem('escac.typing');
// Default: on with a keyboard and mouse, off on touch screens (moving on the board is easier there).
typing.checked = storedTyping ? storedTyping === '1' : !matchMedia('(pointer: coarse)').matches;
applyTyping(typing.checked);
typing.addEventListener('change', () => { localStorage.setItem('escac.typing', typing.checked ? '1' : '0'); applyTyping(typing.checked); });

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
auto.addEventListener('change', () => {
  voice.auto = auto.checked;
  document.body.dataset.voice = auto.checked ? '1' : '0';
  localStorage.setItem('escac.voice', auto.checked ? '1' : '0');
  if (auto.checked) listen(); else stopVoice();
});

$('move-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('move-input');
  const text = input.value.trim();
  if (!text) return;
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
