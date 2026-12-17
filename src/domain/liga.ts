// „Liga“: gesteuerte Mitspielende ohne Server.
//
// Ein geplanter Workflow ruft täglich generateLiga() auf und veröffentlicht das Ergebnis als
// JSON auf GitHub Pages. Jeden Tag startet ein neuer Pool; die Bots haben Persönlichkeiten aus
// liga/liga.config.json. Veröffentlicht werden nur abgeschlossene Tage – die Datei enthält nie
// Ergebnisse aus der Zukunft, und bereits veröffentlichte Tage werden nicht mehr verändert.

import { jokersFor, mulberry32, type DayStatus } from './rules';
import { addDays, localDate, parseYmd, ymdToString, type Ymd } from './time';

/** Verhalten eines Bot-Typs. Alle Wahrscheinlichkeiten 0–1. */
export interface PersonaConfig {
  beschreibung: string;
  /** Wahrscheinlichkeit, an einem normalen Tag das Ziel zu schaffen */
  quote: number;
  /** abweichende Quote an Samstagen und Sonntagen */
  quoteWochenende?: number;
  /** Änderung der Quote pro Tag der Challenge (negativ = lässt nach) */
  aenderungProTag?: number;
  /** Wochentag („Mo“ … „So“), an dem bewusst pausiert wird, solange ein Joker übrig ist */
  jokerTag?: string;
  /** Wahrscheinlichkeit, den Joker an diesem Tag wirklich zu ziehen */
  jokerWahrscheinlichkeit?: number;
  /** Wahrscheinlichkeit, an einem verpassten Tag einen gefälschten Nachweis einzureichen */
  schummelt?: number;
  /** Wahrscheinlichkeit, dass die Prüfung den gefälschten Nachweis ablehnt */
  erwischt?: number;
}

export interface LigaConfig {
  zeitzone: string;
  /** Grundlage aller Zufallszahlen; kann in der CI durch ein Secret ersetzt werden */
  seed: string;
  pool: {
    tage: number;
    einsatzEuro: number;
    /** so viele Tage bleiben beendete Pools in der Datei */
    aufbewahrenTage: number;
  };
  typen: Record<string, PersonaConfig>;
  bots: { name: string; typ: string }[];
}

export type BotNote = 'erwischt' | 'taktik';

export interface LigaBot {
  id: string;
  name: string;
  typ: string;
  /** Kurzbeschreibung des Typs für die Rangliste */
  label: string;
  /** ein Zeichen je abgeschlossenem Tag: d = erfüllt, j = Joker, m = verpasst */
  results: string;
  /** Besonderheiten je Tag (1-basiert) */
  notes: Record<string, BotNote>;
}

export interface LigaPool {
  /** = Starttag als YYYY-MM-DD */
  id: string;
  startDate: string;
  /** Zahl der Tage, für die Ergebnisse veröffentlicht sind */
  closedDays: number;
  bots: LigaBot[];
}

export interface LigaFile {
  version: 1;
  generatedAt: string;
  tz: string;
  days: number;
  stakeCents: number;
  pools: LigaPool[];
}

const CODE: Record<string, DayStatus> = { d: 'done', j: 'joker', m: 'miss' };
export const decodeResults = (s: string): DayStatus[] => [...s].map((ch) => CODE[ch] ?? 'miss');

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const weekday = (d: Ymd) => WEEKDAYS[new Date(Date.UTC(d.y, d.m - 1, d.d)).getUTCDay()];
const diffDays = (a: Ymd, b: Ymd) => Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86_400_000);
const clamp = (x: number) => Math.min(0.99, Math.max(0.02, x));

const FALLBACK: PersonaConfig = { beschreibung: 'Mitspieler', quote: 0.9 };

/**
 * Ergebnis eines Bots für Tag `day` (1-basiert), abhängig nur von Seed, Pool, Name, Tag und
 * seinem bisherigen Verlauf. Dadurch lässt sich jeder Tag einzeln und reproduzierbar anhängen.
 */
export function botDay(o: { seed: string; poolId: string; name: string; persona: PersonaConfig; day: number; days: number; history: string }): { code: 'd' | 'j' | 'm'; note?: BotNote } {
  const r = mulberry32(hash(`${o.seed}|${o.poolId}|${o.name}|${o.day}`));
  const p = o.persona;
  const date = addDays(parseYmd(o.poolId), o.day - 1);
  const wd = weekday(date);
  const jokerLeft = [...o.history].filter((c) => c === 'j').length < jokersFor(o.days);
  const noProof = (): 'j' | 'm' => (jokerLeft ? 'j' : 'm');

  if (p.jokerTag && wd === p.jokerTag && jokerLeft && r() < (p.jokerWahrscheinlichkeit ?? 1)) return { code: 'j', note: 'taktik' };

  const base = (wd === 'Sa' || wd === 'So') && p.quoteWochenende !== undefined ? p.quoteWochenende : p.quote;
  if (r() < clamp(base + (p.aenderungProTag ?? 0) * (o.day - 1))) return { code: 'd' };

  if (p.schummelt && r() < p.schummelt) {
    // gefälschter Nachweis: fällt er durch, greift wie bei allen der Joker oder der Tag verfällt
    if (r() < (p.erwischt ?? 0.75)) return { code: noProof(), note: 'erwischt' };
    return { code: 'd' };
  }
  return { code: noProof() };
}

/**
 * Erzeugt die Liga-Datei für den Zeitpunkt `now`.
 * `previous` ist die zuletzt veröffentlichte Datei: Was dort steht, bleibt unverändert,
 * es werden nur neue Tage und neue Pools angehängt (Änderungen an der Konfiguration wirken
 * also nur in die Zukunft).
 */
export function generateLiga(cfg: LigaConfig, now: number, previous?: LigaFile | null): LigaFile {
  const today = localDate(now, cfg.zeitzone);
  const days = cfg.pool.tage;
  const pools: LigaPool[] = [];
  const prev = new Map((previous?.pools ?? []).map((p) => [p.id, p]));
  const compatible = !!previous && previous.days === days && previous.tz === cfg.zeitzone;

  // Jeden Tag startet ein Pool. Der Pool von morgen steht schon (leer) drin, damit man ihm
  // direkt nach Mitternacht beitreten kann, auch wenn der Workflow etwas später läuft.
  for (let back = days + cfg.pool.aufbewahrenTage; back >= -1; back--) {
    const start = addDays(today, -back);
    const id = ymdToString(start);
    const closedDays = Math.max(0, Math.min(days, diffDays(today, start)));
    const old = compatible ? prev.get(id) : undefined;
    const roster = old ? old.bots.map((b) => ({ name: b.name, typ: b.typ })) : cfg.bots;
    const bots = roster.map(({ name, typ }): LigaBot => {
      const persona = cfg.typen[typ] ?? FALLBACK;
      const before = old?.bots.find((b) => b.name === name);
      let results = (before?.results ?? '').slice(0, closedDays);
      const notes: Record<string, BotNote> = {};
      for (const [k, v] of Object.entries(before?.notes ?? {})) if (Number(k) <= results.length) notes[k] = v;
      for (let day = results.length + 1; day <= closedDays; day++) {
        const res = botDay({ seed: cfg.seed, poolId: id, name, persona, day, days, history: results });
        results += res.code;
        if (res.note) notes[String(day)] = res.note;
      }
      return { id: slug(name), name, typ, label: persona.beschreibung, results, notes };
    });
    pools.push({ id, startDate: id, closedDays, bots });
  }
  return { version: 1, generatedAt: new Date(now).toISOString(), tz: cfg.zeitzone, days, stakeCents: cfg.pool.einsatzEuro * 100, pools };
}

/** Prüft eine geladene Datei, bevor die App ihr vertraut. Liefert null, wenn sie nicht passt. */
export function parseLiga(x: unknown): LigaFile | null {
  const f = x as LigaFile;
  if (!f || f.version !== 1 || typeof f.tz !== 'string' || !Number.isInteger(f.days) || !Number.isInteger(f.stakeCents) || !Array.isArray(f.pools)) return null;
  for (const p of f.pools) {
    if (typeof p.id !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.startDate) || !Number.isInteger(p.closedDays) || p.closedDays < 0 || p.closedDays > f.days || !Array.isArray(p.bots)) return null;
    for (const b of p.bots) if (typeof b.name !== 'string' || typeof b.results !== 'string' || b.results.length !== p.closedDays || !/^[djm]*$/.test(b.results)) return null;
  }
  return f;
}

/** Pool, dem man zum Zeitpunkt `now` beitreten kann: der, der heute (Liga-Zeitzone) startet. */
export function joinablePool(f: LigaFile, now: number): LigaPool | null {
  const today = ymdToString(localDate(now, f.tz));
  return f.pools.find((p) => p.startDate === today) ?? null;
}
