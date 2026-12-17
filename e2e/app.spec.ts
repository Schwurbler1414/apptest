import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { generateLiga, type LigaConfig, type LigaFile } from '../src/domain/liga';
import { dev, devMode, HOME, setup, tab, walk } from './helpers';

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
});

test.use({ permissions: ['geolocation', 'camera', 'accelerometer', 'gyroscope'], geolocation: { ...HOME, accuracy: 8 } });

test('Willkommen, Grenzen und installierbare PWA', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Zieh es durch. Mit Einsatz.' })).toBeVisible();
  await page.getByRole('button', { name: /Was diese Testversion kann/ }).click();
  await expect(page.getByTestId('limits')).toContainText('Health Connect');
  await expect(page.getByTestId('limits')).toContainText('Play Integrity');
  await expect(page.getByTestId('limits')).toContainText('Mock Location');

  const manifest = await (await page.request.get('manifest.webmanifest')).json();
  expect(manifest.name).toBe('Einsatz');
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
  // Service Worker übernimmt und die App startet danach ohne Netz
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Challenge wählen' })).toBeVisible();
  await page.context().setOffline(false);
});

test('Spaziergang: echter GPS-Nachweis, dann Joker, Verfall und Abrechnung', async ({ page, context }) => {
  await setup(page, 'Spaziergang', '10 €', '7 Tage');
  await expect(page.getByTestId('today')).toContainText('1,43 €');
  await devMode(page);

  // Tag 1: Spaziergang mit simuliertem Standort (1,5 m/s ≈ 5,4 km/h)
  await tab(page, 'Heute');
  await page.getByRole('button', { name: 'Spaziergang starten' }).click();
  const stop = walk(context, 1.5);
  await page.getByRole('button', { name: 'Aufzeichnung starten' }).click();
  await expect(page.getByTestId('recording')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Beenden und einreichen' })).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Beenden und einreichen' }).click();
  stop();
  await expect(page.getByTestId('result')).toHaveAttribute('data-verdict', 'ok');
  await expect(page.getByTestId('checks')).toContainText('typisch für Gehen oder Laufen');
  await expect(page.getByTestId('checks')).toContainText('Im Browser nicht prüfbar');
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByTestId('today')).toContainText('erfüllt');

  // Tag 1 abschließen → Tag 2; Daten überleben einen Neustart (IndexedDB)
  await dev(page, /Tag beenden/);
  await expect(page.getByTestId('clock')).toContainText('simuliert');
  await tab(page, 'Heute');
  await expect(page.getByTestId('daylabel')).toContainText('Tag 2 von 7');
  await page.reload();
  await expect(page.getByTestId('daylabel')).toContainText('Tag 2 von 7');
  await expect(page.locator('[data-day="1"]')).toHaveAttribute('data-status', 'done');

  // Tag 2 ohne Nachweis → Joker; Tag 3 ohne Nachweis → Tagessatz verfällt
  await dev(page, /Tag beenden/);
  await dev(page, /Tag beenden/);
  await tab(page, 'Heute');
  await expect(page.getByTestId('daylabel')).toContainText('Tag 4 von 7');
  await expect(page.locator('[data-day="2"]')).toHaveAttribute('data-status', 'joker');
  await expect(page.locator('[data-day="3"]')).toHaveAttribute('data-status', 'miss');
  await expect(page.getByTestId('jokers')).toHaveText('0');
  await expect(page.getByTestId('lost')).toContainText('1,42 €');

  await tab(page, 'Konto');
  await expect(page.getByTestId('journal')).toContainText('Joker eingesetzt');
  await expect(page.getByTestId('journal')).toContainText('Tagessatz verfallen');
  await expect(page.getByTestId('balance')).toContainText('-10,00 €');

  await tab(page, 'Pool');
  await expect(page.getByTestId('pool-checksum')).toContainText('= 0,00 €');
  await page.locator('#nBots').fill('120');
  await expect(page.getByText('121 Personen')).toBeVisible();
  await expect(page.getByTestId('pool-checksum')).toContainText('= 0,00 €');

  // Rest erfüllt vorspulen → Abschluss
  await dev(page, /restliche Tage erfüllt/);
  await tab(page, 'Heute');
  await expect(page.getByTestId('end')).toContainText('Nicht ganz durchgezogen');
  await expect(page.getByTestId('payout')).toContainText('8,58 €');
  await expect(page.getByTestId('checksum')).toContainText('= 0,00 €');
  await tab(page, 'Konto');
  await expect(page.getByTestId('journal')).toContainText('Einsatz zurück');
  await expect(page.getByTestId('balance')).toContainText('-1,42 €');

  await tab(page, 'Heute');
  await page.getByRole('button', { name: 'Nächste Challenge' }).click();
  await expect(page.getByRole('button', { name: 'Challenge wählen' })).toBeVisible();
});

test('Spaziergang mit dem Auto wird abgelehnt', async ({ page, context }) => {
  await setup(page, 'Spaziergang');
  await devMode(page);
  await tab(page, 'Heute');
  await page.getByRole('button', { name: 'Spaziergang starten' }).click();
  const stop = walk(context, 11); // ≈ 40 km/h
  await page.getByRole('button', { name: 'Aufzeichnung starten' }).click();
  await expect(page.getByRole('button', { name: 'Beenden und einreichen' })).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Beenden und einreichen' }).click();
  stop();
  await expect(page.getByTestId('result')).toHaveAttribute('data-verdict', 'rejected');
  await expect(page.getByTestId('checks')).toContainText('schneller als Laufen');
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByTestId('today')).toContainText('abgelehnt');
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
});

test('Gym: Studio festlegen, Geofence, Live-Foto mit Tagescode, Mindestaufenthalt', async ({ page, context }) => {
  await setup(page, 'Gym', '50 €', '30 Tage');
  await devMode(page);
  await tab(page, 'Heute');
  await page.getByRole('button', { name: 'Im Studio einchecken' }).click();
  await page.getByRole('button', { name: 'Hier ist mein Studio' }).click();

  // 2 km entfernt: Check-in gesperrt
  await context.setGeolocation({ latitude: HOME.latitude + 0.018, longitude: HOME.longitude, accuracy: 10 });
  await expect(page.getByText('nicht im Studio')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Jetzt einchecken' })).toBeDisabled();

  // zurück im Studio
  await context.setGeolocation({ ...HOME, accuracy: 10 });
  await expect(page.getByText('im Studio', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Jetzt einchecken' }).click();
  await expect(page.getByTestId('checkedin')).toBeVisible();

  // Foto nur über die Live-Kamera – es gibt kein Datei-Upload-Feld
  await page.getByRole('button', { name: 'Kamera öffnen' }).click();
  await expect(page.locator('input[type=file]')).toHaveCount(0);
  await expect(page.getByTestId('code')).toHaveText(/Code [A-Z]\d-\d\d/);
  await page.getByRole('button', { name: 'Auslösen' }).click();
  await expect(page.getByText('aufgenommen')).toBeVisible();

  await expect(page.getByRole('button', { name: 'Auschecken und einreichen' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Auschecken und einreichen' }).click();
  await expect(page.getByTestId('result')).toHaveAttribute('data-verdict', 'ok');
  await expect(page.getByTestId('score')).toHaveText('100 / 100');
  await expect(page.getByRole('img', { name: /Aufgenommenes Foto/ })).toBeVisible();
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByTestId('today')).toContainText('erfüllt');
});

test('Schritte: Zählung über Bewegungssensor, ohne Ortswechsel nur „wird geprüft“', async ({ page }) => {
  await setup(page, 'Schritte');
  await devMode(page);
  await tab(page, 'Heute');
  await page.getByRole('button', { name: 'Schritte zählen' }).click();
  await expect(page.getByRole('button', { name: /Noch 30 Schritte/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Zählen starten' }).click();

  // Gehbewegung simulieren: 1,9 Schritte pro Sekunde, Standort bleibt gleich (wie Schütteln am Schreibtisch)
  await page.evaluate(() => {
    const t0 = performance.now();
    (window as unknown as { __shake: number }).__shake = window.setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      const z = 9.81 + 3 * Math.sin(2 * Math.PI * 1.9 * t);
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: 0.2, y: 0.1, z }, interval: 16 }));
    }, 16);
  });
  await expect(page.getByRole('button', { name: 'Nachweis einreichen' })).toBeEnabled({ timeout: 40_000 });
  const counted = Number((await page.getByTestId('steps').innerText()).replace('.', ''));
  expect(counted).toBeGreaterThanOrEqual(30);
  await page.evaluate(() => clearInterval((window as unknown as { __shake: number }).__shake));
  await page.getByRole('button', { name: 'Nachweis einreichen' }).click();

  await expect(page.getByTestId('result')).toHaveAttribute('data-verdict', 'review');
  await expect(page.getByTestId('checks')).toContainText('Ortswechsel');
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByTestId('today')).toContainText('wird geprüft');

  // simulierte Prüfung lehnt ab → Tag wieder offen bzw. abgelehnt
  await page.getByRole('button', { name: 'Prüfung: ablehnen' }).click();
  await expect(page.getByTestId('today')).toContainText('abgelehnt');
});

test('30 Tage durchgezogen: Einsatz zurück plus Bonus, Daten zurücksetzen', async ({ page }) => {
  await setup(page, 'Spaziergang', '100 €', '30 Tage');
  await devMode(page, false);
  await dev(page, /ohne Sensoren als erfüllt/);
  await dev(page, /restliche Tage erfüllt/);
  await tab(page, 'Heute');
  await expect(page.getByTestId('end')).toContainText('Durchgezogen!');
  await expect(page.getByTestId('checksum')).toContainText('= 0,00 €');
  await expect(page.locator('[data-testid=calendar] [data-status=done]')).toHaveCount(30);
  await tab(page, 'Konto');
  await expect(page.getByTestId('journal')).toContainText('Bonus aus dem Pool');
  await expect(page.getByTestId('balance')).not.toContainText('-');

  page.on('dialog', (d) => d.accept());
  await dev(page, /Alle Daten zurücksetzen/);
  await expect(page.getByRole('button', { name: 'Challenge wählen' })).toBeVisible();
});

test.describe('iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' });

  test('zeigt den Installationsweg über Safari und die iOS-Grenzen', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('link[rel=apple-touch-icon]')).toHaveAttribute('href', './apple-touch-icon.png');
    expect((await page.request.get('apple-touch-icon.png')).status()).toBe(200);
    await page.getByRole('button', { name: /Was diese Testversion kann/ }).click();
    await expect(page.getByTestId('install-ios')).toContainText('Zum Home-Bildschirm');
    await expect(page.getByTestId('limits')).toContainText('Apple Health');
    await expect(page.getByTestId('limits')).toContainText('iOS 18.4');
  });
});

test.describe('Liga und Health Connect', () => {
  const cfg = JSON.parse(readFileSync(new URL('../liga/liga.config.json', import.meta.url), 'utf8')) as LigaConfig;
  const DAY = 86_400_000;

  test('Liga beitreten, Schritte aus Health Connect (Beispieldaten), Abrechnung erst mit den Bot-Ergebnissen', async ({ page }) => {
    // Die veröffentlichte Liga-Datei wird hier vom Test geliefert
    let file: LigaFile = generateLiga(cfg, Date.now());
    await page.route('**/liga/pool.json', (route) => route.fulfill({ json: file }));

    await page.goto('/');
    await page.getByRole('button', { name: 'Challenge wählen' }).click();
    await page.getByRole('button', { name: /7\.000 Schritte/ }).click();
    await expect(page.getByTestId('mode-liga')).toContainText(`${cfg.bots.length} gesteuerten Mitspielenden`);
    await expect(page.getByTestId('mode-liga')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('summary')).toContainText('25,00 €');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Der Liga beitreten' }).click();
    await expect(page.getByTestId('daylabel')).toContainText('Tag 1 von 7');

    await tab(page, 'Pool');
    await expect(page.getByRole('heading', { name: 'Liga' })).toBeVisible();
    await expect(page.getByTestId('pool-sub')).toContainText(`${cfg.bots.length + 1} Personen`);
    await expect(page.getByTestId('ranking')).toContainText('Lena');
    await expect(page.getByTestId('ranking')).toContainText('versucht es mit Tricks');
    await expect(page.locator('#nBots')).toHaveCount(0);

    // Health Connect mit Beispieldaten: Berechtigung, Quellen, manueller Eintrag zählt nicht
    await devMode(page);
    await page.getByLabel(/Health Connect mit Beispieldaten/).check();
    await tab(page, 'Heute');
    await page.getByRole('button', { name: 'Schritte zählen' }).click();
    await expect(page.getByTestId('hc-permission')).toContainText('ausschließlich Schritte');
    await page.getByRole('button', { name: 'Zugriff erlauben' }).click();
    await expect(page.getByTestId('hc-origins')).toContainText('Samsung Health · gewertet');
    await expect(page.getByTestId('hc-origins')).toContainText('4.000 von Hand eingetragen (zählen nicht)');
    const counted = Number((await page.getByTestId('hc-steps').innerText()).replace('.', ''));
    expect(counted).toBeGreaterThan(5000);
    expect(counted).toBeLessThan(7000); // Samsung allein, nicht Samsung + Google Fit + manuell
    await page.getByRole('button', { name: 'Nachweis einreichen' }).click();
    await expect(page.getByTestId('result')).toHaveAttribute('data-verdict', 'ok');
    await expect(page.getByTestId('checks')).toContainText('von Hand eingetragene Schritte nicht gezählt');
    await page.getByRole('button', { name: 'Fertig' }).click();
    await expect(page.getByTestId('today')).toContainText('erfüllt');

    // Eigene Tage vorspulen: abgerechnet wird noch nicht, weil die Bot-Ergebnisse fehlen
    await dev(page, /restliche Tage erfüllt/);
    await tab(page, 'Heute');
    await expect(page.getByTestId('waiting')).toContainText('Warten auf die Liga');
    await tab(page, 'Konto');
    await expect(page.getByTestId('journal')).not.toContainText('Einsatz zurück');

    // Eine Woche später hat der Workflow alle sieben Tage veröffentlicht
    file = generateLiga(cfg, Date.now() + 8 * DAY, file);
    await tab(page, 'Heute');
    await page.getByRole('button', { name: 'Jetzt nachsehen' }).click();
    await expect(page.getByTestId('end')).toContainText('Durchgezogen!');
    await expect(page.getByTestId('checksum')).toContainText('= 0,00 €');
    await tab(page, 'Pool');
    await expect(page.getByTestId('pool-sub')).toContainText('abgerechnet');
    await expect(page.getByTestId('pool-checksum')).toContainText('= 0,00 €');
    await expect(page.locator('[data-player=me]')).toContainText('durchgezogen');

    // Offline bleibt alles sichtbar (Stand ist gespeichert)
    await page.unroute('**/liga/pool.json');
    await page.route('**/liga/pool.json', (route) => route.abort());
    await page.reload();
    await expect(page.getByTestId('end')).toBeVisible();
    await tab(page, 'Pool');
    await expect(page.getByTestId('ranking')).toContainText('Lena');
  });

  test('ohne Liga-Datei bleibt der lokale Pool nutzbar', async ({ page }) => {
    await page.route('**/liga/pool.json', (route) => route.abort());
    await page.goto('/');
    await page.getByRole('button', { name: 'Challenge wählen' }).click();
    await expect(page.getByTestId('mode-liga')).toContainText('Gerade nicht verfügbar');
    await expect(page.getByTestId('mode-lokal')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('mode-liga').click();
    await expect(page.getByRole('button', { name: 'Der Liga beitreten' })).toBeDisabled();
  });
});
