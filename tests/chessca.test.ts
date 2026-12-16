import { describe as suite, it, expect } from 'vitest';
import { Chess } from 'chess.js';
import { describe, hanging, nullMove, parseMove, replay, sanCa } from '../src/chessca';

const START = new Chess().fen();

suite('notació catalana', () => {
  it('tradueix les lletres de les peces', () => {
    expect(sanCa('Nf3')).toBe('Cf3');
    expect(sanCa('Kxe2')).toBe('Rxe2');
    expect(sanCa('Rxe4+')).toBe('Txe4+');
    expect(sanCa('e8=Q#')).toBe('e8=D#');
    expect(sanCa('Bb5')).toBe('Ab5');
  });
  it('entén jugades escrites en català, anglès o coordenades', () => {
    expect(parseMove(START, 'Cf3')?.san).toBe('Nf3');
    expect(parseMove(START, 'Nf3')?.san).toBe('Nf3');
    expect(parseMove(START, 'e2e4')?.san).toBe('e4');
    expect(parseMove(START, 'e4!')?.san).toBe('e4');
    expect(parseMove(START, 'Cf4')).toBeNull();
    const castle = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    expect(parseMove(castle, '0-0')?.san).toBe('O-O');
    expect(parseMove(castle, 'Rf1')?.san).toBe('Kf1');
    expect(parseMove(castle, 'Tb1')?.san).toBe('Rb1');
  });
  it('descriu una jugada en una frase', () => {
    expect(describe(new Chess().move('Nf3'))).toBe('El cavall va de g1 a f3.');
    const b = new Chess(); b.move('e4'); b.move('d5');
    expect(describe(b.move('exd5'))).toBe('El peó d’e4 captura el peó a d5.');
    expect(describe(new Chess('7k/P7/8/8/8/8/8/7K w - - 0 1').move('a8=Q+'))).toBe('El peó va d’a7 a a8 i es converteix en dama. Escac.');
  });
  it('reprodueix variants UCI i s’atura a la primera il·legal', () => {
    expect(replay(START, ['e2e4', 'e7e5', 'e1e3']).map((m) => m.san)).toEqual(['e4', 'e5']);
  });
});

suite('fets del tauler', () => {
  it('detecta peces penjades i atacs d’una peça més barata', () => {
    // La dama blanca d’h5 és atacada pel cavall de f6; el peó d’e5 negre no està defensat.
    const fen = 'rnbqkb1r/pppp1ppp/5n2/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3';
    expect(hanging(fen, 'w').map((d) => d.square)).toContain('h5');
    expect(hanging(fen, 'b').map((d) => d.square)).toContain('e5');
  });
  it('dona el torn a l’altre bàndol si no hi ha escac', () => {
    expect(nullMove(START)?.split(' ')[1]).toBe('b');
    expect(nullMove('4k3/8/8/8/8/8/4q3/4K3 w - - 0 1')).toBeNull();
  });
});
