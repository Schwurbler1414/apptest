import { describe, expect, it } from 'vitest';
import { analyzeTrack, haversineM, inGeofence } from '../src/domain/geo';
import { at, movingTrack, standingTrack, teleportTrack } from './fixtures/traces';

describe('GPS-Auswertung', () => {
  it('Haversine: 1 Bogenminute Breite ≈ 1 Seemeile', () => {
    expect(haversineM({ lat: 52, lon: 13 }, { lat: 52 + 1 / 60, lon: 13 })).toBeCloseTo(1853, -1);
  });

  it('Spaziergang mit 5 km/h: Strecke und Tempo stimmen trotz GPS-Rauschen', () => {
    const s = analyzeTrack(movingTrack({ seconds: 1800, kmh: 5 }));
    expect(s.durationMs).toBe(1_800_000);
    expect(s.distanceM).toBeGreaterThan(2500 * 0.93);
    expect(s.distanceM).toBeLessThan(2500 * 1.1);
    expect(s.avgKmh).toBeGreaterThan(4.6);
    expect(s.avgKmh).toBeLessThan(5.5);
    expect(s.fastShare).toBeLessThan(0.03);
    expect(s.jumps).toBe(0);
    expect(s.medianAccM).toBe(8);
  });

  it('Lauf mit 11 km/h gilt nicht als zu schnell', () => {
    const s = analyzeTrack(movingTrack({ seconds: 1200, kmh: 11 }));
    expect(s.avgKmh).toBeGreaterThan(10);
    expect(s.avgKmh).toBeLessThan(12);
    expect(s.fastShare).toBeLessThan(0.03);
  });

  it('Stehen: GPS-Zittern erzeugt praktisch keine Strecke', () => {
    const s = analyzeTrack(standingTrack(1800));
    expect(s.distanceM).toBeLessThan(120);
    expect(s.avgKmh).toBeLessThan(0.3);
    expect(s.jumps).toBe(0);
  });

  it('Autofahrt mit 38 km/h: fast alles über 15 km/h', () => {
    const s = analyzeTrack(movingTrack({ seconds: 1800, kmh: 38 }));
    expect(s.avgKmh).toBeGreaterThan(30);
    expect(s.fastShare).toBeGreaterThan(0.8);
  });

  it('Fake-GPS mit Teleports: Sprünge werden gezählt und nicht zur Strecke gerechnet', () => {
    const s = analyzeTrack(teleportTrack(1800));
    expect(s.jumps).toBe(6); // alle 5 Minuten, auch bei 0:30:00
    expect(s.distanceM).toBeLessThan(2500 * 1.1);
  });

  it('ungenaue Fixes (> 50 m) werden verworfen, Lücken gemessen', () => {
    const good = movingTrack({ seconds: 300, kmh: 5 });
    const bad = movingTrack({ seconds: 200, kmh: 5, acc: 120, startT: 301_000 });
    const later = movingTrack({ seconds: 300, kmh: 5, startT: 502_000 });
    const s = analyzeTrack([...good, ...bad, ...later]);
    expect(s.rejected).toBe(201);
    expect(s.maxGapMs).toBe(202_000);
    expect(s.gapTotalMs).toBe(202_000);
  });

  it('Geofence: Messungenauigkeit zählt zugunsten der Person, aber gedeckelt', () => {
    const studio = at(0, 0, 0);
    expect(inGeofence(at(0, 60, 0, 10), studio, 100).inside).toBe(true);
    expect(inGeofence(at(0, 130, 0, 40), studio, 100).inside).toBe(true);
    expect(inGeofence(at(0, 130, 0, 10), studio, 100).inside).toBe(false);
    expect(inGeofence(at(0, 400, 0, 500), studio, 100).inside).toBe(false);
    expect(inGeofence(at(0, 300, 400, 5), studio, 100).distanceM).toBeCloseTo(500, -1);
  });
});
