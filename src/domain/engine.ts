// Zustandsübergänge einer Challenge als reine Funktion: Was ist bis „jetzt“ passiert,
// und welche Buchungen entstehen daraus? Die Datenschicht führt das Ergebnis nur noch aus.

import { closeDay, formatEur, forfeitCents, forfeitForNthMiss, jokersFor, misses, settle, simulatePlayers, type DayStatus, type Settlement, type Verdict } from './rules';
import { closedDays, type Span } from './time';
import type { ActivityId } from './proof';
import { decodeResults, type BotNote, type LigaPool } from './liga';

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
  /** Mitspielende zum Zeitpunkt der Abrechnung (danach unveränderlich) */
  settledSource?: PoolSource;
  /** ältere Speicherstände: nur die Einstellungen der Simulation */
  settledPool?: PoolConfig;
  /** gesetzt, wenn die Challenge in einem Liga-Pool mit gesteuerten Mitspielenden läuft */
  liga?: { poolId: string };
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

export interface PoolPlayer {
  id: string;
  name: string;
  results: readonly DayStatus[];
  /** Liga: Kurzbeschreibung des Bot-Typs */
  label?: string;
  /** Liga: Besonderheiten je Tag (1-basiert) */
  notes?: Record<string, BotNote>;
}

/** Woher die Mitspielenden kommen: lokal simuliert oder aus der veröffentlichten Liga-Datei. */
export type PoolSource =
  | ({ kind: 'sim' } & PoolConfig)
  | { kind: 'liga'; poolId: string; /** Tage, für die Bot-Ergebnisse vorliegen */ closedDays: number; bots: PoolPlayer[] };

export const simSource = (p: PoolConfig): PoolSource => ({ kind: 'sim', count: p.count, reliability: p.reliability });

export function ligaSource(pool: LigaPool): PoolSource {
  return {
    kind: 'liga',
    poolId: pool.id,
    closedDays: pool.closedDays,
    bots: pool.bots.map((b) => ({ id: `bot-${b.id}`, name: b.name, results: decodeResults(b.results), label: b.label, notes: b.notes })),
  };
}

/** Bis zu diesem Tag liegen die Ergebnisse aller vor (eigene Tage und die der Mitspielenden). */
export function comparableDays(c: Challenge, src: PoolSource): number {
  return src.kind === 'liga' ? Math.min(c.results.length, src.closedDays) : c.results.length;
}

/** Kann abgerechnet werden? In der Liga erst, wenn die Bot-Ergebnisse aller Tage veröffentlicht sind. */
export function sourceComplete(c: Challenge, src: PoolSource): boolean {
  return src.kind === 'sim' || src.closedDays >= c.days;
}

/** Alle im Pool, die eigene Person zuerst, jeweils mit den Ergebnissen bis Tag `upTo`. */
export function poolPeople(c: Challenge, src: PoolSource, upTo = comparableDays(c, src)): PoolPlayer[] {
  // „review“ zählt vorläufig als erfüllt
  const me: PoolPlayer = { id: 'me', name: 'Du', results: c.results.slice(0, upTo) };
  if (src.kind === 'liga') return [me, ...src.bots.map((b) => ({ ...b, results: b.results.slice(0, upTo) }))];
  return [me, ...simulatePlayers({ seed: c.seed, count: src.count, reliability: src.reliability, days: c.days, upTo })];
}

export function settleChallenge(c: Challenge, src: PoolSource, upTo = comparableDays(c, src)): Settlement {
  return settle(poolPeople(c, src, upTo), c.stakeCents, c.days);
}

export interface Advance {
  results: DayStatus[];
  entries: EntryDraft[];
  settled: boolean;
}

/**
 * Schließt alle Tage ab, deren Frist (02:00 am Folgetag) verstrichen ist, und rechnet
 * nach dem letzten Tag ab – in der Liga erst, wenn auch die Ergebnisse der Mitspielenden für
 * alle Tage vorliegen. `bestVerdict(day)` liefert den besten Nachweis des Tages.
 */
export function advance(c: Challenge, now: number, bestVerdict: (day: number) => Verdict | null, src: PoolSource): Advance {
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
  if (results.length >= c.days && sourceComplete(c, src)) {
    const s = settleChallenge({ ...c, results }, src);
    const m = misses(results);
    const back = c.stakeCents - forfeitCents(c.stakeCents, c.days, m);
    entries.push({ challengeId: c.id, day: c.days, kind: 'refund', title: 'Einsatz zurück', sub: m ? `${c.days - m} von ${c.days} Tagen gesichert` : 'alle Tage gesichert', cents: back });
    if (!m && s.shareCents > 0) entries.push({ challengeId: c.id, day: c.days, kind: 'bonus', title: 'Bonus aus dem Pool', sub: `${formatEur(s.lostCents)} im Pool ÷ ${s.finishers} Durchzieher`, cents: s.shareCents });
    settled = true;
  }
  return { results, entries, settled };
}
