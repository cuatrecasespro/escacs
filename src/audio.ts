type Voice = { lang: string; localService?: boolean };

export function chooseVoice<T extends Voice>(voices: T[]): T | undefined {
  const ranked = voices.filter((v) => /^ca(?:[-_]|$)/i.test(v.lang));
  return ranked.find((v) => v.localService) || ranked[0];
}

const NAMES: Record<string, string> = { R: 'rei', D: 'dama', T: 'torre', A: 'alfil', C: 'cavall' };

/** Makes Catalan chess notation speakable: «Cxf7+» → «cavall per f7, escac». */
export function speechText(text: string): string {
  return text
    .replace(/\bO-O-O\b/g, 'enroc llarg')
    .replace(/\bO-O\b/g, 'enroc curt')
    .replace(/\b([RDTAC])?([a-h]?[1-8]?)(x?)([a-h][1-8])(?:=([DTAC]))?([+#])?(?=[\s.,;:)!?]|$)/g,
      (all, piece: string | undefined, from: string, take: string, to: string, promo: string | undefined, check: string | undefined) => {
        if (!piece && !take && !promo && !check && !from) return all; // a plain square stays as it is
        const words = [piece ? NAMES[piece] : from ? `peó ${from}` : 'peó'];
        if (piece && from) words.push(from);
        words.push(take ? `per ${to}` : to);
        if (promo) words.push(`corona ${NAMES[promo]}`);
        if (check) words.push(check === '#' ? 'escac i mat' : 'escac');
        return words.join(' ');
      })
    .replace(/[★✓]+/g, '')
    .replace(/\?\?|\?!|…/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let request = 0;
let active: SpeechSynthesisUtterance | undefined;
let player: HTMLAudioElement | undefined;

export function stop() {
  request++;
  if (active) globalThis.speechSynthesis?.cancel();
  active = undefined;
  if (player) player.pause();
  player = undefined;
}

export async function speak(text: string): Promise<string | void> {
  stop();
  if (!text) return;
  const token = request;
  const system = globalThis.speechSynthesis;
  const local = chooseVoice(system?.getVoices().filter((v) => v.localService) || []);
  if (local) {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ca-ES';
    u.voice = local;
    u.rate = 0.92;
    active = u;
    system.speak(u);
    return;
  }
  try {
    const library = await import('./voice-fallback');
    if (token !== request) return;
    const audio = await library.renderVoice(text);
    if (token !== request) return;
    player = audio;
    await audio.play();
  } catch {
    if (token === request) return 'No s’ha pogut reproduir la veu catalana.';
  }
}
