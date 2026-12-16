// Erzeugt die PNG-Icons aus public/icon.svg mit dem vorinstallierten Chromium.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const svg = readFileSync(new URL('../public/icon.svg', import.meta.url), 'utf8');
const maskable = svg.replace('rx="112"', 'rx="0"').replace('<path', '<g transform="translate(256 256) scale(.78) translate(-256 -256)"><path').replace('</svg>', '</g></svg>');
const browser = await chromium.launch();
for (const [name, size, src] of [['icon-192', 192, svg], ['icon-512', 512, svg], ['icon-maskable-512', 512, maskable], ['apple-touch-icon', 180, maskable]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${src}`);
  await page.screenshot({ path: new URL(`../public/${name}.png`, import.meta.url).pathname, omitBackground: true });
  await page.close();
}
await browser.close();
