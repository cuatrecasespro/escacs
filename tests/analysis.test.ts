import { Chess } from 'chess.js';
import { describe, it, expect } from 'vitest';
import { classify, explainDanger, explainGood, judgeMove, cpOf, evalPhrase, explainBest, explainRefutation, explainThreat, winPercent } from '../src/analysis';

describe('valoració', () => {
  it('converteix mats en valors extrems ordenats', () => {
    expect(cpOf({ mate: 1 })).toBeGreaterThan(cpOf({ mate: 3 }));
    expect(cpOf({ mate: -1 })).toBeLessThan(cpOf({ mate: -3 }));
    expect(cpOf({ cp: 30 })).toBe(30);
  });
  it('classifica segons la pèrdua d’expectativa', () => {
    expect(winPercent(0)).toBeCloseTo(50);
    expect(classify(30, 30, true)).toBe('best');
    expect(classify(30, 20, false)).toBe('excellent');
    expect(classify(50, -20, false)).toBe('inaccuracy');
    expect(classify(50, -250, false)).toBe('blunder');
    // Guanyant de molt, perdre una mica no és un error greu.
    expect(classify(1500, 900, false)).not.toBe('blunder');
  });
  it('no elogia mai una jugada que regala material, encara que la posició ja estigui perduda', () => {
    const fen = '3qk3/8/8/8/8/8/8/R5K1 w - - 0 1';
    const best = { multipv: 1, depth: 18, score: { cp: -900 }, uci: ['g1f2', 'e8e7'] };
    const played = { multipv: 1, depth: 18, score: { cp: -960 }, uci: ['a1d1', 'd8d1', 'g1f2', 'd1d2'] };
    expect(classify(-900, -960, false)).toBe('excellent');
    expect(judgeMove(fen, best, played, 'a1d1')).toBe('blunder');
  });
  it('explica la valoració en paraules i des del teu punt de vista', () => {
    expect(evalPhrase({ cp: 10 }, true)).toBe('La posició està igualada.');
    expect(evalPhrase({ cp: 200 }, true, 'w')).toBe('Tu vas clarament millor.');
    expect(evalPhrase({ cp: 200 }, false, 'w')).toBe('El rival va clarament millor.');
    expect(evalPhrase({ mate: 2 }, true, 'w')).toBe('Tens mat en 2.');
  });
});

describe('explicacions basades en variants', () => {
  it('explica que una jugada permet mat', () => {
    // 1.f3 e5 2.g4?? — Black to move, Qh4#.
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2';
    expect(explainRefutation(fen, ['d8h4'], 'w')).toMatch(/mat/);
  });
  it('explica una pèrdua de material', () => {
    // Qxf7+?? Kxf7: White gives the queen for a pawn.
    const fen = 'r1bqkbnr/pppp1Qpp/2n5/4p3/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 0 3';
    expect(explainRefutation(fen, ['e8f7', 'g1f3'], 'w')).toMatch(/perds material \(dama\)/);
  });
  it('compta el material on la variant s’assenta, no a mig intercanvi', () => {
    const g = new Chess();
    for (const m of ['d4', 'Nf6', 'c4', 'c6', 'Nc3', 'd5', 'Nf3', 'g6', 'Bf4', 'dxc4', 'e3', 'b5', 'Bd3']) g.move(m);
    expect(explainRefutation(g.fen(), ['c4d3', 'h2h4', 'f8g7', 'f4b8', 'h8b8'], 'w')).toMatch(/perds material \(alfil\)/);
  });
  it('proposa una jugada i en diu el motiu', () => {
    const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    expect(explainBest(fen, ['h5f7'], 'w')).toMatch(/^Dxf7#: /);
  });
  it('detecta l’amenaça del rival amb la posició en què torna a jugar', () => {
    // After 3.Qh5 with Black to move, null-move view: White threatens Qxf7#.
    const nullFen = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 3 4';
    const threat = explainThreat(nullFen, ['h5f7'], 'b');
    expect(threat?.text).toMatch(/^El rival amenaça mat amb Dxf7#/);
    expect(threat?.kind).toBe('mate');
    expect(threat?.move.to).toBe('f7');
    expect(explainThreat(nullFen, ['a2a3'])).toBeNull();
  });
});

describe('per què una jugada és bona', () => {
  const generic = /no totes les bones jugades|Manté la posició sòlida|marca el ritme\.$/;
  it('justifica el desenvolupament amb el cas concret', () => {
    const text = explainGood('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', ['g1f3', 'b8c6'], 'w');
    expect(text[0]).toMatch(/^Cf3: ataca el peó d’e5/);
    expect(text.join(' ')).toContain('Per què t’ajuda: ara el rival ha de gastar la jugada salvant el peó d’e5 del rival');
  });
  it('diu quina amenaça concreta evita', () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
    const threat = new Chess(fen.replace(' b ', ' w ')).move('Qxf7#');
    const text = explainGood(fen, ['g7g6', 'h5f3'], 'b', threat);
    expect(text.join(' ')).toContain('el rival tenia preparat Dxf7#, que era escac i mat');
  });
  it('una jugada de rei tranquil·la s’explica amb fets d’aquesta posició, no amb frases generals', () => {
    // Rei blanc a h4 a la vora, torre negra a la columna g: Rg3 guanya espai i s’acosta als peons.
    const fen = '6r1/5k2/8/5p2/5P1K/8/6P1/8 w - - 0 40';
    for (const pv of [['h4h3', 'g8g4'], ['h4h5', 'g8g4', 'h5h6']]) {
      const text = explainGood(fen, pv, 'w');
      expect(text.length).toBeGreaterThanOrEqual(2);
      expect(text.join(' ')).not.toMatch(generic);
    }
  });
  it('compara amb una altra jugada de la mateixa peça que hauria estat un error', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
    const text = explainGood(fen, ['d1d8'], 'w', null, ['d1d2', 'g8f8']);
    expect(text.join(' ')).toContain('Per què aquesta i no Td2: Td2 deixava escapar el mat.');
    expect(text[0]).toBe('Td8#: escac i mat.');
  });
});

describe('«No entenc el perill»', () => {
  it('explica una amenaça de mat i com evitar-la', () => {
    // Negres a moure, però mirem què faria el rival (blanques) si passéssim.
    const nf = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 3 3';
    const d = explainDanger(nf, ['h5f7'], 'b')!;
    expect(d.text[0]).toContain('Dxf7#');
    expect(d.text[0]).toContain('escac i mat');
    expect(d.text[1]).toMatch(/^Per evitar-ho/);
    expect(d.moves).toHaveLength(1);
  });
  it('explica per què es perd una peça sense defensa', () => {
    const nf = '4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1';
    const d = explainDanger(nf, ['d1d5'], 'b')!;
    expect(d.text[0]).toBe('Si ara no fas res, la torre de d1 del rival captura el teu cavall de d5.');
    expect(d.text[1]).toContain('no té cap defensa');
    expect(d.text.at(-1)).toContain('posa una peça al mig');
  });
});

describe('mat del costat bo', () => {
  // Dama i rei contra rei i tres peons: només les blanques poden fer mat.
  const fen = '7k/ppp5/6K1/8/8/8/8/3Q4 w - - 0 1';
  it('un mat més lent no és un error', () => {
    const best = { score: { mate: 1 }, uci: ['d1d8'] };
    const played = { score: { mate: 2 }, uci: ['d1d7', 'a7a6', 'd7h7'] };
    expect(judgeMove(fen, best, played, 'd1d7')).toBe('good');
    expect(judgeMove(fen, best, { score: { mate: 6 }, uci: ['d1d2'] }, 'd1d2')).toBe('inaccuracy');
  });
  it('si la línia acaba amb el teu mat, no diu que el rival fa mat', () => {
    const after = new Chess(fen); after.move('Qd7');
    const text = explainRefutation(after.fen(), ['a7a6', 'd7h7'], 'w');
    expect(text).not.toMatch(/rival pot fer mat|rival fa mat/);
    expect(text).toContain('Encara tens mat');
  });
});

describe('jugada tranquil·la: diu per què és bona', () => {
  it('explica que l’alfil fugia d’un peó que el faria fora, i anomena les altres bones', () => {
    const text = explainGood('4k3/6p1/8/5B2/8/8/8/4K3 w - - 0 1', ['f5c2'], 'w', null, { equal: ['f5h3'] }).join(' ');
    expect(text).toContain('g6');
    expect(text).toContain('Ac2 i Ah3 eren igual de bones');
    expect(text).not.toContain('no fa malbé res');
  });
});

describe('jugada millor: la compara amb la que has fet', () => {
  it('Ab5 en lloc d’Ae2: les dues treuen l’alfil, però Ab5 clava el cavall', () => {
    const fen = '3rkb1r/ppp2ppp/2n1b3/4n3/4N3/6B1/PPP2PPP/RN2KB1R w KQk - 0 1';
    const text = explainBest(fen, ['f1b5', 'e6d7', 'b1c3', 'a7a6'], 'w', undefined, {
      line: { multipv: 1, depth: 10, score: { cp: 10 }, uci: ['f1e2', 'f8b4', 'c2c3'] },
      best: { multipv: 1, depth: 10, score: { cp: 60 }, uci: ['f1b5'] },
    });
    expect(text).toContain('Com Ae2, Ab5 treu l’alfil al joc.');
    expect(text).toContain('Però a més clava el cavall de c6 del rival contra el rei');
    expect(text).toContain('Ae2 també és jugable');
  });
});
