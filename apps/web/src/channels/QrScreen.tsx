import { Camera, CircleCheck, Clock, QrCode, Square } from 'lucide-react';
import QrScanner from 'qr-scanner';
import QRCode from 'qrcode';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useSyncStatus } from '@/api';
import { exportOpsSince, importOps } from '@/data';
import { Button } from '@/ui/Button';
import { createQrReceiver, makeQrFrames } from './qr';

/** Time each frame stays on screen; a phone camera reads 2–3 frames per second. */
const FRAME_MS = 450;

type Mode =
  | { kind: 'idle' }
  | { kind: 'send'; frames: string[]; ops: number }
  | { kind: 'empty' }
  | { kind: 'scan' }
  | { kind: 'received'; count: number };

/**
 * Phone-to-phone QR exchange (PLAN.md F5). "Show" plays the outbox (reports
 * and changes HQ has not received yet, own or carried for others) as an
 * animated QR; "Scan" films another phone. Scanned ops join this phone's
 * outbox, so they travel on to HQ with the next phone that has a network.
 */
export function QrScreen() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>({ kind: 'idle' });
  const [progress, setProgress] = useState<{ count: number; total: number }>();
  const [error, setError] = useState<'qrError' | 'cameraError'>();

  async function show() {
    setError(undefined);
    setProgress(undefined);
    try {
      const ops = await exportOpsSince();
      if (ops.length === 0) return setMode({ kind: 'empty' });
      setMode({ kind: 'send', frames: await makeQrFrames(ops), ops: ops.length });
    } catch {
      setError('qrError');
    }
  }

  function scan() {
    setError(undefined);
    setProgress(undefined);
    setMode({ kind: 'scan' });
  }

  function stop() {
    setProgress(undefined);
    setMode({ kind: 'idle' });
  }

  const idle = mode.kind === 'idle' || mode.kind === 'empty' || mode.kind === 'received';

  return (
    <div className="flex flex-col gap-4 p-4">
      {idle && <p className="text-[15px] text-muted">{t('channels.qrIntro')}</p>}

      {mode.kind === 'send' && (
        <QrPlayer frames={mode.frames} onFrame={(count, total) => setProgress({ count, total })} />
      )}
      {mode.kind === 'send' && (
        <div className="text-center">
          <p className="text-[15px] font-medium">{t('channels.toSend', { count: mode.ops })}</p>
          <p className="text-sm text-muted">{t('channels.sendDoneHint')}</p>
        </div>
      )}
      {mode.kind === 'empty' && (
        <p className="rounded-2xl bg-surface p-4 text-[15px]">{t('channels.nothingToSend')}</p>
      )}
      {mode.kind === 'scan' && (
        <QrCamera
          onProgress={(count, total) => {
            setError(undefined);
            setProgress({ count, total });
          }}
          onOps={async (ops) => {
            const result = await importOps(ops, 'qr');
            setMode({ kind: 'received', count: result.added });
          }}
          onError={(kind) => {
            setError(kind);
            // A damaged transfer keeps the camera on; the next loop starts over.
            if (kind === 'cameraError') setMode({ kind: 'idle' });
          }}
        />
      )}
      {mode.kind === 'scan' && (
        <p className="text-center text-sm text-muted">{t('channels.scanHint')}</p>
      )}
      {mode.kind === 'received' && <Received count={mode.count} />}

      <p role="status" aria-live="polite" className="min-h-6 text-center text-[15px] font-medium">
        {error
          ? t(`channels.${error}`)
          : // The sender cannot know what the other phone read: it only says
            // which part of a multi-part code is on screen.
            progress && mode.kind === 'send' && progress.total > 1
            ? t('channels.sendPart', progress)
            : progress && mode.kind === 'scan'
              ? t('channels.progress', progress)
              : ''}
      </p>

      {idle ? (
        <div className="grid grid-cols-1 gap-3">
          <OptionCard
            icon={<QrCode aria-hidden size={26} />}
            title={mode.kind === 'received' ? t('channels.sendBack') : t('channels.sendQr')}
            hint={t('channels.sendQrHint')}
            onClick={() => void show()}
          />
          <OptionCard
            icon={<Camera aria-hidden size={26} />}
            title={t('channels.receiveQr')}
            hint={t('channels.receiveQrHint')}
            onClick={scan}
          />
        </div>
      ) : (
        <Button block icon={<Square aria-hidden size={18} />} onClick={stop}>
          {t('channels.stop')}
        </Button>
      )}
    </div>
  );
}

/** One of the two big choices: show my code / scan a code. */
function OptionCard({
  icon,
  title,
  hint,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-4 rounded-2xl bg-surface p-4 text-left active:bg-surface-2"
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-[17px] font-semibold">{title}</span>
        <span className="block text-sm text-muted">{hint}</span>
      </span>
    </button>
  );
}

/**
 * After a scan: the received changes are this phone's to carry. Say plainly
 * whether they already reached HQ or will go once there is internet.
 */
function Received({ count }: { count: number }) {
  const { t } = useTranslation();
  const { online, queued } = useSyncStatus();
  const delivered = online && queued === 0;
  return (
    <div role="status" className="flex items-start gap-3 rounded-2xl bg-surface p-4">
      {delivered ? (
        <CircleCheck aria-hidden size={26} className="shrink-0 text-ok-fg" />
      ) : (
        <Clock aria-hidden size={26} className="shrink-0 text-warn-fg" />
      )}
      <div>
        <p className="text-[17px] font-semibold">{t('channels.received', { count })}</p>
        <p className="text-sm text-muted">
          {count === 0
            ? t('channels.receivedNothingNew')
            : delivered
              ? t('channels.deliveredToHq')
              : t('channels.willDeliver')}
        </p>
      </div>
    </div>
  );
}

/** Loops through the frames on a canvas until unmounted. */
function QrPlayer({
  frames,
  onFrame,
}: {
  frames: readonly string[];
  onFrame: (count: number, total: number) => void;
}) {
  const { t } = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const report = useRef(onFrame);
  useEffect(() => {
    report.current = onFrame;
  });

  useEffect(() => {
    let index = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const draw = async () => {
      if (!active || !canvas.current) return;
      await QRCode.toCanvas(canvas.current, frames[index] ?? '', {
        width: 360,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#ffffff' },
      });
      report.current(index + 1, frames.length);
      index = (index + 1) % frames.length;
      if (active && frames.length > 1) timer = setTimeout(() => void draw(), FRAME_MS);
    };
    void draw();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [frames]);

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={t('channels.sendQr')}
      className="mx-auto aspect-square w-full max-w-sm rounded-2xl bg-white"
    />
  );
}

/** Camera preview that collects SOSQ1 frames until a transfer is complete. */
function QrCamera({
  onProgress,
  onOps,
  onError,
}: {
  onProgress: (count: number, total: number) => void;
  onOps: (ops: unknown[]) => Promise<void>;
  onError: (kind: 'qrError' | 'cameraError') => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const handlers = useRef({ onProgress, onOps, onError });
  useEffect(() => {
    handlers.current = { onProgress, onOps, onError };
  });

  useEffect(() => {
    if (!video.current) return;
    const accept = createQrReceiver((value) => value);
    let done = false;
    const scanner = new QrScanner(
      video.current,
      ({ data }) => {
        if (done) return;
        accept(data)
          .then(async (result) => {
            if (!result || done) return;
            if (!result.ops) return handlers.current.onProgress(result.received, result.total);
            done = true;
            scanner.stop();
            await handlers.current.onOps(result.ops);
          })
          .catch(() => handlers.current.onError('qrError'));
      },
      { returnDetailedScanResult: true, maxScansPerSecond: 15, preferredCamera: 'environment' },
    );
    scanner.start().catch(() => handlers.current.onError('cameraError'));
    return () => {
      done = true;
      scanner.destroy();
    };
  }, []);

  return (
    <video
      ref={video}
      muted
      playsInline
      className="mx-auto aspect-square w-full max-w-sm rounded-2xl bg-black object-cover"
    />
  );
}
