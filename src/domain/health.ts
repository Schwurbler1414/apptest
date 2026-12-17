// Auswertung der Schritte aus Health Connect (reine Logik, ohne Plugin).
//
// Health Connect ist nur ein Speicher: Apps wie Samsung Health, Fitbit oder Google Fit tragen
// Schritte ein und vermerken zu jedem Eintrag, WER ihn geschrieben hat (dataOrigin) und WIE er
// entstanden ist (recordingMethod). Manuell eingetippte Schritte zählen hier nicht.

import type { Check, Evaluation } from './proof';
import { verdictFor } from './rules';

export interface HealthRecord {
  /** Beginn und Ende des Eintrags in ms */
  start: number;
  end: number;
  count: number;
  /** Paketname der App, die den Eintrag geschrieben hat (metadata.dataOrigin) */
  origin: string;
  /** metadata.recordingMethod == MANUAL_ENTRY */
  manual: boolean;
  /** Gerätemodell, falls die Quell-App es angibt */
  device?: string;
}

/** Bekannte Schritt-Quellen. Unbekannte Apps zählen trotzdem, bekommen aber einen Abzug. */
export const KNOWN_ORIGINS: Record<string, string> = {
  'com.sec.android.app.shealth': 'Samsung Health',
  'com.google.android.apps.fitness': 'Google Fit',
  'com.fitbit.FitbitMobile': 'Fitbit',
  'com.google.android.apps.healthdata': 'Health Connect',
  'com.garmin.android.apps.connectmobile': 'Garmin Connect',
  'com.withings.wiscale2': 'Withings',
  'com.polar.polarflow': 'Polar Flow',
  'com.ouraring.oura': 'Oura',
  'com.xiaomi.wearable': 'Mi Fitness',
  'com.huawei.health': 'Huawei Health',
  'com.google.android.wearable.healthservices': 'Wear OS',
  android: 'Android (Gerät)',
};

export const originLabel = (pkg: string) => KNOWN_ORIGINS[pkg] ?? pkg;

/** Mehr Schritte pro Minute schafft kein Mensch über einen ganzen Eintrag hinweg. */
export const MAX_STEPS_PER_MIN = 220;

export interface OriginSummary {
  origin: string;
  label: string;
  known: boolean;
  /** automatisch aufgezeichnete Schritte */
  steps: number;
  /** manuell eingetragene Schritte (zählen nicht) */
  manualSteps: number;
  /** Schritte in Einträgen mit unmöglicher Schrittfrequenz */
  implausibleSteps: number;
  records: number;
}

export interface HealthSummary {
  /** gewertete Schritte: die beste einzelne Quelle, damit nichts doppelt zählt */
  counted: number;
  best: OriginSummary | null;
  origins: OriginSummary[];
  manualSteps: number;
  /** Zeitpunkt des letzten gewerteten Eintrags */
  lastAt: number | null;
  /** gar keine Einträge im Zeitraum */
  empty: boolean;
}

/**
 * Fasst die Einträge eines Tages zusammen. Ein Eintrag gehört zu dem Tag, an dem er beginnt.
 * Schreiben mehrere Apps dieselben Schritte (z. B. Samsung Health und Google Fit), würde eine
 * einfache Summe doppelt zählen – gewertet wird deshalb die Quelle mit den meisten
 * automatisch aufgezeichneten Schritten.
 */
export function summarizeHealth(records: readonly HealthRecord[], dayStart: number, dayEnd: number): HealthSummary {
  const by = new Map<string, OriginSummary>();
  let lastAt: number | null = null;
  const lastByOrigin = new Map<string, number>();
  for (const r of records) {
    if (!(r.count > 0) || r.start < dayStart || r.start >= dayEnd) continue;
    let o = by.get(r.origin);
    if (!o) by.set(r.origin, (o = { origin: r.origin, label: originLabel(r.origin), known: r.origin in KNOWN_ORIGINS, steps: 0, manualSteps: 0, implausibleSteps: 0, records: 0 }));
    o.records++;
    if (r.manual) {
      o.manualSteps += r.count;
      continue;
    }
    o.steps += r.count;
    const minutes = Math.max(1, (r.end - r.start) / 60_000);
    if (r.count / minutes > MAX_STEPS_PER_MIN) o.implausibleSteps += r.count;
    lastByOrigin.set(r.origin, Math.max(lastByOrigin.get(r.origin) ?? 0, Math.min(r.end, dayEnd - 1)));
  }
  const origins = [...by.values()].sort((a, b) => b.steps - a.steps || a.origin.localeCompare(b.origin));
  const best = origins.find((o) => o.steps > 0) ?? null;
  if (best) lastAt = lastByOrigin.get(best.origin) ?? null;
  return { counted: best?.steps ?? 0, best, origins, manualSteps: origins.reduce((a, o) => a + o.manualSteps, 0), lastAt, empty: origins.length === 0 };
}

const num = (n: number) => Math.round(n).toLocaleString('de-DE');

export function evaluateHealthSteps(s: HealthSummary, goal: number): Evaluation {
  const checks: Check[] = [];
  const add = (status: Check['status'], title: string, detail: string, penalty = 0) => checks.push({ status, title, detail, penalty });

  if (s.counted >= goal) add('ok', 'Tagesziel', `${num(s.counted)} von ${num(goal)} Schritten`);
  else add('fail', 'Tagesziel', `${num(s.counted)} von ${num(goal)} Schritten`, 70);

  if (s.manualSteps === 0) add('ok', 'Aufzeichnungsart', s.best ? 'alle gewerteten Schritte automatisch aufgezeichnet' : 'keine Einträge');
  else if (s.manualSteps > s.counted) add('fail', 'Aufzeichnungsart', `${num(s.manualSteps)} Schritte von Hand eingetragen – mehr als automatisch aufgezeichnet. Sie zählen nicht.`, 25);
  else add('warn', 'Aufzeichnungsart', `${num(s.manualSteps)} von Hand eingetragene Schritte nicht gezählt`, 10);

  if (!s.best) add('warn', 'Quelle', 'keine App hat heute automatisch Schritte in Health Connect eingetragen', 0);
  else if (s.best.known) add('ok', 'Quelle', `${s.best.label}${s.origins.filter((o) => o.steps > 0).length > 1 ? ' (weitere Quellen nicht addiert, damit nichts doppelt zählt)' : ''}`);
  else add('warn', 'Quelle', `unbekannte App ${s.best.origin}`, 10);

  const share = s.best && s.best.steps > 0 ? s.best.implausibleSteps / s.best.steps : 0;
  if (s.counted > 60_000) add('fail', 'Plausibilität', `${num(s.counted)} Schritte an einem Tag sind nicht glaubwürdig`, 40);
  else if (share > 0.2) add('fail', 'Plausibilität', `${num(share * 100)} % der Schritte in Einträgen mit über ${MAX_STEPS_PER_MIN} Schritten pro Minute`, 40);
  else if (share > 0.05) add('warn', 'Plausibilität', `${num(share * 100)} % der Schritte in Einträgen mit über ${MAX_STEPS_PER_MIN} Schritten pro Minute`, 15);
  else add('ok', 'Plausibilität', 'Schrittfrequenz der Einträge im menschlichen Bereich');

  const score = Math.max(0, Math.min(100, 100 - checks.reduce((a, c) => a + c.penalty, 0)));
  checks.push({
    status: 'info',
    title: 'Gerät und App echt',
    detail: 'Noch ohne Play Integrity. Jede App mit Schreibrecht kann Schritte in Health Connect eintragen und als „automatisch“ markieren.',
    penalty: 0,
  });
  return { score, verdict: verdictFor(score), checks };
}
