import { expect, it } from 'vitest';
import { COACH, coachFor, trimText } from '../src/coach';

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
