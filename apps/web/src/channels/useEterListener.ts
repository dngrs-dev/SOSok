/**
 * "Eter" listening in the background of the app (PLAN.md F5): while the
 * setting is on and the app is on screen, the microphone stays open and
 * every signed HQ announcement heard as sound is stored and shown full
 * screen with a vibration. Nothing is recorded or sent: the sound is decoded
 * chunk by chunk on the phone and only a packet signed by HQ is accepted.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { EterMessage } from '@sosok/shared';
import { importEterPacket } from '@/data';
import { setSettings, useSettings } from '@/ui/settings';
import { toast } from '@/ui/toast';
import { listenForPackets, shouldListen, vibrationFor } from './eter';

/** off: setting off; paused: app in the background; listening: microphone open. */
export type EterState = 'off' | 'starting' | 'listening' | 'paused';

interface EterStore {
  state: EterState;
  /** The announcement just heard, shown full screen until dismissed. */
  heard: EterMessage | null;
}

export const useEter = create<EterStore>(() => ({ state: 'off', heard: null }));

export function dismissHeard(): void {
  useEter.setState({ heard: null });
}

function subscribeVisibility(onChange: () => void): () => void {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

function useVisible(): boolean {
  return useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === 'visible',
    () => true,
  );
}

/** One warning per problem is enough while the same sound keeps playing. */
const WARN_EVERY_MS = 30_000;
const lastWarned = new Map<string, number>();

function warnOnce(key: string): void {
  const now = Date.now();
  if (now - (lastWarned.get(key) ?? 0) < WARN_EVERY_MS) return;
  lastWarned.set(key, now);
  toast(key, 'warning');
}

async function onPacket(packet: Uint8Array): Promise<void> {
  const { result, message } = await importEterPacket(packet);
  if (result === 'added' && message) {
    navigator.vibrate?.(vibrationFor(message.kind));
    useEter.setState({ heard: message });
  } else if (result === 'rejected') warnOnce('eter.rejected');
  else if (result === 'no-hq') warnOnce('eter.noHq');
}

/** Mounted once in the phone layouts (resident and volunteer). */
export function useEterListener(): void {
  const enabled = useSettings((s) => s.eterListen);
  const visible = useVisible();

  useEffect(() => {
    if (!shouldListen({ enabled, visible })) {
      useEter.setState({ state: enabled ? 'paused' : 'off' });
      return;
    }
    let cancelled = false;
    let release: (() => void) | undefined;
    useEter.setState({ state: 'starting' });
    listenForPackets((packet) => {
      onPacket(packet).catch((err: unknown) => console.error(err));
    })
      .then((stop) => {
        if (cancelled) return stop();
        release = stop;
        useEter.setState({ state: 'listening' });
      })
      .catch((err: unknown) => {
        console.error(err);
        if (cancelled) return;
        // No microphone or no permission: turn the setting off and say so.
        setSettings({ eterListen: false });
        toast('eter.micError', 'warning');
      });
    return () => {
      cancelled = true;
      release?.();
    };
  }, [enabled, visible]);
}
