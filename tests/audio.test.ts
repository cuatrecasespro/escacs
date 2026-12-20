import { it, expect } from 'vitest';
import { chooseVoice, pieces, speechText } from '../src/audio';

it('never substitutes Spanish or English for Catalan', () => {
  expect(chooseVoice([{ lang: 'es-ES' }, { lang: 'en-US' }])).toBeUndefined();
});

it('prefers a local Catalan voice', () => {
  const voices = [{ lang: 'ca-ES', localService: false }, { lang: 'ca-ES', localService: true }];
  expect(chooseVoice(voices)).toBe(voices[1]);
});

it('llegeix la notació com a paraules', () => {
  expect(speechText('He jugat Cxf7+.')).toBe('He jugat cavall per F set escac.');
  expect(speechText('fxg3')).toBe('peó F per G tres');
  expect(speechText('Millor era Dh5#')).toBe('Millor era dama H cinc escac i mat');
  expect(speechText('Continuació: exd5 Txe1')).toBe('Continuació: peó E per D cinc; torre per E u');
  expect(speechText('Enroca amb O-O.')).toBe('Enroca amb enroc curt.');
  expect(speechText('La casella e4 és clau.')).toBe('La casella E quatre és clau.');
  expect(speechText('★ La millor')).toBe('La millor');
  // Les caselles es lletregen: no «dues hores» ni «tres grams».
  expect(speechText('Th2 i Ag3')).toBe('torre H dos i alfil G tres');
  expect(speechText('l’alfil d’e7')).toBe('l’alfil de E set');
  expect(speechText('el teu peó d’e6')).toBe('el teu peó de E sis');
});

it('la veu respecta punts, comes i paràgrafs', () => {
  expect(speechText('Porta a mat: a3 Rh7 Dh1#.')).toBe('Porta a mat: A tres; rei H set; dama H u escac i mat.');
  expect(speechText('Miro què vol el rival…')).toBe('Miro kè bòl el rival.');
  // «que», «què», «qui», «aquesta» amb so de k; «vols», no «volums».
  expect(speechText('Què vols? Saps que aquesta és la casella que ataca? Quina?')).toBe('Kè bòls? Saps ke akesta és la casella ke ataca? Kina?');
  expect(speechText('Una pregunta qüestionable')).toBe('Una pregunta qüestionable');
  expect(speechText('Comencem!')).toBe('Comensèm!');
  expect(speechText('c5 Axc6')).toBe('sé cinc; alfil per sé sis');
  expect(speechText('ja tens 1 peça menor en joc; mat en 2 jugades')).toBe('ja tens una peça menor en joc; mat en dues jugades');
  expect(speechText('Què vol el rival amb Cb4?')).toBe('Kè bòl el rival amb cavall B quatre?');
  expect(speechText('Vol guanyar volum')).toBe('Bòl guanyar volum');
  expect(speechText('Ce7 b5')).toBe('cavall E set; B cinc');
  expect(speechText('Per què t’ajuda: vols veure-la?')).toBe('Per kè tajuda: bòls veure-la?');
  // Un respir curt entre «peó» i la lletra, sense coma.
  // Sense pauses dins la jugada; una mini pausa entre jugades enumerades.
  expect(pieces(speechText('Te1+ Rf8 b5'))).toEqual([{ text: 'torre E u escac;', pause: 280 }, { text: 'rei F vuit;', pause: 280 }, { text: 'B cinc', pause: 800 }]);
  expect(speechText('Exacte!\nTenies raó, era la dama.')).toBe('Exacte!\nTenies raó, era la dama.');
  expect(pieces('Exacte!\nTenies raó, era la dama. Juga-la.')).toEqual([
    { text: 'Exacte!', pause: 800 },
    { text: 'Tenies raó,', pause: 300 },
    { text: 'era la dama.', pause: 550 },
    { text: 'Juga-la.', pause: 800 },
  ]);
});
