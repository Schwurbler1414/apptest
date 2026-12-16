import type { ComponentChildren } from 'preact';
import type { Check, Evaluation } from '../domain/proof';
import type { DayStatus, Verdict } from '../domain/rules';

export const eur = (cents: number) => (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

const ICON: Record<Check['status'], string> = { ok: '✓', warn: '!', fail: '×', info: 'i' };

export function CheckList({ checks }: { checks: Check[] }) {
  return (
    <ul class="checks" data-testid="checks">
      {checks.map((c) => (
        <li class={c.status} key={c.title}>
          <i aria-hidden="true">{ICON[c.status]}</i>
          <span>
            {c.title}
            <small>{c.detail}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}

const VERDICT_COLOR: Record<Verdict, string> = { ok: 'var(--ok)', review: 'var(--warn)', rejected: 'var(--coral)' };
const VERDICT_TEXT: Record<Verdict, [string, string]> = {
  ok: ['Tag erfüllt', 'Dein Tagessatz ist gesichert.'],
  review: ['Wird geprüft', 'Der Tag zählt vorläufig. In dieser Testversion gibt es kein Prüfteam – im Entwicklermodus kannst du die Entscheidung simulieren.'],
  rejected: ['Nicht anerkannt', 'Du kannst bis zum Tagesende einen neuen Nachweis erbringen.'],
};

/** Vertrauenswert mit Prüfliste und Urteil. */
export function Result({ ev, children, onDone }: { ev: Evaluation; children?: ComponentChildren; onDone: () => void }) {
  const col = VERDICT_COLOR[ev.verdict];
  const [title, text] = VERDICT_TEXT[ev.verdict];
  return (
    <div data-testid="result" data-verdict={ev.verdict}>
      <div class="card">
        <div class="row between">
          <b>Vertrauenswert</b>
          <b data-testid="score">{ev.score} / 100</b>
        </div>
        <div class="gauge">
          <div style={{ width: `${ev.score}%`, background: col }} />
        </div>
        <p class="sub">Ab 80 erfüllt · 40 bis 79 wird geprüft · unter 40 abgelehnt</p>
      </div>
      <CheckList checks={ev.checks} />
      {children}
      <div class="card" style={{ border: `2px solid ${col}` }}>
        <b>{title}</b>
        <p class="sub" style={{ margin: '4px 0 10px' }}>{text}</p>
        <button class="btn pri wide" onClick={onDone}>
          Fertig
        </button>
      </div>
    </div>
  );
}

export function Calendar({ days, results, today, todayStatus }: { days: number; results: DayStatus[]; today: number; todayStatus: DayStatus | null }) {
  return (
    <div class="cal" data-testid="calendar">
      {Array.from({ length: days }, (_, i) => {
        const st = results[i] ?? (i === today - 1 ? (todayStatus ?? 'today') : '');
        return (
          <span class={st} key={i} data-day={i + 1} data-status={st || 'open'}>
            {i + 1}
          </span>
        );
      })}
    </div>
  );
}

export function Legend() {
  return (
    <div class="legend">
      <span><i style={{ background: 'var(--ok)' }} />erfüllt</span>
      <span><i style={{ background: 'var(--warn)' }} />Joker</span>
      <span><i style={{ background: 'var(--coral)' }} />verpasst</span>
    </div>
  );
}

export function Back({ onClick }: { onClick: () => void }) {
  return (
    <button class="btn link" onClick={onClick}>
      ← Zurück
    </button>
  );
}
