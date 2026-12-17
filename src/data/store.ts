// App-Zustand: lädt aus IndexedDB, führt die Regel-Engine aus und schreibt zurück.
import { useEffect, useState } from 'preact/hooks';
import * as db from './db';
import type { Entry, ProofRecord } from './db';
import { advance, depositEntry, ligaSource, simSource, type Challenge, type PoolConfig, type PoolSource } from '../domain/engine';
import { parseLiga, type LigaFile, type LigaPool } from '../domain/liga';
import { LIGA_URL } from '../native/platform';
import { ACTIVITIES, type ActivityId, type Evaluation } from '../domain/proof';
import { closeDay, jokersFor, misses, forfeitForNthMiss, type DayStatus, type Verdict } from '../domain/rules';
import { dayForProof, dayNumber, graceEnd, localDate, ymdToString } from '../domain/time';

export interface Settings {
  devMode: boolean;
  /** Entwicklermodus: Ziele auf Sekunden bzw. wenige Schritte verkürzen */
  shortGoals: boolean;
  /** simulierte Uhr = echte Uhr + Versatz */
  clockOffsetMs: number;
  pool: PoolConfig;
  /** Entwicklermodus: Health Connect mit Beispieldaten vorführen (auch im Browser) */
  healthDemo: boolean;
}

export interface State {
  ready: boolean;
  error?: string;
  settings: Settings;
  challenge: Challenge | null;
  proofs: ProofRecord[];
  journal: Entry[];
  /** zuletzt geladene Liga-Datei (auch offline aus dem Zwischenspeicher) */
  liga: LigaFile | null;
  /** wann die Liga-Datei zuletzt erfolgreich geladen wurde (echte Uhr) */
  ligaAt: number | null;
  /** Stand des eigenen Liga-Pools; bleibt erhalten, auch wenn er aus der Datei herausfällt */
  myPool: LigaPool | null;
}

const DEFAULTS: Settings = { devMode: false, shortGoals: false, clockOffsetMs: 0, pool: { count: 47, reliability: 86 }, healthDemo: false };

let state: State = { ready: false, settings: DEFAULTS, challenge: null, proofs: [], journal: [], liga: null, ligaAt: null, myPool: null };
const subs = new Set<() => void>();
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
}

export const getState = () => state;
export const now = () => Date.now() + state.settings.clockOffsetMs;

export function useStore(): State {
  const [, force] = useState(0);
  const seen = state;
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    // Änderungen zwischen erstem Rendern und Anmeldung nicht verpassen
    if (state !== seen) f();
    return () => void subs.delete(f);
  }, []);
  return state;
}

/** Lässt die Komponente regelmäßig neu rendern (Uhrzeit, Restzeit). */
export function useTicker(ms = 30_000): void {
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

export async function init(): Promise<void> {
  try {
    await load();
  } catch (e) {
    console.error(e);
    set({ error: 'Die gespeicherten Daten konnten nicht geladen werden.' });
  }
  set({ ready: true });
  setInterval(() => void tick().catch(console.error), 30_000);
  setInterval(() => void refreshLiga(), 30 * 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    void tick().catch(console.error);
    if (!state.ligaAt || Date.now() - state.ligaAt > 10 * 60_000) void refreshLiga();
  });
  void refreshLiga();
  void navigator.storage?.persist?.();
}

async function load(): Promise<void> {
  const settings = { ...DEFAULTS, ...((await db.kvGet<Partial<Settings>>('settings')) ?? {}) };
  const id = await db.kvGet<string>('activeChallenge');
  const challenge = id ? ((await db.getChallenge(id)) ?? null) : null;
  const cached = await db.kvGet<{ file: LigaFile; at: number }>('liga:file');
  const myPool = challenge?.liga ? ((await db.kvGet<LigaPool>(`liga:pool:${challenge.liga.poolId}`)) ?? null) : null;
  set({ settings, challenge, liga: cached?.file ?? null, ligaAt: cached?.at ?? null, myPool });
  await reload();
  await tick();
}

/** Mitspielende der laufenden Challenge: nach der Abrechnung eingefroren, sonst Liga oder Simulation. */
export function poolSource(s: State = state): PoolSource {
  const c = s.challenge;
  if (c?.settledSource) return c.settledSource;
  if (c?.settledPool) return simSource(c.settledPool);
  if (c?.liga) return s.myPool ? ligaSource(s.myPool) : { kind: 'liga', poolId: c.liga.poolId, closedDays: 0, bots: [] };
  return simSource(s.settings.pool);
}

let refreshing: Promise<boolean> | null = null;
/** Lädt die Liga-Datei neu. Ohne Netz bleibt der gespeicherte Stand gültig. */
export function refreshLiga(): Promise<boolean> {
  refreshing ??= doRefreshLiga().finally(() => (refreshing = null));
  return refreshing;
}
async function doRefreshLiga(): Promise<boolean> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 10_000);
    const res = await fetch(LIGA_URL, { cache: 'no-store', signal: ctl.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const file = parseLiga(await res.json());
    if (!file) return false;
    const at = Date.now();
    await db.kvSet('liga:file', { file, at });
    set({ liga: file, ligaAt: at });
    const id = state.challenge?.liga?.poolId;
    const fresh = id ? file.pools.find((p) => p.id === id) : undefined;
    // nie hinter einen bereits bekannten Stand zurückfallen
    if (fresh && (!state.myPool || fresh.closedDays >= state.myPool.closedDays)) {
      await db.kvSet(`liga:pool:${fresh.id}`, fresh);
      set({ myPool: fresh });
    }
    await tick();
    return true;
  } catch {
    return false;
  }
}

async function reload() {
  const c = state.challenge;
  if (!c) return set({ proofs: [], journal: [] });
  const [proofs, journal] = await Promise.all([db.proofsFor(c.id), db.journalFor(c.id)]);
  set({ proofs, journal: journal.sort((a, b) => a.seq - b.seq) });
}

export async function updateSettings(patch: Partial<Settings>) {
  const settings = { ...state.settings, ...patch };
  set({ settings });
  await db.kvSet('settings', settings);
}

/** Bester Nachweis eines Tages; eine Prüf-Entscheidung hat Vorrang. */
export function bestProof(proofs: readonly ProofRecord[], day: number): ProofRecord | null {
  const mine = proofs.filter((p) => p.day === day);
  const reviews = mine.filter((p) => p.source === 'review').sort((a, b) => b.createdAt - a.createdAt);
  if (reviews.length) return reviews[0];
  return mine.sort((a, b) => b.score - a.score || b.createdAt - a.createdAt)[0] ?? null;
}

export function currentDay(): number {
  return state.challenge ? dayNumber(now(), state.challenge) : 0;
}

/**
 * Startet eine Challenge. Mit `liga` tritt man dem heute startenden Liga-Pool bei: Einsatz,
 * Laufzeit, Starttag und Zeitzone kommen dann aus der Liga-Datei.
 */
export async function startChallenge(d: { act: ActivityId; stakeEur: number; days: number; liga?: { file: LigaFile; pool: LigaPool } }) {
  const t = now();
  const tz = d.liga?.file.tz ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const c: Challenge = {
    id: `c-${t}-${Math.floor(Math.random() * 1e6)}`,
    act: d.act,
    stakeCents: d.liga?.file.stakeCents ?? d.stakeEur * 100,
    days: d.liga?.file.days ?? d.days,
    tz,
    startDate: d.liga?.pool.startDate ?? ymdToString(localDate(t, tz)),
    createdAt: t,
    seed: Math.floor(Math.random() * 1e6),
    results: [],
    ...(d.liga ? { liga: { poolId: d.liga.pool.id } } : {}),
  };
  if (d.liga) await db.kvSet(`liga:pool:${d.liga.pool.id}`, d.liga.pool);
  await db.commitChallenge(c, [depositEntry(c, `${d.liga ? 'Liga · ' : ''}${ACTIVITIES[c.act].name} · ${c.days} Tage`)], t);
  await db.kvSet('activeChallenge', c.id);
  set({ challenge: c, myPool: d.liga?.pool ?? null });
  await reload();
}

/** Beendet die Ansicht der abgerechneten Challenge; Daten bleiben in der Datenbank. */
export async function leaveChallenge() {
  await db.kvDel('activeChallenge');
  set({ challenge: null, proofs: [], journal: [], myPool: null });
}

let ticking: Promise<void> | null = null;
/** Schließt fällige Tage ab und rechnet ggf. ab. */
export function tick(): Promise<void> {
  ticking ??= doTick().finally(() => (ticking = null));
  return ticking;
}
async function doTick() {
  const c = state.challenge;
  if (!c || c.settledAt) return;
  const t = now();
  const src = poolSource();
  const a = advance(c, t, (day) => bestProof(state.proofs, day)?.verdict ?? null, src);
  if (a.results.length === c.results.length && !a.settled) return;
  const next: Challenge = { ...c, results: a.results, ...(a.settled ? { settledAt: t, settledSource: src } : {}) };
  await db.commitChallenge(next, a.entries, t);
  set({ challenge: next });
  await reload();
}

/**
 * Speichert einen Nachweis. Der Tag ergibt sich aus dem Aufzeichnungszeitpunkt;
 * eingereicht werden kann bis 02:00 am Folgetag.
 */
export async function submitProof(ev: Evaluation, summary: string, recordedAt: number, extra: { photo?: Blob; source?: ProofRecord['source']; day?: number } = {}): Promise<ProofRecord | null> {
  const c = state.challenge;
  if (!c) return null;
  const t = now();
  const day = extra.day ?? dayForProof(recordedAt, t, c);
  if (day === null || day <= c.results.length) return null;
  const p: ProofRecord = {
    id: `p-${t}-${Math.floor(Math.random() * 1e6)}`,
    challengeId: c.id,
    day,
    act: c.act,
    score: ev.score,
    verdict: ev.verdict,
    checks: ev.checks,
    summary,
    recordedAt,
    createdAt: t,
    source: extra.source ?? 'sensor',
    photo: extra.photo,
  };
  await db.addProof(p);
  set({ proofs: [...state.proofs, p] });
  return p;
}

export async function setStudio(studio: NonNullable<Challenge['studio']>) {
  const c = state.challenge;
  if (!c) return;
  const next = { ...c, studio };
  await db.putChallenge(next);
  set({ challenge: next });
}

// ---------- Entwicklermodus ----------

const devEval = (verdict: Verdict, title: string, detail: string): Evaluation => ({
  score: verdict === 'ok' ? 100 : verdict === 'review' ? 60 : 0,
  verdict,
  checks: [{ status: 'info', title, detail, penalty: 0 }],
});

/** Markiert einen Tag ohne Sensoren als erfüllt (nur zum Testen). */
export async function devFulfill(day = currentDay()) {
  await submitProof(devEval('ok', 'Entwickler-Nachweis', 'ohne Sensoren im Entwicklermodus gesetzt'), 'Entwickler-Nachweis', now(), { source: 'dev', day });
}

/** Stellt die simulierte Uhr hinter das Ende des laufenden Tages (02:01 am Folgetag). */
export async function devEndDay() {
  const c = state.challenge;
  if (!c || c.settledAt) return;
  const day = Math.min(c.days, c.results.length + 1);
  await devSetClock(graceEnd(day, c) + 60_000);
}

export async function devFinish(fulfilAll: boolean) {
  const c = state.challenge;
  if (!c || c.settledAt) return;
  if (fulfilAll) for (let d = c.results.length + 1; d <= c.days; d++) if (bestProof(state.proofs, d)?.verdict !== 'ok') await devFulfill(d);
  await devSetClock(graceEnd(c.days, c) + 60_000);
}

export async function devSetClock(target: number | null) {
  await updateSettings({ clockOffsetMs: target === null ? 0 : target - Date.now() });
  await tick();
}

/** Entscheidung der (hier simulierten) Prüfung für einen Tag mit „wird geprüft“. */
export async function devResolveReview(day: number, approve: boolean) {
  const c = state.challenge;
  if (!c || c.settledAt) return;
  await submitProofForReview(day, approve);
  if (day > c.results.length || c.results[day - 1] !== 'review') return;
  const others = c.results.filter((_, i) => i !== day - 1);
  const st: DayStatus = approve ? 'done' : closeDay(others, null, jokersFor(c.days));
  const results = c.results.map((r, i) => (i === day - 1 ? st : r));
  const title = approve ? 'Prüfung: Tag freigegeben' : st === 'joker' ? 'Prüfung: abgelehnt, Joker eingesetzt' : 'Prüfung: abgelehnt, Tagessatz verfallen';
  const locked = st === 'miss' ? -forfeitForNthMiss(c.stakeCents, c.days, misses(results)) : undefined;
  const next = { ...c, results };
  await db.commitChallenge(next, [{ challengeId: c.id, day, kind: st === 'miss' ? 'forfeit' : 'note', title, sub: 'Entscheidung im Entwicklermodus', cents: 0, lockedCents: locked }], now());
  set({ challenge: next });
  await reload();
}
async function submitProofForReview(day: number, approve: boolean) {
  const c = state.challenge!;
  const ev = devEval(approve ? 'ok' : 'rejected', 'Manuelle Prüfung', approve ? 'freigegeben' : 'abgelehnt');
  const t = now();
  const p: ProofRecord = { id: `p-${t}-r${Math.floor(Math.random() * 1e6)}`, challengeId: c.id, day, act: c.act, ...ev, summary: 'Manuelle Prüfung', recordedAt: t, createdAt: t, source: 'review' };
  await db.addProof(p);
  set({ proofs: [...state.proofs, p] });
}

export async function resetAll() {
  await db.wipe();
  set({ settings: DEFAULTS, challenge: null, proofs: [], journal: [], liga: null, ligaAt: null, myPool: null });
  void refreshLiga();
}
