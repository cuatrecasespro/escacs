/*
 * How the coach talks at each level: how often it stops you, how much the hints
 * give away, how many options a question has and how deep the explanations go.
 * The rival's strength is in `LEVELS` (play.ts); this is the other half.
 */
import type { Quality } from './analysis';

export interface CoachStyle {
  /** What the learner can expect, said at the start of the game. */
  intro: string;
  /** Slips that stop the game for a question (when «Atura’m als errors» is on). */
  stopOn: Quality[];
  /** On an inaccuracy, offer «Ensenya-me-la / Segueix»; otherwise just a short note. */
  askOnInaccuracy: boolean;
  /** Attempts before the coach shows the answer. */
  tries: number;
  /** After a wrong attempt: a concrete tip on where to look, or just «try again». */
  retryTip: boolean;
  /** Hints name the piece and the square (concrete) or only say what to look for (general). */
  hint: 'concrete' | 'general';
  /** How often a question comes when there is nothing to find (trick question). */
  trick: number;
  /** Wrong options in «find the move» questions. */
  decoys: number;
  /** Moves shown in a variation. */
  plies: number;
  /** Paragraphs in an explanation. */
  paragraphs: number;
  /** Say who is better (and by how much) after a mistake. */
  evaluation: boolean;
  /** Also explain merely good moves (not just the best ones). */
  explainGood: boolean;
  /** The second hint highlights the piece on the board (otherwise it only names the kind of piece). */
  markHint: boolean;
}

export const COACH: CoachStyle[] = [
  {
    intro: 'Anirem a poc a poc: t’aturaré quan una jugada et pugui costar cara, et donaré pistes clares i explicacions curtes.',
    stopOn: ['mistake', 'blunder'], askOnInaccuracy: false, tries: 3, retryTip: true, hint: 'concrete',
    trick: 0.15, decoys: 1, plies: 2, paragraphs: 2, evaluation: false, explainGood: true, markHint: true,
  },
  {
    intro: 'Miraré cada jugada, et faré preguntes i t’explicaré els plans.',
    stopOn: ['mistake', 'blunder'], askOnInaccuracy: true, tries: 2, retryTip: true, hint: 'concrete',
    trick: 0.25, decoys: 2, plies: 4, paragraphs: 3, evaluation: true, explainGood: true, markHint: true,
  },
  {
    intro: 'Les preguntes tindran més opcions i les pistes seran més generals: t’hauràs d’esforçar a veure-ho tu.',
    stopOn: ['mistake', 'blunder'], askOnInaccuracy: true, tries: 2, retryTip: false, hint: 'general',
    trick: 0.3, decoys: 3, plies: 4, paragraphs: 4, evaluation: true, explainGood: true, markHint: true,
  },
  {
    intro: 'Gairebé no t’interrompré: només t’aturaré en els errors greus. Tindràs un sol intent, pistes generals i explicacions amb variants llargues.',
    stopOn: ['blunder'], askOnInaccuracy: true, tries: 1, retryTip: false, hint: 'general',
    trick: 0.35, decoys: 3, plies: 6, paragraphs: 4, evaluation: true, explainGood: false, markHint: false,
  },
];

export const coachFor = (level: number): CoachStyle => COACH[Math.max(0, Math.min(COACH.length - 1, level))]!;

/** Keeps an explanation as long as the level asks for. */
export function trimText(text: string | string[], style: CoachStyle): string | string[] {
  if (!Array.isArray(text)) return text;
  return text.slice(0, style.paragraphs);
}

/**
 * Advice already given in this game is not repeated. The first line (what this move does) always
 * stays; in the rest, every sentence already said (same words, other squares or counts) is dropped.
 */
export function freshLines(lines: string[], told: Set<string>): string[] {
  const key = (t: string) => t.toLowerCase()
    .replace(/\b(?:[rdtac]?[a-h]?[1-8]?x?[a-h][1-8][+#]?|o-o(?:-o)?)\b/g, '#')
    .replace(/\b(?:\d+|una?|dues|dos|tres|quatre|cinc|sis|set|vuit|cap)\b/g, '#')
    .replace(/[^\p{L}#]+/gu, ' ').trim();
  const out: string[] = [];
  lines.forEach((line, i) => {
    const sentences = line.match(/[^.!?]+[.!?]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [line];
    const keep = i === 0 ? sentences : sentences.filter((x) => !told.has(key(x)));
    for (const x of sentences) told.add(key(x));
    if (keep.length) out.push(keep.join(' '));
  });
  return out;
}
