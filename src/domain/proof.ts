// Plausibilitätsprüfung: aus den Messwerten wird eine sichtbare Prüfliste
// und daraus ein Vertrauenswert 0–100.

import type { TrackStats } from './geo';
import { cadenceCv, cadencePerMin, type CadenceStats } from './steps';
import { verdictFor, type Verdict } from './rules';

export type ActivityId = 'steps' | 'walk' | 'gym';

export interface Activity {
  id: ActivityId;
  name: string;
  desc: string;
  verb: string;
  /** Tagesziel: Schritte bzw. Minuten */
  goal: number;
  /** verkürztes Ziel für den Entwicklermodus: Schritte bzw. Sekunden */
  shortGoal: number;
}

export const ACTIVITIES: Record<ActivityId, Activity> = {
  steps: { id: 'steps', name: '7.000 Schritte', desc: 'Schrittzähler über den Bewegungssensor, solange die App offen ist', verb: 'Schritte zählen', goal: 7000, shortGoal: 30 },
  walk: { id: 'walk', name: '30 Min. Spaziergang', desc: 'Aufzeichnung mit GPS in der App', verb: 'Spaziergang starten', goal: 30, shortGoal: 20 },
  gym: { id: 'gym', name: '45 Min. Gym', desc: 'Check-in am Studio plus Live-Foto mit Tagescode', verb: 'Im Studio einchecken', goal: 45, shortGoal: 15 },
};

/** Ziel in der Einheit, in der gemessen wird: Schritte bzw. Millisekunden. */
export function goalFor(act: ActivityId, short: boolean): number {
  const a = ACTIVITIES[act];
  if (act === 'steps') return short ? a.shortGoal : a.goal;
  return short ? a.shortGoal * 1000 : a.goal * 60_000;
}

export type CheckStatus = 'ok' | 'warn' | 'fail' | 'info';

export interface Check {
  status: CheckStatus;
  title: string;
  detail: string;
  /** Abzug vom Vertrauenswert */
  penalty: number;
}

export interface Evaluation {
  score: number;
  verdict: Verdict;
  checks: Check[];
}

const ok = (title: string, detail: string): Check => ({ status: 'ok', title, detail, penalty: 0 });
const warn = (title: string, detail: string, penalty: number): Check => ({ status: 'warn', title, detail, penalty });
const fail = (title: string, detail: string, penalty: number): Check => ({ status: 'fail', title, detail, penalty });

/** Im Browser grundsätzlich nicht prüfbar – wird ehrlich als Hinweis ohne Wertung gezeigt. */
const INTEGRITY: Check = {
  status: 'info',
  title: 'Gerät und App echt',
  detail: 'Im Browser nicht prüfbar (kein Play Integrity, keine Erkennung simulierter Standorte)',
  penalty: 0,
};

function finish(checks: Check[]): Evaluation {
  const score = Math.max(0, Math.min(100, 100 - checks.reduce((a, c) => a + c.penalty, 0)));
  return { score, verdict: verdictFor(score), checks: [...checks, INTEGRITY] };
}

const num = (n: number, digits = 0) => n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const fmtKm = (m: number) => (m >= 1000 ? `${num(m / 1000, 2)} km` : `${num(m)} m`);
export function fmtDur(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h) return `${h} Std. ${m} Min.`;
  if (m && sec && m < 5) return `${m} Min. ${sec} Sek.`;
  return m ? `${m} Min.` : `${sec} Sek.`;
}

function accuracyCheck(t: TrackStats): Check {
  const title = 'GPS-Genauigkeit';
  if (t.medianAccM === null) return fail(title, 'keine brauchbaren Positionen empfangen', 30);
  const rejShare = t.points ? t.rejected / t.points : 0;
  if (rejShare > 0.5) return fail(title, `${num(rejShare * 100)} % der Positionen zu ungenau (> 50 m)`, 25);
  if (t.medianAccM > 25) return warn(title, `im Mittel ± ${num(t.medianAccM)} m`, 10);
  return ok(title, `im Mittel ± ${num(t.medianAccM)} m`);
}

// ---------- Spaziergang / Lauf ----------

export interface WalkInput {
  track: TrackStats;
  /** während der Aufzeichnung gezählte Schritte; null = kein Bewegungssensor */
  steps: number | null;
  goalMs: number;
}

export function evaluateWalk(w: WalkInput): Evaluation {
  const t = w.track;
  const checks: Check[] = [];

  checks.push(
    t.durationMs >= w.goalMs
      ? ok('Dauer', `${fmtDur(t.durationMs)} aufgezeichnet, Ziel ${fmtDur(w.goalMs)}`)
      : fail('Dauer', `${fmtDur(t.durationMs)} aufgezeichnet, Ziel ${fmtDur(w.goalMs)}`, 70),
  );

  const kmh = `Ø ${num(t.avgKmh, 1)} km/h auf ${fmtKm(t.distanceM)}`;
  if (t.avgKmh > 15) checks.push(fail('Tempo', `${kmh} – schneller als Laufen`, 45));
  else if (t.avgKmh < 2) checks.push(fail('Tempo', `${kmh} – kaum Bewegung`, 45));
  else if (t.avgKmh < 3) checks.push(warn('Tempo', `${kmh} – langsamer als Gehtempo (3–15 km/h)`, 15));
  else checks.push(ok('Tempo', `${kmh}, typisch für Gehen oder Laufen`));

  if (t.fastShare > 0.1) checks.push(fail('Schnelle Abschnitte', `${num(t.fastShare * 100)} % der Zeit über 15 km/h`, 35));
  else if (t.fastShare > 0.03) checks.push(warn('Schnelle Abschnitte', `${num(t.fastShare * 100)} % der Zeit über 15 km/h`, 10));
  else checks.push(ok('Schnelle Abschnitte', 'keine Abschnitte über 15 km/h'));

  if (t.jumps >= 3) checks.push(fail('Sprünge in der Route', `${t.jumps} Sprünge mit über 36 km/h`, 40));
  else if (t.jumps >= 1) checks.push(fail('Sprünge in der Route', `${t.jumps} Sprung mit über 36 km/h`.replace('1 Sprung', 'ein Sprung'), 25));
  else checks.push(ok('Sprünge in der Route', 'keine Sprünge'));

  checks.push(accuracyCheck(t));

  if (t.durationMs > 0 && t.gapTotalMs / t.durationMs > 0.25) checks.push(fail('Lückenlose Aufzeichnung', `${fmtDur(t.gapTotalMs)} ohne Position`, 30));
  else if (t.maxGapMs > 120_000) checks.push(warn('Lückenlose Aufzeichnung', `längste Lücke ${fmtDur(t.maxGapMs)}`, 10));
  else checks.push(ok('Lückenlose Aufzeichnung', 'durchgehend Positionen empfangen'));

  const title = 'Schritte passen zur Strecke';
  if (w.steps === null) checks.push(warn(title, 'nicht prüfbar: Bewegungssensor liefert keine Daten', 10));
  else if (t.distanceM < 50) checks.push(warn(title, 'zu wenig Strecke für einen Abgleich', 5));
  else {
    const perM = w.steps / t.distanceM;
    const d = `${num(w.steps)} Schritte auf ${fmtKm(t.distanceM)}`;
    if (perM < 0.2) checks.push(fail(title, d, 35));
    else if (perM < 0.5) checks.push(warn(title, d, 15));
    else checks.push(ok(title, d));
  }
  return finish(checks);
}

// ---------- Schritte ----------

export interface StepsInput {
  steps: number;
  goal: number;
  cadence: CadenceStats;
  /** GPS-Strecke während des Zählens; null = Standort nicht verfügbar */
  gpsDistanceM: number | null;
}

/** grobe Schrittlänge zum Abgleich mit GPS */
const STRIDE_M = 0.7;

export function evaluateSteps(s: StepsInput): Evaluation {
  const checks: Check[] = [];
  checks.push(
    s.steps >= s.goal
      ? ok('Tagesziel', `${num(s.steps)} von ${num(s.goal)} Schritten`)
      : fail('Tagesziel', `${num(s.steps)} von ${num(s.goal)} Schritten`, 70),
  );

  const cad = cadencePerMin(s.cadence);
  const cadText = `${num(cad)} Schritte pro Minute beim Gehen`;
  if (s.cadence.n < 5) checks.push(warn('Schrittfrequenz', 'zu wenige Schritte für eine Aussage', 10));
  else if (cad > 190) checks.push(fail('Schrittfrequenz', `${cadText} – schneller als ein Sprint`, 35));
  else if (cad < 60) checks.push(warn('Schrittfrequenz', `${cadText} – ungewöhnlich langsam`, 10));
  else checks.push(ok('Schrittfrequenz', cadText));

  const cv = cadenceCv(s.cadence);
  if (s.cadence.n >= 200 && cv < 0.02) checks.push(fail('Bewegungsmuster', `Rhythmus fast maschinengleich (Schwankung ${num(cv * 100, 1)} %)`, 25));
  else checks.push(ok('Bewegungsmuster', s.cadence.n >= 5 ? `Rhythmus schwankt natürlich (${num(cv * 100, 1)} %)` : 'unauffällig'));

  const title = 'Ortswechsel';
  if (s.gpsDistanceM === null) checks.push(fail(title, 'Standort nicht verfügbar – Abgleich gegen Handy-Schütteln fehlt', 30));
  else {
    const expected = s.steps * STRIDE_M;
    const ratio = expected > 0 ? s.gpsDistanceM / expected : 0;
    const d = `${fmtKm(s.gpsDistanceM)} Bewegung bei ${num(s.steps)} Schritten`;
    if (ratio < 0.1) checks.push(fail(title, d, 45));
    else if (ratio < 0.3) checks.push(warn(title, `${d} (drinnen oder Laufband?)`, 25));
    else checks.push(ok(title, d));
  }
  return finish(checks);
}

// ---------- Gym ----------

export interface GymInput {
  /** Abstand zum Studio beim Check-in in Metern und Genauigkeit des Fixes */
  checkIn: { t: number; distanceM: number; accM: number; inside: boolean };
  checkOut: { t: number; distanceM: number; accM: number; inside: boolean } | null;
  /** Positionen, die zwischendurch bei offener App gemessen wurden */
  pings: { inside: number; outside: number };
  photo: { t: number; code: string } | null;
  expectedCode: string;
  goalMs: number;
  radiusM: number;
}

export function evaluateGym(g: GymInput): Evaluation {
  const checks: Check[] = [];
  const at = (p: { distanceM: number; accM: number }) => `${num(p.distanceM)} m vom Studio (± ${num(p.accM)} m)`;

  checks.push(
    g.checkIn.inside
      ? ok('Check-in im Studio', `${at(g.checkIn)}, Geofence ${num(g.radiusM)} m`)
      : fail('Check-in im Studio', `${at(g.checkIn)} – außerhalb des Geofence`, 60),
  );

  const stay = g.checkOut ? g.checkOut.t - g.checkIn.t : 0;
  checks.push(
    stay >= g.goalMs
      ? ok('Aufenthalt', `${fmtDur(stay)}, Ziel ${fmtDur(g.goalMs)}`)
      : fail('Aufenthalt', `${fmtDur(stay)}, Ziel ${fmtDur(g.goalMs)}`, 65),
  );

  if (!g.checkOut) checks.push(fail('Check-out im Studio', 'kein Check-out', 40));
  else if (!g.checkOut.inside) checks.push(fail('Check-out im Studio', `${at(g.checkOut)} – außerhalb des Geofence`, 40));
  else checks.push(ok('Check-out im Studio', at(g.checkOut)));

  if (g.pings.outside > 0) {
    const share = g.pings.outside / (g.pings.inside + g.pings.outside);
    checks.push(
      share > 0.3
        ? fail('Zwischendurch im Studio', `${g.pings.outside} von ${g.pings.inside + g.pings.outside} Positionen außerhalb`, 30)
        : warn('Zwischendurch im Studio', `${g.pings.outside} von ${g.pings.inside + g.pings.outside} Positionen außerhalb`, 10),
    );
  } else {
    checks.push(ok('Zwischendurch im Studio', g.pings.inside ? `${g.pings.inside} Positionen, alle im Geofence` : 'keine Zwischenmessung (App war geschlossen)'));
  }

  const end = g.checkOut?.t ?? Infinity;
  if (!g.photo) checks.push(fail('Foto mit Tagescode', 'kein Foto aufgenommen', 45));
  else if (g.photo.code !== g.expectedCode) checks.push(fail('Foto mit Tagescode', `falscher Code ${g.photo.code}`, 45));
  else if (g.photo.t < g.checkIn.t || g.photo.t > end) checks.push(fail('Foto mit Tagescode', 'nicht während des Aufenthalts aufgenommen', 30));
  else checks.push(ok('Foto mit Tagescode', `live in der App aufgenommen, Code ${g.photo.code} eingeblendet`));

  return finish(checks);
}
