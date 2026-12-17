import { useState } from 'preact/hooks';
import { useStore } from '../data/store';
import { goalFor } from '../domain/proof';
import { isNative } from '../native/platform';
import { ProofWalk } from './ProofWalk';
import { ProofSteps } from './ProofSteps';
import { ProofGym } from './ProofGym';
import { ProofHealth } from './ProofHealth';

export interface ProofProps {
  onDone: () => void;
  /** Ziel in Schritten bzw. Millisekunden */
  goal: number;
}

export function Proof({ onDone }: { onDone: () => void }) {
  const s = useStore();
  const act = s.challenge!.act;
  const goal = goalFor(act, s.settings.devMode && s.settings.shortGoals);
  // In der Android-App kommen Schritte aus Health Connect; im Browser zählt der Bewegungssensor.
  const [sensor, setSensor] = useState(false);
  if (act === 'walk') return <ProofWalk onDone={onDone} goal={goal} />;
  if (act === 'gym') return <ProofGym onDone={onDone} goal={goal} />;
  const health = isNative() || (s.settings.devMode && s.settings.healthDemo);
  if (health && !sensor) return <ProofHealth onDone={onDone} goal={goal} onUseSensor={() => setSensor(true)} />;
  return <ProofSteps onDone={onDone} goal={goal} />;
}
