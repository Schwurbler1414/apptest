// GPS-Auswertung als reine Logik: Strecke, Tempo, Sprünge, Genauigkeit.

export interface Fix {
  /** Zeitstempel in ms */
  t: number;
  lat: number;
  lon: number;
  /** gemeldete Genauigkeit in Metern */
  acc: number;
}

export const GEO = {
  /** Fixes mit schlechterer Genauigkeit werden verworfen */
  maxAccuracyM: 50,
  /** Mindestbewegung, bevor ein Abschnitt gezählt wird (gegen GPS-Zittern im Stand) */
  minMoveM: 10,
  /** Glättung über höchstens so viele Fixes bzw. Millisekunden */
  smoothFixes: 5,
  smoothMs: 6000,
  /** über 15 km/h ist kein Gehen/Laufen mehr */
  fastMps: 15 / 3.6,
  /** Sprung: schneller als das und mindestens jumpMinM weit */
  jumpMps: 10,
  jumpMinM: 50,
  /** ab dieser Pause zwischen zwei Fixes gilt die Aufzeichnung als unterbrochen */
  gapMs: 60_000,
};

export function haversineM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6_371_000;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export interface TrackStats {
  points: number;
  rejected: number;
  distanceM: number;
  durationMs: number;
  /** Durchschnitt über die gesamte Dauer */
  avgKmh: number;
  /** Zeitanteil in Abschnitten über 15 km/h (0–1) */
  fastShare: number;
  jumps: number;
  medianAccM: number | null;
  maxGapMs: number;
  /** Summe aller Unterbrechungen > gapMs */
  gapTotalMs: number;
  /** vereinfachte Route zum Zeichnen */
  path: { lat: number; lon: number }[];
}

/** Sammelt Fixes ein und hält die Kennzahlen fortlaufend aktuell. */
export class TrackMeter {
  /** letzter gezählter Wegpunkt (geglättet) */
  private anchor: { t: number; lat: number; lon: number } | null = null;
  private first: Fix | null = null;
  private last: Fix | null = null;
  /** jüngste Fixes für die Glättung */
  private recent: Fix[] = [];
  private accs: number[] = [];
  private total = 0;
  private rejected = 0;
  private dist = 0;
  private fastMs = 0;
  private jumps = 0;
  private maxGap = 0;
  private gapTotal = 0;
  private path: { lat: number; lon: number }[] = [];

  push(p: Fix): void {
    this.total++;
    if (!(p.acc <= GEO.maxAccuracyM) || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) {
      this.rejected++;
      return;
    }
    if (this.last && p.t <= this.last.t) return;
    this.accs.push(p.acc);
    if (!this.first || !this.anchor || !this.last) {
      this.first = this.last = p;
      this.restart(p);
      return;
    }
    const prev = this.last;
    const gap = p.t - prev.t;
    if (gap > this.maxGap) this.maxGap = gap;
    if (gap > GEO.gapMs) this.gapTotal += gap;
    this.last = p;

    // Sprung: zwischen zwei aufeinanderfolgenden Fixes unmöglich schnell und weit.
    // Zählt nicht zur Strecke; die Messung setzt am neuen Ort neu an.
    const raw = haversineM(prev, p);
    if (raw >= GEO.jumpMinM + prev.acc + p.acc && raw / (gap / 1000) > GEO.jumpMps) {
      this.jumps++;
      this.restart(p);
      return;
    }

    // Glättung: Mittel der Fixes der letzten Sekunden dämpft das GPS-Zittern.
    this.recent.push(p);
    while (this.recent.length > GEO.smoothFixes || p.t - this.recent[0].t > GEO.smoothMs) this.recent.shift();
    const n = this.recent.length;
    const sm = { t: p.t, lat: this.recent.reduce((a, f) => a + f.lat, 0) / n, lon: this.recent.reduce((a, f) => a + f.lon, 0) / n };

    const d = haversineM(this.anchor, sm);
    if (d < Math.max(GEO.minMoveM, p.acc)) return;
    const dt = sm.t - this.anchor.t;
    this.dist += d;
    if (d / (dt / 1000) > GEO.fastMps) this.fastMs += dt;
    this.anchor = sm;
    this.path.push({ lat: sm.lat, lon: sm.lon });
  }

  private restart(p: Fix): void {
    this.recent = [p];
    this.anchor = { t: p.t, lat: p.lat, lon: p.lon };
    this.path.push({ lat: p.lat, lon: p.lon });
  }

  stats(): TrackStats {
    const durationMs = this.first && this.last ? this.last.t - this.first.t : 0;
    const sorted = [...this.accs].sort((a, b) => a - b);
    return {
      points: this.total,
      rejected: this.rejected,
      distanceM: this.dist,
      durationMs,
      avgKmh: durationMs > 0 ? (this.dist / (durationMs / 1000)) * 3.6 : 0,
      fastShare: durationMs > 0 ? this.fastMs / durationMs : 0,
      jumps: this.jumps,
      medianAccM: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
      maxGapMs: this.maxGap,
      gapTotalMs: this.gapTotal,
      path: this.path,
    };
  }
}

export function analyzeTrack(fixes: readonly Fix[]): TrackStats {
  const m = new TrackMeter();
  for (const f of fixes) m.push(f);
  return m.stats();
}

/** Liegt ein Fix im Geofence? Die Messungenauigkeit wird (gedeckelt) zugunsten der Person gewertet. */
export function inGeofence(fix: Fix, center: { lat: number; lon: number }, radiusM: number): { inside: boolean; distanceM: number } {
  const distanceM = haversineM(fix, center);
  return { inside: distanceM <= radiusM + Math.min(fix.acc, GEO.maxAccuracyM), distanceM };
}
