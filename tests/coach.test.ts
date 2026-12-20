import { describe, expect, it } from 'vitest';
import { COACH, coachFor, trimText, freshLines } from '../src/coach';

it('hi ha un estil d’entrenador per a cada nivell', () => {
  // Aprenent, Club, Fort, Expert (LEVELS a play.ts).
  expect(COACH).toHaveLength(4);
});

it('com més nivell, menys ajuda i més exigència', () => {
  for (let i = 1; i < COACH.length; i++) {
    const [a, b] = [COACH[i - 1]!, COACH[i]!];
    expect(b.tries).toBeLessThanOrEqual(a.tries);
    expect(b.trick).toBeGreaterThan(a.trick);
    expect(b.decoys).toBeGreaterThanOrEqual(a.decoys);
    expect(b.plies).toBeGreaterThanOrEqual(a.plies);
    expect(b.stopOn.length).toBeLessThanOrEqual(a.stopOn.length);
  }
  expect(coachFor(0).hint).toBe('concrete');
  expect(coachFor(3).hint).toBe('general');
  expect(coachFor(3).stopOn).toEqual(['blunder']);
  expect(coachFor(99)).toBe(COACH.at(-1));
});

it('a Aprenent les explicacions són més curtes', () => {
  expect(trimText(['a', 'b', 'c', 'd'], coachFor(0))).toEqual(['a', 'b']);
  expect(trimText(['a', 'b', 'c', 'd'], coachFor(3))).toEqual(['a', 'b', 'c', 'd']);
});

describe('no repeteix consells dins la partida', () => {
  it('treu les frases ja dites, encara que canviïn caselles o nombres', () => {
    const told = new Set<string>();
    const idea = 'La idea: enrocar i connectar les torres. Treu totes les peces abans de començar un atac: cada peça que no juga és una peça de menys.';
    freshLines(['Ce2: treu el cavall al joc.', 'Per què t’ajuda: ja tens dues peces menors en joc; com més peces fora, abans podràs enrocar.', idea], told);
    const second = freshLines(['O-O: posa el rei a recer.', 'Per què t’ajuda: el rei a g1 queda darrere els peons f2, g2 i h2.', idea, 'Per què t’ajuda: ja tens tres peces menors en joc; com més peces fora, abans podràs enrocar.'], told);
    expect(second).toEqual(['O-O: posa el rei a recer.', 'Per què t’ajuda: el rei a g1 queda darrere els peons f2, g2 i h2.']);
  });
  it('la primera línia (què fa la jugada) sempre hi és', () => {
    const told = new Set<string>();
    freshLines(['Ce2: treu el cavall al joc.'], told);
    expect(freshLines(['Cf3: treu el cavall al joc.'], told)).toEqual(['Cf3: treu el cavall al joc.']);
  });
});
