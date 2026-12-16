import { expect, test } from '@playwright/test';
import { coach, fenUrl, title, type, waitYourTurn } from './helpers';

test('partida sencera: jugo, Stockfish respon i l’entrenador valora la jugada', async ({ page }) => {
  await page.goto('./');
  await expect(title(page)).toHaveText('Hola! Juguem una partida?');
  await page.locator('#start').click();
  await page.getByText('Aprenent', { exact: true }).click();
  await page.getByRole('button', { name: 'Comença' }).click();
  await waitYourTurn(page);
  await type(page, 'e4');
  await expect(page.locator('#moves .mv')).toHaveCount(2, { timeout: 30_000 });
  await waitYourTurn(page);
  await expect(page.locator('#moves .mv').first()).toContainText('e4');
  await expect(page.locator('#moves .q').first()).toBeVisible();
  // La partida es conserva si es recarrega la pàgina.
  await page.reload();
  await expect(page.locator('#moves .mv')).toHaveCount(2);
});

test('m’atura abans de respondre un error greu, em pregunta i em deixa desfer', async ({ page }) => {
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3'));
  await waitYourTurn(page);
  await type(page, 'Dxf7+');
  await expect(title(page)).toHaveText('Atura’t un moment!', { timeout: 20_000 });
  await expect(coach(page)).toContainText('Error greu');
  await expect(coach(page)).not.toContainText('Rxf7'); // la resposta no es revela abans de preguntar
  await type(page, 'a6'); // una casella equivocada
  await expect(title(page)).toHaveText('No és aquesta');
  await type(page, 'e8');
  await expect(title(page)).toHaveText('Exacte, ho has vist!');
  await expect(coach(page)).toContainText('perds material (dama)');
  await page.getByRole('button', { name: 'Desfés i busca una altra jugada' }).click();
  await expect(title(page)).toHaveText('Torna-hi');
  await expect(page.locator('#moves .mv')).toHaveCount(0);
});

test('si no recupero una peça, em pregunta què podia capturar', async ({ page }) => {
  // El rival acaba de capturar el cavall de f3 amb l’alfil: cal recuperar-lo.
  await page.goto(fenUrl('rn1qkbnr/ppp2ppp/3p4/4p3/4P3/3P1b2/PPP2PPP/RNBQKB1R w KQkq - 0 4'));
  await waitYourTurn(page);
  await type(page, 'h3');
  await expect(title(page)).toHaveText('Atura’t un moment!', { timeout: 30_000 });
  await expect(coach(page)).toContainText('hi havia alguna cosa per capturar?');
  await type(page, 'f3');
  await expect(title(page)).toHaveText('Exacte, aquesta!');
  await expect(coach(page)).toContainText('capturava l’alfil de f3');
  await page.getByRole('button', { name: 'Desfés i juga-la' }).click();
  await expect(title(page)).toHaveText('Torna-hi');
});

test('explica l’amenaça del rival quan l’hi pregunto', async ({ page }) => {
  await page.goto(fenUrl('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3'));
  await waitYourTurn(page);
  await page.getByRole('button', { name: 'Què vol el rival?' }).click();
  await expect(title(page)).toHaveText('Compte: hi ha una amenaça', { timeout: 20_000 });
  await expect(coach(page)).toContainText('El rival amenaça mat amb Dxf7#');
  await page.getByRole('button', { name: 'Dona’m una pista' }).click();
  await expect(title(page)).toHaveText('Pista 1', { timeout: 20_000 });
});

test('proposa un pla amb passos explicats', async ({ page }) => {
  await page.goto(fenUrl('rnbqkb1r/ppp1pppp/5n2/8/2pP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 2 4'));
  await waitYourTurn(page);
  await page.getByRole('button', { name: 'Quin és el meu pla?' }).click();
  await expect(title(page)).toHaveText(/^El teu pla: /, { timeout: 30_000 });
  await expect(coach(page)).toContainText('Si el rival només esperés, podries fer:');
  await expect(coach(page)).toContainText('1. ');
  await expect(coach(page)).toContainText(/El rival no es quedarà quiet: respondria/);
});

test('pregunta amb opcions si hi ha alguna cosa en perill', async ({ page }) => {
  await page.goto(fenUrl('rnbqkb1r/pppp1ppp/5n2/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3'));
  await expect(title(page)).toHaveText('Abans de moure: hi ha res en perill?', { timeout: 20_000 });
  await page.getByRole('button', { name: 'No, tot està tranquil' }).click();
  await expect(title(page)).toHaveText('No ben bé. Torna-hi.');
  await page.getByRole('button', { name: 'Sí: la teva dama d’h5 està en perill' }).click();
  await expect(title(page)).toHaveText('Exacte!');
  await expect(page.locator('#chat .msg.you')).toHaveCount(2);
  await type(page, 'Dxe5+');
  await expect(page.locator('#chat .msg.you').first()).toHaveText('Jugo Dxe5+');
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
  await page.getByRole('button', { name: '↺ Revisa una partida (PGN)' }).click();
  await expect(page.locator('#mode-name')).toHaveText('Revisa');
});

test('la conversa va de baix a dalt i no em fa saltar si estic rellegint', async ({ page }) => {
  await page.goto(fenUrl('rnbqkb1r/pppp1ppp/5n2/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3'));
  await expect(title(page)).toHaveText('Abans de moure: hi ha res en perill?', { timeout: 20_000 });
  // El missatge més nou és el primer i les respostes hi són just a sota.
  const first = await page.locator('#chat > *').first().getAttribute('class');
  expect(first).toContain('from-coach');
  expect(await page.locator('#chat > *').nth(1).getAttribute('id')).toBe('coach-reply');
  // Si m’allunyo a rellegir, un missatge nou no em mou: surt el botó.
  await page.locator('#chat').evaluate((c) => { c.style.maxHeight = '150px'; c.style.overflow = 'auto'; c.scrollTop = 200; });
  await expect.poll(() => page.locator('#chat').evaluate((c) => c.scrollTop)).toBeGreaterThan(50);
  const before = await page.locator('#chat').evaluate((c) => c.scrollTop);
  await page.getByRole('button', { name: 'No, tot està tranquil' }).evaluate((b: HTMLElement) => b.click());
  await expect(page.locator('#new-msgs')).toBeVisible();
  expect(await page.locator('#chat').evaluate((c) => c.scrollTop)).toBeGreaterThanOrEqual(before);
  await page.locator('#new-msgs').click();
  await expect(page.locator('#new-msgs')).toBeHidden();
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
