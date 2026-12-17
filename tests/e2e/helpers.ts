import { expect, type Page } from '@playwright/test';

export const coach = (page: Page) => page.locator('#coach');
export const title = (page: Page) => page.locator('#chat > .msg.from-coach:not(.typing)').last().locator('.msg-title');

export async function type(page: Page, text: string) {
  await page.locator('#move-input').fill(text);
  await page.locator('#move-input').press('Enter');
}

export async function waitYourTurn(page: Page, timeout = 30_000) {
  // The turn box exists (it is hidden while a question waits for an answer).
  await expect(page.locator('#coach-actions.turn .turn-bubble')).toHaveCount(1, { timeout });
}

export const fenUrl = (fen: string, pause = 0) => `./?pausa=${pause}&fen=${encodeURIComponent(fen)}`;
