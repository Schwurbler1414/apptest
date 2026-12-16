import { useState } from 'preact/hooks';
import { useStore, useTicker, now } from '../data/store';
import { Welcome } from './Welcome';
import { Setup } from './Setup';
import { Today } from './Today';
import { Pool } from './Pool';
import { Konto } from './Konto';
import { More } from './More';
import { Proof } from './Proof';

type Tab = 'heute' | 'pool' | 'konto' | 'mehr';
const TABS: [Tab, string][] = [['heute', 'Heute'], ['pool', 'Pool'], ['konto', 'Konto'], ['mehr', 'Mehr']];

export function App() {
  const s = useStore();
  useTicker();
  const [tab, setTab] = useState<Tab>('heute');
  const [screen, setScreen] = useState<'setup' | 'proof' | 'info' | null>(null);

  if (!s.ready) return <div class="view" />;
  if (s.error)
    return (
      <main class="view">
        <h2>Einsatz</h2>
        <p class="err">{s.error}</p>
        <button class="btn pri wide" onClick={() => location.reload()}>
          Neu laden
        </button>
      </main>
    );
  const c = s.challenge;
  const simulated = s.settings.clockOffsetMs !== 0;
  const clock = new Date(now()).toLocaleString('de-DE', simulated ? { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' });

  let body;
  let showTabs = false;
  if (!c) {
    if (screen === 'setup') body = <Setup onBack={() => setScreen(null)} onDone={() => (setScreen(null), setTab('heute'))} />;
    else if (screen === 'info') body = <More onBack={() => setScreen(null)} />;
    else body = <Welcome onStart={() => setScreen('setup')} onInfo={() => setScreen('info')} />;
  } else if (screen === 'proof' && !c.settledAt) {
    body = <Proof onDone={() => setScreen(null)} />;
  } else {
    showTabs = true;
    body = tab === 'pool' ? <Pool /> : tab === 'konto' ? <Konto /> : tab === 'mehr' ? <More /> : <Today onProof={() => setScreen('proof')} />;
  }

  return (
    <>
      <div class="sbar">
        <span class="brand">Einsatz</span>
        <span class={simulated ? 'sim' : ''} data-testid="clock">
          {simulated ? `simuliert: ${clock}` : clock}
        </span>
      </div>
      <main class="view" key={screen ?? tab}>
        {body}
      </main>
      {showTabs && (
        <nav class="tabs" aria-label="App-Navigation">
          {TABS.map(([id, label]) => (
            <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>
      )}
    </>
  );
}
