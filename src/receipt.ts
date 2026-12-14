import type { SendSignal } from './dom';
export type Observation = { signal:SendSignal; cleared:boolean };

// Earliest safe decision for the current observation. DOM mutations can wake
// the watcher sooner. Never accept a transient optimistic insert or failure.
export function settleIn({signal,cleared}: Observation, elapsed: number, stable: number) {
  if (signal === 'failed') return Math.max(0,1200 - stable);
  if (!cleared || signal === 'pending') return Infinity;
  if (signal === 'confirmed') return Math.max(0,200 - stable);
  if (signal === 'outgoing') return Math.max(0,1600 - elapsed,650 - stable);
  return Math.max(0,3200 - elapsed,1000 - stable);
}

export function settle(observation: Observation, elapsed: number, stable: number, hadSignal: boolean) {
  if (settleIn(observation,elapsed,stable) > 0) return;
  const {signal} = observation;
  if (signal === 'failed') return 'failed';
  if (signal === 'confirmed' || signal === 'outgoing' || signal === 'outgoing-marked') return 'sent';
  if (signal === 'conflict' || hadSignal) return 'unknown';
  return 'accepted';
}
