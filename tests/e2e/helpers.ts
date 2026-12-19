import { expect, type Page } from '@playwright/test';

export const coach = (page: Page) => page.locator('#coach');
export const title = (page: Page) => page.locator('#chat > .msg.from-coach:not(.typing)').last().locator('.msg-title');

export async function type(page: Page, text: string) {
  await page.locator('#move-input').fill(text);
  await page.locator('#move-input').press('Enter');
}

export async function waitYourTurn(page: Page, timeout = 30_000) {
  // The help for the learner's move exists (hidden while a question waits for an answer).
  await expect(page.locator('#chat .turn-help')).toHaveCount(1, { timeout });
}

export const fenUrl = (fen: string, pause = 0, trick = 0) => `./?pausa=${pause}&trampa=${trick}&fen=${encodeURIComponent(fen)}`;
