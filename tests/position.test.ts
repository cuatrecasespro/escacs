import { describe, it, expect } from 'vitest';
import { Chess } from 'chess.js';
import { features, goalOf, holes, isOutpost, reasonText, reasons, structure } from '../src/position';

const kinds = (m: Parameters<typeof reasons>[0], o = {}) => reasons(m, o).map((r) => r.kind);

describe('estructura i caselles', () => {
  it('detecta peons aïllats i passats', () => {
    const b = new Chess('4k3/pp3ppp/8/3p4/8/8/PP3PPP/4K3 w - - 0 1');
    const s = structure(b, 'b');
    expect(s.isolated).toContain('d5');
    expect(s.passed).toContain('d5');
    expect(structure(b, 'w').passed).toEqual([]);
  });
  it('reconeix una casella forta per al cavall', () => {
    const b = new Chess('4k3/pp3ppp/3p4/3N4/4P3/8/PP3PPP/4K3 w - - 0 1');
    expect(isOutpost(b, 'd5', 'w')).toBe(true);
    const withC = new Chess('4k3/pp3ppp/2pp4/3N4/4P3/8/PP3PPP/4K3 w - - 0 1');
    expect(isOutpost(withC, 'd5', 'w')).toBe(false);
  });
  it('troba un forat ocupat pel rival', () => {
    // Els peons blancs de c i e ja han avançat: d3 no es pot defensar amb peons i hi ha un cavall negre.
    const b = new Chess('4k3/8/8/8/2P1P3/3n4/8/4K3 w - - 0 1');
    expect(holes(b, 'w')).toContain('d3');
  });
  it('explica els trets des del punt de vista de l’alumne', () => {
    const texts = features('4k3/pp3ppp/8/3p4/8/8/PP3PPP/4K3 w - - 0 1', 'w').map((f) => f.text);
    expect(texts).toContain('El peó de d5 del rival està aïllat: cap altre peó el pot defensar.');
    expect(texts).toContain('El peó de d5 del rival és passat: només el poden aturar les peces.');
  });
});

describe('què fa una jugada', () => {
  it('desenvolupar i controlar el centre', () => {
    const m = new Chess().move('Nf3');
    expect(kinds(m)).toEqual(expect.arrayContaining(['develop', 'centre']));
    expect(reasonText(reasons(m))).toBe('Treu el cavall al joc. Controla el centre (d4, e5).');
  });
  it('enrocar', () => {
    expect(kinds(new Chess('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1').move('O-O'))[0]).toBe('castle');
  });
  it('obrir línia i preparar una captura', () => {
    const b = new Chess('rnbqkb1r/ppp1pppp/5n2/8/2pP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 2 4');
    const e4 = b.move('e4');
    const next = new Chess('rnbqkb1r/ppp1pppp/5n2/8/2pPP3/2N5/PP3PPP/R1BQKBNR w KQkq - 1 5').move('Bxc4');
    const r = reasons(e4, { next });
    expect(r.map((x) => x.text)).toEqual(expect.arrayContaining(['Prepara Axc4.', 'Obre línia per a l’alfil de f1.', 'Ocupa el centre amb el peó d’e4.']));
  });
  it('atacar una peça sense defensa, amb referència personal', () => {
    // El cavall va a e5 i ataca el peó de f7? No: ataca l’alfil indefens de d7.
    const b = new Chess('r2qkb1r/pppb1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 5');
    const m = b.move('Nxe5');
    expect(reasons(m, { you: 'b' }).map((x) => x.text)).toEqual(expect.arrayContaining(['Captura el teu peó d’e5.']));
  });
  it('avisa de les debilitats que crea', () => {
    const b = new Chess('4k3/8/8/8/8/8/PPP2PPP/4K3 w - - 0 1');
    const m = b.move('c4');
    expect(reasons(m).some((r) => r.kind === 'weak')).toBe(false);
    const b2 = new Chess('6k1/8/8/8/8/8/5PPP/6K1 w - - 0 1');
    expect(reasons(b2.move('g4')).map((r) => r.text)).toContain('Però afebleix els peons que protegeixen el rei.');
    expect(reasonText(reasons(new Chess('6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 1').move('g4')))).toBe('Controla f5 i h5. Però afebleix els peons que protegeixen el rei.');
    expect(reasonText(reasons(new Chess('6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 1').move('h3')))).toBe('Afebleix els peons que protegeixen el rei.');
  });
});

describe('referències des del punt de vista de l’alumne', () => {
  it('diu «del rival» quan reforça una peça del rival', () => {
    const m = new Chess('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3').move('Nge7');
    expect(reasonText(reasons(m, { you: 'w' }))).toContain('Reforça l’alfil de c8 del rival.');
  });
});

describe('objectiu d’un pla', () => {
  it('anomena el material guanyat i diu per què', () => {
    const m = new Chess('rnbqkb1r/ppp1pppp/5n2/8/2pPP3/2N5/PP3PPP/R1BQKBNR w KQkq - 1 5').move('Bxc4');
    const g = goalOf(m.before, [m], 'w', 'w');
    expect(g?.title).toBe('Guanyar el peó de c4 del rival');
    expect(g?.why).toMatch(/sense defensa/);
  });
  it('anomena l’ocupació d’una columna', () => {
    const m = new Chess('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1').move('Rd1');
    expect(goalOf(m.before, [m], 'w')?.title).toBe('Prendre la columna d');
  });
  it('anomena el desenvolupament i l’enroc', () => {
    const b = new Chess('rnbqk2r/pppp1ppp/5n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4');
    const m = b.move('O-O');
    expect(goalOf(m.before, [m], 'w')?.kind).toBe('develop');
  });
});
