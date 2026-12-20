type Voice = { lang: string; localService?: boolean };

export function chooseVoice<T extends Voice>(voices: T[]): T | undefined {
  const ranked = voices.filter((v) => /^ca(?:[-_]|$)/i.test(v.lang));
  return ranked.find((v) => v.localService) || ranked[0];
}

const NAMES: Record<string, string> = { R: 'rei', D: 'dama', T: 'torre', A: 'alfil', C: 'cavall' };
/** Letter names, so the voice doesn't read «h2» as «2 hores» or «g3» as «3 grams». */
// Columns as capital letters: the voice says the letter's name («h2» isn't «2 hores»).
const FILE = (f: string) => f.toUpperCase();
const RANK = ['', 'u', 'dos', 'tres', 'quatre', 'cinc', 'sis', 'set', 'vuit'];
const square = (sq: string) => `${FILE(sq[0]!)} ${RANK[Number(sq[1])]}`;
const SAN = String.raw`\b(?:O-O(?:-O)?|[RDTAC]?[a-h]?[1-8]?x?[a-h][1-8](?:=[DTAC])?[+#]?)`;
const origin = (from: string) => from.split('').map((c) => (/[a-h]/.test(c) ? FILE(c) : RANK[Number(c)])).join(' ');

/** Makes Catalan chess notation speakable: «Cxf7+» → «cavall per efa set, escac». */
export function speechText(text: string): string {
  return text
    // A line of moves («Te1+ Rf8 b5 Cb8») gets a mini pause between moves («;», see `pieces`).
    .replace(new RegExp(`(${SAN})[ ]+(?=(?:${SAN})(?=[\\s.,;:)!?]|$))`, 'g'), '$1; ')
    // «d’e6» ran together into «dè»: say the article in full before a square («de E, sis»).
    .replace(/\b([dD])[’']([a-h][1-8])\b/g, '$1e $2')
    .replace(/\b([lL])[’']([a-h][1-8])\b/g, '$1a $2')
    // A digit before a feminine noun: «1 peça» → «una peça», «2 jugades» → «dues jugades» (the voice said «u»).
    .replace(/\b1 (?=(?:peça|jugada|casella|torre|dama|amenaça|vegada|opció|línia|columna|fila)\b)/g, 'una ')
    .replace(/\b2 (?=(?:peces|jugades|caselles|torres|dames|amenaces|vegades|opcions|línies|columnes|files)\b)/g, 'dues ')
    .replace(/\bO-O-O\b/g, 'enroc llarg')
    .replace(/\bO-O\b/g, 'enroc curt')
    .replace(/\b([RDTAC])?([a-h]?[1-8]?)(x?)([a-h][1-8])(?:=([DTAC]))?([+#])?(?=[\s.,;:)!?]|$)/g,
      (all, piece: string | undefined, from: string, take: string, to: string, promo: string | undefined, check: string | undefined) => {
        if (!piece && !take && !promo && !check && !from) return all; // a plain square: spelled below
        const words = [piece ? NAMES[piece] : 'peó'];
        if (from) words.push(origin(from));
        words.push(take ? `per ${square(to)}` : square(to));
        if (promo) words.push(`corona ${NAMES[promo]}`);
        if (check) words.push(check === '#' ? 'escac i mat' : 'escac');
        return words.join(' ');
      })
    .replace(/\b([a-h][1-8])\b/g, (sq) => square(sq))
    // Some Catalan voices say «qüe» for «que»/«què»: spell it as it sounds. (They also read «vol(s)» as
    // «volum(s)» and spell «bòl» letter by letter: the coach's texts avoid the word instead.)
    .replace(/Qu(?=[eèéiíï])/g, 'K')
    .replace(/qu(?=[eèéiíï])/g, 'k')
    // An elided pronoun read on its own («te ajuda»): join it to the verb.
    .replace(/\b([tTmMsS])[’'](?=[aeiouàèéíòóúh])/g, '$1')
    .replace(/\b(C|c)omencem\b/g, '$1omensèm')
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

/** The browser accepted text but didn't start talking (iPad before a tap, for example). */
let blocked = false;
/** The voice has talked at least once: the browser has let it. */
let unlocked = false;
/** The message dropped because the voice was still locked: read on the next tap. */
let missed: string | undefined;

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
const PAUSE = { breath: 120, comma: 300, move: 280, sentence: 550, paragraph: 800 };

/** Splits a text into short pieces, each followed by the pause its punctuation asks for. */
export function pieces(text: string): { text: string; pause: number }[] {
  const out: { text: string; pause: number }[] = [];
  for (const para of text.split(/\n+/).map((p) => p.trim()).filter(Boolean)) {
    const parts = para.match(/[^.!?;:,¦]+(?:[.!?;:,¦]+|$)/g) ?? [para];
    for (const p of parts) {
      const end = p.trim().slice(-1);
      // «¸» = a comma inside a move: the voice's own light pause, without cutting the utterance.
      const t = p.replace(/¦/g, '').replace(/¸/g, ',').trim();
      if (!t) continue;
      out.push({ text: t, pause: end === '¦' ? PAUSE.breath : end === ';' ? PAUSE.move : /[.!?]/.test(end) ? PAUSE.sentence : PAUSE.comma });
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
    // The voice didn't start: drop this message and the queued ones, so the game never waits for silence.
    if (blocked) { missed = text; request++; return; }
    if (token !== request) return;
    await new Promise((r) => setTimeout(r, p.pause));
  }
}

function playOne(text: string, token: number): Promise<string | void> {
  return new Promise((resolve) => {
    let done = false;
    const end = (e?: string) => { if (done) return; done = true; finish = undefined; clearTimeout(guard); resolve(e); };
    finish = () => end();
    blocked = false;
    // Some browsers never fire «end»: never block the game for longer than the text could take.
    let guard = setTimeout(() => end(), 4000 + text.length * 110);
    const system = globalThis.speechSynthesis;
    const local = chooseVoice(system?.getVoices().filter((v) => v.localService) || []);
    if (local) {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ca-ES';
      u.voice = local;
      u.rate = 0.92;
      // If it doesn't even start within 1.5 s, it won't: give up on this one right away.
      let started = false;
      const startGuard = setTimeout(() => { if (!started) { blocked = true; end(); } }, 1500);
      u.onstart = () => { started = true; unlocked = true; missed = undefined; clearTimeout(startGuard); };
      u.onend = () => { clearTimeout(startGuard); end(); };
      u.onerror = () => { clearTimeout(startGuard); end(); };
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
        // Rendering can be slow: the time limit counts from when it starts playing.
        clearTimeout(guard);
        guard = setTimeout(() => end(), 4000 + text.length * 110);
        audio.onended = () => end();
        audio.onerror = () => end();
        await audio.play();
        unlocked = true;
      } catch {
        end(token === request ? 'No s’ha pogut reproduir la veu catalana.' : undefined);
      }
    })();
  });
}

/** Inside a tap: a silent word, so iPad/iPhone let the page talk from now on. */
export function primeVoice() {
  if (unlocked) return;
  const system = globalThis.speechSynthesis;
  if (!system || typeof SpeechSynthesisUtterance === 'undefined') return;
  const u = new SpeechSynthesisUtterance('.');
  u.volume = 0;
  system.speak(u);
}

/**
 * iPad/iPhone only let a page talk after a tap. Until the voice has really talked,
 * every tap wakes it, and a message it couldn't read is read then.
 */
export function unlockOnTap() {
  const unlock = () => {
    if (unlocked) { document.removeEventListener('pointerdown', unlock, true); return; }
    primeVoice();
    if (missed) { const t = missed; missed = undefined; void speak(t); }
  };
  document.addEventListener('pointerdown', unlock, true);
}
