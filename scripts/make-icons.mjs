// Erzeugt alle Icons aus public/icon.svg mit dem vorinstallierten Chromium:
// PWA-Icons, apple-touch-icon sowie Launcher-Icons und Startbild der Android-App.
import { chromium } from 'playwright';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const svg = readFileSync(root + 'public/icon.svg', 'utf8');
const inner = svg.slice(svg.indexOf('<path'), svg.indexOf('</svg>'));
const box = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${body}</svg>`;
const scaled = (k) => `<g transform="translate(256 256) scale(${k}) translate(-256 -256)">${inner}</g>`;

const maskable = box(`<rect width="512" height="512" fill="#2a3cf5"/>${scaled(0.78)}`);
const round = box(`<circle cx="256" cy="256" r="256" fill="#2a3cf5"/>${scaled(0.8)}`);
// Vordergrund des adaptiven Icons: Motiv in der sicheren Mitte, Hintergrundfarbe kommt aus den Ressourcen
const foreground = box(scaled(0.5));

const browser = await chromium.launch();
async function png(path, width, height, body, background = 'transparent') {
  const page = await browser.newPage({ viewport: { width, height } });
  const side = Math.min(width, height);
  await page.setContent(
    `<style>html,body{margin:0;height:100%;background:${background}}body{display:grid;place-items:center}svg{display:block;width:${side}px;height:${side}px}</style>${body}`,
  );
  await page.screenshot({ path: root + path, omitBackground: background === 'transparent' });
  await page.close();
}

await png('public/icon-192.png', 192, 192, svg);
await png('public/icon-512.png', 512, 512, svg);
await png('public/icon-maskable-512.png', 512, 512, maskable);
await png('public/apple-touch-icon.png', 180, 180, maskable);

const res = 'android/app/src/main/res/';
if (existsSync(root + res)) {
  for (const [density, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
    await png(`${res}mipmap-${density}/ic_launcher.png`, 48 * k, 48 * k, svg);
    await png(`${res}mipmap-${density}/ic_launcher_round.png`, 48 * k, 48 * k, round);
    await png(`${res}mipmap-${density}/ic_launcher_foreground.png`, 108 * k, 108 * k, foreground);
  }
  // Startbild: vorhandene Größen der Capacitor-Vorlage beibehalten
  for (const dir of readdirSync(root + res).filter((d) => d.startsWith('drawable'))) {
    const file = `${res}${dir}/splash.png`;
    if (!existsSync(root + file)) continue;
    const head = readFileSync(root + file);
    const [w, h] = [head.readUInt32BE(16), head.readUInt32BE(20)];
    await png(file, w, h, box(scaled(0.42)), '#2a3cf5');
  }
}
await browser.close();
