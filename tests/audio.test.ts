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
  expect(speechText('He jugat Cxf7+.')).toBe('He jugat cavall per f7 escac.');
  expect(speechText('Millor era Dh5#')).toBe('Millor era dama h5 escac i mat');
  expect(speechText('Continuació: exd5 Txe1')).toBe('Continuació: peó e per d5 torre per e1');
  expect(speechText('Enroca amb O-O.')).toBe('Enroca amb enroc curt.');
  expect(speechText('La casella e4 és clau.')).toBe('La casella e4 és clau.');
  expect(speechText('★ La millor')).toBe('La millor');
});
