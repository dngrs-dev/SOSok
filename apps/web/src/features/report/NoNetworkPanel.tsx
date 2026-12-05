import { Clock, MessageSquareText, QrCode, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button } from '@/ui/Button';

/**
 * "No network → SMS / QR / wait" (PLAN.md F3/F5). The channel screens
 * themselves are built by M4 under `src/channels/`.
 */
export function NoNetworkPanel({ reportId, onWait }: { reportId: string; onWait: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <section
      aria-labelledby="no-net-title"
      className="flex flex-col gap-3 rounded-3xl border-2 border-queue bg-surface p-4"
    >
      <h2 id="no-net-title" className="flex items-center gap-2 text-xl font-black">
        <WifiOff aria-hidden size={26} />
        {t('noNetwork.title')}
      </h2>
      <p className="text-lg">{t('noNetwork.body')}</p>
      <Button
        variant="primary"
        block
        icon={<MessageSquareText aria-hidden size={24} />}
        onClick={() => navigate(`/kanaly/sms/${reportId}`)}
      >
        {t('noNetwork.sms')}
      </Button>
      <Button block icon={<QrCode aria-hidden size={24} />} onClick={() => navigate('/kanaly/qr')}>
        {t('noNetwork.qr')}
      </Button>
      <Button variant="ghost" block icon={<Clock aria-hidden size={24} />} onClick={onWait}>
        {t('noNetwork.wait')}
      </Button>
    </section>
  );
}
