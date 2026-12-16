// Schrittzählung aus Beschleunigungsdaten (reine Logik, ohne Browser-APIs).
//
// Verfahren: Betrag der Beschleunigung → Schwerkraft per langsamem Tiefpass abziehen →
// leicht glätten → lokale Maxima über einer mitlaufenden Schwelle zählen.
// Ein Schritt zählt erst, wenn mehrere Maxima im Rhythmus aufeinander folgen
// (einzelne Stöße, Ablegen des Handys usw. zählen nicht).

export interface Sample {
  /** Zeit in ms */
  t: number;
  /** Beschleunigung inkl. Schwerkraft in m/s² */
  x: number;
  y: number;
  z: number;
}

export const STEP = {
  gravityTauMs: 1000,
  smoothTauMs: 60,
  minPeak: 0.9,
  /** Schwelle relativ zur mittleren letzten Peak-Höhe */
  relThreshold: 0.4,
  minIntervalMs: 280,
  maxIntervalMs: 2000,
  /** so viele rhythmische Peaks am Stück, bevor gezählt wird */
  runToCommit: 6,
};

export class StepDetector {
  steps = 0;
  /** Zeitpunkte gezählter Schritte seit dem letzten takeStepTimes() */
  private fresh: number[] = [];
  private g: number | null = null;
  private s = 0;
  private prevS = 0;
  private prevPrevS = 0;
  private prevT = 0;
  private prevPrevT = 0;
  private lastT: number | null = null;
  private lastPeakT: number | null = null;
  private avgPeak = 2;
  private pending: number[] = [];
  private committed = false;

  push(sm: Sample): void {
    const mag = Math.hypot(sm.x, sm.y, sm.z);
    if (!Number.isFinite(mag)) return;
    if (this.g === null || this.lastT === null) {
      this.g = mag;
      this.lastT = sm.t;
      this.prevT = sm.t;
      return;
    }
    const dt = sm.t - this.lastT;
    if (dt <= 0) return;
    this.lastT = sm.t;
    if (dt > 500) {
      // Lücke (App war im Hintergrund): Filter neu aufsetzen
      this.g = mag;
      this.s = this.prevS = this.prevPrevS = 0;
      this.resetRun();
      this.prevT = sm.t;
      return;
    }
    this.g += (mag - this.g) * (1 - Math.exp(-dt / STEP.gravityTauMs));
    this.s += (mag - this.g - this.s) * (1 - Math.exp(-dt / STEP.smoothTauMs));

    // lokales Maximum lag beim vorigen Sample
    if (this.prevS > this.prevPrevS && this.prevS >= this.s) {
      // Scheitelpunkt per Parabel zwischen den Samples schätzen – genauer als das Abtastraster
      const a = this.prevPrevS;
      const b = this.prevS;
      const den = a - 2 * b + this.s;
      const off = den < 0 ? (0.5 * (a - this.s)) / den : 0;
      const half = (sm.t - this.prevPrevT) / 2;
      this.onPeak(this.prevT + Math.max(-1, Math.min(1, off)) * half, b);
    }
    this.prevPrevT = this.prevT;
    this.prevPrevS = this.prevS;
    this.prevS = this.s;
    this.prevT = sm.t;
  }

  private onPeak(t: number, amp: number): void {
    const threshold = Math.max(STEP.minPeak, STEP.relThreshold * this.avgPeak);
    if (amp < threshold) return;
    if (this.lastPeakT !== null) {
      const iv = t - this.lastPeakT;
      if (iv < STEP.minIntervalMs) return;
      if (iv > STEP.maxIntervalMs) this.resetRun();
    }
    this.lastPeakT = t;
    this.avgPeak += (amp - this.avgPeak) * 0.2;
    if (this.committed) {
      this.count(t);
    } else {
      this.pending.push(t);
      if (this.pending.length >= STEP.runToCommit) {
        // Die Anlauf-Peaks zählen als Schritte, ihre (unsicheren) Abstände aber nicht für den Rhythmus
        this.steps += this.pending.length - 1;
        this.count(t);
        this.pending = [];
        this.committed = true;
      }
    }
  }

  private count(t: number): void {
    this.steps++;
    this.fresh.push(t);
  }

  private resetRun(): void {
    this.pending = [];
    this.committed = false;
  }

  takeStepTimes(): number[] {
    const f = this.fresh;
    this.fresh = [];
    return f;
  }
}

/**
 * Fortlaufende Statistik über Schrittabstände – klein genug, um sie pro Tag zu speichern.
 * Abstände über 2 s (Pausen) und ausgelassene Schritte fließen nicht ein.
 */
export interface CadenceStats {
  /** Anzahl gewerteter Abstände */
  n: number;
  /** Mittelwert der Abstände in ms */
  mean: number;
  /** Summe der quadrierten Abweichungen (Welford) */
  m2: number;
  lastT: number | null;
}

export const emptyCadence = (): CadenceStats => ({ n: 0, mean: 0, m2: 0, lastT: null });

export function addStepTimes(c: CadenceStats, times: readonly number[]): CadenceStats {
  let { n, mean, m2, lastT } = c;
  for (const t of times) {
    if (lastT !== null) {
      const iv = t - lastT;
      // Pausen und ausgelassene Schritte (deutlich längerer Abstand) sind kein Rhythmus-Merkmal
      if (iv > 0 && iv <= STEP.maxIntervalMs && !(n >= 10 && iv > 1.6 * mean)) {
        n++;
        const d = iv - mean;
        mean += d / n;
        m2 += d * (iv - mean);
      }
    }
    lastT = t;
  }
  return { n, mean, m2, lastT };
}

/** Schritte pro Minute während des Gehens (ohne Pausen). */
export function cadencePerMin(c: CadenceStats): number {
  return c.n && c.mean > 0 ? 60_000 / c.mean : 0;
}

/** Variationskoeffizient der Schrittabstände (0 = maschinengleich). */
export function cadenceCv(c: CadenceStats): number {
  return c.n > 1 && c.mean > 0 ? Math.sqrt(c.m2 / (c.n - 1)) / c.mean : 0;
}

/** Zählt die Schritte einer kompletten Messreihe. */
export function countSteps(samples: readonly Sample[]): { steps: number; cadence: CadenceStats } {
  const d = new StepDetector();
  for (const s of samples) d.push(s);
  return { steps: d.steps, cadence: addStepTimes(emptyCadence(), d.takeStepTimes()) };
}
