// Zustandsübergänge einer Challenge als reine Funktion: Was ist bis „jetzt“ passiert,
// und welche Buchungen entstehen daraus? Die Datenschicht führt das Ergebnis nur noch aus.

import { closeDay, formatEur, forfeitCents, forfeitForNthMiss, jokersFor, misses, settle, simulatePlayers, type DayStatus, type Settlement, type Verdict } from './rules';
import { closedDays, type Span } from './time';
import type { ActivityId } from './proof';

export interface Challenge extends Span {
  id: string;
  act: ActivityId;
  stakeCents: number;
  createdAt: number;
  seed: number;
  /** abgeschlossene Tage, Index 0 = Tag 1 */
  results: DayStatus[];
  /** gesetzt, sobald abgerechnet wurde */
  settledAt?: number;
  /** Pool-Einstellungen zum Zeitpunkt der Abrechnung (danach unveränderlich) */
  settledPool?: PoolConfig;
  studio?: { lat: number; lon: number; accM: number; setAt: number };
}

export interface PoolConfig {
  count: number;
  reliability: number;
}

export type EntryKind = 'deposit' | 'joker' | 'forfeit' | 'review' | 'refund' | 'bonus' | 'note';

/** Eine Zeile im Buchungsjournal. Wird nur angehängt, nie geändert. */
export interface EntryDraft {
  challengeId: string;
  day: number;
  kind: EntryKind;
  title: string;
  sub: string;
  /** Wirkung auf das Spielgeld-Konto */
  cents: number;
  /** nur zur Anzeige: Betrag, der vom gebundenen Einsatz verfällt */
  lockedCents?: number;
}

export function depositEntry(c: Challenge, poolName: string): EntryDraft {
  return { challengeId: c.id, day: 1, kind: 'deposit', title: 'Einsatz gesetzt (Spielgeld)', sub: `Pool „${poolName}“`, cents: -c.stakeCents };
}

export function poolPeople(c: Challenge, pool: PoolConfig, upTo = c.results.length) {
  const sims = simulatePlayers({ seed: c.seed, count: pool.count, reliability: pool.reliability, days: c.days, upTo });
  // „review“ zählt vorläufig als erfüllt
  return [{ id: 'me', name: 'Du', results: c.results.slice(0, upTo) }, ...sims];
}

export function settleChallenge(c: Challenge, pool: PoolConfig, upTo = c.results.length): Settlement {
  return settle(poolPeople(c, pool, upTo), c.stakeCents, c.days);
}

export interface Advance {
  results: DayStatus[];
  entries: EntryDraft[];
  settled: boolean;
}

/**
 * Schließt alle Tage ab, deren Frist (02:00 am Folgetag) verstrichen ist, und rechnet
 * nach dem letzten Tag ab. `bestVerdict(day)` liefert den besten Nachweis des Tages.
 */
export function advance(c: Challenge, now: number, bestVerdict: (day: number) => Verdict | null, pool: PoolConfig): Advance {
  const results = [...c.results];
  const entries: EntryDraft[] = [];
  if (c.settledAt) return { results, entries, settled: false };
  const target = closedDays(now, c);
  const jk = jokersFor(c.days);
  for (let day = results.length + 1; day <= target; day++) {
    const st = closeDay(results, bestVerdict(day), jk);
    results.push(st);
    if (st === 'joker') entries.push({ challengeId: c.id, day, kind: 'joker', title: 'Joker eingesetzt', sub: 'kein gültiger Nachweis, Tag gedeckt', cents: 0 });
    if (st === 'review') entries.push({ challengeId: c.id, day, kind: 'review', title: 'Tag vorläufig gewertet', sub: 'Nachweis wird geprüft', cents: 0 });
    if (st === 'miss') {
      const locked = forfeitForNthMiss(c.stakeCents, c.days, misses(results));
      entries.push({ challengeId: c.id, day, kind: 'forfeit', title: 'Tagessatz verfallen', sub: 'kein gültiger Nachweis, geht in den Pool', cents: 0, lockedCents: -locked });
    }
  }
  let settled = false;
  if (results.length >= c.days) {
    const s = settleChallenge({ ...c, results }, pool);
    const m = misses(results);
    const back = c.stakeCents - forfeitCents(c.stakeCents, c.days, m);
    entries.push({ challengeId: c.id, day: c.days, kind: 'refund', title: 'Einsatz zurück', sub: m ? `${c.days - m} von ${c.days} Tagen gesichert` : 'alle Tage gesichert', cents: back });
    if (!m && s.shareCents > 0) entries.push({ challengeId: c.id, day: c.days, kind: 'bonus', title: 'Bonus aus dem Pool', sub: `${formatEur(s.lostCents)} im Pool ÷ ${s.finishers} Durchzieher`, cents: s.shareCents });
    settled = true;
  }
  return { results, entries, settled };
}
