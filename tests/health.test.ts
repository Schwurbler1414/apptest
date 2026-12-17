import { describe, expect, it } from 'vitest';
import { evaluateHealthSteps, summarizeHealth, type HealthRecord } from '../src/domain/health';

const DAY = Date.UTC(2026, 11, 17, 23, 0); // 18.12. 00:00 Berlin
const END = DAY + 86_400_000;
const MIN = 60_000;
const SAMSUNG = 'com.sec.android.app.shealth';
const FIT = 'com.google.android.apps.fitness';

/** `n` Zehn-Minuten-Blöcke ab 08:00 mit je `per` Schritten */
function blocks(origin: string, n: number, per: number, manual = false): HealthRecord[] {
  return Array.from({ length: n }, (_, i) => ({ start: DAY + 8 * 60 * MIN + i * 10 * MIN, end: DAY + 8 * 60 * MIN + (i + 1) * 10 * MIN, count: per, origin, manual }));
}
const status = (ev: ReturnType<typeof evaluateHealthSteps>, title: string) => ev.checks.find((c) => c.title === title)?.status;
const evalDay = (records: HealthRecord[], goal = 7000) => evaluateHealthSteps(summarizeHealth(records, DAY, END), goal);

describe('Health Connect: manuell vs. automatisch aufgezeichnet', () => {
  it('automatisch aufgezeichnete Schritte aus einer bekannten App: erfüllt', () => {
    const s = summarizeHealth(blocks(SAMSUNG, 80, 100), DAY, END);
    expect(s.counted).toBe(8000);
    expect(s.best?.label).toBe('Samsung Health');
    expect(s.manualSteps).toBe(0);
    const ev = evaluateHealthSteps(s, 7000);
    expect(ev.score).toBe(100);
    expect(ev.verdict).toBe('ok');
    expect(status(ev, 'Aufzeichnungsart')).toBe('ok');
  });

  it('von Hand eingetragene Schritte zählen nicht', () => {
    const manual: HealthRecord = { start: DAY + 12 * 60 * MIN, end: DAY + 12 * 60 * MIN + MIN, count: 8000, origin: FIT, manual: true };
    const s = summarizeHealth([manual], DAY, END);
    expect(s.counted).toBe(0);
    expect(s.manualSteps).toBe(8000);
    expect(s.empty).toBe(false);
    const ev = evaluateHealthSteps(s, 7000);
    expect(status(ev, 'Tagesziel')).toBe('fail');
    expect(status(ev, 'Aufzeichnungsart')).toBe('fail');
    expect(ev.verdict).toBe('rejected');
  });

  it('Ziel nur mit manuellem Nachtrag „erreicht“: abgelehnt, gewertet wird nur der automatische Teil', () => {
    const s = summarizeHealth([...blocks(SAMSUNG, 30, 100), ...blocks(SAMSUNG, 1, 5000, true)], DAY, END);
    expect(s.counted).toBe(3000);
    expect(s.manualSteps).toBe(5000);
    expect(evaluateHealthSteps(s, 7000).verdict).toBe('rejected');
  });

  it('Ziel automatisch erreicht, zusätzlich ein kleiner manueller Eintrag: erfüllt mit Abzug', () => {
    const ev = evalDay([...blocks(SAMSUNG, 80, 100), ...blocks(SAMSUNG, 1, 500, true)]);
    expect(status(ev, 'Aufzeichnungsart')).toBe('warn');
    expect(ev.score).toBe(90);
    expect(ev.verdict).toBe('ok');
  });
});

describe('Health Connect: Quellen und Plausibilität', () => {
  it('zwei Apps melden dieselben Schritte: gewertet wird die beste Quelle, nicht die Summe', () => {
    const s = summarizeHealth([...blocks(SAMSUNG, 80, 100), ...blocks(FIT, 80, 95)], DAY, END);
    expect(s.counted).toBe(8000);
    expect(s.best?.origin).toBe(SAMSUNG);
    expect(s.origins.map((o) => o.steps)).toEqual([8000, 7600]);
  });

  it('unbekannte Quell-App: zählt, aber mit Abzug', () => {
    const ev = evalDay(blocks('com.example.stepfaker', 80, 100));
    expect(status(ev, 'Quelle')).toBe('warn');
    expect(ev.score).toBe(90);
  });

  it('unmögliche Schrittfrequenz (7.000 Schritte in einer Minute): wird geprüft statt erfüllt', () => {
    const ev = evalDay([{ start: DAY + 9 * 60 * MIN, end: DAY + 9 * 60 * MIN + MIN, count: 7000, origin: SAMSUNG, manual: false }]);
    expect(status(ev, 'Plausibilität')).toBe('fail');
    expect(ev.verdict).toBe('review');
  });

  it('unbekannte App mit unmöglicher Frequenz: abgelehnt bleibt aus, aber nie „erfüllt“', () => {
    const ev = evalDay([{ start: DAY + 9 * 60 * MIN, end: DAY + 9 * 60 * MIN, count: 9000, origin: 'com.example.stepfaker', manual: false }]);
    expect(ev.score).toBe(50);
    expect(ev.verdict).toBe('review');
  });

  it('ein langer Eintrag über mehrere Stunden ist plausibel', () => {
    const ev = evalDay([{ start: DAY + 8 * 60 * MIN, end: DAY + 12 * 60 * MIN, count: 9000, origin: FIT, manual: false }]);
    expect(ev.score).toBe(100);
  });

  it('nur Einträge, die am Tag beginnen, zählen', () => {
    const before: HealthRecord = { start: DAY - 5 * MIN, end: DAY + 5 * MIN, count: 900, origin: SAMSUNG, manual: false };
    const inside: HealthRecord = { start: DAY + 5 * MIN, end: DAY + 15 * MIN, count: 800, origin: SAMSUNG, manual: false };
    const lateButInside: HealthRecord = { start: END - 5 * MIN, end: END + 5 * MIN, count: 300, origin: SAMSUNG, manual: false };
    const after: HealthRecord = { start: END, end: END + 10 * MIN, count: 700, origin: SAMSUNG, manual: false };
    const s = summarizeHealth([before, inside, lateButInside, after], DAY, END);
    expect(s.counted).toBe(1100);
    expect(s.lastAt).toBe(END - 1);
  });

  it('keine Einträge: leer, Ziel verfehlt', () => {
    const s = summarizeHealth([], DAY, END);
    expect(s.empty).toBe(true);
    expect(s.best).toBeNull();
    expect(evaluateHealthSteps(s, 7000).verdict).toBe('rejected');
  });
});
