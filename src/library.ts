// Game library: every game played (and every PGN reviewed) is kept on this
// device, in localStorage, so it can be reviewed, downloaded or deleted later.
import { Chess, type Color } from 'chess.js';

export interface SavedGame {
  id: string;
  /** ISO date of the last change. */
  date: string;
  pgn: string;
  you: Color;
  white: string;
  black: string;
  /** «1-0», «0-1», «1/2-1/2» or «*» (not finished). */
  result: string;
  moves: number;
  source: 'played' | 'imported';
}

const KEY = 'escac.library';
const MAX = 500;

export function listGames(): SavedGame[] {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedGame[];
    return all.sort((a, b) => b.date.localeCompare(a.date));
  } catch { return []; }
}

function write(games: SavedGame[]) {
  localStorage.setItem(KEY, JSON.stringify(games.slice(0, MAX)));
}

/** Facts read from the PGN itself (players, result, number of moves). */
function describePgn(pgn: string) {
  const g = new Chess();
  g.loadPgn(pgn);
  const h = g.getHeaders();
  const moves = g.history().length;
  let result = h.Result && h.Result !== '*' ? h.Result : '*';
  if (result === '*' && g.isCheckmate()) result = g.turn() === 'w' ? '0-1' : '1-0';
  else if (result === '*' && g.isDraw()) result = '1/2-1/2';
  return { white: h.White && h.White !== '?' ? h.White : 'Blanques', black: h.Black && h.Black !== '?' ? h.Black : 'Negres', result, moves };
}

/** Adds or updates a game (same id → replaced). Returns false if the PGN can't be read. */
export function saveGame(g: { id: string; pgn: string; you: Color; source: SavedGame['source']; result?: string }): boolean {
  let info;
  try { info = describePgn(g.pgn); } catch { return false; }
  if (!info.moves) return false;
  const games = listGames().filter((x) => x.id !== g.id);
  // The same imported PGN twice is one game.
  if (g.source === 'imported' && games.some((x) => x.pgn.trim() === g.pgn.trim())) return true;
  games.unshift({ ...info, ...(g.result ? { result: g.result } : {}), id: g.id, pgn: g.pgn, you: g.you, source: g.source, date: new Date().toISOString() });
  write(games);
  return true;
}

export function deleteGame(id: string) { write(listGames().filter((x) => x.id !== id)); }
export const getGame = (id: string) => listGames().find((x) => x.id === id) ?? null;
export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** «Has guanyat», «Has perdut», «Taules», «Sense acabar». */
export function outcome(g: SavedGame): { text: string; tone: 'win' | 'loss' | 'draw' | 'open' } {
  if (g.result === '1/2-1/2') return { text: 'Taules', tone: 'draw' };
  if (g.result === '1-0' || g.result === '0-1') {
    const won = (g.result === '1-0') === (g.you === 'w');
    return won ? { text: 'Has guanyat', tone: 'win' } : { text: 'Has perdut', tone: 'loss' };
  }
  return { text: 'Sense acabar', tone: 'open' };
}

/** A file name a phone or computer accepts: «escacs-2026-12-17-tu-vs-stockfish-club.pgn». */
export function fileName(g: SavedGame): string {
  const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `escacs-${g.date.slice(0, 10)}-${slug(g.white)}-vs-${slug(g.black)}.pgn`;
}

/** Saves text as a file on the device (the browser's download / share sheet). */
export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/x-chess-pgn' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** A .pgn file can hold many games: split before each «[Event …]» that starts a new one. */
export function splitPgn(text: string): string[] {
  return text.replace(/\r/g, '').split(/\n\s*\n(?=\[Event )/).map((t) => t.trim()).filter(Boolean);
}
