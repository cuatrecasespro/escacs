import { describe, it, expect } from 'vitest';
import { Chess } from 'chess.js';
import { explainThreat } from '../src/analysis';
import { dangerQuiz, firstPerson, rivalIdeaQuiz } from '../src/questions';

const seeded = () => { let x = 7; return () => ((x = (x * 9301 + 49297) % 233280) / 233280); };

describe('pregunta sobre la idea del rival', () => {
  it('amb una amenaça de mat, l’opció correcta és el mat i les altres són falses', () => {
    // Juga l’alumne amb negres; el rival (blanques) acaba de jugar 3.Dh5.
    const b = new Chess('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3');
    const move = b.move('Qh5');
    const nullFen = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 3 3';
    const threat = explainThreat(nullFen, ['h5f7'], 'b');
    const q = rivalIdeaQuiz(move, 'b', threat, null, seeded())!;
    expect(q.prompt).toBe('Què vol el rival amb Dh5?');
    expect(q.options.filter((o) => o.correct).map((o) => o.label)).toEqual(['Vol fer-me mat']);
    expect(q.options).toHaveLength(3);
    expect(q.options.filter((o) => !o.correct).map((o) => o.label)).not.toContain('Vol fer-me mat');
    expect(q.answer).toMatch(/^El rival amenaça mat amb Dxf7#/);
  });
  it('sense amenaça, pregunta per la raó posicional de la jugada', () => {
    const move = new Chess().move('Nf3');
    const q = rivalIdeaQuiz(move, 'b', null, null, seeded())!;
    expect(q.options.find((o) => o.correct)?.label).toBe('Treu el cavall al joc');
    expect(q.options.map((o) => o.label)).not.toContain('Treu una peça al joc');
  });
  it('quan impedeix una jugada de l’alumne, ho pregunta', () => {
    const move = new Chess().move('e4');
    const mine = new Chess('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1').move('d5');
    const q = rivalIdeaQuiz(move, 'b', null, mine, seeded())!;
    expect(q.options.find((o) => o.correct)?.label).toBe('Impedeix la meva jugada d5');
  });
});

describe('pregunta de seguretat abans de moure', () => {
  it('no pregunta si no hi ha res en perill', () => {
    expect(dangerQuiz(new Chess().fen(), 'w')).toBeNull();
  });
  it('pregunta quan una peça pròpia està penjada', () => {
    // La dama blanca d’h5 és atacada pel cavall de f6.
    const q = dangerQuiz('rnbqkb1r/pppp1ppp/5n2/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3', 'w', seeded())!;
    const right = q.options.filter((o) => o.correct).map((o) => o.label);
    expect(right).toContain('Sí: la meva dama d’h5 està en perill');
    expect(q.options.find((o) => o.label === 'No, tot està tranquil')?.correct).toBe(false);
    expect(q.answer).toMatch(/La teva dama d’h5 està atacada/);
  });
});

describe('les respostes parlen en primera persona', () => {
  it('les peces de l’aprenent són «meves»', () => {
    expect(firstPerson('Sí: la teva torre de d8 està en perill')).toBe('Sí: la meva torre de d8 està en perill');
    expect(firstPerson('Sí: el teu peó d’a7 està en perill')).toBe('Sí: el meu peó d’a7 està en perill');
    expect(firstPerson('Ataca els teus peons i les teves torres')).toBe('Ataca els meus peons i les meves torres');
    expect(firstPerson('Suma una peça a l’atac contra el rei teu')).toBe('Suma una peça a l’atac contra el meu rei');
    expect(firstPerson('Ataca l’alfil de c8 del rival')).toBe('Ataca l’alfil de c8 del rival');
  });
  it('cap opció d’una pregunta no diu «teu» ni «teva»', () => {
    const q = dangerQuiz('rnbqkb1r/pppp1ppp/5n2/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3', 'w', seeded())!;
    for (const o of q.options) expect(o.label).not.toMatch(/\bte(u|va|us|ves)\b/);
  });
});
