import { describe, expect, it } from 'vitest';
import { endgameGuide, endgameKind, isEndgame } from '../src/endgames';

describe('guia de finals', () => {
  it('reconeix el tipus de final', () => {
    expect(isEndgame('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe(false);
    expect(endgameKind('8/8/4k3/8/P7/8/5K2/8 w - - 0 1')).toBe('pawns');
    expect(endgameKind('8/5k2/7p/5p2/R4P1K/6r1/6P1/8 w - - 0 40')).toBe('rooks');
    expect(endgameKind('8/5k2/2b2pp1/p7/P1B5/1P4P1/5K2/8 w - - 0 40')).toBe('bishops-same');
    expect(endgameKind('8/5k2/3b1pp1/p7/P1B5/1P4P1/5K2/8 w - - 0 40')).toBe('bishops-opposite');
    expect(endgameKind('8/8/8/4k3/8/8/8/4K2R w - - 0 1')).toBe('mate-rook');
    expect(endgameKind('8/8/8/4k3/8/8/8/4KN2 w - - 0 1')).toBe('draw-material');
  });
  it('aplica la regla del quadrat a la posició concreta', () => {
    const out = endgameGuide('8/8/7k/8/P7/8/5K2/8 w - - 0 1', 'w')!.text.join(' ');
    expect(out).toContain('Al peó d’a4 li falten 4 jugades per coronar');
    expect(out).toContain('no arriba a temps a a8');
    const caught = endgameGuide('8/8/4k3/8/P7/8/5K2/8 w - - 0 1', 'w')!.text.join(' ');
    expect(caught).toContain('encara arriba a temps a a8');
  });
  it('diu on és la torre respecte del peó passat', () => {
    const out = endgameGuide('8/5k2/8/P7/8/8/5K2/R5r1 w - - 0 1', 'w')!.text.join(' ');
    expect(out).toContain('La teva torre (a1) ja és darrere del peó passat d’a5');
  });
  it('compta els peons del color de l’alfil', () => {
    const out = endgameGuide('8/5k2/2b2pp1/p7/P1B5/1P4P1/5K2/8 w - - 0 40', 'w')!.text.join(' ');
    expect(out).toMatch(/peons són en caselles blanques, com el teu alfil/);
  });
});
