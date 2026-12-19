type Voice = { lang: string; localService?: boolean };

export function chooseVoice<T extends Voice>(voices: T[]): T | undefined {
  const ranked = voices.filter((v) => /^ca(?:[-_]|$)/i.test(v.lang));
  return ranked.find((v) => v.localService) || ranked[0];
}

const NAMES: Record<string, string> = { R: 'rei', D: 'dama', T: 'torre', A: 'alfil', C: 'cavall' };
/** Letter names, so the voice doesn't read «h2» as «2 hores» or «g3» as «3 grams». */
const FILE: Record<string, string> = { a: 'a', b: 'be', c: 'ce', d: 'de', e: 'e', f: 'efa', g: 'ge', h: 'hac' };
const RANK = ['', 'u', 'dos', 'tres', 'quatre', 'cinc', 'sis', 'set', 'vuit'];
const square = (sq: string) => `${FILE[sq[0]!]} ${RANK[Number(sq[1])]}`;
const SAN = String.raw`\b(?:O-O(?:-O)?|[RDTAC]?[a-h]?[1-8]?x?[a-h][1-8](?:=[DTAC])?[+#]?)`;
const origin = (from: string) => from.split('').map((c) => (/[a-h]/.test(c) ? FILE[c] : RANK[Number(c)])).join(' ');

/** Makes Catalan chess notation speakable: «Cxf7+» → «cavall per efa set, escac». */
export function speechText(text: string): string {
  return text
    // A line of moves («a3 Rh7 Dh1#») is read as a list, with a short pause between moves.
    .replace(new RegExp(`(${SAN})[ ]+(?=(?:${SAN})(?=[\\s.,;:)!?]|$))`, 'g'), '$1, ')
    .replace(/\bO-O-O\b/g, 'enroc llarg')
    .replace(/\bO-O\b/g, 'enroc curt')
    .replace(/\b([RDTAC])?([a-h]?[1-8]?)(x?)([a-h][1-8])(?:=([DTAC]))?([+#])?(?=[\s.,;:)!?]|$)/g,
      (all, piece: string | undefined, from: string, take: string, to: string, promo: string | undefined, check: string | undefined) => {
        if (!piece && !take && !promo && !check && !from) return all; // a plain square: spelled below
        const words = [piece ? NAMES[piece] : from ? `peó ${origin(from)}` : 'peó'];
        if (piece && from) words.push(origin(from));
        words.push(take ? `per ${square(to)}` : square(to));
        if (promo) words.push(`corona ${NAMES[promo]}`);
        if (check) words.push(check === '#' ? 'escac i mat' : 'escac');
        return words.join(' ');
      })
    .replace(/\b([a-h][1-8])\b/g, (sq) => square(sq))
    .replace(/[★☆●○✓]+/g, '')
    .replace(/…/g, '.')
    .replace(/\?\?|\?!/g, ' ')
    // Keep paragraph breaks (they are pauses); tidy spaces within a line.
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n+ */g, '\n')
    .replace(/ ([.,;:!?])/g, '$1')
    .trim();
}

let request = 0;
let active: SpeechSynthesisUtterance | undefined;
let player: HTMLAudioElement | undefined;
/** Messages are read one after another, never cut: the queue and how many are waiting or playing. */
let queue: Promise<void> = Promise.resolve();
let pending = 0;
let finish: (() => void) | undefined;

/** Still reading (or about to): the rival waits for the voice to finish. */
export const speaking = () => pending > 0;

export function stop() {
  request++;
  if (active) globalThis.speechSynthesis?.cancel();
  active = undefined;
  if (player) player.pause();
  player = undefined;
  finish?.();
}

/** Reads now, cutting whatever was being read (the 🔊 button). */
export function speak(text: string): Promise<string | void> {
  stop();
  return enqueue(text);
}

/** Reads after whatever is being read (automatic reading of new messages). */
export function enqueue(text: string): Promise<string | void> {
  if (!text) return Promise.resolve();
  const token = request;
  pending++;
  let error: string | void;
  const run = queue.then(async () => { if (token === request) error = await play(text, token); }).finally(() => { pending--; });
  queue = run.catch(() => {});
  return run.then(() => error);
}

/** Pauses (ms) after a comma-like stop, a sentence and a paragraph: some voices barely pause on their own. */
const PAUSE = { comma: 180, sentence: 380, paragraph: 750 };

/** Splits a text into short pieces, each followed by the pause its punctuation asks for. */
export function pieces(text: string): { text: string; pause: number }[] {
  const out: { text: string; pause: number }[] = [];
  for (const para of text.split(/\n+/).map((p) => p.trim()).filter(Boolean)) {
    const parts = para.match(/[^.!?;:,]+(?:[.!?;:,]+|$)/g) ?? [para];
    for (const p of parts) {
      const t = p.trim();
      if (!t) continue;
      const end = t.slice(-1);
      out.push({ text: t, pause: /[.!?]/.test(end) ? PAUSE.sentence : /[,;:]/.test(end) ? PAUSE.comma : PAUSE.comma });
    }
    if (out.length) out[out.length - 1]!.pause = PAUSE.paragraph;
  }
  return out;
}

/** Plays one text, piece by piece with real pauses; resolves when it has finished (or was stopped). */
async function play(text: string, token: number): Promise<string | void> {
  for (const p of pieces(text)) {
    if (token !== request) return;
    const error = await playOne(p.text, token);
    if (error) return error;
    if (token !== request) return;
    await new Promise((r) => setTimeout(r, p.pause));
  }
}

function playOne(text: string, token: number): Promise<string | void> {
  return new Promise((resolve) => {
    let done = false;
    const end = (e?: string) => { if (done) return; done = true; finish = undefined; clearTimeout(guard); resolve(e); };
    finish = () => end();
    // Some browsers never fire «end»: never block the game for longer than the text could take.
    const guard = setTimeout(() => end(), 4000 + text.length * 110);
    const system = globalThis.speechSynthesis;
    const local = chooseVoice(system?.getVoices().filter((v) => v.localService) || []);
    if (local) {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ca-ES';
      u.voice = local;
      u.rate = 0.92;
      u.onend = () => end();
      u.onerror = () => end();
      active = u;
      system.speak(u);
      return;
    }
    void (async () => {
      try {
        const library = await import('./voice-fallback');
        if (token !== request) return end();
        const audio = await library.renderVoice(text);
        if (token !== request) return end();
        player = audio;
        audio.onended = () => end();
        audio.onerror = () => end();
        await audio.play();
      } catch {
        end(token === request ? 'No s’ha pogut reproduir la veu catalana.' : undefined);
      }
    })();
  });
}
