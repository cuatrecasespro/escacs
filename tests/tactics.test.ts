import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { explainRefutation } from '../src/analysis';
import { tactics } from '../src/position';

const first = (fen: string, san: string, you: 'w' | 'b' = 'w') => tactics(new Chess(fen).move(san), you)[0]?.text ?? '';

describe('conceptes tàctics amb nom', () => {
  it('atac doble del rival: torre i alfil alhora (cas real)', () => {
    const text = explainRefutation('2b2k1r/ppN2p2/2nR2pp/1B6/5P2/4n1BP/PPP3P1/6K1 b - - 0 1', ['e3f5', 'd6d3', 'f5g3', 'd3g3'], 'w');
    expect(text).toContain('Atac doble: el cavall ataca alhora la teva torre de d6 i el teu alfil de g3.');
  });
  it('atac doble amb escac', () => expect(first('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'Nc7+')).toMatch(/^Atac doble: el cavall fa escac i alhora ataca la torre d’a8/));
  it('clavada', () => expect(first('4k3/3n4/8/8/8/8/8/4KB2 w - - 0 1', 'Bb5')).toMatch(/^Clavada: l’alfil clava el cavall de d7 del rival contra el rei/));
  it('raig X / enfilada', () => expect(first('q7/8/8/3k4/8/8/8/4KB2 w - - 0 1', 'Bg2+')).toMatch(/^Raig X \(enfilada\).*cau la dama/));
  it('escac doble', () => expect(first('4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', 'Nf6+')).toMatch(/^Escac doble/));
  it('atac a la descoberta', () => expect(first('4k3/8/4q3/8/8/4N3/4R3/4K3 w - - 0 1', 'Ng4')).toMatch(/^Atac a la descoberta: .*la torre d’e2 queda lliure i ataca la dama d’e6/));
  it('una jugada normal no és cap tàctica', () => expect(first('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 2', 'Nxe5')).toBe(''));
});
