// Regel- und Abrechnungslogik als reine Funktionen. Alle Beträge in Cent (Integer).

export const STAKES_EUR = [10, 25, 50, 100] as const;
export const DURATIONS = [7, 30] as const;

export type Verdict = 'ok' | 'review' | 'rejected';
/** Ergebnis eines abgeschlossenen Tages. */
export type DayStatus = 'done' | 'review' | 'joker' | 'miss';

export const OK_FROM = 80;
export const REVIEW_FROM = 40;

export function verdictFor(score: number): Verdict {
  return score >= OK_FROM ? 'ok' : score >= REVIEW_FROM ? 'review' : 'rejected';
}

/** 2 Joker pro 30 Tage, 1 pro 7 Tage. */
export function jokersFor(days: number): number {
  return days >= 30 ? 2 : 1;
}

export const misses = (res: readonly DayStatus[]) => res.filter((x) => x === 'miss').length;
export const jokersUsed = (res: readonly DayStatus[]) => res.filter((x) => x === 'joker').length;

/**
 * Verfallene Summe nach `missed` verpassten Tagen: Einsatz ÷ Tage je Tag.
 * Kumulativ abgerundet, damit die Summe aller Tagessätze exakt den Einsatz ergibt
 * (10 € / 30 Tage = 33,33… Cent → 33, 33, 34, …).
 */
export function forfeitCents(stakeCents: number, days: number, missed: number): number {
  const m = Math.max(0, Math.min(days, missed));
  return Math.floor((stakeCents * m) / days);
}

/** Betrag, der genau beim n-ten verpassten Tag (1-basiert) verfällt. */
export function forfeitForNthMiss(stakeCents: number, days: number, n: number): number {
  return forfeitCents(stakeCents, days, n) - forfeitCents(stakeCents, days, n - 1);
}

/** Angezeigter Tagessatz (gerundet); gebucht wird über forfeitForNthMiss. */
export function dailyRateCents(stakeCents: number, days: number): number {
  return Math.round(stakeCents / days);
}

/**
 * Schließt einen Tag ab. Ohne gültigen Nachweis wird automatisch ein Joker
 * eingesetzt, solange welche übrig sind; danach ist der Tag verpasst.
 * „review“ zählt vorläufig als erfüllt.
 */
export function closeDay(
  soFar: readonly DayStatus[],
  best: Verdict | null,
  jokersTotal: number,
): DayStatus {
  if (best === 'ok') return 'done';
  if (best === 'review') return 'review';
  return jokersUsed(soFar) < jokersTotal ? 'joker' : 'miss';
}

export interface Participant {
  id: string;
  results: readonly DayStatus[];
}

export interface Settlement {
  /** Summe aller Einsätze */
  totalCents: number;
  /** Summe aller verfallenen Tagessätze (= Pool) */
  lostCents: number;
  /** Zahl der Durchzieher (kein verpasster Tag) */
  finishers: number;
  /** Bonus je Durchzieher */
  shareCents: number;
  /** Rundungsrest – bzw. der ganze Pool, falls niemand durchzieht */
  charityCents: number;
  /** Auszahlung je Person, gleiche Reihenfolge wie die Eingabe */
  payouts: number[];
  forfeits: number[];
  /** Einsätze − Auszahlungen − Spende; muss 0 sein */
  checksum: number;
}

/** Rechnet einen Pool ab, in dem alle denselben Einsatz und dieselbe Laufzeit haben. */
export function settle(people: readonly Participant[], stakeCents: number, days: number): Settlement {
  const forfeits = people.map((p) => forfeitCents(stakeCents, days, misses(p.results)));
  const lostCents = forfeits.reduce((a, b) => a + b, 0);
  const finishers = forfeits.filter((f, i) => f === 0 && misses(people[i].results) === 0).length;
  const shareCents = finishers ? Math.floor(lostCents / finishers) : 0;
  const charityCents = lostCents - shareCents * finishers;
  const payouts = people.map((p, i) => stakeCents - forfeits[i] + (misses(p.results) === 0 ? shareCents : 0));
  const totalCents = stakeCents * people.length;
  const checksum = totalCents - payouts.reduce((a, b) => a + b, 0) - charityCents;
  return { totalCents, lostCents, finishers, shareCents, charityCents, payouts, forfeits, checksum };
}

/** Tagescode fürs Gym-Foto, abgeleitet aus Challenge-Seed und Tag (z. B. „K7-42“). */
export function dayCode(seed: number, day: number): string {
  const r = mulberry32((seed ^ Math.imul(day, 0x9e3779b1)) | 0);
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const l = letters[Math.floor(r() * letters.length)];
  const d = 1 + Math.floor(r() * 9);
  const n = 10 + Math.floor(r() * 90);
  return `${l}${d}-${n}`;
}

/** Kleiner deterministischer Zufallsgenerator (für Pool-Simulation und Tagescode). */
export function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = ['Lena', 'Jonas', 'Mira', 'Can', 'Sophie', 'Elias', 'Hannah', 'Noah', 'Aylin', 'Paul', 'Clara', 'Finn', 'Emma', 'Luca', 'Marie', 'Ben', 'Zoe', 'Milan', 'Nora', 'Tim', 'Lea', 'David', 'Ida', 'Leon', 'Selin', 'Max', 'Greta', 'Ole', 'Frieda', 'Jan', 'Amira', 'Theo', 'Rosa', 'Emil', 'Lina', 'Malte', 'Yara', 'Erik', 'Juna', 'Felix', 'Pia', 'Arne', 'Tara', 'Hugo', 'Ella', 'Nils', 'Maja', 'Kian'];

export interface SimPlayer extends Participant {
  name: string;
}

/**
 * Simulierte Mitspielende bis einschließlich Tag `upTo`. Deterministisch je Seed:
 * Wer mehr Tage simuliert, verlängert nur die Ergebnisliste, frühere Tage ändern sich nicht.
 */
export function simulatePlayers(opts: {
  seed: number;
  count: number;
  /** mittlere Zuverlässigkeit in Prozent der Tage */
  reliability: number;
  days: number;
  upTo: number;
}): SimPlayer[] {
  const out: SimPlayer[] = [];
  const jk = jokersFor(opts.days);
  for (let i = 0; i < opts.count; i++) {
    const r = mulberry32(opts.seed * 1000 + i);
    const p = Math.min(0.995, Math.max(0.4, opts.reliability / 100 + (r() - 0.5) * 0.22));
    const results: DayStatus[] = [];
    let j = 0;
    for (let d = 1; d <= Math.min(opts.upTo, opts.days); d++) {
      if (r() < p) results.push('done');
      else if (j < jk) {
        j++;
        results.push('joker');
      } else results.push('miss');
    }
    const round = Math.floor(i / NAMES.length);
    out.push({ id: `sim-${i}`, name: NAMES[i % NAMES.length] + (round ? ` ${round + 1}` : ''), results });
  }
  return out;
}

export function formatEur(cents: number): string {
  return (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}
