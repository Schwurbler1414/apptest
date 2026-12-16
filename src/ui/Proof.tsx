import { useStore } from '../data/store';
import { goalFor } from '../domain/proof';
import { ProofWalk } from './ProofWalk';
import { ProofSteps } from './ProofSteps';
import { ProofGym } from './ProofGym';

export interface ProofProps {
  onDone: () => void;
  /** Ziel in Schritten bzw. Millisekunden */
  goal: number;
}

export function Proof({ onDone }: { onDone: () => void }) {
  const s = useStore();
  const act = s.challenge!.act;
  const goal = goalFor(act, s.settings.devMode && s.settings.shortGoals);
  if (act === 'walk') return <ProofWalk onDone={onDone} goal={goal} />;
  if (act === 'steps') return <ProofSteps onDone={onDone} goal={goal} />;
  return <ProofGym onDone={onDone} goal={goal} />;
}
