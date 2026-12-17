// Erzeugt die Liga-Datei (siehe src/domain/liga.ts).
//
//   npm run liga -- --out dist/liga/pool.json [--previous alt.json] [--now 2026-12-24T23:10:00Z]
//
// --previous: zuletzt veröffentlichte Datei; ihre Tage bleiben unverändert, es wird nur angehängt.
// Umgebungsvariable LIGA_SEED (optional): ersetzt den Seed aus der Konfiguration, damit sich
// künftige Ergebnisse nicht aus dem öffentlichen Repository vorausberechnen lassen.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateLiga, parseLiga, type LigaConfig } from '../src/domain/liga';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const root = fileURLToPath(new URL('..', import.meta.url));
const cfg = JSON.parse(readFileSync(root + 'liga/liga.config.json', 'utf8')) as LigaConfig;
if (process.env.LIGA_SEED) cfg.seed = process.env.LIGA_SEED;

const out = arg('out') ?? 'dist/liga/pool.json';
const now = arg('now') ? new Date(arg('now')!).getTime() : Date.now();
if (Number.isNaN(now)) throw new Error('--now ist kein gültiges Datum');

let previous = null;
const prevPath = arg('previous');
if (prevPath && existsSync(prevPath)) {
  try {
    previous = parseLiga(JSON.parse(readFileSync(prevPath, 'utf8')));
  } catch {
    previous = null;
  }
  console.log(previous ? `Vorherige Datei übernommen (${previous.pools.length} Pools).` : 'Vorherige Datei unlesbar – alles wird neu aus dem Seed berechnet.');
} else {
  console.log('Keine vorherige Datei – alles wird aus dem Seed berechnet.');
}

const file = generateLiga(cfg, now, previous);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(file));
const running = file.pools.filter((p) => p.closedDays < file.days);
console.log(`${out}: ${file.pools.length} Pools (${running.length} laufend), ${cfg.bots.length} Bots, Stand ${file.generatedAt}`);
