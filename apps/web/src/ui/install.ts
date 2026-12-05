import { create } from 'zustand';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface InstallState {
  deferred: BeforeInstallPromptEvent | null;
  installed: boolean;
}

function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export const useInstall = create<InstallState>(() => ({
  deferred: null,
  installed: typeof window !== 'undefined' && isStandalone(),
}));

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    useInstall.setState({ deferred: e as BeforeInstallPromptEvent });
  });
  window.addEventListener('appinstalled', () =>
    useInstall.setState({ installed: true, deferred: null }),
  );
}

/** iOS Safari has no install prompt; users add the app via the Share menu. */
export function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  return /iphone|ipad|ipod/i.test(ua) && /safari/i.test(ua) && !/crios|fxios/i.test(ua);
}

export async function promptInstall(): Promise<boolean> {
  const e = useInstall.getState().deferred;
  if (!e) return false;
  await e.prompt();
  const choice = await e.userChoice;
  useInstall.setState({ deferred: null, installed: choice.outcome === 'accepted' });
  return choice.outcome === 'accepted';
}
