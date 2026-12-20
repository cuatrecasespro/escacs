import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { explainBest, explainRefutation, lineTactic } from '../src/analysis';
import { replay } from '../src/chessca';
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

describe('més conceptes: peça atrapada, sobrecàrrega, desviació, atracció', () => {
  it('peça atrapada', () => expect(first('8/B1p5/1pk5/8/8/8/8/4K3 b - - 0 1', 'Kb7', 'w')).toMatch(/^Peça atrapada: el teu alfil d’a7/));
  it('sobrecàrrega', () => expect(first('6k1/3q4/2n1b3/1B6/8/5N2/8/6K1 w - - 0 1', 'Ng5')).toMatch(/^Sobrecàrrega: la dama de d7 del rival és l’única defensa/));
  it('desviació', () => {
    const fen = '3qr1k1/5ppp/8/3n4/8/8/5PPP/3QR1K1 w - - 0 1';
    expect(lineTactic(fen, replay(fen, ['e1e8', 'd8e8', 'd1d5']), 'w')).toMatch(/^Desviació: Txe8\+ obliga la dama de d8 del rival a sortir de d8, i ja no defensa el cavall de d5/);
  });
  it('atracció', () => {
    const fen = '1q4k1/8/8/4N3/8/8/8/5RK1 w - - 0 1';
    const text = explainBest(fen, ['f1f8', 'g8f8', 'e5d7', 'f8e7', 'd7b8'], 'w');
    expect(text).toMatch(/Atracció: Tf8\+ és un esquer. Obliga el rei de g8 del rival a anar a f8, i llavors Cd7\+ hi fa escac \(atac doble\)/);
  });
  it('sense guany, no hi ha desviació', () => {
    const fen = '3qr1k1/5ppp/8/3n4/8/8/5PPP/3QR1K1 w - - 0 1';
    expect(lineTactic(fen, replay(fen, ['e1e8', 'd8e8', 'd1d2']), 'w')).toBeNull();
  });
});
