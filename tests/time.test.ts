import { describe, expect, it } from 'vitest';
import { closedDays, dayForProof, dayNumber, dayStart, graceEnd, localDate, zonedToUtc, type Span } from '../src/domain/time';

const berlin: Span = { startDate: '2026-03-27', tz: 'Europe/Berlin', days: 7 };
const B = (iso: string) => new Date(iso).getTime(); // ISO mit Offset

describe('Tagesgrenzen', () => {
  it('ein Tag läuft von 00:00 bis 23:59 Ortszeit', () => {
    expect(dayNumber(B('2026-03-27T00:00:00+01:00'), berlin)).toBe(1);
    expect(dayNumber(B('2026-03-27T23:59:59+01:00'), berlin)).toBe(1);
    expect(dayNumber(B('2026-03-28T00:00:00+01:00'), berlin)).toBe(2);
    expect(dayNumber(B('2026-03-26T23:59:59+01:00'), berlin)).toBe(0);
  });

  it('maßgeblich ist die Zeitzone beim Start, nicht die aktuelle des Geräts', () => {
    // 23:30 in Berlin ist in New York erst 18:30 – trotzdem Tag 1; 00:30 Berlin ist Tag 2
    const ny: Span = { ...berlin, tz: 'America/New_York' };
    const t = B('2026-03-28T00:30:00+01:00');
    expect(dayNumber(t, berlin)).toBe(2);
    expect(dayNumber(t, ny)).toBe(1);
    expect(localDate(t, 'America/New_York')).toEqual({ y: 2026, m: 3, d: 27 });
  });

  it('Umstellung auf Sommerzeit: der 29.03.2026 hat nur 23 Stunden', () => {
    const d3 = dayStart(3, berlin); // 29.03. 00:00 MEZ
    const d4 = dayStart(4, berlin); // 30.03. 00:00 MESZ
    expect(d3).toBe(B('2026-03-29T00:00:00+01:00'));
    expect(d4).toBe(B('2026-03-30T00:00:00+02:00'));
    expect((d4 - d3) / 3_600_000).toBe(23);
    expect(dayNumber(B('2026-03-29T23:30:00+02:00'), berlin)).toBe(3);
    expect(graceEnd(3, berlin)).toBe(B('2026-03-30T02:00:00+02:00'));
  });

  it('Umstellung auf Winterzeit: der 25.10.2026 hat 25 Stunden', () => {
    const c: Span = { startDate: '2026-10-24', tz: 'Europe/Berlin', days: 7 };
    expect((dayStart(3, c) - dayStart(2, c)) / 3_600_000).toBe(25);
    expect(dayNumber(B('2026-10-25T02:30:00+01:00'), c)).toBe(2);
    expect(dayNumber(B('2026-10-25T23:59:00+01:00'), c)).toBe(2);
  });

  it('zonedToUtc rechnet Ortszeit korrekt um', () => {
    expect(zonedToUtc({ y: 2026, m: 7, d: 1 }, 2, 0, 'Europe/Berlin')).toBe(Date.UTC(2026, 6, 1, 0, 0));
    expect(zonedToUtc({ y: 2026, m: 1, d: 1 }, 0, 0, 'Asia/Kolkata')).toBe(Date.UTC(2025, 11, 31, 18, 30));
  });
});

describe('Nachreichen bis 02:00', () => {
  it('ein Tag ist erst um 02:00 des Folgetags abgeschlossen', () => {
    expect(closedDays(B('2026-03-27T12:00:00+01:00'), berlin)).toBe(0);
    expect(closedDays(B('2026-03-28T00:30:00+01:00'), berlin)).toBe(0);
    expect(closedDays(B('2026-03-28T01:59:59+01:00'), berlin)).toBe(0);
    expect(closedDays(B('2026-03-28T02:00:00+01:00'), berlin)).toBe(1);
    expect(closedDays(B('2026-03-29T12:00:00+02:00'), berlin)).toBe(2);
  });

  it('nach dem letzten Tag wird um 02:00 abgerechnet, nie mehr Tage als die Laufzeit', () => {
    expect(closedDays(B('2026-04-03T01:00:00+02:00'), berlin)).toBe(6);
    expect(closedDays(B('2026-04-03T02:00:00+02:00'), berlin)).toBe(7);
    expect(closedDays(B('2026-05-01T12:00:00+02:00'), berlin)).toBe(7);
    expect(closedDays(B('2026-03-01T12:00:00+01:00'), berlin)).toBe(0);
  });

  it('Nachweis zählt für den Tag der Aufzeichnung, wenn er bis 02:00 eingereicht wird', () => {
    const rec = B('2026-03-27T23:40:00+01:00');
    expect(dayForProof(rec, B('2026-03-27T23:50:00+01:00'), berlin)).toBe(1);
    expect(dayForProof(rec, B('2026-03-28T01:59:00+01:00'), berlin)).toBe(1);
    expect(dayForProof(rec, B('2026-03-28T02:00:00+01:00'), berlin)).toBeNull();
    // nach Mitternacht aufgezeichnet → zählt für den neuen Tag
    expect(dayForProof(B('2026-03-28T00:10:00+01:00'), B('2026-03-28T00:50:00+01:00'), berlin)).toBe(2);
  });

  it('Nachweise außerhalb der Challenge zählen nicht', () => {
    expect(dayForProof(B('2026-03-26T20:00:00+01:00'), B('2026-03-26T20:30:00+01:00'), berlin)).toBeNull();
    expect(dayForProof(B('2026-04-03T10:00:00+02:00'), B('2026-04-03T10:30:00+02:00'), berlin)).toBeNull();
    expect(dayForProof(B('2026-03-27T10:00:00+01:00'), B('2026-03-27T09:00:00+01:00'), berlin)).toBeNull();
  });
});
