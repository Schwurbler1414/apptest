import { describe, expect, it } from 'vitest';
import { cadenceCv, cadencePerMin, countSteps, StepDetector } from '../src/domain/steps';
import { bumpsTrace, carTrace, gaitTrace, idleTrace } from './fixtures/traces';

describe('Schrittzähler', () => {
  it('Gehen mit ca. 108 Schritten/Min.: Zählung auf 4 % genau', () => {
    const { samples, trueSteps } = gaitTrace({ seconds: 300, hz: 1.8, amp: 3 });
    const r = countSteps(samples);
    expect(Math.abs(r.steps - trueSteps) / trueSteps).toBeLessThan(0.04);
    expect(cadencePerMin(r.cadence)).toBeGreaterThan(100);
    expect(cadencePerMin(r.cadence)).toBeLessThan(116);
    expect(cadenceCv(r.cadence)).toBeGreaterThan(0.02);
  });

  it('langsames Gehen mit schwachem Signal und Laufen werden beide erkannt', () => {
    const slow = gaitTrace({ seconds: 180, hz: 1.4, amp: 1.6, seed: 8 });
    const run = gaitTrace({ seconds: 180, hz: 2.8, amp: 9, seed: 9 });
    expect(Math.abs(countSteps(slow.samples).steps - slow.trueSteps) / slow.trueSteps).toBeLessThan(0.06);
    const r = countSteps(run.samples);
    expect(Math.abs(r.steps - run.trueSteps) / run.trueSteps).toBeLessThan(0.06);
    expect(cadencePerMin(r.cadence)).toBeGreaterThan(155);
    expect(cadencePerMin(r.cadence)).toBeLessThan(180);
  });

  it('funktioniert auch bei 30 Hz Abtastrate', () => {
    const { samples, trueSteps } = gaitTrace({ seconds: 120, hz: 1.9, amp: 3, rate: 30, seed: 10 });
    expect(Math.abs(countSteps(samples).steps - trueSteps) / trueSteps).toBeLessThan(0.06);
  });

  it('liegendes Handy, einzelne Stöße und Autofahrt ergeben keine Schritte', () => {
    expect(countSteps(idleTrace(120)).steps).toBe(0);
    expect(countSteps(bumpsTrace(60)).steps).toBe(0);
    expect(countSteps(carTrace(120)).steps).toBeLessThan(10);
  });

  it('Schüttler: gleichmäßiges, sehr schnelles Schütteln fällt über Frequenz und Rhythmus auf', () => {
    const { samples } = gaitTrace({ seconds: 300, hz: 3.4, amp: 12, jitter: 0, noise: 0.05, seed: 12 });
    const r = countSteps(samples);
    expect(cadencePerMin(r.cadence)).toBeGreaterThan(190);
    expect(cadenceCv(r.cadence)).toBeLessThan(0.02);
  });

  it('zählt erst nach mehreren rhythmischen Schritten und setzt nach Pausen neu an', () => {
    const d = new StepDetector();
    const { samples } = gaitTrace({ seconds: 2, hz: 1.8, amp: 3, seed: 13 });
    samples.forEach((s) => d.push(s));
    expect(d.steps).toBe(0); // 3 Schritte reichen nicht
    const more = gaitTrace({ seconds: 10, hz: 1.8, amp: 3, seed: 14 });
    more.samples.forEach((s) => d.push({ ...s, t: s.t + 60_000 }));
    expect(d.steps).toBeGreaterThanOrEqual(15);
    expect(d.steps).toBeLessThanOrEqual(19);
  });
});
