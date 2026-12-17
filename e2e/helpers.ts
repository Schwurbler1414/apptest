import { expect, type BrowserContext, type Page } from '@playwright/test';

// Berlin Mitte; 1 m ≈ 1/111320 Grad Breite
export const HOME = { latitude: 52.52, longitude: 13.405 };
const M = 1 / 111_320;

export async function setup(page: Page, act: 'Spaziergang' | 'Schritte' | 'Gym', stake = '10 €', days = '7 Tage') {
  await page.goto('/');
  await page.getByRole('button', { name: 'Challenge wählen' }).click();
  await page.getByRole('button', { name: new RegExp(act) }).click();
  await page.getByTestId('mode-lokal').click();
  await page.getByRole('button', { name: stake, exact: true }).click();
  await page.getByRole('button', { name: days }).click();
  await expect(page.getByRole('button', { name: 'Challenge starten' })).toBeDisabled();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Challenge starten' }).click();
  await expect(page.getByTestId('daylabel')).toContainText(`Tag 1 von ${parseInt(days)}`);
}

export async function tab(page: Page, name: 'Heute' | 'Pool' | 'Konto' | 'Mehr') {
  await page.getByRole('navigation').getByRole('button', { name }).click();
}

/** Entwicklermodus über 5 Tipper auf die Versionszeile freischalten. */
export async function devMode(page: Page, shortGoals = true) {
  await tab(page, 'Mehr');
  await expect(page.getByTestId('dev')).toHaveCount(0);
  for (let i = 0; i < 5; i++) await page.getByTestId('version').click();
  await expect(page.getByTestId('dev')).toBeVisible();
  if (shortGoals) await page.getByLabel(/Kurze Ziele/).check();
}

export async function dev(page: Page, button: RegExp) {
  await tab(page, 'Mehr');
  await page.getByRole('button', { name: button }).click();
}

/** Bewegt den simulierten Standort mit `mps` nach Norden, ein Fix pro Sekunde. Liefert eine Stopp-Funktion. */
export function walk(context: BrowserContext, mps: number, accuracy = 8) {
  let n = 0;
  const tick = () => context.setGeolocation({ latitude: HOME.latitude + n++ * mps * M, longitude: HOME.longitude, accuracy }).catch(() => {});
  void tick();
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
}
