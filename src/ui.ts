// Shared interface pieces: the coach card, the board, the move list and the evaluation bar.
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import { Chess, type Color, type Move, type Square } from 'chess.js';
import { QUALITY, legalDests, winPercent, type Quality } from './analysis';
import { sanCa } from './chessca';
import { speak, speechText, stop as stopVoice } from './audio';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/* ------------------------------------------------------------------ coach */

export type Tone = 'neutral' | 'question' | 'good' | 'warn' | 'bad' | 'thinking';
export interface Action { label: string; run: () => void; kind?: 'primary' | 'secondary' | 'quiet'; id?: string }
export interface Choice { label: string; run: () => void }
export interface Say {
  title: string;
  text?: string | string[];
  tone?: Tone;
  badge?: { label: string; quality?: Quality };
  /** Answer chips: picking one writes it in the chat as the learner's reply. */
  options?: Choice[];
  /** Buttons that stay below the chat (commands, not answers). Omit to keep the current ones. */
  actions?: Action[];
  extra?: HTMLElement | null;
  status?: string;
  /** Not read aloud. */
  quiet?: boolean;
}

export const voice = { auto: localStorage.getItem('escac.voice') === '1' };
let lastSpoken = '';

const paragraphs = (t?: string | string[]) => (Array.isArray(t) ? t : t ? [t] : []).filter(Boolean);

/*
 * The conversation runs newest-first: the latest message sits at the top,
 * right under the board on a phone, with its answers and buttons just below
 * it. Older messages follow. If the learner has scrolled away to reread,
 * new messages don't yank them back; a «↑ Missatges nous» button appears.
 */
const MAX_MESSAGES = 80;

function atLatest() {
  const chat = $('chat');
  return chat.scrollTop <= 24 && chat.getBoundingClientRect().top >= -24;
}

export function goLatest(smooth = true) {
  const chat = $('chat');
  chat.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
  const top = chat.getBoundingClientRect().top;
  if (top < 0) window.scrollBy({ top: top - 12 - (document.querySelector('.topbar')?.getBoundingClientRect().height ?? 0), behavior: smooth ? 'smooth' : 'auto' });
  $('new-msgs').hidden = true;
}

function post(el: HTMLElement, notify = true) {
  const chat = $('chat');
  const follow = atLatest();
  const height = chat.scrollHeight;
  chat.querySelector('.typing')?.remove();
  chat.prepend(el);
  el.after($('coach-reply'));
  const msgs = chat.querySelectorAll('.msg');
  for (let i = MAX_MESSAGES; i < msgs.length; i++) msgs[i]!.remove();
  if (follow) { goLatest(); return; }
  // Rereading: keep the same messages in view (scroll anchoring is off for the chat).
  const grew = chat.scrollHeight - height;
  if (chat.scrollHeight > chat.clientHeight + 1 && getComputedStyle(chat).overflowY !== 'visible') chat.scrollTop += grew;
  else window.scrollBy({ top: grew, behavior: 'auto' });
  if (notify) $('new-msgs').hidden = false;
}

/** Coach message, added at the top of the conversation. Thinking messages show as a typing line instead. */
export function say(m: Say) {
  const card = $('coach');
  card.dataset.tone = m.tone ?? 'neutral';
  card.classList.toggle('busy', m.tone === 'thinking');
  if (m.status !== undefined) $('coach-status').textContent = m.status;
  if (m.extra !== undefined) $('coach-extra').replaceChildren(...(m.extra ? [m.extra] : []));
  setOptions(m.options ?? []);
  if (m.actions) setActions(m.actions);
  if (m.tone === 'thinking') {
    const t = document.createElement('div');
    t.className = 'msg from-coach typing';
    t.innerHTML = '<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>';
    t.append(document.createTextNode(m.title));
    post(t, false);
    return;
  }
  const bubble = document.createElement('div');
  bubble.className = 'msg from-coach';
  bubble.dataset.tone = m.tone ?? 'neutral';
  if (m.badge) {
    const b = document.createElement('span');
    b.className = 'badge';
    b.dataset.quality = m.badge.quality ?? '';
    b.textContent = m.badge.quality ? `${QUALITY[m.badge.quality].symbol}  ${m.badge.label}` : m.badge.label;
    bubble.append(b);
  }
  const h = document.createElement('p');
  h.className = 'msg-title';
  h.textContent = m.title;
  bubble.append(h, ...paragraphs(m.text).map((t) => { const p = document.createElement('p'); p.textContent = t; return p; }));
  post(bubble);
  lastSpoken = [m.title, ...paragraphs(m.text)].join('. ');
  if (m.quiet) stopVoice();
  else if (voice.auto) void speak(speechText(lastSpoken));
}

/** The learner's reply, shown on the right of the conversation. */
export function youSay(text: string) {
  const b = document.createElement('div');
  b.className = 'msg you';
  b.textContent = text;
  post(b);
}

export function clearChat() {
  const chat = $('chat');
  for (const m of chat.querySelectorAll('.msg')) m.remove();
  chat.prepend($('coach-reply'));
  setOptions([]);
  $('coach-extra').replaceChildren();
  $('new-msgs').hidden = true;
}

export function initChat() {
  const hide = () => { if (atLatest()) $('new-msgs').hidden = true; };
  $('chat').addEventListener('scroll', hide, { passive: true });
  window.addEventListener('scroll', hide, { passive: true });
  $('new-msgs').addEventListener('click', () => goLatest());
}

export function setOptions(options: Choice[]) {
  const host = $('coach-options');
  host.replaceChildren(...options.map((o) => {
    const b = button(o.label, () => {
      host.replaceChildren();
      youSay(o.label);
      o.run();
    }, 'chip');
    return b;
  }));
}

export function setActions(actions: Action[]) {
  $('coach-actions').replaceChildren(...actions.map((a) => button(a.label, a.run, a.kind ?? 'secondary', a.id)));
}

export const setStatus = (s: string) => { $('coach-status').textContent = s; };

export function listen() { void speak(speechText(lastSpoken)); }

export function button(label: string, run: () => void, kind = 'secondary', id?: string) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `btn ${kind}`;
  b.textContent = label;
  if (id) b.id = id;
  b.addEventListener('click', run);
  return b;
}

export function setToolbar(items: { label: string; icon?: string; run: () => void; disabled?: boolean; title?: string }[]) {
  $('toolbar').replaceChildren(...items.map((i) => {
    const b = button(i.icon ?? i.label, i.run, 'tool');
    b.setAttribute('aria-label', i.label);
    b.title = i.title ?? i.label;
    b.disabled = !!i.disabled;
    return b;
  }));
}

/* ------------------------------------------------------------------ board */

export interface Show {
  fen: string;
  lastMove?: Move | null;
  /** Side allowed to move pieces, or null for a static board. */
  movable?: Color | null;
  onMove?: (move: Move) => void;
  /** Square taps (used for questions: «toca la peça…»). */
  onSquare?: (square: Square) => void;
  shapes?: DrawShape[];
  marks?: Partial<Record<Square, string>>;
}

class Board {
  cg: Api;
  private current: Show = { fen: new Chess().fen() };
  orientation: Color = 'w';

  constructor(el: HTMLElement) {
    this.cg = Chessground(el, {
      coordinates: true,
      animation: { enabled: true, duration: 180 },
      premovable: { enabled: false },
      drawable: { enabled: true, eraseOnMovablePieceClick: true },
      highlight: { lastMove: true, check: true },
      events: { select: (key) => this.current.onSquare?.(key as Square) },
    });
    new ResizeObserver(() => this.cg.redrawAll()).observe(el);
  }

  show(s: Show) {
    this.current = s;
    const board = new Chess(s.fen);
    const turn = board.turn() === 'w' ? 'white' : 'black';
    const movable = s.movable && s.movable === board.turn();
    this.cg.set({
      fen: s.fen,
      orientation: this.orientation === 'w' ? 'white' : 'black',
      turnColor: turn,
      check: board.inCheck() ? turn : false,
      lastMove: s.lastMove ? [s.lastMove.from as Key, s.lastMove.to as Key] : undefined,
      selected: undefined,
      movable: {
        free: false,
        color: movable ? turn : undefined,
        dests: movable ? (legalDests(s.fen) as Map<Key, Key[]>) : new Map(),
        showDests: true,
        events: {
          after: (from, to) => {
            const move = this.legal(s.fen, from, to);
            if (move) s.onMove?.(move); else this.show(s);
          },
        },
      },
      highlight: { custom: new Map(Object.entries(s.marks ?? {}) as [Key, string][]) },
      drawable: { autoShapes: s.shapes ?? [] },
    });
    $('board').classList.toggle('asking', !!s.onSquare && !movable);
  }

  private legal(fen: string, from: string, to: string): Move | null {
    try { return new Chess(fen).move({ from, to, promotion: 'q' }); } catch { return null; }
  }

  /** Re-show with extra arrows / marks without changing the position. */
  annotate(shapes: DrawShape[], marks?: Partial<Record<Square, string>>) {
    this.show({ ...this.current, shapes, marks: marks ?? this.current.marks });
  }

  get state() { return this.current; }

  flip() {
    this.orientation = this.orientation === 'w' ? 'b' : 'w';
    this.show(this.current);
  }
}

export let board: Board;

/** Questions are answered on the board: make sure it is on screen (mainly on phones). */
export function revealBoard() {
  const el = document.querySelector('.board-row');
  if (!el) return;
  const r = el.getBoundingClientRect();
  const top = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0;
  if (r.top < top || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
export function mountBoard() { board = new Board($('board')); }

export const arrow = (from: string, to: string, brush: 'green' | 'red' | 'blue' | 'yellow' = 'green'): DrawShape =>
  ({ orig: from as Key, dest: to as Key, brush });

/* ------------------------------------------------------------- move list */

export function renderMoves(moves: Move[], quality: (Quality | null | undefined)[], current: number, onPick?: (ply: number) => void) {
  const list = $('moves');
  list.replaceChildren();
  const slots: (number | null)[] = moves[0]?.color === 'b' ? [null, ...moves.map((_, i) => i)] : moves.map((_, i) => i);
  for (let i = 0; i < slots.length; i += 2) {
    const li = document.createElement('li');
    const first = slots[i] ?? slots[i + 1]!;
    const n = document.createElement('span');
    n.className = 'num';
    n.textContent = `${moves[first]!.before.split(' ')[5]}.`;
    li.append(n, cell(slots[i] ?? null), ...(i + 1 < slots.length ? [cell(slots[i + 1] ?? null)] : []));
    list.append(li);
  }
  // Scroll only the list itself: scrollIntoView would also scroll the page on a phone.
  const cur = list.querySelector<HTMLElement>('.current');
  if (cur) {
    const top = cur.offsetTop - list.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + cur.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + cur.offsetHeight - list.clientHeight;
  }

  function cell(ply: number | null) {
    const el = document.createElement(onPick && ply !== null ? 'button' : 'span');
    el.className = 'mv';
    if (ply === null) { el.textContent = '…'; el.classList.add('empty'); return el; }
    const q = quality[ply];
    el.textContent = sanCa(moves[ply]!.san);
    if (q) {
      const s = document.createElement('i');
      s.className = 'q';
      s.dataset.quality = q;
      s.textContent = QUALITY[q].symbol;
      s.title = QUALITY[q].label;
      el.prepend(s);
    }
    if (ply === current - 1) el.classList.add('current');
    if (onPick) { (el as HTMLButtonElement).type = 'button'; el.addEventListener('click', () => onPick(ply + 1)); }
    return el;
  }
}

/* ------------------------------------------------------------ evaluation */

export function setEval(whiteCp: number | null) {
  const bar = $('evalbar');
  bar.classList.toggle('unknown', whiteCp === null);
  const pct = whiteCp === null ? 50 : winPercent(whiteCp);
  bar.style.setProperty('--white', `${pct}%`);
  bar.setAttribute('aria-label', whiteCp === null ? 'Valoració no disponible' : `Blanques ${Math.round(pct)} %`);
  bar.classList.toggle('flipped', board.orientation === 'b');
}

export function setPlayers(top: string, bottom: string) {
  $('player-top').textContent = top;
  $('player-bottom').textContent = bottom;
}

/** A small evaluation chart; click to jump to a ply. */
export function renderChart(whiteCps: (number | null)[], keys: number[], current: number, onPick: (ply: number) => void) {
  const host = $('chart');
  if (!whiteCps.length) { host.replaceChildren(); return; }
  const w = 320, h = 64, n = Math.max(whiteCps.length - 1, 1);
  const x = (i: number) => (i / n) * w;
  const y = (cp: number | null) => h - (winPercent(cp ?? 0) / 100) * h;
  const pts = whiteCps.map((cp, i) => `${x(i).toFixed(1)},${y(cp).toFixed(1)}`).join(' ');
  host.innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Gràfic de la valoració">
    <rect width="${w}" height="${h}" class="chart-bg"/><polygon class="chart-white" points="0,${h} ${pts} ${w},${h}"/>
    <line x1="0" x2="${w}" y1="${h / 2}" y2="${h / 2}" class="chart-mid"/>
    ${keys.map((k) => `<circle cx="${x(k + 1)}" cy="${y(whiteCps[k + 1] ?? null)}" r="3.6" class="chart-key"/>`).join('')}
    <line x1="${x(current)}" x2="${x(current)}" y1="0" y2="${h}" class="chart-now"/></svg>`;
  host.querySelector('svg')!.addEventListener('click', (e) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    onPick(Math.round(((e.clientX - r.left) / r.width) * n));
  });
}