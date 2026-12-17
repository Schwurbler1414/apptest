import { describe, expect, it } from 'vitest';
import { advance, depositEntry, settleChallenge, simSource, type Challenge, type EntryDraft } from '../src/domain/engine';
import type { Verdict } from '../src/domain/rules';
import { graceEnd } from '../src/domain/time';

const base: Challenge = { id: 'c1', act: 'walk', stakeCents: 2500, days: 7, tz: 'Europe/Berlin', startDate: '2026-06-01', createdAt: 0, seed: 11, results: [] };
const pool = simSource({ count: 20, reliability: 85 });
const verdicts = (v: Record<number, Verdict>) => (day: number) => v[day] ?? null;

function play(v: Record<number, Verdict>) {
  let c = base;
  const journal: EntryDraft[] = [depositEntry(c, 'Test')];
  for (let day = 1; day <= 7; day++) {
    const a = advance(c, graceEnd(day, c), verdicts(v), pool);
    journal.push(...a.entries);
    c = { ...c, results: a.results, ...(a.settled ? { settledAt: 1 } : {}) };
  }
  return { c, journal };
}

describe('Ablauf einer Challenge', () => {
  it('schließt vor 02:00 nichts ab und danach genau einen Tag', () => {
    expect(advance(base, graceEnd(1, base) - 1, verdicts({}), pool).results).toEqual([]);
    const a = advance(base, graceEnd(1, base), verdicts({ 1: 'ok' }), pool);
    expect(a.results).toEqual(['done']);
    expect(a.entries).toEqual([]);
  });

  it('holt mehrere versäumte Tage auf einmal nach (App war geschlossen)', () => {
    const a = advance(base, graceEnd(4, base), verdicts({ 2: 'ok' }), pool);
    expect(a.results).toEqual(['joker', 'done', 'miss', 'miss']);
    expect(a.entries.map((e) => [e.day, e.kind, e.lockedCents])).toEqual([
      [1, 'joker', undefined],
      [3, 'forfeit', -357],
      [4, 'forfeit', -357],
    ]);
  });

  it('durchgezogen: Einsatz zurück plus Bonus, Saldo = Bonus', () => {
    const { c, journal } = play({ 1: 'ok', 2: 'ok', 3: 'ok', 4: 'ok', 5: 'ok', 6: 'ok', 7: 'ok' });
    expect(c.settledAt).toBeDefined();
    const s = settleChallenge(c, pool);
    expect(s.checksum).toBe(0);
    expect(journal.map((e) => e.kind)).toEqual(['deposit', 'refund', ...(s.shareCents ? ['bonus'] : [])]);
    expect(journal.reduce((a, e) => a + e.cents, 0)).toBe(s.shareCents);
    expect(s.payouts[0]).toBe(2500 + s.shareCents);
  });

  it('zwei Tage ohne Nachweis: erst Joker, dann verfällt ein Tagessatz und es gibt keinen Bonus', () => {
    const { c, journal } = play({ 1: 'ok', 2: 'ok', 4: 'ok', 5: 'rejected', 6: 'ok', 7: 'review' });
    expect(c.results).toEqual(['done', 'done', 'joker', 'done', 'miss', 'done', 'review']);
    const s = settleChallenge(c, pool);
    expect(journal.some((e) => e.kind === 'bonus')).toBe(false);
    expect(journal.reduce((a, e) => a + e.cents, 0)).toBe(-357);
    expect(s.payouts[0]).toBe(2500 - 357);
    expect(s.checksum).toBe(0);
  });

  it('nach der Abrechnung passiert nichts mehr', () => {
    const { c } = play({});
    const again = advance(c, graceEnd(7, c) + 1e9, verdicts({}), pool);
    expect(again.entries).toEqual([]);
    expect(again.settled).toBe(false);
  });
});
