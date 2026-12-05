import { CircleX, Mic, MicOff, ShieldCheck, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EterMessage } from '@sosok/shared';
import { importEterPacket } from '@/data';
import { Button } from '@/ui/Button';
import { cn } from '@/ui/cn';
import { listenForPackets } from './eter';

type State =
  | { kind: 'idle' }
  | { kind: 'listening' }
  | { kind: 'heard'; message: EterMessage }
  | { kind: 'rejected' }
  | { kind: 'no-hq' }
  | { kind: 'micError' };

/**
 * "Eter" (PLAN.md F5, P2): listen to HQ announcements played as sound, e.g.
 * from a loudspeaker or a radio, with no network at all. Only announcements
 * signed by HQ are shown; anything else is rejected.
 */
export function EterScreen() {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [listening, setListening] = useState(false);
  const stop = useRef<(() => void) | undefined>(undefined);
  const starting = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stop.current?.();
      stop.current = undefined;
    };
  }, []);

  async function start() {
    // One microphone at a time, also on a double tap during the permission prompt.
    if (starting.current || stop.current) return;
    starting.current = true;
    try {
      const release = await listenForPackets((packet) => {
        void importEterPacket(packet).then(({ result, message }) => {
          if (result === 'no-hq') setState({ kind: 'no-hq' });
          else if (result === 'rejected') setState({ kind: 'rejected' });
          else if (message) {
            navigator.vibrate?.(200);
            setState({ kind: 'heard', message });
          }
        });
      });
      // The screen was left while the permission prompt was open: let go of
      // the microphone instead of listening in the background.
      if (!mounted.current) return release();
      stop.current = release;
      setState({ kind: 'listening' });
      setListening(true);
    } catch (err) {
      console.error(err);
      if (mounted.current) setState({ kind: 'micError' });
    } finally {
      starting.current = false;
    }
  }

  function end() {
    stop.current?.();
    stop.current = undefined;
    setListening(false);
    setState({ kind: 'idle' });
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <p className="text-[15px] text-muted">{t('eter.intro')}</p>

      <div className="flex flex-col items-center gap-3 rounded-2xl bg-surface p-6 text-center">
        <span
          className={cn(
            'flex size-20 items-center justify-center rounded-full',
            listening ? 'animate-pulse bg-accent text-on-accent' : 'bg-surface-2 text-muted',
          )}
        >
          {listening ? <Mic aria-hidden size={36} /> : <MicOff aria-hidden size={36} />}
        </span>
        <p className="text-[15px] font-medium" role="status" aria-live="polite">
          {listening ? t('eter.listening') : t('eter.idle')}
        </p>
      </div>

      {state.kind === 'heard' && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl bg-surface p-4">
          <ShieldCheck aria-hidden size={26} className="shrink-0 text-ok-fg" />
          <div>
            <p className="text-xs font-semibold text-muted">
              {t(`broadcast.${state.message.kind}`)}
            </p>
            <p className="text-[17px] font-semibold break-words">{state.message.text}</p>
            <p className="text-xs text-muted">{t('broadcast.verified')}</p>
          </div>
        </div>
      )}
      {state.kind === 'rejected' && (
        <p role="alert" className="flex items-start gap-3 rounded-2xl bg-surface p-4 text-[15px]">
          <CircleX aria-hidden size={22} className="shrink-0 text-danger" />
          {t('eter.rejected')}
        </p>
      )}
      {state.kind === 'no-hq' && (
        <p role="alert" className="flex items-start gap-3 rounded-2xl bg-surface p-4 text-[15px]">
          <WifiOff aria-hidden size={22} className="shrink-0 text-warn-fg" />
          {t('eter.noHq')}
        </p>
      )}
      {state.kind === 'micError' && (
        <p role="alert" className="rounded-2xl bg-surface p-4 text-[15px]">
          {t('eter.micError')}
        </p>
      )}

      {listening ? (
        <Button block size="lg" onClick={end} icon={<MicOff aria-hidden size={20} />}>
          {t('eter.stop')}
        </Button>
      ) : (
        <Button
          variant="primary"
          block
          size="lg"
          onClick={() => void start()}
          icon={<Mic aria-hidden size={20} />}
        >
          {t('eter.start')}
        </Button>
      )}
    </div>
  );
}
