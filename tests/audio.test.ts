import { it, expect } from 'vitest';
import { chooseVoice, speechText } from '../src/audio';

it('never substitutes Spanish or English for Catalan', () => {
  expect(chooseVoice([{ lang: 'es-ES' }, { lang: 'en-US' }])).toBeUndefined();
});

it('prefers a local Catalan voice', () => {
  const voices = [{ lang: 'ca-ES', localService: false }, { lang: 'ca-ES', localService: true }];
  expect(chooseVoice(voices)).toBe(voices[1]);
});

it('llegeix la notació com a paraules', () => {
  expect(speechText('He jugat Cxf7+.')).toBe('He jugat cavall per efa set escac.');
  expect(speechText('Millor era Dh5#')).toBe('Millor era dama hac cinc escac i mat');
  expect(speechText('Continuació: exd5 Txe1')).toBe('Continuació: peó e per de cinc torre per e u');
  expect(speechText('Enroca amb O-O.')).toBe('Enroca amb enroc curt.');
  expect(speechText('La casella e4 és clau.')).toBe('La casella e quatre és clau.');
  expect(speechText('★ La millor')).toBe('La millor');
  // Les caselles es lletregen: no «dues hores» ni «tres grams».
  expect(speechText('Th2 i Ag3')).toBe('torre hac dos i alfil ge tres');
  expect(speechText('l’alfil d’e7')).toBe('l’alfil d’e set');
});
