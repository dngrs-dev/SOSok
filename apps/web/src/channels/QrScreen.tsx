import { Camera, ChevronLeft, QrCode, Square } from 'lucide-react';
import QrScanner from 'qr-scanner';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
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
  const navigate = useNavigate();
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

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-black">{t('channel.qrTitle')}</h1>
      <p className="text-lg">{t('channels.qrIntro')}</p>

      {mode.kind === 'send' && (
        <QrPlayer frames={mode.frames} onFrame={(count, total) => setProgress({ count, total })} />
      )}
      {mode.kind === 'send' && (
        <p className="text-lg font-bold">{t('channels.toSend', { count: mode.ops })}</p>
      )}
      {mode.kind === 'empty' && (
        <p className="rounded-3xl bg-surface p-4 text-lg">{t('channels.nothingToSend')}</p>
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
      {mode.kind === 'scan' && <p className="text-base text-muted">{t('channels.scanHint')}</p>}
      {mode.kind === 'received' && (
        <p
          role="status"
          className="rounded-3xl border-2 border-ok bg-surface p-4 text-xl font-black"
        >
          {t('channels.received', { count: mode.count })}
        </p>
      )}

      <p role="status" aria-live="polite" className="min-h-7 text-lg font-bold">
        {error
          ? t(`channels.${error}`)
          : progress && (mode.kind === 'send' || mode.kind === 'scan')
            ? t('channels.progress', progress)
            : ''}
      </p>

      {mode.kind === 'send' || mode.kind === 'scan' ? (
        <Button block icon={<Square aria-hidden size={24} />} onClick={stop}>
          {t('channels.stop')}
        </Button>
      ) : (
        <>
          <Button
            variant="primary"
            size="lg"
            block
            icon={<QrCode aria-hidden size={28} />}
            onClick={() => void show()}
          >
            {mode.kind === 'received' ? t('channels.sendBack') : t('channels.sendQr')}
          </Button>
          <Button block icon={<Camera aria-hidden size={24} />} onClick={scan}>
            {t('channels.receiveQr')}
          </Button>
        </>
      )}
      <Button
        variant="ghost"
        block
        icon={<ChevronLeft aria-hidden size={24} />}
        onClick={() => navigate(-1)}
      >
        {t('common.back')}
      </Button>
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
