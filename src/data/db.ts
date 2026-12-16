// IndexedDB-Zugriff (idb). Das Journal kennt bewusst nur „anhängen“ und „lesen“.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Challenge, EntryDraft } from '../domain/engine';
import type { ActivityId, Check } from '../domain/proof';
import type { Verdict } from '../domain/rules';

export interface Entry extends EntryDraft {
  seq: number;
  ts: number;
}

export interface ProofRecord {
  id: string;
  challengeId: string;
  day: number;
  act: ActivityId;
  score: number;
  verdict: Verdict;
  checks: Check[];
  summary: string;
  recordedAt: number;
  createdAt: number;
  /** 'sensor' = echter Nachweis, 'dev' = Entwicklermodus, 'review' = Entscheidung der Prüfung */
  source: 'sensor' | 'dev' | 'review';
  photo?: Blob;
}

interface Schema extends DBSchema {
  kv: { key: string; value: unknown };
  challenges: { key: string; value: Challenge };
  proofs: { key: string; value: ProofRecord; indexes: { challengeId: string } };
  journal: { key: number; value: Entry; indexes: { challengeId: string } };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;
function db() {
  dbp ??= openDB<Schema>('einsatz', 1, {
    upgrade(d) {
      d.createObjectStore('kv');
      d.createObjectStore('challenges', { keyPath: 'id' });
      d.createObjectStore('proofs', { keyPath: 'id' }).createIndex('challengeId', 'challengeId');
      d.createObjectStore('journal', { keyPath: 'seq', autoIncrement: true }).createIndex('challengeId', 'challengeId');
    },
  });
  return dbp;
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('kv', key)) as T | undefined;
}
export async function kvSet(key: string, value: unknown): Promise<void> {
  await (await db()).put('kv', value, key);
}
export async function kvDel(key: string): Promise<void> {
  await (await db()).delete('kv', key);
}

export async function getChallenge(id: string) {
  return (await db()).get('challenges', id);
}
export async function putChallenge(c: Challenge) {
  await (await db()).put('challenges', c);
}

export async function addProof(p: ProofRecord) {
  await (await db()).add('proofs', p);
}
export async function proofsFor(challengeId: string) {
  return (await db()).getAllFromIndex('proofs', 'challengeId', challengeId);
}

/**
 * Journal: Es gibt absichtlich keine Funktion zum Ändern oder Löschen einzelner Zeilen.
 */
/** Speichert den neuen Stand der Challenge und hängt die zugehörigen Buchungen an – in einer Transaktion. */
export async function commitChallenge(c: Challenge, drafts: EntryDraft[], ts: number): Promise<void> {
  const tx = (await db()).transaction(['challenges', 'journal'], 'readwrite');
  await tx.objectStore('challenges').put(c);
  for (const d of drafts) await tx.objectStore('journal').add({ ...d, ts } as Entry);
  await tx.done;
}
export async function journalFor(challengeId: string) {
  return (await db()).getAllFromIndex('journal', 'challengeId', challengeId);
}

/** Entwicklermodus: alles löschen. */
export async function wipe(): Promise<void> {
  const d = await db();
  const tx = d.transaction(['kv', 'challenges', 'proofs', 'journal'], 'readwrite');
  await Promise.all([tx.objectStore('kv').clear(), tx.objectStore('challenges').clear(), tx.objectStore('proofs').clear(), tx.objectStore('journal').clear()]);
  await tx.done;
}
