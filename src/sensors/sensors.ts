// Dünne Hüllen um die Browser-APIs. Die Auswertung selbst liegt in src/domain.
import type { Fix } from '../domain/geo';
import type { Sample } from '../domain/steps';

export function geoSupported(): boolean {
  return 'geolocation' in navigator;
}

/** Laufende Standortaufzeichnung. `offsetMs` verschiebt die Zeitstempel auf die simulierte Uhr. */
export function watchFixes(onFix: (f: Fix) => void, onError: (msg: string) => void, offsetMs = 0): () => void {
  if (!geoSupported()) {
    onError('Dieser Browser bietet keinen Standortzugriff.');
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (p) => onFix({ t: (p.timestamp || Date.now()) + offsetMs, lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }),
    (e) =>
      onError(
        e.code === e.PERMISSION_DENIED
          ? 'Standortzugriff wurde abgelehnt. Erlaube ihn in den Website-Einstellungen von Chrome.'
          : e.code === e.TIMEOUT
            ? 'Noch kein GPS-Signal. Geh am besten kurz ins Freie.'
            : 'Standort gerade nicht verfügbar.',
      ),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

/** Hält den Bildschirm an, solange aufgezeichnet wird; holt die Sperre nach einem App-Wechsel zurück. */
export function keepAwake(onChange?: (active: boolean) => void): () => void {
  let lock: WakeLockSentinel | null = null;
  let stopped = false;
  const acquire = async () => {
    if (stopped || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    try {
      lock = await navigator.wakeLock.request('screen');
      onChange?.(true);
      lock.addEventListener('release', () => onChange?.(false));
    } catch {
      onChange?.(false);
    }
  };
  const onVis = () => void acquire();
  document.addEventListener('visibilitychange', onVis);
  void acquire();
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', onVis);
    void lock?.release().catch(() => {});
  };
}

/**
 * Beschleunigungssensor. Liefert nur Daten, solange die Seite sichtbar ist.
 * `onSample` bekommt Zeit in ms (performance.now-basiert) und m/s² inkl. Schwerkraft.
 */
export async function watchMotion(onSample: (s: Sample) => void): Promise<{ stop: () => void; supported: boolean }> {
  if (typeof DeviceMotionEvent === 'undefined') return { stop: () => {}, supported: false };
  const req = (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
  if (typeof req === 'function') {
    try {
      if ((await req()) !== 'granted') return { stop: () => {}, supported: false };
    } catch {
      return { stop: () => {}, supported: false };
    }
  }
  const h = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x === null || a.y === null || a.z === null) return;
    onSample({ t: performance.now(), x: a.x, y: a.y, z: a.z });
  };
  window.addEventListener('devicemotion', h);
  return { stop: () => window.removeEventListener('devicemotion', h), supported: true };
}

/** Einmalige Position mit hoher Genauigkeit. */
export function fixOnce(offsetMs = 0): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!geoSupported()) return reject(new Error('Dieser Browser bietet keinen Standortzugriff.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ t: (p.timestamp || Date.now()) + offsetMs, lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }),
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED ? 'Standortzugriff wurde abgelehnt.' : 'Standort gerade nicht verfügbar.')),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
    );
  });
}
