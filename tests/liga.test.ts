import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { botDay, decodeResults, generateLiga, joinablePool, parseLiga, type LigaConfig, type LigaFile } from '../src/domain/liga';
import { advance, comparableDays, depositEntry, ligaSource, poolPeople, settleChallenge, type Challenge, type EntryDraft } from '../src/domain/engine';
import { jokersFor, type Verdict } from '../src/domain/rules';
import { graceEnd } from '../src/domain/time';

const cfg = JSON.parse(readFileSync(new URL('../liga/liga.config.json', import.meta.url), 'utf8')) as LigaConfig;
const B = (iso: string) => new Date(iso).getTime();
const HOUR = 3_600_000;
const pool = (f: LigaFile, id: string) => f.pools.find((p) => p.id === id)!;

describe('Liga-Konfiguration', () => {
  it('hat 10 bis 20 Bots, alle mit bekanntem Typ und eindeutigem Namen', () => {
    expect(cfg.bots.length).toBeGreaterThanOrEqual(10);
    expect(cfg.bots.length).toBeLessThanOrEqual(20);
    for (const b of cfg.bots) expect(cfg.typen[b.typ], b.typ).toBeDefined();
    expect(new Set(cfg.bots.map((b) => b.name)).size).toBe(cfg.bots.length);
    for (const t of Object.values(cfg.typen)) expect(t.beschreibung.length).toBeGreaterThan(3);
  });
});

describe('Bot-Generator', () => {
  const now = B('2026-12-20T12:00:00+01:00');

  it('ist deterministisch: gleiche Konfiguration und gleicher Zeitpunkt ergeben dieselbe Datei', () => {
    expect(generateLiga(cfg, now)).toEqual(generateLiga(cfg, now));
    const other = generateLiga({ ...cfg, seed: 'anderer-seed' }, now);
    expect(other.pools.map((p) => p.bots.map((b) => b.results))).not.toEqual(generateLiga(cfg, now).pools.map((p) => p.bots.map((b) => b.results)));
  });

  it('enthält keine Zukunft: nur Tage, die in Berlin schon vorbei sind', () => {
    for (let h = 0; h < 24 * 12; h += 5) {
      const t = B('2026-12-14T00:00:00+01:00') + h * HOUR + 17 * 60_000;
      const f = generateLiga(cfg, t);
      expect(parseLiga(JSON.parse(JSON.stringify(f)))).not.toBeNull();
      for (const p of f.pools) {
        // Tag d endet um Mitternacht nach Start + d Tagen
        for (let d = 1; d <= p.closedDays; d++) expect(B(`${p.startDate}T00:00:00+01:00`) + d * 24 * HOUR).toBeLessThanOrEqual(t);
        if (p.closedDays < f.days) expect(B(`${p.startDate}T00:00:00+01:00`) + (p.closedDays + 1) * 24 * HOUR).toBeGreaterThan(t);
        for (const b of p.bots) {
          expect(b.results.length).toBe(p.closedDays);
          for (const day of Object.keys(b.notes)) expect(Number(day)).toBeLessThanOrEqual(p.closedDays);
        }
      }
    }
  });

  it('kurz vor Mitternacht ist der laufende Tag noch nicht veröffentlicht, kurz danach schon', () => {
    const before = generateLiga(cfg, B('2026-12-17T23:55:00+01:00'));
    const after = generateLiga(cfg, B('2026-12-18T00:05:00+01:00'));
    expect(pool(before, '2026-12-17').closedDays).toBe(0);
    expect(pool(after, '2026-12-17').closedDays).toBe(1);
    // Sommerzeit: Mitternacht in Berlin ist dann 22:00 UTC
    expect(pool(generateLiga(cfg, Date.UTC(2026, 6, 10, 21, 55)), '2026-07-10').closedDays).toBe(0);
    expect(pool(generateLiga(cfg, Date.UTC(2026, 6, 10, 22, 5)), '2026-07-10').closedDays).toBe(1);
  });

  it('spätere Stände verlängern frühere nur (kein Tag ändert sich nachträglich)', () => {
    const early = generateLiga(cfg, now);
    const late = generateLiga(cfg, now + 3 * 24 * HOUR);
    for (const p of early.pools) {
      const q = late.pools.find((x) => x.id === p.id);
      if (!q) continue;
      p.bots.forEach((b, i) => expect(q.bots[i].results.startsWith(b.results)).toBe(true));
    }
  });

  it('veröffentlichte Tage bleiben auch nach einer Konfigurationsänderung unverändert', () => {
    const published = generateLiga(cfg, now);
    const changed: LigaConfig = { ...cfg, seed: 'neu', typen: { ...cfg.typen, zuverlaessig: { beschreibung: 'jetzt faul', quote: 0.05 } }, bots: [...cfg.bots, { name: 'Neuling', typ: 'solide' }] };
    const next = generateLiga(changed, now + 24 * HOUR, published);
    for (const p of published.pools) {
      const q = next.pools.find((x) => x.id === p.id);
      if (!q) continue;
      expect(q.bots.map((b) => b.name)).toEqual(p.bots.map((b) => b.name)); // laufende Pools behalten ihre Besetzung
      p.bots.forEach((b, i) => expect(q.bots[i].results.startsWith(b.results)).toBe(true));
    }
    // neue Pools bekommen die neue Besetzung
    expect(next.pools[next.pools.length - 1].bots.some((b) => b.name === 'Neuling')).toBe(true);
  });

  it('jeden Tag startet ein Pool; der von morgen steht schon leer bereit', () => {
    const f = generateLiga(cfg, now);
    expect(joinablePool(f, now)?.id).toBe('2026-12-20');
    expect(joinablePool(f, now)?.closedDays).toBe(0);
    expect(pool(f, '2026-12-21').closedDays).toBe(0);
    expect(joinablePool(f, now + 13 * HOUR)?.id).toBe('2026-12-21'); // 01:00 am Folgetag, ohne neue Datei
    expect(f.pools.every((p) => p.startDate <= '2026-12-21')).toBe(true);
    expect(f.stakeCents).toBe(2500);
  });

  it('hält die Joker-Regel ein und zeigt die Persönlichkeiten', () => {
    const f = generateLiga(cfg, B('2027-06-30T12:00:00+02:00'));
    const done: Record<string, number[]> = {};
    let caught = 0;
    let tactic = 0;
    for (const p of f.pools.filter((x) => x.closedDays === f.days))
      for (const b of p.bots) {
        expect([...b.results].filter((c) => c === 'j').length).toBeLessThanOrEqual(jokersFor(f.days));
        expect(b.results.indexOf('m') === -1 || b.results.indexOf('j') !== -1 && b.results.indexOf('j') < b.results.indexOf('m')).toBe(true);
        (done[b.typ] ??= []).push([...b.results].filter((c) => c === 'd').length / f.days);
        for (const n of Object.values(b.notes)) n === 'erwischt' ? caught++ : tactic++;
      }
    const avg = (t: string) => done[t].reduce((a, x) => a + x, 0) / done[t].length;
    expect(avg('zuverlaessig')).toBeGreaterThan(avg('wackelkandidat'));
    expect(avg('zuverlaessig')).toBeGreaterThan(0.9);
    expect(caught).toBeGreaterThan(0);
    expect(tactic).toBeGreaterThan(0);
  });

  it('Schnellstarter lassen nach, Wochenendmuffel schwächeln am Wochenende', () => {
    const rate = (typ: string, name: string, pick: (day: number, poolId: string) => boolean) => {
      let ok = 0;
      let n = 0;
      for (let k = 0; k < 400; k++) {
        const poolId = `2026-${String(1 + (k % 12)).padStart(2, '0')}-${String(1 + (k % 28)).padStart(2, '0')}`;
        for (let day = 1; day <= 7; day++) {
          if (!pick(day, poolId)) continue;
          n++;
          if (botDay({ seed: `s${k}`, poolId, name, persona: cfg.typen[typ], day, days: 7, history: '' }).code === 'd') ok++;
        }
      }
      return ok / n;
    };
    expect(rate('schnellstarter', 'A', (d) => d === 1)).toBeGreaterThan(rate('schnellstarter', 'A', (d) => d === 7) + 0.2);
    const isWeekend = (day: number, id: string) => [0, 6].includes(new Date(Date.parse(`${id}T12:00:00Z`) + (day - 1) * 86_400_000).getUTCDay());
    expect(rate('wochenendmuffel', 'H', (d, id) => !isWeekend(d, id))).toBeGreaterThan(rate('wochenendmuffel', 'H', isWeekend) + 0.3);
  });
});

describe('parseLiga', () => {
  const f = generateLiga(cfg, B('2026-12-20T12:00:00+01:00'));
  it('nimmt gültige Dateien an', () => expect(parseLiga(JSON.parse(JSON.stringify(f)))).not.toBeNull());
  it('lehnt kaputte Dateien und solche mit mehr Ergebnissen als abgeschlossenen Tagen ab', () => {
    expect(parseLiga(null)).toBeNull();
    expect(parseLiga({ version: 2 })).toBeNull();
    const bad = JSON.parse(JSON.stringify(f)) as LigaFile;
    bad.pools[bad.pools.length - 1].bots[0].results = 'ddd';
    expect(parseLiga(bad)).toBeNull();
    const bad2 = JSON.parse(JSON.stringify(f)) as LigaFile;
    bad2.pools[0].closedDays = 99;
    expect(parseLiga(bad2)).toBeNull();
  });
});

describe('Zusammenführung: eigene Tage + Liga-Bots in der Abrechnung', () => {
  const START = '2026-12-14';
  const base: Challenge = { id: 'c1', act: 'steps', stakeCents: 2500, days: 7, tz: 'Europe/Berlin', startDate: START, createdAt: 0, seed: 1, results: [], liga: { poolId: START } };
  const at = (iso: string) => ligaSource(pool(generateLiga(cfg, B(iso)), START));
  const all = (v: Verdict | null) => () => v;

  it('Zwischenstand vergleicht nur Tage, die für alle vorliegen', () => {
    const src = at('2026-12-16T12:00:00+01:00'); // Bots: 2 Tage veröffentlicht
    expect(src.kind === 'liga' && src.closedDays).toBe(2);
    const c: Challenge = { ...base, results: ['done', 'done', 'joker'] };
    expect(comparableDays(c, src)).toBe(2);
    const people = poolPeople(c, src);
    expect(people[0]).toMatchObject({ id: 'me', results: ['done', 'done'] });
    expect(people).toHaveLength(cfg.bots.length + 1);
    for (const p of people) expect(p.results).toHaveLength(2);
    expect(settleChallenge(c, src).checksum).toBe(0);
    // eigene Tage hinken hinterher (App war zu): auch dann nur gemeinsame Tage
    expect(comparableDays({ ...base, results: ['done'] }, src)).toBe(1);
  });

  it('abgerechnet wird erst, wenn die Bot-Ergebnisse aller Tage veröffentlicht sind', () => {
    const stale = at('2026-12-20T12:00:00+01:00'); // 6 von 7 Tagen
    const end = graceEnd(7, base);
    const a = advance(base, end, all('ok'), stale);
    expect(a.results).toHaveLength(7);
    expect(a.settled).toBe(false);
    expect(a.entries.some((e) => e.kind === 'refund')).toBe(false);

    const complete = at('2026-12-21T00:05:00+01:00');
    const b = advance({ ...base, results: a.results }, end + HOUR, all('ok'), complete);
    expect(b.settled).toBe(true);
    expect(b.entries.map((e) => e.kind).slice(0, 1)).toEqual(['refund']);
  });

  it('durchgezogen gegen die Bots: Einsatz zurück plus Anteil am Pool, Kontrollsumme 0', () => {
    const src = at('2026-12-21T00:05:00+01:00');
    const a = advance(base, graceEnd(7, base), all('ok'), src);
    const journal: EntryDraft[] = [depositEntry(base, 'Liga'), ...a.entries];
    const s = settleChallenge({ ...base, results: a.results }, src);
    expect(s.checksum).toBe(0);
    expect(s.totalCents).toBe(2500 * (cfg.bots.length + 1));
    const botMisses = src.kind === 'liga' ? src.bots.reduce((n, b) => n + b.results.filter((x) => x === 'miss').length, 0) : 0;
    expect(botMisses).toBeGreaterThan(0);
    expect(s.lostCents).toBeGreaterThan(0);
    expect(s.payouts[0]).toBe(2500 + s.shareCents);
    expect(journal.reduce((x, e) => x + e.cents, 0)).toBe(s.shareCents);
    expect(s.finishers).toBe(1 + (src.kind === 'liga' ? src.bots.filter((b) => !b.results.includes('miss')).length : 0));
  });

  it('selbst nichts geschafft: Joker, dann verfallen Tagessätze in den Pool der Bots', () => {
    const src = at('2026-12-21T00:05:00+01:00');
    const a = advance(base, graceEnd(7, base), all(null), src);
    expect(a.results).toEqual(['joker', 'miss', 'miss', 'miss', 'miss', 'miss', 'miss']);
    const s = settleChallenge({ ...base, results: a.results }, src);
    expect(s.forfeits[0]).toBe(Math.floor((2500 * 6) / 7));
    expect(s.payouts[0]).toBe(2500 - s.forfeits[0]);
    expect(s.checksum).toBe(0);
  });

  it('decodeResults übersetzt die Kurzform', () => {
    expect(decodeResults('djm')).toEqual(['done', 'joker', 'miss']);
  });
});
