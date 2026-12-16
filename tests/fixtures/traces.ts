// Beispiel-Messreihen für die Tests.
//
// WICHTIG: Diese Reihen sind synthetisch erzeugt (deterministisch, mit Seed), keine echten
// Handy-Aufzeichnungen. Sie bilden typische Muster nach: Gehen, Laufen, Schütteln, Autofahrt,
// GPS-Zittern im Stand, Fake-GPS-Sprünge. Echte Aufzeichnungen lassen sich im Entwicklermodus
// der App exportieren (Schritte → „Sensor-Rohdaten exportieren“) und hier ergänzen.

import type { Fix } from '../../src/domain/geo';
import { mulberry32 } from '../../src/domain/rules';
import type { Sample } from '../../src/domain/steps';

const G = 9.81;

function gauss(r: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
}

/**
 * Beschleunigung beim Gehen/Laufen: pro Schritt ein Stoß (Grundschwingung + Oberwelle),
 * Schrittdauer schwankt um `jitter`, Handy leicht gekippt, Sensorrauschen.
 */
export function gaitTrace(o: { seconds: number; hz: number; amp: number; jitter?: number; noise?: number; seed?: number; rate?: number }): { samples: Sample[]; trueSteps: number } {
  const r = mulberry32(o.seed ?? 1);
  const rate = o.rate ?? 60;
  const samples: Sample[] = [];
  let phase = 0;
  let period = 1 / o.hz;
  let trueSteps = 0;
  for (let i = 0; i < o.seconds * rate; i++) {
    const dt = 1 / rate;
    phase += dt / period;
    if (phase >= 1) {
      phase -= 1;
      trueSteps++;
      period = (1 / o.hz) * (1 + (o.jitter ?? 0.05) * gauss(r));
    }
    const a = o.amp * Math.sin(2 * Math.PI * phase) + 0.3 * o.amp * Math.sin(4 * Math.PI * phase + 0.6);
    const n = o.noise ?? 0.25;
    const mag = G + a;
    // Handy ca. 20° gekippt
    samples.push({ t: i * (1000 / rate), x: 0.34 * mag + n * gauss(r), y: n * gauss(r), z: 0.94 * mag + n * gauss(r) });
  }
  return { samples, trueSteps };
}

/** Handy liegt auf dem Tisch: nur Rauschen. */
export function idleTrace(seconds: number, seed = 2): Sample[] {
  const r = mulberry32(seed);
  return Array.from({ length: seconds * 60 }, (_, i) => ({ t: (i * 1000) / 60, x: 0.05 * gauss(r), y: 0.05 * gauss(r), z: G + 0.05 * gauss(r) }));
}

/** Handy wird ab und zu angestoßen oder hingelegt: einzelne Stöße ohne Rhythmus. */
export function bumpsTrace(seconds: number, seed = 3): Sample[] {
  const s = idleTrace(seconds, seed);
  for (const at of [5, 11.3, 19, 31.7, 44]) {
    const i = Math.round(at * 60);
    for (let k = 0; k < 6 && i + k < s.length; k++) s[i + k].z += 8 * Math.sin((Math.PI * k) / 6);
  }
  return s;
}

/** Autofahrt: hochfrequente Vibration und langsames Schaukeln, keine Schritte. */
export function carTrace(seconds: number, seed = 4): Sample[] {
  const r = mulberry32(seed);
  return Array.from({ length: seconds * 60 }, (_, i) => {
    const t = i / 60;
    return { t: t * 1000, x: 0.4 * Math.sin(2 * Math.PI * 0.15 * t) + 0.15 * gauss(r), y: 0.15 * gauss(r), z: G + 0.35 * Math.sin(2 * Math.PI * 14 * t) + 0.2 * gauss(r) };
  });
}

// ---------- GPS ----------

const LAT0 = 52.52;
const LON0 = 13.405;
const M_PER_DEG_LAT = 111_320;
const mPerDegLon = M_PER_DEG_LAT * Math.cos((LAT0 * Math.PI) / 180);

/** Punkt `east`/`north` Meter vom Ausgangspunkt entfernt. */
export function at(t: number, east: number, north: number, acc = 8): Fix {
  return { t, lat: LAT0 + north / M_PER_DEG_LAT, lon: LON0 + east / mPerDegLon, acc };
}

/** Fahrt/Gang entlang eines Rechteck-Kurses mit konstantem Tempo, ein Fix pro Sekunde, mit GPS-Rauschen. */
export function movingTrack(o: { seconds: number; kmh: number; noiseM?: number; acc?: number; seed?: number; startT?: number }): Fix[] {
  const r = mulberry32(o.seed ?? 5);
  const v = o.kmh / 3.6;
  const side = 400;
  const out: Fix[] = [];
  for (let s = 0; s <= o.seconds; s++) {
    const d = (v * s) % (4 * side);
    const leg = Math.floor(d / side);
    const p = d % side;
    const [e, n] = leg === 0 ? [p, 0] : leg === 1 ? [side, p] : leg === 2 ? [side - p, side] : [0, side - p];
    const nz = o.noiseM ?? 3;
    out.push(at((o.startT ?? 0) + s * 1000, e + nz * gauss(r), n + nz * gauss(r), o.acc ?? 8));
  }
  return out;
}

/** Stehen an einem Ort: Die Position zittert nur im Rahmen der Genauigkeit. */
export function standingTrack(seconds: number, seed = 6): Fix[] {
  const r = mulberry32(seed);
  return Array.from({ length: seconds + 1 }, (_, s) => at(s * 1000, 4 * gauss(r), 4 * gauss(r), 12));
}

/** Fake-GPS: Gehtempo, aber mit Teleport-Sprüngen von mehreren hundert Metern. */
export function teleportTrack(seconds: number): Fix[] {
  const base = movingTrack({ seconds, kmh: 5, seed: 7 });
  return base.map((f, i) => {
    const hops = Math.floor(i / 300); // alle 5 Minuten ein Sprung
    return { ...f, lat: f.lat + (hops * 600) / M_PER_DEG_LAT };
  });
}
