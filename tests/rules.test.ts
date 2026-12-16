import { describe, expect, it } from 'vitest';
import { closeDay, dailyRateCents, dayCode, forfeitCents, forfeitForNthMiss, jokersFor, mulberry32, settle, simulatePlayers, verdictFor, type DayStatus, type Participant } from '../src/domain/rules';

const person = (id: string, r: string): Participant => ({ id, results: [...r].map((ch) => ({ d: 'done', j: 'joker', m: 'miss', r: 'review' })[ch] as DayStatus) });

describe('Joker', () => {
  it('2 pro 30 Tage, 1 pro 7 Tage', () => {
    expect(jokersFor(30)).toBe(2);
    expect(jokersFor(7)).toBe(1);
  });

  it('werden automatisch eingesetzt, danach gilt der Tag als verpasst', () => {
    const res: DayStatus[] = [];
    for (const v of [null, 'ok', 'rejected', null] as const) res.push(closeDay(res, v, 2));
    expect(res).toEqual(['joker', 'done', 'joker', 'miss']);
  });

  it('gültiger Nachweis verbraucht keinen Joker; „wird geprüft“ zählt vorläufig', () => {
    expect(closeDay([], 'ok', 1)).toBe('done');
    expect(closeDay([], 'review', 1)).toBe('review');
    expect(closeDay(['joker'], null, 1)).toBe('miss');
    expect(closeDay(['joker'], 'rejected', 1)).toBe('miss');
  });
});

describe('Vertrauenswert', () => {
  it('≥ 80 erfüllt, 40–79 wird geprüft, < 40 abgelehnt', () => {
    expect([100, 80, 79, 40, 39, 0].map(verdictFor)).toEqual(['ok', 'ok', 'review', 'review', 'rejected', 'rejected']);
  });
});

describe('Verfall', () => {
  it('Tagessatz = Einsatz ÷ Tage, in ganzen Cent', () => {
    expect(dailyRateCents(5000, 30)).toBe(167);
    expect(dailyRateCents(1000, 7)).toBe(143);
    expect(forfeitCents(5000, 30, 3)).toBe(500);
    expect(forfeitCents(1000, 30, 1)).toBe(33);
  });

  it('die Tagessätze aller Tage ergeben zusammen exakt den Einsatz', () => {
    for (const stake of [1000, 2500, 5000, 10000])
      for (const days of [7, 30]) {
        let sum = 0;
        for (let n = 1; n <= days; n++) {
          const part = forfeitForNthMiss(stake, days, n);
          expect(Number.isInteger(part)).toBe(true);
          expect(Math.abs(part - stake / days)).toBeLessThan(1);
          sum += part;
        }
        expect(sum).toBe(stake);
        expect(forfeitCents(stake, days, days)).toBe(stake);
      }
  });
});

describe('Abrechnung', () => {
  it('Bonus = verfallene Summe ÷ Durchzieher, Joker-Tage zählen als durchgezogen', () => {
    const s = settle([person('a', 'ddddddd'), person('b', 'dddjddd'), person('c', 'dddjmmd'), person('d', 'mdddddd')], 1000, 7);
    // c: 2 verpasst → floor(2000/7)=285, d: 1 verpasst → 142
    expect(s.forfeits).toEqual([0, 0, 285, 142]);
    expect(s.lostCents).toBe(427);
    expect(s.finishers).toBe(2);
    expect(s.shareCents).toBe(213);
    expect(s.charityCents).toBe(1);
    expect(s.payouts).toEqual([1213, 1213, 715, 858]);
    expect(s.checksum).toBe(0);
  });

  it('Rundungsrest geht an die Spende', () => {
    const s = settle([person('a', 'ddddddd'), person('b', 'ddddddd'), person('c', 'ddddddd'), person('d', 'jmddddd')], 1000, 7);
    expect(s.lostCents).toBe(142);
    expect(s.shareCents).toBe(47);
    expect(s.charityCents).toBe(1);
    expect(s.checksum).toBe(0);
  });

  it('zieht niemand durch, geht der ganze Pool an die Spende', () => {
    const s = settle([person('a', 'jmddddd'), person('b', 'jmmdddd')], 2500, 7);
    expect(s.finishers).toBe(0);
    expect(s.shareCents).toBe(0);
    expect(s.charityCents).toBe(s.lostCents);
    expect(s.checksum).toBe(0);
  });

  it('ziehen alle durch, bekommt jede Person genau ihren Einsatz zurück', () => {
    const s = settle([person('a', 'ddddddd'), person('b', 'djddddd')], 5000, 7);
    expect(s.payouts).toEqual([5000, 5000]);
    expect(s.lostCents + s.charityCents).toBe(0);
  });

  it('Kontrollsumme ist für beliebige Pools 0 und niemand bekommt weniger als 0', () => {
    const r = mulberry32(42);
    for (let run = 0; run < 300; run++) {
      const stake = [1000, 2500, 5000, 10000][Math.floor(r() * 4)];
      const days = r() < 0.5 ? 7 : 30;
      const people = simulatePlayers({ seed: run, count: 1 + Math.floor(r() * 200), reliability: 60 + Math.floor(r() * 40), days, upTo: days });
      const s = settle(people, stake, days);
      expect(s.checksum).toBe(0);
      expect(s.totalCents).toBe(stake * people.length);
      expect(s.charityCents).toBeGreaterThanOrEqual(0);
      if (s.finishers) expect(s.charityCents).toBeLessThan(s.finishers);
      for (const p of s.payouts) {
        expect(Number.isInteger(p)).toBe(true);
        expect(p).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('Pool-Simulation', () => {
  it('ist deterministisch und verlängert frühere Tage nur', () => {
    const o = { seed: 7, count: 30, reliability: 86, days: 30 };
    const a = simulatePlayers({ ...o, upTo: 10 });
    const b = simulatePlayers({ ...o, upTo: 30 });
    expect(a).toEqual(simulatePlayers({ ...o, upTo: 10 }));
    b.forEach((p, i) => expect(p.results.slice(0, 10)).toEqual(a[i].results));
    for (const p of b) expect(p.results.filter((x) => x === 'joker').length).toBeLessThanOrEqual(2);
  });

  it('höhere Zuverlässigkeit bedeutet weniger verpasste Tage', () => {
    const lost = (reliability: number) => settle(simulatePlayers({ seed: 3, count: 200, reliability, days: 30, upTo: 30 }), 5000, 30).lostCents;
    expect(lost(95)).toBeLessThan(lost(65));
  });
});

describe('Tagescode', () => {
  it('ist je Tag stabil, hat das Format „K7-42“ und wechselt täglich', () => {
    expect(dayCode(123, 4)).toBe(dayCode(123, 4));
    const codes = Array.from({ length: 30 }, (_, i) => dayCode(123, i + 1));
    for (const c of codes) expect(c).toMatch(/^[A-Z][1-9]-\d\d$/);
    expect(new Set(codes).size).toBeGreaterThan(25);
  });
});
