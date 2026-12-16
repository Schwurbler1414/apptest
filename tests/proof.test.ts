import { describe, expect, it } from 'vitest';
import { analyzeTrack } from '../src/domain/geo';
import { evaluateGym, evaluateSteps, evaluateWalk, goalFor, type GymInput } from '../src/domain/proof';
import { countSteps } from '../src/domain/steps';
import { gaitTrace, movingTrack, standingTrack, teleportTrack } from './fixtures/traces';

const WALK = goalFor('walk', false);
const status = (ev: ReturnType<typeof evaluateWalk>, title: string) => ev.checks.find((c) => c.title === title)?.status;

describe('Vertrauenswert Spaziergang', () => {
  it('ehrlicher Spaziergang: erfüllt', () => {
    const ev = evaluateWalk({ track: analyzeTrack(movingTrack({ seconds: 1860, kmh: 5 })), steps: 3400, goalMs: WALK });
    expect(ev.score).toBe(100);
    expect(ev.verdict).toBe('ok');
  });

  it('ohne Bewegungssensor weiterhin erfüllt, aber mit Abzug', () => {
    const ev = evaluateWalk({ track: analyzeTrack(movingTrack({ seconds: 1860, kmh: 5 })), steps: null, goalMs: WALK });
    expect(ev.score).toBe(90);
    expect(status(ev, 'Schritte passen zur Strecke')).toBe('warn');
  });

  it('zu kurz: abgelehnt', () => {
    const ev = evaluateWalk({ track: analyzeTrack(movingTrack({ seconds: 600, kmh: 5 })), steps: 1100, goalMs: WALK });
    expect(status(ev, 'Dauer')).toBe('fail');
    expect(ev.verdict).toBe('rejected');
  });

  it('Route mit dem Auto abgefahren: abgelehnt', () => {
    const ev = evaluateWalk({ track: analyzeTrack(movingTrack({ seconds: 1860, kmh: 38 })), steps: 40, goalMs: WALK });
    expect(status(ev, 'Tempo')).toBe('fail');
    expect(status(ev, 'Schnelle Abschnitte')).toBe('fail');
    expect(status(ev, 'Schritte passen zur Strecke')).toBe('fail');
    expect(ev.verdict).toBe('rejected');
  });

  it('Fake-GPS mit Sprüngen und ohne Schritte: abgelehnt', () => {
    const ev = evaluateWalk({ track: analyzeTrack(teleportTrack(1860)), steps: 150, goalMs: WALK });
    expect(status(ev, 'Sprünge in der Route')).toBe('fail');
    expect(ev.verdict).toBe('rejected');
  });

  it('Handy liegt 30 Minuten herum: abgelehnt', () => {
    const ev = evaluateWalk({ track: analyzeTrack(standingTrack(1860)), steps: 0, goalMs: WALK });
    expect(status(ev, 'Tempo')).toBe('fail');
    expect(ev.verdict).not.toBe('ok');
  });

  it('sauberes Fake-GPS in Gehtempo wird nur über fehlende Schritte auffällig (Grenze des Browsers)', () => {
    const ev = evaluateWalk({ track: analyzeTrack(movingTrack({ seconds: 1860, kmh: 5 })), steps: 20, goalMs: WALK });
    expect(ev.verdict).toBe('review');
  });
});

describe('Vertrauenswert Schritte', () => {
  const walk = countSteps(gaitTrace({ seconds: 600, hz: 1.8, amp: 3 }).samples);
  const scale = 7000 / walk.steps;

  it('ehrlich gelaufen: erfüllt', () => {
    const ev = evaluateSteps({ steps: 7200, goal: 7000, cadence: walk.cadence, gpsDistanceM: 4900 });
    expect(ev.score).toBe(100);
    expect(ev.verdict).toBe('ok');
    expect(scale).toBeGreaterThan(1);
  });

  it('Ziel nicht erreicht: abgelehnt', () => {
    expect(evaluateSteps({ steps: 3000, goal: 7000, cadence: walk.cadence, gpsDistanceM: 2100 }).verdict).toBe('rejected');
  });

  it('Handy-Schüttler am Schreibtisch: abgelehnt', () => {
    const shaker = countSteps(gaitTrace({ seconds: 600, hz: 3.4, amp: 12, jitter: 0, noise: 0.05 }).samples);
    const ev = evaluateSteps({ steps: 7100, goal: 7000, cadence: shaker.cadence, gpsDistanceM: 40 });
    expect(status(ev, 'Schrittfrequenz')).toBe('fail');
    expect(status(ev, 'Bewegungsmuster')).toBe('fail');
    expect(status(ev, 'Ortswechsel')).toBe('fail');
    expect(ev.verdict).toBe('rejected');
  });

  it('natürliches Muster ohne Ortswechsel (Laufband, Schütteln von Hand): wird geprüft', () => {
    const ev = evaluateSteps({ steps: 7100, goal: 7000, cadence: walk.cadence, gpsDistanceM: 60 });
    expect(ev.score).toBe(55);
    expect(ev.verdict).toBe('review');
  });

  it('ohne Standortfreigabe: wird geprüft', () => {
    expect(evaluateSteps({ steps: 7100, goal: 7000, cadence: walk.cadence, gpsDistanceM: null }).verdict).toBe('review');
  });
});

describe('Vertrauenswert Gym', () => {
  const MIN = 60_000;
  const honest: GymInput = {
    checkIn: { t: 0, distanceM: 20, accM: 12, inside: true },
    checkOut: { t: 52 * MIN, distanceM: 25, accM: 15, inside: true },
    pings: { inside: 6, outside: 0 },
    photo: { t: 30 * MIN, code: 'K7-42' },
    expectedCode: 'K7-42',
    goalMs: goalFor('gym', false),
    radiusM: 100,
  };

  it('ehrlich trainiert: erfüllt', () => {
    const ev = evaluateGym(honest);
    expect(ev.score).toBe(100);
    expect(ev.verdict).toBe('ok');
  });

  it('nach 9 Minuten gegangen: abgelehnt', () => {
    expect(evaluateGym({ ...honest, checkOut: { ...honest.checkOut!, t: 9 * MIN }, photo: { t: 5 * MIN, code: 'K7-42' } }).verdict).toBe('rejected');
  });

  it('kein Foto: wird geprüft', () => {
    expect(evaluateGym({ ...honest, photo: null }).verdict).toBe('review');
  });

  it('Foto vor dem Check-in oder mit falschem Code zählt nicht', () => {
    expect(evaluateGym({ ...honest, photo: { t: -5 * MIN, code: 'K7-42' } }).score).toBe(70);
    expect(evaluateGym({ ...honest, photo: { t: 30 * MIN, code: 'A1-11' } }).score).toBe(55);
  });

  it('eingecheckt, weggegangen, zum Auschecken woanders: abgelehnt', () => {
    const ev = evaluateGym({ ...honest, checkOut: { t: 50 * MIN, distanceM: 2300, accM: 10, inside: false }, pings: { inside: 1, outside: 5 } });
    expect(ev.verdict).toBe('rejected');
  });

  it('Kurzziele im Entwicklermodus', () => {
    expect(goalFor('gym', true)).toBe(15_000);
    expect(goalFor('walk', true)).toBe(20_000);
    expect(goalFor('steps', true)).toBe(30);
    expect(goalFor('steps', false)).toBe(7000);
  });
});
