import { expect, test } from '@playwright/test';
import { coach, fenUrl, title, type, waitYourTurn } from './helpers';

test('partida sencera: jugo, Stockfish respon i l’entrenador valora la jugada', async ({ page }) => {
  await page.goto('./?pausa=0');
  await expect(title(page)).toHaveText('Hola! Juguem una partida?');
  await page.locator('#start').click();
  await page.getByText('Aprenent', { exact: true }).click();
  await page.getByRole('button', { name: 'Comença' }).click();
  await waitYourTurn(page);
  await type(page, 'e4');
  await expect(page.locator('#moves .mv')).toHaveCount(2, { timeout: 30_000 });
  await waitYourTurn(page);
  // Una jugada bona també s'explica: què fa i per què t'ajuda.
  await expect(page.locator('#chat .msg.from-coach', { hasText: 'Per què t’ajuda' }).first()).toBeVisible();
  // Una jugada bona: estrelles (1 a 3) i cap «Molt bé» repetit.
  const praised = page.locator('#chat .msg.from-coach', { hasText: 'Per què t’ajuda' }).first();
  await expect(praised.locator('.badge .meter i')).toHaveCount(3);
  await expect(praised.locator('.tag')).toHaveCount(0);
  await expect(page.locator('#moves .mv').first()).toContainText('e4');
  await expect(page.locator('#moves .q').first()).toBeVisible();
  // La partida es conserva si es recarrega la pàgina.
  await page.reload();
  await expect(page.locator('#moves .mv')).toHaveCount(2);
});

test('m’atura abans de respondre un error greu, em pregunta i em deixa desfer', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('escac.undo', '1'));
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3'));
  await waitYourTurn(page);
  await type(page, 'Dxf7+');
  await expect(title(page)).toHaveText('Atura’t un moment!', { timeout: 20_000 });
  await expect(coach(page)).toContainText('Error greu');
  // La gravetat amb punts (3 de 3 per a un error greu), sense «Compte» genèric al costat.
  await expect(page.locator('#chat > .msg.from-coach').last().locator('.badge .meter i:not(.off)')).toHaveCount(3);
  await expect(coach(page)).not.toContainText('Rxf7'); // la resposta no es revela abans de preguntar
  await type(page, 'a6'); // una casella equivocada
  await expect(title(page)).toHaveText('No és aquesta');
  // Una resposta equivocada continua sent blava (et toca a tu), però diu «Torna-hi».
  await expect(page.locator('#chat > .msg.from-coach').last().locator('.tag')).toHaveText('Torna-hi');
  await type(page, 'e8');
  // L'encert (blau: és la reflexió amb l'alumne) i l'error de la jugada (vermell) van en bombolles separades.
  const right = page.locator('#chat > .msg.from-coach', { hasText: 'Exacte, ho has vist!' });
  await expect(right).toHaveAttribute('data-tone', 'question');
  await expect(right.locator('.tag')).toHaveText('Correcte');
  await expect(title(page)).toHaveText('Per això era un error');
  await expect(page.locator('#chat > .msg.from-coach').last()).toHaveAttribute('data-tone', 'bad');
  await expect(coach(page)).toContainText('perds material (dama)');
  await page.getByRole('button', { name: 'Desfés i busca una altra jugada' }).click();
  await expect(title(page)).toHaveText('Torna-hi');
  await expect(page.locator('#moves .mv')).toHaveCount(0);
});

test('si no recupero una peça, em pregunta què podia capturar', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('escac.undo', '1'));
  // El rival acaba de capturar el cavall de f3 amb l’alfil: cal recuperar-lo.
  await page.goto(fenUrl('rn1qkbnr/ppp2ppp/3p4/4p3/4P3/3P1b2/PPP2PPP/RNBQKB1R w KQkq - 0 4'));
  await waitYourTurn(page);
  await type(page, 'h3');
  await expect(title(page)).toHaveText('Atura’t un moment!', { timeout: 30_000 });
  await expect(coach(page)).toContainText('hi havia alguna cosa per capturar?');
  await type(page, 'f3');
  await expect(page.locator('#chat > .msg.from-coach', { hasText: 'Exacte, aquesta!' })).toHaveAttribute('data-tone', 'question');
  await expect(title(page)).toHaveText('Era la captura que et deixaves');
  await expect(coach(page)).toContainText('capturava l’alfil de f3');
  await page.getByRole('button', { name: 'Desfés i juga-la' }).click();
  await expect(title(page)).toHaveText('Torna-hi');
});

test('explica l’amenaça del rival quan l’hi pregunto', async ({ page }) => {
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3'));
  await waitYourTurn(page);
  await page.getByRole('button', { name: 'Què busca el rival?' }).click();
  await expect(title(page)).toHaveText('Compte: hi ha una amenaça', { timeout: 20_000 });
  await expect(coach(page)).toContainText('El rival amenaça mat amb Dxf7#');
  // «No entenc el perill»: ho explica millor i ho ensenya al tauler d'exemple.
  await page.getByRole('button', { name: 'No entenc el perill' }).click();
  await expect(title(page)).toHaveText('T’ho ensenyo al tauler');
  await expect(coach(page)).toContainText('escac i mat');
  await expect(page.locator('#board-note')).toContainText('si no fas res');
  await expect(page.locator('.board-row.lesson')).toBeVisible();
  await page.locator('#understood').click({ timeout: 15_000 });
  await expect(page.locator('.board-row.lesson')).toHaveCount(0);
  await waitYourTurn(page);
  await page.getByRole('button', { name: 'Una pista' }).click();
  await expect(title(page)).toHaveText('Pista 1', { timeout: 20_000 });
  // Ajuda demanada: neutra, amb l'etiqueta i la icona del botó.
  const hint = page.locator('#chat > .msg.from-coach').last();
  await expect(hint).toHaveAttribute('data-tone', 'neutral');
  await expect(hint.locator('.tag')).toHaveAttribute('data-icon', '💡');
});

test('proposa un pla amb passos explicats', async ({ page }) => {
  await page.goto(fenUrl('rnbqkb1r/ppp1pppp/5n2/8/2pP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 2 4'));
  await waitYourTurn(page);
  await page.getByRole('button', { name: 'Quin pla tinc?' }).click();
  await expect(title(page)).toHaveText(/^El teu pla: /, { timeout: 30_000 });
  await expect(page.locator('#chat > .msg.from-coach').last().locator('.tag')).toHaveAttribute('data-icon', '🧭');
  await expect(coach(page)).toContainText('Si el rival només esperés, podries fer:');
  await expect(coach(page)).toContainText('1. ');
  await expect(coach(page)).toContainText(/El rival no es quedarà quiet: respondria/);
});

test('pregunta amb opcions si hi ha alguna cosa en perill', async ({ page }) => {
  // Nivell Aprenent: la pregunta senzilla de peces en perill.
  await page.addInitScript(() => localStorage.setItem('escac.settings', JSON.stringify({ color: 'w', level: 0, stop: true, ask: true })));
  await page.goto(fenUrl('rnbqkb1r/pppp1ppp/5n2/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3'));
  await expect(title(page)).toHaveText('Abans de moure: hi ha alguna peça que es pugui perdre o guanyar?', { timeout: 20_000 });
  // Amb una pregunta pendent no surt l'ajuda: respon o mou.
  await expect(page.locator('#chat .turn-help')).toBeHidden();
  await page.getByRole('button', { name: 'No, tot està tranquil' }).click();
  await expect(title(page)).toHaveText('No ben bé. Torna-hi.');
  await page.getByRole('button', { name: 'Sí: la meva dama d’h5 està en perill' }).click();
  await expect(title(page)).toHaveText('Exacte!');
  // Un sol bloc: l'ajuda va al peu de la resposta, sense un segon «Et toca a tu».
  const last = page.locator('#chat > .msg.from-coach').last();
  await expect(last.locator('.turn-help')).toBeVisible();
  await expect(page.locator('#chat .turn-help')).toHaveCount(1);
  await expect(page.locator('#chat')).not.toContainText('Et toca a tu');
  await expect(page.locator('#chat .msg.you')).toHaveCount(2);
  await type(page, 'Dxe5+');
  await expect(page.locator('#chat .msg.you').last()).toHaveText('Jugo Dxe5+');
});

test('en mòbil, tauler i entrenador caben sense desbordar', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('./');
  const board = (await page.locator('#board').boundingBox())!;
  expect(Math.abs(board.width - board.height)).toBeLessThan(2);
  expect(board.x + board.width).toBeLessThanOrEqual(360);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await expect(page.locator('#start')).toBeVisible();
  // La barra superior és petita i el menú porta als modes.
  expect((await page.locator('.topbar').boundingBox())!.height).toBeLessThan(60);
  await page.locator('#menu-btn').click();
  await page.getByRole('button', { name: /Analitza una altra partida/ }).click();
  await expect(page.locator('#mode-name')).toHaveText('Revisa');
});

test('la conversa va de dalt a baix i es desplaça fins on comença el text nou', async ({ page }) => {
  // Nivell Aprenent: la pregunta senzilla de peces en perill.
  await page.addInitScript(() => localStorage.setItem('escac.settings', JSON.stringify({ color: 'w', level: 0, stop: true, ask: true })));
  await page.goto(fenUrl('rnbqkb1r/pppp1ppp/5n2/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3'));
  await expect(title(page)).toHaveText('Abans de moure: hi ha alguna peça que es pugui perdre o guanyar?', { timeout: 20_000 });
  // El missatge més nou és l'últim i les respostes hi són just a sota.
  expect(await page.locator('#chat > *').last().getAttribute('id')).toBe('coach-reply');
  await expect(page.locator('#chat > .msg').first()).toContainText('Comencem!');
  // Sense capçalera: «Et toca a tu» forma part de la conversa.
  await expect(page.locator('#coach-status')).toHaveCount(0);
  // En respondre, la conversa es desplaça fins on comença el text nou, no fins al final.
  await page.locator('#chat').evaluate((c) => { c.style.maxHeight = '150px'; c.scrollTop = 0; });
  await page.getByRole('button', { name: 'No, tot està tranquil' }).click();
  await expect(title(page)).toHaveText('No ben bé. Torna-hi.');
  await page.waitForTimeout(800);
  const pos = await page.evaluate(() => {
    const c = document.getElementById('chat')!.getBoundingClientRect();
    const you = [...document.querySelectorAll('#chat > .msg.from-coach')].at(-1)!.getBoundingClientRect();
    return { chatTop: c.top, chatBottom: c.bottom, youTop: you.top };
  });
  expect(pos.youTop).toBeGreaterThanOrEqual(pos.chatTop - 1);
  expect(pos.youTop).toBeLessThan(pos.chatBottom);
});

test('l’ajuda és opcional i els colors s’expliquen', async ({ page }) => {
  await page.goto(fenUrl('rnbqkb1r/ppp1pppp/5n2/8/2pP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 2 4'));
  await waitYourTurn(page);
  // L'ajuda opcional, al peu del darrer missatge de l'entrenador (un sol bloc).
  await expect(page.locator('#chat > .msg.from-coach').last().locator('.turn-help button')).toHaveText(['💡 Una pista', '🧭 Quin pla tinc?', '👀 Què busca el rival?']);
  // Els colors s'expliquen en una finestra pròpia, no dins el menú.
  await page.locator('#menu-btn').click();
  await expect(page.locator('#menu .legend')).toHaveCount(0);
  await page.getByRole('button', { name: /Què vol dir cada color/ }).click();
  await expect(page.locator('#legend-dialog .legend')).toContainText('Vermell · Error');
});

test('«Què era millor?» torna enrere al tauler i el rival espera fins a «Entès»', async ({ page }) => {
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3'));
  await waitYourTurn(page);
  await type(page, 'Dxf7+');
  await expect(title(page)).toHaveText('Atura’t un moment!', { timeout: 20_000 });
  await page.getByRole('button', { name: 'No ho sé' }).click();
  await page.getByRole('button', { name: 'Què era millor?' }).click();
  await expect(page.locator('#board-note')).toBeVisible();
  await expect(page.locator('#board-note')).toContainText('Tornem enrere');
  await expect(page.locator('.board-row.lesson')).toBeVisible();
  await expect(page.locator('#understood')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1500);
  await expect(page.locator('#moves .mv')).toHaveCount(1); // el rival encara no ha mogut
  await page.locator('#understood').click();
  await expect(page.locator('#board-note')).toBeHidden();
  await expect(page.locator('#moves .mv')).toHaveCount(2, { timeout: 20_000 });
});

test('abans que mogui el rival, «El rival està pensant» dona temps per llegir', async ({ page }) => {
  await page.goto(fenUrl('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 2500));
  await waitYourTurn(page);
  await type(page, 'Cf3');
  const line = page.locator('#chat .msg.typing', { hasText: 'El rival està pensant' });
  await expect(line).toBeVisible({ timeout: 20_000 });
  await expect(line.locator('.dots i')).toHaveCount(3);
  const shown = Date.now();
  await expect(page.locator('#moves .mv')).toHaveCount(2, { timeout: 30_000 });
  expect(Date.now() - shown).toBeGreaterThan(2300);
  await expect(page.locator('#chat .msg.from-coach', { hasText: 'El rival ha jugat' }).last()).toBeVisible({ timeout: 20_000 });
});

test('si l’alumne ja és al final de la conversa, el rival no es queda esperant', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(fenUrl('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 2500));
  await waitYourTurn(page);
  await type(page, 'Cf3');
  await expect(page.locator('#chat .msg.typing', { hasText: 'El rival està pensant' })).toHaveCount(1, { timeout: 20_000 });
  // L'alumne baixa fins al final (encara que la línia quedi just a la vora).
  await page.locator('#chat').evaluate((c) => { c.scrollTop = c.scrollHeight; });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator('#moves .mv')).toHaveCount(2, { timeout: 15_000 });
});

test('si «El rival està pensant» queda a sota, un botó ho indica i hi porta', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto(fenUrl('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 2500));
  await waitYourTurn(page);
  await page.locator('#chat').evaluate((c) => { c.style.setProperty('--chat-h', '140px'); });
  await type(page, 'Cf3');
  await expect(page.locator('#chat .msg.typing', { hasText: 'El rival està pensant' })).toHaveCount(1, { timeout: 20_000 });
  await page.locator('#chat').evaluate((c) => { c.scrollTop = 0; c.dispatchEvent(new Event('scroll')); });
  await expect(page.locator('#new-msgs.bounce')).toBeVisible();
  await expect(page.locator('#new-msgs')).toHaveText('↓');
  await expect(page.locator('#moves .mv')).toHaveCount(1);
  // Each tap moves down about one screen (never straight to the end): tap until the line shows.
  const before = await page.locator('#chat').evaluate((c) => c.scrollTop);
  await page.locator('#new-msgs').click({ force: true }); // it bounces, so it is never «stable»
  await page.waitForTimeout(600);
  const step = (await page.locator('#chat').evaluate((c) => c.scrollTop)) - before;
  // About one screen (the chat box is 140 px); new messages arriving meanwhile can add a little.
  expect(step).toBeGreaterThan(5);
  expect(step).toBeLessThanOrEqual(200);
  for (let i = 0; i < 8 && await page.locator('#new-msgs').isVisible(); i++) { await page.locator('#new-msgs').click({ force: true }); await page.waitForTimeout(500); }
  await expect(page.locator('#moves .mv')).toHaveCount(2, { timeout: 15_000 });
});

test('una sola fletxa ↓: quieta si a sota només hi ha text ja llegit', async ({ page }) => {
  // Premissa: al principi tota la conversa cap a la pantalla (i, per tant, ja s'ha llegit).
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(fenUrl('rnbqkb1r/pppp1ppp/5n2/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3'));
  await waitYourTurn(page);
  await page.locator('#chat').evaluate((c) => { c.style.maxHeight = '150px'; c.scrollTop = 0; c.dispatchEvent(new Event('scroll')); });
  // A sota només hi ha text ja llegit: la mateixa fletxa, quieta.
  await expect(page.locator('#new-msgs')).toHaveText('↓');
  await expect(page.locator('#new-msgs')).not.toHaveClass(/bounce/);
  await page.locator('#chat').evaluate((c) => { c.scrollTop = c.scrollHeight; c.dispatchEvent(new Event('scroll')); });
  await expect(page.locator('#new-msgs')).toBeHidden();
});

test('mode fosc: es tria al menú i es recorda', async ({ page }) => {
  await page.goto(fenUrl('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'));
  await waitYourTurn(page);
  await page.locator('#menu-btn').click();
  await page.getByRole('radio', { name: 'Fosc' }).check({ force: true });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(17, 23, 20)');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('nivell Club: en lloc de «hi ha res en perill?», demana trobar la jugada que guanya', async ({ page }) => {
  await page.goto(fenUrl('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'));
  await expect(title(page)).toHaveText('Pots fer escac i mat ara mateix. Amb quina jugada?', { timeout: 25_000 });
  const opts = page.locator('#coach-options .chip');
  expect(await opts.count()).toBe(4); // 3 jugades + «No ho sé»
  await page.getByRole('button', { name: /^Dxf7 / }).click();
  await expect(title(page)).toHaveText('Exacte!');
});

test('final: el coach l’anuncia i ofereix la guia, que és opcional', async ({ page }) => {
  await page.goto(fenUrl('8/5k2/8/P7/8/8/5K2/R5r1 w - - 0 1'));
  await waitYourTurn(page);
  await expect(page.locator('#chat > .msg.from-coach', { hasText: 'Som en un final de torres' })).toHaveCount(1);
  await page.getByRole('button', { name: '📘 Com es juga aquest final?' }).click();
  await expect(title(page)).toHaveText('📘 Guia: final de torres');
  await expect(page.locator('#chat > .msg.from-coach').last()).toContainText('ja és darrere del peó passat d’a5');
});

test('biblioteca: la partida es guarda sola, es pot repassar, descarregar i esborrar', async ({ page }) => {
  await page.goto(fenUrl('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'));
  await waitYourTurn(page);
  await type(page, 'Cf3');
  await expect(page.locator('#moves .mv')).toHaveCount(2, { timeout: 30_000 });
  await page.locator('#menu-btn').click();
  await page.locator('#menu').getByRole('button', { name: /Les meves partides/ }).click();
  const item = page.locator('#library-list .game');
  await expect(item).toHaveCount(1);
  await expect(item).toContainText('Amb blanques contra Stockfish Club');
  await expect(item).toContainText('Sense acabar');
  const [dl] = await Promise.all([page.waitForEvent('download'), item.getByRole('button', { name: 'Descarrega el fitxer PGN' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^escacs-\d{4}-\d{2}-\d{2}-tu-vs-stockfish-club\.pgn$/);
  await item.locator('.game-open').click();
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'review');
  await expect(page.locator('#moves .mv')).toHaveCount(2, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Les meves partides' }).click();
  page.once('dialog', (d) => d.accept());
  await page.locator('#library-list .game').getByRole('button', { name: 'Esborra la partida' }).click();
  await expect(page.locator('#library-list .game')).toHaveCount(0);
  await expect(page.locator('.library-empty')).toBeVisible();
});

test('menú: accions clares, preferències compactes', async ({ page }) => {
  await page.goto(fenUrl('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'));
  await waitYourTurn(page);
  await page.locator('#menu-btn').click();
  // Jugant, no hi ha «Torna a la partida»: només «Nova partida».
  await expect(page.locator('#menu-back')).toBeHidden();
  await expect(page.locator('#menu .row:not(.static):visible strong')).toHaveText(['Nova partida', 'Les meves partides', 'Analitza una altra partida', 'Gira el tauler', 'Abandona la partida', 'Què vol dir cada color?']);
  await expect(page.locator('#menu-version')).toHaveText(/^Escacs \d+\.\d+\.\d+$/);
  await page.getByRole('button', { name: /Analitza una altra partida/ }).click();
  await expect(page.locator('#pgn-input')).toBeVisible();
  await page.locator('#menu-btn').click();
  await expect(page.locator('#menu-back')).toBeVisible();
  await page.locator('#menu-back').click();
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'play');
});

test('quan acaba la partida, la puc revisar pas a pas', async ({ page }) => {
  await page.goto(fenUrl('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1'));
  await waitYourTurn(page);
  await type(page, 'Td8#');
  await expect(title(page)).toHaveText('Escac i mat! Has guanyat!', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Revisa aquesta partida' }).click();
  await expect(title(page)).toHaveText('Revisió a punt', { timeout: 20_000 });
  await expect(page.locator('.modes button[data-mode=review]')).toHaveAttribute('aria-pressed', 'true');
});

test('es poden amagar les jugades durant la partida i la preferència es manté', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 1366 });
  await page.goto('./?pausa=0');
  await expect(page.locator('#moves')).toBeVisible();
  await page.locator('#menu-btn').click();
  const sw = page.locator('#show-moves');
  await expect(sw).toBeChecked();
  await sw.uncheck();
  await page.locator('#menu button[value=close]').click();
  await expect(page.locator('#moves')).toBeHidden();
  await expect(page.locator('#moves-title')).toBeHidden();
  await page.reload();
  await expect(page.locator('#moves')).toBeHidden();
  // Jugant no hi ha botonera: gira i abandona són al menú.
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'));
  await waitYourTurn(page);
  await expect(page.locator('#toolbar button')).toHaveCount(0);
  await expect(page.locator('#moves')).toBeHidden();
  await page.screenshot({ path: 'test-results/ipad-sense-jugades.png' });
});

test('al costat dels noms: et toca a tu / el rival està pensant', async ({ page }) => {
  test.setTimeout(60_000); // pausa de lectura llarga: el rival espera que s'hagi pogut llegir
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 2500));
  await waitYourTurn(page);
  await expect(page.locator('#player-bottom .dots.you')).toBeVisible();
  await page.screenshot({ path: 'test-results/et-toca.png' });
  await expect(page.locator('#player-top .dots:not(.you)')).toHaveCount(0);
  await type(page, 'Ab5');
  await expect(page.locator('#player-bottom .dots.you')).toHaveCount(0);
  await expect(page.locator('#player-top .dots:not(.you)')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#player-top')).toContainText('Stockfish');
  await expect(page.locator('#player-bottom .dots')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/rival-pensant.png' });
  await expect(page.locator('#moves .mv')).toHaveCount(2, { timeout: 40_000 });
  await expect(page.locator('#player-top .dots:not(.you)')).toHaveCount(0);
  await waitYourTurn(page);
  await expect(page.locator('#player-bottom .dots.you')).toBeVisible();
});

test('mòbil al navegador: a baix de tot, la fletxa ↓ desapareix', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  // Safari sense instal·lar: la barra inferior del navegador tapa ~80 px de la pàgina.
  await page.addInitScript(() => {
    const vv = window.visualViewport!;
    Object.defineProperty(vv, 'height', { get: () => window.innerHeight - 80 });
  });
  await page.goto(fenUrl('rnbqkb1r/pppp1ppp/5n2/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3'));
  await waitYourTurn(page);
  await type(page, 'Dxf7+');
  await expect(title(page)).toHaveText('Atura’t un moment!', { timeout: 20_000 });
  // A baix de tot de la conversa i de la pàgina: ja no hi ha res més per baixar.
  for (let i = 0; i < 2; i++) {
    await page.locator('#chat').evaluate((c) => { c.scrollTop = c.scrollHeight; c.dispatchEvent(new Event('scroll')); });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
  }
  await expect(page.locator('#new-msgs')).toBeHidden();
  // Tornant a dalt de la conversa, la fletxa torna i porta cap avall.
  await page.locator('#chat').evaluate((c) => { c.scrollTop = 0; c.dispatchEvent(new Event('scroll')); });
  await expect(page.locator('#new-msgs')).toBeVisible();
  // Safari sense instal·lar: la caixa de la conversa pot quedar en part sota les barres del navegador.
  // Amb la conversa al final, la fletxa fa baixar la pàgina i, quan ja no queda res, desapareix.
  await page.locator('#chat').evaluate((c) => { c.style.maxHeight = '620px'; c.style.minHeight = '620px'; c.scrollTop = c.scrollHeight; c.dispatchEvent(new Event('scroll')); });
  await page.evaluate(() => window.scrollTo(0, 0));
  for (let i = 0; i < 6 && await page.locator('#new-msgs').isVisible(); i++) {
    await page.locator('#new-msgs').click({ force: true });
    await page.waitForTimeout(700);
  }
  await expect(page.locator('#new-msgs')).toBeHidden();
});

test('desfer jugades és opcional i està desactivat per defecte', async ({ page }) => {
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3'));
  await waitYourTurn(page);
  await expect(page.getByRole('button', { name: 'Desfés la darrera jugada' })).toHaveCount(0);
  await type(page, 'Dxf7+');
  await expect(title(page)).toHaveText('Atura’t un moment!', { timeout: 20_000 });
  await type(page, 'e8');
  await expect(title(page)).toHaveText('Per això era un error');
  await expect(page.getByRole('button', { name: /Desfés/ })).toHaveCount(0);
  // Sense desfer, el botó principal passa a «Què era millor?».
  await expect(page.locator('#coach .btn.primary')).toHaveText('Què era millor?');
  // Activat al menú, torna a aparèixer.
  await page.locator('#menu-btn').click();
  await page.locator('label:has(#allow-undo)').click();
  await expect(page.locator('#allow-undo')).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('escac.undo'))).toBe('1');
  await page.locator('#menu button[value=close]').click();
  // «Desfés» va amb l'ajuda, quan et toca.
  await page.getByRole('button', { name: 'Què era millor?' }).click();
  await page.locator('#understood').click({ timeout: 20_000 });
  await waitYourTurn(page);
  await expect(page.locator('#chat .turn-help #undo')).toHaveText('↶ Desfés');
});

test('després de la jugada del rival, l’amenaça es pregunta: pista i, si cal, es mostra', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('escac.settings', JSON.stringify({ color: 'w', level: 1, stop: false, ask: true })));
  // Ta8+ obliga Rf7, que ataca el cavall d'e6 sense defensa.
  await page.goto(fenUrl('6k1/R7/4N3/8/8/3B4/8/K7 w - - 0 1'));
  await waitYourTurn(page);
  await type(page, 'Ta8+');
  // Si la valora com a imprecisió, l'entrenador s'espera: «Segueix».
  const next = page.getByRole('button', { name: 'Segueix' });
  const ask = page.locator('#chat > .msg.from-coach', { hasText: 'El rival ha jugat' }).last();
  await expect(next.or(ask)).toBeVisible({ timeout: 30_000 });
  if (await next.isVisible()) await next.click();
  await expect(ask).toContainText('Abans de moure: què prepara el rival ara?', { timeout: 30_000 });
  await expect(ask).toHaveAttribute('data-tone', 'question');
  await expect(ask).toContainText('què prepara el rival ara?');
  await expect(ask).not.toContainText('amenaça');
  // La descripció de la jugada («ataca el teu cavall…») també donaria la resposta.
  await expect(ask).not.toContainText('cavall');
  await expect(page.locator('svg.cg-shapes line')).toHaveCount(0);
  await page.getByRole('button', { name: 'No ho veig' }).click();
  await expect(title(page)).toHaveText('Una pista');
  // Pista concreta (Club): o la peça atacada o la peça que ataca, amb la casella.
  await expect(page.locator('#chat > .msg.from-coach').last()).toContainText(/cavall d’e6|rei de f7/);
  await expect(page.locator('svg.cg-shapes line')).toHaveCount(0);
  await page.getByRole('button', { name: 'Encara no' }).click();
  await expect(title(page)).toHaveText('Mira la fletxa vermella');
  await expect(page.locator('svg.cg-shapes line').first()).toBeAttached();
  await expect(page.locator('#chat > .msg.from-coach').last()).toHaveAttribute('data-tone', 'warn');
  await expect(page.getByRole('button', { name: 'No entenc el perill' })).toBeVisible();
});

test('pregunta trampa: sense res a trobar, «no n’hi ha cap» és la resposta bona', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('escac.settings', JSON.stringify({ color: 'w', level: 1, stop: false, ask: true })));
  // Rei i peó contra rei: Ra7 és forçada i no hi ha res a trobar. Amb trampa=1 la pregunta surt sempre.
  await page.goto(fenUrl('k7/2K5/8/8/8/8/7P/8 w - - 0 1', 0, 1));
  await waitYourTurn(page);
  await type(page, 'h3');
  const q = page.locator('#chat > .msg.from-coach', { hasText: /Abans de moure: (què prepara el rival ara|tens alguna jugada forta)\?/ }).last();
  await expect(q).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('svg.cg-shapes line')).toHaveCount(0);
  await page.getByRole('button', { name: /No hi veig cap perill|No n’hi ha cap/ }).click();
  await expect(title(page)).toHaveText('Exacte!');
});

test('també pregunta per les oportunitats: pista i fletxa verda només si no la veu', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('escac.settings', JSON.stringify({ color: 'w', level: 1, stop: false, ask: true })));
  // Després d'a3, Rh7 és forçada i les blanques tenen mat (Dh1#).
  await page.goto(fenUrl('7k/5K2/8/8/8/8/P7/2Q5 w - - 0 1'));
  await waitYourTurn(page);
  await type(page, 'a3');
  const q = page.locator('#chat > .msg.from-coach', { hasText: 'Abans de moure: tens alguna jugada forta?' }).last();
  await expect(q).toBeVisible({ timeout: 30_000 });
  await expect(q).toHaveAttribute('data-tone', 'question');
  await expect(page.locator('svg.cg-shapes line')).toHaveCount(0);
  await page.getByRole('button', { name: 'No ho veig' }).click();
  await expect(title(page)).toHaveText('Una pista');
  await expect(coach(page)).toContainText('Mira el rei del rival');
  await expect(page.locator('svg.cg-shapes line')).toHaveCount(0);
  await page.getByRole('button', { name: 'Encara no' }).click();
  await expect(title(page)).toHaveText('Mira la fletxa verda');
  await expect(page.locator('svg.cg-shapes line').first()).toBeAttached();
});

test('llegint en veu alta, el rival espera que la veu acabi', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('escac.voice', '1');
    // Una veu catalana falsa que no acaba fins que el test ho diu.
    const pending: SpeechSynthesisUtterance[] = [];
    const w = window as unknown as { __said: string[]; __finish: () => void };
    w.__said = [];
    w.__finish = () => { for (const u of pending.splice(0)) u.onend?.(new Event('end') as SpeechSynthesisEvent); };
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ lang: 'ca-ES', localService: true, name: 'Test', voiceURI: 'test', default: true }],
      speak: (u: SpeechSynthesisUtterance) => { w.__said.push(u.text); pending.push(u); setTimeout(() => u.onstart?.(new Event('start') as SpeechSynthesisEvent), 0); },
      cancel: () => { pending.splice(0); },
    } });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { text: string; onstart?: (e: Event) => void; onend?: (e: Event) => void; onerror?: () => void; lang = ''; voice = null; rate = 1; constructor(t: string) { this.text = t; } } });
  });
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'));
  await waitYourTurn(page);
  await page.evaluate(() => (window as unknown as { __finish: () => void }).__finish());
  await type(page, 'Ac4');
  // L'entrenador ja ha comentat la jugada (i la veu la llegeix).
  await expect(page.locator('#chat .msg.you')).toHaveCount(1);
  await expect(page.locator('#chat > .msg.from-coach:not(.typing)')).toHaveCount(2, { timeout: 20_000 });
  await page.waitForTimeout(2500);
  // La veu encara llegeix: el rival no ha mogut.
  await expect(page.locator('#moves .mv')).toHaveCount(1);
  const said = await page.evaluate(() => (window as unknown as { __said: string[] }).__said.join(' | '));
  expect(said).not.toMatch(/\b[a-h][1-8]\b/);
  // Quan acaba de llegir, el rival juga.
  // Cada frase és un tros: els anem acabant fins que la veu calla.
  for (let i = 0; i < 80 && await page.locator('#moves .mv').count() < 2; i++) { await page.evaluate(() => (window as unknown as { __finish: () => void }).__finish()); await page.waitForTimeout(250); }
  await expect(page.locator('#moves .mv')).toHaveCount(2, { timeout: 20_000 });
});

test('amb veu, si el navegador no arrenca a parlar, la partida no s’encalla', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('escac.voice', '1');
    // Com l'iPad quan bloqueja la veu: accepta el text però no parla ni avisa mai.
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ lang: 'ca-ES', localService: true, name: 'Test', voiceURI: 'test', default: true }],
      speak: () => {}, cancel: () => {},
    } });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { text: string; lang = ''; voice = null; rate = 1; constructor(t: string) { this.text = t; } } });
  });
  await page.goto(fenUrl('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'));
  await waitYourTurn(page);
  await type(page, 'e4');
  await expect(page.locator('#moves .mv')).toHaveCount(2, { timeout: 15_000 });
});

test('nivell Expert: quart nivell, l’entrenador ho diu i les pistes són generals', async ({ page }) => {
  await page.goto('./?pausa=0&trampa=0');
  await page.locator('#start').click();
  await expect(page.locator('#level-choices label')).toHaveCount(4);
  await page.getByText('Expert', { exact: true }).click();
  await page.getByRole('button', { name: 'Comença' }).click();
  await expect(coach(page).first()).toContainText('només t’aturaré en els errors greus');
  // La mateixa amenaça que a Club, però la pista no diu ni peça ni casella.
  await page.evaluate(() => localStorage.setItem('escac.settings', JSON.stringify({ color: 'w', level: 3, stop: false, ask: true })));
  await page.goto(fenUrl('6k1/R7/4N3/8/8/3B4/8/K7 w - - 0 1'));
  await waitYourTurn(page);
  await type(page, 'Ta8+');
  const next = page.getByRole('button', { name: 'Segueix' });
  const ask = page.locator('#chat > .msg.from-coach', { hasText: 'El rival ha jugat' }).last();
  await expect(next.or(ask)).toBeVisible({ timeout: 30_000 });
  if (await next.isVisible()) await next.click();
  await expect(ask).toContainText('Abans de moure: què prepara el rival ara?', { timeout: 30_000 });
  await page.getByRole('button', { name: 'No ho veig' }).click();
  await expect(title(page)).toHaveText('Una pista');
  const hint = page.locator('#chat > .msg.from-coach').last();
  await expect(hint).toContainText('Repassa les captures');
  await expect(hint).not.toContainText('e6');
  await expect(ask).not.toContainText('cavall');
});

test('si abandones i comences una partida nova, la veu no continua llegint la vella', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('escac.voice', '1');
    const pending: SpeechSynthesisUtterance[] = [];
    const w = window as unknown as { __said: string[]; __finish: () => void };
    w.__said = [];
    w.__finish = () => { for (const u of pending.splice(0)) u.onend?.(new Event('end') as SpeechSynthesisEvent); };
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ lang: 'ca-ES', localService: true, name: 'Test', voiceURI: 'test', default: true }],
      speak: (u: SpeechSynthesisUtterance) => { w.__said.push(u.text); pending.push(u); setTimeout(() => u.onstart?.(new Event('start') as SpeechSynthesisEvent), 0); },
      cancel: () => { pending.splice(0); },
    } });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { text: string; onstart?: (e: Event) => void; onend?: (e: Event) => void; onerror?: () => void; lang = ''; voice = null; rate = 1; volume = 1; constructor(t: string) { this.text = t; } } });
  });
  page.on('dialog', (d) => void d.accept());
  const finish = () => page.evaluate(() => (window as unknown as { __finish: () => void }).__finish());
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'));
  await waitYourTurn(page);
  await type(page, 'Ac4');
  // Deixem que la veu avanci fins que el rival mou; el seu missatge queda per llegir.
  for (let i = 0; i < 80 && await page.locator('#moves .mv').count() < 2; i++) { await finish(); await page.waitForTimeout(250); }
  await expect(page.locator('#chat .msg.from-coach', { hasText: 'El rival ha jugat' })).toBeVisible({ timeout: 20_000 });
  await page.locator('#menu-btn').click();
  await page.locator('#menu-resign').click();
  await page.locator('#menu-btn').click();
  await page.locator('#menu [data-go="new"]').click();
  await page.getByRole('button', { name: 'Comença' }).click();
  await page.evaluate(() => { (window as unknown as { __said: string[] }).__said = []; });
  for (let i = 0; i < 30; i++) { await finish(); await page.waitForTimeout(150); }
  const said = await page.evaluate(() => (window as unknown as { __said: string[] }).__said.join(' | '));
  expect(said).not.toMatch(/ha jugat|abandonat/);
});

test('la veu segueix el xat: si mous mentre llegeix, deixa el missatge vell i llegeix el nou', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('escac.voice', '1');
    const pending: SpeechSynthesisUtterance[] = [];
    const w = window as unknown as { __said: string[]; __cancels: number; __finish: () => void };
    w.__said = []; w.__cancels = 0;
    w.__finish = () => { for (const u of pending.splice(0)) u.onend?.(new Event('end') as SpeechSynthesisEvent); };
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ lang: 'ca-ES', localService: true, name: 'Test', voiceURI: 'test', default: true }],
      speak: (u: SpeechSynthesisUtterance) => { w.__said.push(u.text); pending.push(u); setTimeout(() => u.onstart?.(new Event('start') as SpeechSynthesisEvent), 0); },
      cancel: () => { w.__cancels++; pending.splice(0); },
    } });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { text: string; onstart?: (e: Event) => void; onend?: (e: Event) => void; onerror?: () => void; lang = ''; voice = null; rate = 1; volume = 1; constructor(t: string) { this.text = t; } } });
  });
  type W = { __said: string[]; __cancels: number; __finish: () => void };
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'));
  // La veu comença a llegir la benvinguda i no l'acabem: l'alumne mou abans.
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__said.length)).toBeGreaterThan(0);
  const before = await page.evaluate(() => (window as unknown as W).__said.slice());
  await waitYourTurn(page);
  const cancels = await page.evaluate(() => (window as unknown as W).__cancels);
  await type(page, 'Ac4');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__cancels)).toBeGreaterThan(cancels);
  // El que queda per llegir de la benvinguda ja no es llegeix: el primer que sona és nou.
  await page.evaluate(() => { (window as unknown as W).__said = []; });
  for (let i = 0; i < 60 && (await page.evaluate(() => (window as unknown as W).__said.length)) < 3; i++) { await page.evaluate(() => (window as unknown as W).__finish()); await page.waitForTimeout(250); }
  const after = await page.evaluate(() => (window as unknown as W).__said);
  const intro = await page.locator('#chat .msg.from-coach').first().textContent();
  expect(after.length).toBeGreaterThan(0);
  for (const piece of after) expect(intro).not.toContain(piece.replace(/[.,;:!?]$/, ''));
});

test('«Que mogui ja»: el rival mou sense esperar la pausa de lectura', async ({ page }) => {
  // Pausa de lectura llarga (20 s): sense el botó, el rival no mouria a temps.
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 20_000));
  await waitYourTurn(page);
  await type(page, 'Ab5');
  const hurry = page.getByRole('button', { name: '⏩ Que mogui ja' });
  await expect(hurry).toBeVisible({ timeout: 20_000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await hurry.scrollIntoViewIfNeeded();
  await hurry.click();
  await expect(page.locator('#moves .mv')).toHaveCount(2, { timeout: 8_000 });
  await expect(hurry).toHaveCount(0);
});

test('nova partida: «Usa també la veu» activa la lectura des de l’inici', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __said: string[] };
    w.__said = [];
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ lang: 'ca-ES', localService: true, name: 'Test', voiceURI: 'test', default: true }],
      speak: (u: SpeechSynthesisUtterance) => { w.__said.push(u.text); setTimeout(() => { u.onstart?.(new Event('start') as SpeechSynthesisEvent); u.onend?.(new Event('end') as SpeechSynthesisEvent); }, 0); },
      cancel: () => {},
    } });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { text: string; onstart?: (e: Event) => void; onend?: (e: Event) => void; onerror?: () => void; lang = ''; voice = null; rate = 1; volume = 1; constructor(t: string) { this.text = t; } } });
  });
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'));
  await waitYourTurn(page);
  expect(await page.evaluate(() => (window as unknown as { __said: string[] }).__said.length)).toBe(0);
  await page.locator('#menu-btn').click();
  await page.locator('#menu [data-go="new"]').click();
  await page.getByText('Usa també la veu').click();
  await page.getByRole('button', { name: 'Comença' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __said: string[] }).__said.join(' '))).toContain('Comensèm');
  expect(await page.evaluate(() => localStorage.getItem('escac.voice'))).toBe('1');
  await page.locator('#menu-btn').click();
  await expect(page.locator('#auto-voice')).toBeChecked();
});

test('iPad: si la veu estava bloquejada, el primer toc la desperta i llegeix el missatge que s’havia perdut', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('escac.voice', '1');
    // Com Safari: la veu no parla fins que s’ha cridat speak() dins d’un toc.
    const w = window as unknown as { __started: string[] };
    w.__started = [];
    let gesture = false, unlocked = false;
    document.addEventListener('pointerdown', () => { gesture = true; setTimeout(() => { gesture = false; }, 0); }, true);
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ lang: 'ca-ES', localService: true, name: 'Test', voiceURI: 'test', default: true }],
      speak: (u: SpeechSynthesisUtterance) => {
        if (gesture) unlocked = true;
        if (!unlocked) return;
        setTimeout(() => { w.__started.push(u.text); u.onstart?.(new Event('start') as SpeechSynthesisEvent); u.onend?.(new Event('end') as SpeechSynthesisEvent); }, 0);
      },
      cancel: () => {},
    } });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { text: string; onstart?: (e: Event) => void; onend?: (e: Event) => void; onerror?: () => void; lang = ''; voice = null; rate = 1; volume = 1; constructor(t: string) { this.text = t; } } });
  });
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'));
  await waitYourTurn(page);
  await page.waitForTimeout(2000); // la benvinguda no ha sonat: bloquejada
  expect(await page.evaluate(() => (window as unknown as { __started: string[] }).__started)).toEqual([]);
  await page.locator('#players, #board').first().click({ position: { x: 5, y: 5 } });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __started: string[] }).__started.join(' '))).toContain('Comensèm');
});
