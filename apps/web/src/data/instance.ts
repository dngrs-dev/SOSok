/** App-wide singletons. Tests create their own `DataCore` instead. */
import { DataCore } from './core.js';
import { SyncEngine } from './sync.js';

export const core = new DataCore();

export const syncEngine = new SyncEngine(core, {
  baseUrl: (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_URL ?? '',
});

// Every local change (or op received from a peer) should leave the device
// as soon as possible.
core.onChange((_result, source) => {
  if (source !== 'net') syncEngine.nudge();
});
