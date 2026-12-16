import { expect, type Page } from '@playwright/test';

export const coach = (page: Page) => page.locator('#coach');
export const title = (page: Page) => page.locator('#chat .msg.from-coach:not(.typing)').first().locator('.msg-title');

export async function type(page: Page, text: string) {
  await page.locator('#move-input').fill(text);
  await page.locator('#move-input').press('Enter');
}

export async function waitYourTurn(page: Page, timeout = 30_000) {
  await expect(page.locator('#coach-status')).toHaveText('Et toca a tu', { timeout });
}

export const fenUrl = (fen: string) => `./?fen=${encodeURIComponent(fen)}`;
