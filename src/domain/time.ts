// Tagesgrenzen: Ein Tag läuft 00:00–23:59 in der Zeitzone, die beim Start der Challenge galt.
// Nachweise für Tag D dürfen bis 02:00 des Folgetags eingereicht werden; erst dann wird D abgeschlossen.

export const GRACE_MS = 2 * 60 * 60 * 1000;

export interface Ymd {
  y: number;
  m: number;
  d: number;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

function parts(ts: number, tz: string) {
  const o: Record<string, number> = {};
  for (const p of fmt(tz).formatToParts(new Date(ts))) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return o as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Kalenderdatum eines Zeitpunkts in der Zeitzone. */
export function localDate(ts: number, tz: string): Ymd {
  const p = parts(ts, tz);
  return { y: p.year, m: p.month, d: p.day };
}

export function ymdToString(d: Ymd): string {
  return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
}

export function parseYmd(s: string): Ymd {
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d };
}

export function addDays(d: Ymd, n: number): Ymd {
  const t = new Date(Date.UTC(d.y, d.m - 1, d.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

function diffDays(a: Ymd, b: Ymd): number {
  return Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86_400_000);
}

/** Abweichung der Zeitzone von UTC in ms zu einem Zeitpunkt. */
function offsetMs(ts: number, tz: string): number {
  const p = parts(ts, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ts / 1000) * 1000;
}

/** UTC-Zeitstempel einer Ortszeit in der Zeitzone (auch über Sommer-/Winterzeit hinweg korrekt). */
export function zonedToUtc(d: Ymd, hour: number, minute: number, tz: string): number {
  const guess = Date.UTC(d.y, d.m - 1, d.d, hour, minute);
  let ts = guess - offsetMs(guess, tz);
  ts = guess - offsetMs(ts, tz);
  return ts;
}

export interface Span {
  /** Starttag als YYYY-MM-DD in `tz` */
  startDate: string;
  tz: string;
  days: number;
}

/** Tag der Challenge (1-basiert), in den ein Zeitpunkt fällt. Kann < 1 oder > days sein. */
export function dayNumber(ts: number, c: Span): number {
  return diffDays(localDate(ts, c.tz), parseYmd(c.startDate)) + 1;
}

/** Beginn von Tag `day` (00:00 Ortszeit) als UTC-Zeitstempel. */
export function dayStart(day: number, c: Span): number {
  return zonedToUtc(addDays(parseYmd(c.startDate), day - 1), 0, 0, c.tz);
}

/** Bis hierhin (exklusiv) dürfen Nachweise für `day` eingereicht werden: 02:00 des Folgetags. */
export function graceEnd(day: number, c: Span): number {
  return zonedToUtc(addDays(parseYmd(c.startDate), day), 2, 0, c.tz);
}

/** Anzahl der Tage, die zum Zeitpunkt `now` endgültig abgeschlossen sind. */
export function closedDays(now: number, c: Span): number {
  let n = Math.min(c.days, Math.max(0, dayNumber(now, c) - 1));
  // Der gestrige Tag ist erst nach 02:00 abgeschlossen.
  while (n > 0 && now < graceEnd(n, c)) n--;
  return n;
}

/**
 * Ordnet einen Nachweis einem Tag zu: maßgeblich ist, wann die Aktivität
 * aufgezeichnet wurde (`recordedAt`), eingereicht werden darf bis 02:00 danach.
 * Liefert null, wenn der Nachweis außerhalb der Challenge liegt oder zu spät kommt.
 */
export function dayForProof(recordedAt: number, submittedAt: number, c: Span): number | null {
  const day = dayNumber(recordedAt, c);
  if (day < 1 || day > c.days) return null;
  if (submittedAt < recordedAt) return null;
  if (submittedAt >= graceEnd(day, c)) return null;
  return day;
}
