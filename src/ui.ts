// Shared interface pieces: the coach card, the board, the move list and the evaluation bar.
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import { Chess, type Color, type Move, type Square } from 'chess.js';
import { QUALITY, isSlip, legalDests, winPercent, type Quality } from './analysis';
import { sanCa } from './chessca';
import { enqueue, speak, speaking, speechText, stop as stopVoice } from './audio';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/* ------------------------------------------------------------------ coach */

export type Tone = 'neutral' | 'question' | 'good' | 'warn' | 'bad' | 'thinking';
export interface Action { label: string; run: () => void; kind?: 'primary' | 'secondary' | 'quiet' | 'help'; id?: string; /** Takes a move back (opt-in). */ undo?: boolean }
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
  /** Caption for the action buttons (marks them as optional help). */
  actionsLabel?: string;
  extra?: HTMLElement | null;
  /** Short label shown on the bubble; defaults to the tone's meaning. */
  tag?: string;
  /** Deprecated: the conversation carries the state now. */
  status?: string;
  /** Not read aloud. */
  quiet?: boolean;
}

export const voice = { auto: localStorage.getItem('escac.voice') === '1' };
let lastSpoken = '';

const paragraphs = (t?: string | string[]) => (Array.isArray(t) ? t : t ? [t] : []).filter(Boolean);

/*
 * The conversation reads top to bottom, like a chat. New text goes at the end,
 * followed by the answer chips and buttons. When something new arrives we
 * scroll just enough to show it, but never past the first line the learner
 * hasn't read yet. If they have scrolled up to reread, we leave them there and
 * leave them there. A floating «↓» button shows whenever there is text below.
 */
const MAX_MESSAGES = 120;
/** First message the learner hasn't had the chance to read (cleared when they interact). */
let unread: HTMLElement | null = null;
let following = true;

/** The chat scrolls by itself on a computer and inside its own box on a phone; fall back to the page. */
/** Bottom of what is really visible (on iPhone, innerHeight can include the area under the toolbar). */
const screenBottom = () => (window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : window.innerHeight);

function viewport() {
  const chat = $('chat');
  const own = getComputedStyle(chat).overflowY !== 'visible' && chat.scrollHeight > chat.clientHeight + 1;
  if (own) {
    const r = chat.getBoundingClientRect();
    // Absolute targets: repeated calls in a row must not add up.
    return { top: Math.max(r.top, 0), bottom: Math.min(r.bottom, screenBottom()), by: (d: number, smooth: boolean) => chat.scrollTo({ top: chat.scrollTop + d, behavior: smooth ? 'smooth' : 'auto' }) };
  }
  const bar = document.querySelector<HTMLElement>('.topbar');
  const top = bar && getComputedStyle(bar).position === 'sticky' ? bar.getBoundingClientRect().bottom : 0;
  return { top, bottom: screenBottom(), by: (d: number, smooth: boolean) => window.scrollTo({ top: window.scrollY + d, behavior: smooth ? 'smooth' : 'auto' }) };
}

/** Bottom of the conversation: the reply zone, or the last message when it is empty (hidden). */
function endOf() {
  const reply = $('coach-reply');
  const r = reply.getBoundingClientRect();
  if (r.height > 0) return r.bottom;
  return (reply.previousElementSibling as HTMLElement | null)?.getBoundingClientRect().bottom ?? r.bottom;
}

/** Is the end of the conversation on screen? */
function atEnd() {
  return endOf() <= viewport().bottom + 40;
}

/** Scroll to show the new text: as much as fits, starting at its first line. */
function showNew(smooth = true) {
  const v = viewport();
  const end = endOf();
  const start = unread?.isConnected ? unread.getBoundingClientRect().top : end;
  const d = Math.min(end - v.bottom + 12, start - v.top - 12);
  if (d > 0) v.by(d, smooth);
  following = true;
}
export const goLatest = showNew;
let pending = false;
/** One scroll per frame, after layout. */
function follow() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; showNew(); });
}

function post(el: HTMLElement, notify = true) {
  const chat = $('chat');
  // Following unless the learner scrolled away by hand to reread.
  const keep = following;
  chat.querySelector('.typing')?.remove();
  chat.insertBefore(el, $('coach-reply'));
  // Still the learner's move: the help moves down to the newest coach message (one block, not two).
  if (turnHelp?.isConnected && el.classList.contains('from-coach') && !el.classList.contains('typing')) el.append(turnHelp);
  // The learner's own replies are already read: the new text starts after them.
  if (!el.classList.contains('typing') && !el.classList.contains('you') && (!unread || !unread.isConnected)) unread = el;
  const msgs = chat.querySelectorAll('.msg');
  if (msgs.length > MAX_MESSAGES) {
    const top = chat.scrollTop;
    const h = chat.scrollHeight;
    for (let i = 0; i < msgs.length - MAX_MESSAGES; i++) msgs[i]!.remove();
    chat.scrollTop = top - (h - chat.scrollHeight);
  }
  if (keep) { follow(); return; }
  if (el.classList.contains('you')) return;
  if (notify) updateNudge();
}

/**
 * One meaning per colour: blue = it's your turn to do something (questions, retries, «Et toca a tu»,
 * every button and your own replies), green = you did it right, amber = careful (your mistake or a
 * danger on the board), neutral = the coach explains. The move quality is only a small label.
 */
const TAG: Partial<Record<Tone, string>> = { question: 'Pregunta per a tu', good: 'Molt bé', warn: 'Compte', bad: 'Compte' };
const ICON: Partial<Record<Tone, string>> = { question: '👉', good: '✓', warn: '⚠', bad: '⚠' };
/** Grey help tags get the same icon as the button that asked for them. */
const TAG_ICON: Record<string, string> = { Pista: '💡', Proposta: '💡', 'El teu pla': '🧭', 'Pla del rival': '👀', 'Guia de finals': '📘' };
/** Tag for a wrong answer: still a question (blue), but clearly «try again». */
export const RETRY = 'Torna-hi';
/** Tag for a right answer. */
export const CORRECT = 'Correcte';
/** The quality label's colour group: green good, amber slip, red blunder. */
/** How good (stars) or how serious (dots) a move is, out of 3. */
const LEVEL: Record<Quality, number> = { good: 1, excellent: 2, best: 3, inaccuracy: 1, mistake: 2, blunder: 3 };
const qualityGroup = (q?: Quality) => (!q ? '' : q === 'blunder' ? 'bad' : isSlip(q) ? 'warn' : 'good');

/** Reading time for the text the learner hasn't read yet (slow readers: children, older adults). */
function readingMs() {
  let words = 0;
  for (let el = unread; el && el.id !== 'coach-reply'; el = el.nextElementSibling as HTMLElement | null)
    if (el.classList.contains('msg') && !el.classList.contains('typing') && !el.classList.contains('you')) words += (el.innerText.match(/\S+/g) ?? []).length;
  return Math.min(1200 + words * 260, 16000);
}

/** Is this line fully on screen (the learner has scrolled down to it)? */
function seen(el: HTMLElement) {
  if (!el.isConnected) return true;
  const v = viewport(), r = el.getBoundingClientRect();
  if (r.height > 0 && r.top < v.bottom - 6 && r.bottom > v.top) return true; // the line starts on screen
  // Nothing left to scroll: the learner is already at the end.
  return nothingToScroll();
}

/** Neither the chat nor the page can scroll any further down. */
function nothingToScroll() {
  const chat = $('chat');
  const chatEnd = chat.scrollTop + chat.clientHeight >= chat.scrollHeight - 4;
  const root = document.scrollingElement ?? document.documentElement;
  const pageEnd = window.scrollY + Math.max(window.innerHeight, screenBottom()) >= root.scrollHeight - 4;
  return chatEnd && pageEnd;
}

/**
 * A natural pause before the rival moves: a «thinking» line in the chat that
 * lasts until the learner has had time to read what came before it. Reaching
 * the line means the text above is read; then it stays `hold` ms more.
 */
/** «Que mogui ja»: the learner doesn't want to wait for the reading time or the voice. */
let hurried = false;
export function hurryRival() { hurried = true; stopVoice(); }

export async function readPause(el: HTMLElement, live0: () => boolean, hold = 2500) {
  hurried = false;
  const live = () => live0() && !hurried;
  const posted = performance.now();
  const reading = hold ? readingMs() : 0;
  const tick = () => new Promise((r) => setTimeout(r, 150));
  // Visible straight away: everything new was on screen at once, so give it reading time.
  // Reached by scrolling: they read on the way down, so only the short hold.
  const atOnce = seen(el);
  // Never wait forever: if the learner doesn't scroll, the rival moves anyway after a while.
  const latest = posted + Math.max(hold, reading) + 10_000;
  // The line is below, out of sight: a floating button says so and takes them there.
  rivalThinking = el;
  try {
    while (live() && !seen(el) && performance.now() < latest) { updateNudge(); await tick(); }
  } finally { rivalThinking = null; updateNudge(); }
  const until = atOnce ? Math.max(performance.now() + hold, posted + reading) : performance.now() + hold;
  while (live() && el.isConnected && performance.now() < until) await tick();
  // Reading aloud: the rival doesn't move until the voice has finished (but never waits more than 45 s).
  const voiceLimit = performance.now() + 45_000;
  while (live() && speaking() && performance.now() < voiceLimit) await tick();
}

/*
 * One floating «↓» (no text). It shows whenever part of the conversation is below
 * what the learner sees: bouncing if something down there is still unread (new
 * text or «El rival està pensant»), still if it is only text they already read
 * and scrolled back from. A tap moves down about one screen, never straight to
 * the end, so a mistaken tap doesn't lose their place.
 */
let rivalThinking: HTMLElement | null = null;
/** Everything that can be read in the chat: messages and, when not empty, the reply zone. */
function readables(): HTMLElement[] {
  const chat = $('chat');
  const items = [...chat.querySelectorAll<HTMLElement>(':scope > .msg')];
  const reply = $('coach-reply');
  if (reply.getBoundingClientRect().height > 0) items.push(reply);
  return items;
}
function updateNudge() {
  const b = $('new-msgs');
  const v = viewport();
  let unreadBelow = false;
  for (const el of readables()) {
    const r = el.getBoundingClientRect();
    if (r.height === 0) continue;
    // Read once its end has been on screen (or most of the screen, for very long items).
    if (!el.dataset.read && r.top < v.bottom && (r.bottom <= v.bottom + 4 || v.bottom - r.top > (v.bottom - v.top) * 0.8)) el.dataset.read = '1';
    if (!el.dataset.read && r.bottom > v.bottom + 4) unreadBelow = true;
  }
  if (rivalThinking && !seen(rivalThinking)) unreadBelow = true;
  // «Below» only if a scroll can still bring it up: in Safari (not installed), the browser bars
  // cover the end of the page, so the end can be under them with nothing left to scroll.
  const below = endOf() > v.bottom + 8 && !nothingToScroll();
  b.hidden = !below;
  b.classList.toggle('bounce', below && unreadBelow);
  b.setAttribute('aria-label', unreadBelow ? 'Hi ha missatges nous a sota: baixa' : 'Baixa una pantalla');
}

function pageDown() {
  const v = viewport();
  const step = Math.max(80, (v.bottom - v.top) * 0.75);
  const d = Math.min(endOf() - v.bottom + 12, step);
  if (d <= 0) return;
  // The chat is already at its end but the page still hides the bottom (browser bars): scroll the page.
  const chat = $('chat');
  if (chat.scrollTop + chat.clientHeight >= chat.scrollHeight - 4) window.scrollTo({ top: window.scrollY + d, behavior: 'smooth' });
  else v.by(d, true);
}

/** Coach message, added at the end of the conversation. Thinking messages show as a typing line instead. */
export function say(m: Say): HTMLElement {
  const card = $('coach');
  card.classList.toggle('busy', m.tone === 'thinking');
  if (m.extra !== undefined) $('coach-extra').replaceChildren(...(m.extra ? [m.extra] : []));
  setOptions(m.options ?? []);
  if (m.actions) setActions(m.actions, m.actionsLabel);
  if (m.tone === 'thinking') {
    const t = document.createElement('div');
    t.className = 'msg from-coach typing';
    t.innerHTML = '<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>';
    t.append(document.createTextNode(m.title));
    post(t, false);
    return t;
  }
  const bubble = document.createElement('div');
  bubble.className = 'msg from-coach';
  bubble.dataset.tone = m.tone ?? 'neutral';
  // A move rating already says «well done» or «careful»: no generic tag next to it.
  // Questions keep theirs: it says what to do.
  const tag = m.tag ?? (m.badge?.quality && m.tone !== 'question' ? undefined : TAG[m.tone ?? 'neutral']);
  if (m.badge || tag) {
    // One line: «👉 Pregunta per a tu · ●●● Error greu» — what the message means, then the move's rating.
    const head = document.createElement('div');
    head.className = 'msg-head';
    if (tag) {
      const t = document.createElement('span');
      t.className = 'tag';
      const icon = tag === RETRY ? '↺' : tag === CORRECT ? '✓' : TAG_ICON[tag] ?? ICON[m.tone ?? 'neutral'];
      if (icon) t.dataset.icon = icon;
      t.textContent = tag;
      head.append(t);
    }
    if (m.badge) {
      const b = document.createElement('span');
      b.className = 'badge';
      b.dataset.quality = m.badge.quality ?? '';
      b.dataset.group = qualityGroup(m.badge.quality);
      const level = m.badge.quality ? LEVEL[m.badge.quality] : 0;
      if (level) {
        // Stars for good moves (1–3), dots for slips (1–3 = how serious): filled ones show the level.
        const meter = document.createElement('span');
        meter.className = 'meter';
        meter.setAttribute('aria-hidden', 'true');
        const [on, off] = isSlip(m.badge.quality!) ? ['●', '○'] : ['★', '☆'];
        for (let i = 1; i <= 3; i++) {
          const s = document.createElement('i');
          s.textContent = i <= level ? on : off;
          if (i > level) s.className = 'off';
          meter.append(s);
        }
        b.append(meter);
      }
      b.append(m.badge.label);
      head.append(b);
    }
    bubble.append(head);
  }
  const h = document.createElement('p');
  h.className = 'msg-title';
  h.textContent = m.title;
  bubble.append(h, ...paragraphs(m.text).map((t) => { const p = document.createElement('p'); p.textContent = t; return p; }));
  // Title and paragraphs on their own lines: the voice pauses between them.
  const spoken = [m.title, ...paragraphs(m.text)].join('\n');
  const ear = button('🔊', () => void speak(speechText(spoken)), 'listen-msg');
  ear.setAttribute('aria-label', 'Escolta aquest missatge');
  bubble.append(ear);
  post(bubble);
  lastSpoken = spoken;
  // Read in order, one after another (a quiet message is just not read; it doesn't cut the one playing).
  if (!m.quiet && voice.auto) void enqueue(speechText(lastSpoken));
  return bubble;
}

/** The learner's reply, shown on the right of the conversation. */
export function youSay(text: string) {
  const b = document.createElement('div');
  b.className = 'msg you';
  b.textContent = text;
  unread = null; // the learner just acted: everything before is read
  following = true;
  post(b);
}

export function clearChat() {
  // A new conversation: whatever the old one was still reading (or had queued) is dropped.
  stopVoice();
  const chat = $('chat');
  for (const m of chat.querySelectorAll('.msg')) m.remove();
  chat.append($('coach-reply'));
  setOptions([]);
  setActions([]);
  $('coach-extra').replaceChildren();
  unread = null;
  following = true;
  chat.scrollTop = 0;
}

export function initChat() {
  const chat = $('chat');
  const check = () => { if (atEnd()) following = true; updateNudge(); };
  chat.addEventListener('scroll', check, { passive: true });
  window.addEventListener('scroll', check, { passive: true });
  // Reading by hand: stop following until they come back to the end.
  const manual = () => { unread = null; if (!atEnd()) following = false; };
  for (const ev of ['wheel', 'touchmove']) chat.addEventListener(ev, () => requestAnimationFrame(manual), { passive: true });
  $('new-msgs').addEventListener('click', pageDown);
  window.addEventListener('resize', updateNudge);
  // Safari's bars show and hide while scrolling: that changes the visible area without a page resize.
  window.visualViewport?.addEventListener('resize', updateNudge);
  window.visualViewport?.addEventListener('scroll', updateNudge);
  // Content added or answers shown: the button may need to appear.
  new MutationObserver(() => requestAnimationFrame(updateNudge)).observe(chat, { childList: true, subtree: true });
  // On a phone the conversation gets the rest of the screen under the board.
  const fit = () => {
    const phone = matchMedia('(max-width: 920px)').matches;
    if (!phone) { chat.style.removeProperty('--chat-h'); return; }
    const top = chat.getBoundingClientRect().top + window.scrollY;
    const h = Math.round((window.visualViewport?.height ?? window.innerHeight) - top - 14);
    chat.style.setProperty('--chat-h', `${Math.max(h, 220)}px`);
    // The box just changed size (e.g. Safari's bars hid): what is «below» has changed too.
    requestAnimationFrame(updateNudge);
  };
  fit();
  window.addEventListener('resize', fit);
  window.visualViewport?.addEventListener('resize', fit);
  new ResizeObserver(fit).observe(document.querySelector('.board-row')!);
}

/** Answers or buttons appeared later: bring them into view if the learner is following. */
function replyChanged() {
  if (following) follow();
}

/** The voice follows the learner: once they act (move, answer, press), what was being read is old news. */
export function userActed() { stopVoice(); }

export function setOptions(options: Choice[]) {
  const host = $('coach-options');
  if (options.length) delete $('coach-reply').dataset.read;
  if (options.length) replyChanged();
  host.replaceChildren(...options.map((o) => {
    const b = button(o.label, () => {
      host.replaceChildren();
      userActed();
      youSay(o.label);
      o.run();
    }, 'chip');
    return b;
  }));
}

/** Command buttons under the conversation. `label` heads the group; `variant` 'turn' = the «Et toca a tu» box. */
/** The learner's optional help while it is their move; lives inside the latest coach message. */
let turnHelp: HTMLElement | null = null;
export function setActions(actions: Action[], label?: string, variant?: 'turn', sub?: string) {
  const host = $('coach-actions');
  host.classList.toggle('labelled', !!label);
  host.classList.toggle('turn', variant === 'turn');
  // Pressing a button means the learner has read what came before.
  const items: HTMLElement[] = actions.map((a) => button(a.label, () => { unread = null; following = true; userActed(); a.run(); }, a.kind ?? 'secondary', a.id));
  turnHelp?.remove();
  turnHelp = null;
  if (variant === 'turn' && actions.length) {
    // One block per intervention: no separate «Et toca a tu» bubble (the dots next to «Tu» already
    // say it). The optional help sits at the foot of the coach's latest message and follows it.
    const help = document.createElement('div');
    help.className = 'turn-help';
    if (sub) { const p = document.createElement('span'); p.className = 'turn-sub'; p.textContent = sub; help.append(p); }
    help.append(...items);
    turnHelp = help;
    host.replaceChildren();
    const last = [...$('chat').querySelectorAll<HTMLElement>(':scope > .msg.from-coach:not(.typing)')].at(-1);
    if (last) { last.append(help); follow(); }
    else host.append(help);
    return;
  }
  if (label && actions.length) {
    const cap = document.createElement('span');
    cap.className = 'actions-label';
    cap.textContent = label;
    items.unshift(cap);
  }
  host.replaceChildren(...items);
  if (actions.length) replyChanged();
}

/** Kept for callers; the status line is now part of the conversation. */
export const setStatus = (_s: string) => {};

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
  /** The coach is showing an example, not the real game: pastel board + this banner. */
  lesson?: string;
}

class Board {
  cg: Api;
  private current: Show = { fen: new Chess().fen() };
  orientation: Color = 'w';

  constructor(el: HTMLElement) {
    this.cg = Chessground(el, {
      coordinates: true,
      ranksPosition: 'left',
      animation: { enabled: true, duration: 180 },
      premovable: { enabled: false },
      drawable: { enabled: true, eraseOnMovablePieceClick: true },
      highlight: { lastMove: true, check: true },
      events: { select: (key) => { if (this.current.onSquare) { userActed(); this.current.onSquare(key as Square); } } },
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
            if (move) { userActed(); s.onMove?.(move); } else this.show(s);
          },
        },
      },
      highlight: { custom: new Map(Object.entries(s.marks ?? {}) as [Key, string][]) },
      drawable: { autoShapes: s.shapes ?? [] },
    });
    $('board').classList.toggle('asking', !!s.onSquare && !movable);
    const banner = $('board-note');
    banner.hidden = !s.lesson;
    banner.textContent = s.lesson ?? '';
    document.querySelector('.board-row')?.classList.toggle('lesson', !!s.lesson);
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
  // Instant: a smooth page scroll would cut short the conversation's own scroll.
  if (r.top < top + 24 || r.bottom > window.innerHeight) window.scrollBy({ top: r.top - top - 28, behavior: 'auto' });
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

/** Player names above/below the board; `thinking` shows animated dots next to that player. */
export function setPlayers(top: string, bottom: string, thinking: 'top' | 'bottom' | null = null, turn: 'top' | 'bottom' | null = null) {
  for (const [side, name] of [['top', top], ['bottom', bottom]] as const) {
    const el = $(`player-${side}`);
    const busy = thinking === side;
    // Unchanged: keep the elements so their animations don't restart on every redraw.
    const key = `${name}|${busy}|${turn === side}`;
    if (el.dataset.key === key) continue;
    el.dataset.key = key;
    el.classList.toggle('thinking', busy);
    el.textContent = name;
    if (turn === side) {
      // Your move: the same dots as the rival's, in blue (blue = the coach asks you to do something).
      const d = document.createElement('span');
      d.className = 'dots you';
      d.innerHTML = '<i></i><i></i><i></i>';
      d.setAttribute('role', 'img');
      d.setAttribute('aria-label', 'et toca moure');
      el.append(d);
    }
    if (busy) {
      const d = document.createElement('span');
      d.className = 'dots';
      d.innerHTML = '<i></i><i></i><i></i>';
      d.setAttribute('role', 'img');
      d.setAttribute('aria-label', 'està pensant');
      el.append(d);
    }
  }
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