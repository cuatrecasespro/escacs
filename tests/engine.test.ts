import { describe, it, expect } from 'vitest';
import { Chess } from 'chess.js';
import { readInfo, toUci } from '../src/engine';

describe('Stockfish UCI', () => {
  it('reads depth, multipv, score and principal variation', () => {
    expect(readInfo('info depth 14 seldepth 19 multipv 2 score cp -34 nodes 17712 pv e2e4 e7e5'))
      .toEqual({ multipv: 2, depth: 14, score: { cp: -34 }, uci: ['e2e4', 'e7e5'] });
  });
  it('ignores bound scores and lines without a variation', () => {
    expect(readInfo('info depth 4 score cp 55 lowerbound pv e2e4')).toBeNull();
    expect(readInfo('info depth 4 currmove e2e4 currmovenumber 1')).toBeNull();
  });
  it('reads mate scores', () => {
    expect(readInfo('info depth 8 score mate -2 pv f1f2')?.score).toEqual({ mate: -2 });
  });
  it('converts a chess.js move to UCI', () => {
    expect(toUci(new Chess().move('e4'))).toBe('e2e4');
  });
});
