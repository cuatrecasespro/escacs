import { expect, test } from '@playwright/test';
import { coach, title, type } from './helpers';

const PGN = '[White "Rival"]\n[Black "Jo"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';

test('revisa un PGN: s’atura al moment clau, pregunta i valora la meva alternativa', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Revisa una partida' }).first().click();
  await page.locator('#pgn-input').fill(PGN);
  await page.getByText('Jo duia negres').click();
  await page.locator('#analyse').click();
  await expect(title(page)).toHaveText('Revisió a punt', { timeout: 30_000 });
  await expect(coach(page)).toContainText('1 error greu');
  await page.locator('#first-key').click();
  await expect(title(page)).toContainText('Moment clau');
  await expect(coach(page)).not.toContainText('Dxf7'); // encara no revela la refutació
  await type(page, 'Cf6');
  await expect(title(page)).toHaveText('Aquesta és la de la partida');
  await expect(coach(page)).toContainText('mat');
  await type(page, 'g6');
  await expect(title(page)).toHaveText(/Perfecte|Molt bé/, { timeout: 20_000 });
  await expect(coach(page)).toContainText('Així evites Dxf7#');
  await page.locator('#next').click();
  await expect(title(page)).toHaveText('3… Cf6');
  await expect(coach(page)).toContainText('El rival fa mat immediatament');
  await page.keyboard.press('ArrowRight');
  await expect(title(page)).toContainText('Dxf7#');
});

test('un PGN il·legible mostra un avís clar', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Revisa una partida' }).first().click();
  await page.locator('#pgn-input').fill('1. e4 e5 2. Ke9');
  await page.locator('#analyse').click();
  await expect(coach(page)).toContainText('No he pogut llegir aquest PGN');
});
