import { useState } from 'preact/hooks';
import { ACTIVITIES } from '../domain/proof';
import { comparableDays, poolPeople, settleChallenge, sourceComplete, type PoolPlayer } from '../domain/engine';
import { jokersUsed, misses } from '../domain/rules';
import { poolSource, refreshLiga, updateSettings, useStore } from '../data/store';
import { eur } from './common';

const NOTE: Record<string, string> = { erwischt: 'beim Schummeln erwischt', taktik: 'Joker taktisch gesetzt' };

/** Rangliste: wenige verpasste Tage zuerst, dann wenige Joker, dann mehr erfüllte Tage. */
function rank(a: PoolPlayer, b: PoolPlayer): number {
  return misses(a.results) - misses(b.results) || jokersUsed(a.results) - jokersUsed(b.results) || (a.id === 'me' ? -1 : b.id === 'me' ? 1 : a.name.localeCompare(b.name, 'de'));
}

export function Pool() {
  const s = useStore();
  const c = s.challenge!;
  const done = !!c.settledAt;
  const src = poolSource(s);
  const liga = src.kind === 'liga';
  const upTo = comparableDays(c, src);
  const people = poolPeople(c, src);
  const st = settleChallenge(c, src);
  const sorted = [...people].sort(rank);
  const back = st.totalCents - st.lostCents;
  const bonus = st.shareCents * st.finishers;
  const pc = (x: number) => `${((100 * x) / st.totalCents).toFixed(2)}%`;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pool = s.settings.pool;

  return (
    <>
      <h2>{liga ? 'Liga' : 'Pool'}</h2>
      <p class="sub" data-testid="pool-sub">
        {ACTIVITIES[c.act].name} · {eur(c.stakeCents)} · {people.length} Personen · {done ? 'abgerechnet' : `Stand nach ${upTo} von ${c.days} Tagen`}
      </p>
      <div class="stats">
        <div>
          <small>Im Pool</small>
          <b data-testid="pool-lost">{eur(st.lostCents)}</b>
        </div>
        <div>
          <small>Ohne Fehltag</small>
          <b>{st.finishers}</b>
        </div>
        <div>
          <small>Bonus je Person{done ? '' : ', Stand jetzt'}</small>
          <b class="pos">{eur(st.shareCents)}</b>
        </div>
        <div>
          <small>Einsätze gesamt</small>
          <b>{eur(st.totalCents)}</b>
        </div>
      </div>

      <div class="card">
        <b>{done ? 'So wurde abgerechnet' : 'So würde heute abgerechnet'}</b>
        <div class="bar" role="img" aria-label="Aufteilung aller Einsätze">
          <span style={{ width: pc(back), background: 'var(--blue)' }} />
          <span style={{ width: pc(bonus), background: 'var(--ok)' }} />
          <span style={{ width: pc(st.charityCents), background: 'var(--warn)' }} />
        </div>
        <div class="legend">
          <span><i style={{ background: 'var(--blue)' }} />Zurück an alle: {eur(back)}</span>
          <span><i style={{ background: 'var(--ok)' }} />Bonus an Durchzieher: {eur(bonus)}</span>
          <span><i style={{ background: 'var(--warn)' }} />Spende (Rundungsrest): {eur(st.charityCents)}</span>
        </div>
        <p class="sub" style={{ margin: '10px 0 0' }} data-testid="pool-checksum">
          Kontrollsumme: Einsätze − Auszahlungen − Spende = {eur(st.checksum)}
        </p>
      </div>

      {liga ? (
        <div class="card" data-testid="liga-info">
          <b>Gesteuerte Mitspielende</b>
          <p class="sub" style={{ margin: '4px 0 8px' }}>
            Pool vom {new Date(`${src.poolId}T12:00:00`).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}. Deine Tage stammen aus deinen Nachweisen. Die anderen sind Bots mit festen Eigenheiten; ihre Ergebnisse erscheinen täglich kurz nach Mitternacht für den abgelaufenen Tag.
          </p>
          {!done && (
            <>
              <p class="note">
                Bot-Ergebnisse bis Tag {src.closedDays}
                {s.ligaAt ? ` · zuletzt geladen ${new Date(s.ligaAt).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ' · noch nicht geladen'}
                {c.results.length >= c.days && !sourceComplete(c, src) ? ' · Abrechnung wartet auf den letzten Tag' : ''}
              </p>
              <button
                class="btn wide"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setFailed(!(await refreshLiga()));
                  setBusy(false);
                }}
              >
                {busy ? 'Lädt …' : 'Aktualisieren'}
              </button>
              {failed && <p class="err">Die Liga-Daten ließen sich gerade nicht laden. Der gespeicherte Stand bleibt gültig.</p>}
            </>
          )}
        </div>
      ) : (
        <div class="card">
          <b>Simulation der Mitspielenden</b>
          <p class="sub" style={{ margin: '4px 0 0' }}>Dieser Pool läuft lokal ohne Liga. Deine Tage stammen aus deinen Nachweisen, alle anderen sind simuliert.</p>
          <label class="f" for="nBots">Weitere Personen im Pool: {src.count}</label>
          <input id="nBots" type="range" min="1" max="200" step="1" value={src.count} disabled={done} onInput={(e) => updateSettings({ pool: { ...pool, count: +e.currentTarget.value } })} />
          <label class="f" for="rate">Zuverlässigkeit der anderen: {src.reliability} % der Tage erfüllt</label>
          <input id="rate" type="range" min="60" max="99" step="1" value={src.reliability} disabled={done} onInput={(e) => updateSettings({ pool: { ...pool, reliability: +e.currentTarget.value } })} />
        </div>
      )}

      <div class="lbl">Rangliste</div>
      <ul class="plist" data-testid="ranking">
        {sorted.map((p, i) => {
          const m = misses(p.results);
          const notes = Object.entries(p.notes ?? {}).filter(([day]) => Number(day) <= p.results.length);
          return (
            <li key={p.id} class={p.id === 'me' ? 'me' : ''} data-player={p.id}>
              <span>
                {i + 1}. {p.name}
                {p.label && <small class="tag"> · {p.label}</small>}
              </span>
              <span>{m ? <span class="pill bad">{m} verpasst</span> : <span class="pill ok">{done ? 'durchgezogen' : 'im Rennen'}</span>}</span>
              <div class="dots">
                {p.results.slice(-14).map((x, k) => (
                  <span key={k} class={x} />
                ))}
              </div>
              {notes.length > 0 && (
                <small class="tag" style={{ gridColumn: '1 / -1' }}>
                  {notes.map(([day, n]) => `Tag ${day}: ${NOTE[n] ?? n}`).join(' · ')}
                </small>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
