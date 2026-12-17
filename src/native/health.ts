// Zugriff auf Health Connect über das Capacitor-Plugin „capacitor-health“.
// Im Browser gibt es Health Connect nicht; dort liefert nur der Entwicklermodus Beispieldaten.
import { Health } from 'capacitor-health';
import type { HealthRecord } from '../domain/health';
import { isNative } from './platform';

export type HealthState =
  /** Health Connect ist da und die Leseberechtigung erteilt */
  | 'ready'
  /** Health Connect ist da, die Berechtigung fehlt */
  | 'no-permission'
  /** Health Connect ist nicht installiert (Android 9–13) oder zu alt */
  | 'missing'
  /** kein Android-Gerät (Browser) */
  | 'unsupported';

export interface HealthProvider {
  demo: boolean;
  state(): Promise<HealthState>;
  requestPermission(): Promise<boolean>;
  read(start: number, end: number): Promise<HealthRecord[]>;
  openSettings(): Promise<void>;
  openStore(): Promise<void>;
}

const granted = (res: { permissions: Record<string, boolean>[] | Record<string, boolean> }): boolean => {
  const list = Array.isArray(res.permissions) ? res.permissions : [res.permissions];
  return list.some((p) => p?.READ_STEPS === true);
};

const nativeProvider: HealthProvider = {
  demo: false,
  async state() {
    if (!isNative()) return 'unsupported';
    try {
      if (!(await Health.isHealthAvailable()).available) return 'missing';
      return granted(await Health.checkHealthPermissions({ permissions: ['READ_STEPS'] })) ? 'ready' : 'no-permission';
    } catch {
      return 'missing';
    }
  },
  async requestPermission() {
    try {
      return granted(await Health.requestHealthPermissions({ permissions: ['READ_STEPS'] }));
    } catch {
      return false;
    }
  },
  async read(start, end) {
    const { records } = await Health.queryRecords({ startDate: new Date(start).toISOString(), endDate: new Date(end).toISOString(), dataType: 'steps' });
    return records.map((r) => ({
      start: new Date(r.startDate).getTime(),
      end: new Date(r.endDate).getTime(),
      count: Math.round(r.value),
      origin: r.sourceBundleId,
      manual: r.manual === true,
      device: r.sourceName || undefined,
    }));
  },
  openSettings: () => Health.openHealthConnectSettings(),
  openStore: () => Health.showHealthConnectInPlayStore(),
};

/**
 * Beispieldaten für den Entwicklermodus: ein Vormittag mit Samsung Health, dieselben Schritte
 * doppelt aus Google Fit und ein von Hand eingetragener Block. So lässt sich die Auswertung
 * auch ohne Android-Gerät ansehen. Nachweise daraus sind als Entwickler-Nachweis markiert.
 */
export function demoProvider(): HealthProvider {
  let allowed = false;
  return {
    demo: true,
    state: async () => (allowed ? 'ready' : 'no-permission'),
    requestPermission: async () => (allowed = true),
    async read(start) {
      // immer ein ganzer Beispieltag, unabhängig von der Uhrzeit
      const out: HealthRecord[] = [];
      for (let t = start + 7 * 3_600_000, i = 0; i < 60; t += 600_000, i++) {
        const count = 60 + ((i * 37) % 90);
        out.push({ start: t, end: t + 600_000, count, origin: 'com.sec.android.app.shealth', manual: false, device: 'SM-S921B' });
        if (i % 2 === 0) out.push({ start: t, end: t + 600_000, count: count - 5, origin: 'com.google.android.apps.fitness', manual: false });
      }
      out.push({ start: start + 12 * 3_600_000, end: start + 12 * 3_600_000 + 60_000, count: 4000, origin: 'com.google.android.apps.fitness', manual: true });
      return out;
    },
    openSettings: async () => {},
    openStore: async () => {},
  };
}

export const healthProvider = (demo: boolean): HealthProvider => (demo && !isNative() ? demoProvider() : nativeProvider);
