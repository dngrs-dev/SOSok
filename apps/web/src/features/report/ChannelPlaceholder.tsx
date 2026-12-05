import { ChevronLeft, Construction } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button } from '@/ui/Button';

/**
 * Temporary target for the SMS / QR buttons until M4 mounts the real
 * channel screens from `src/channels/` on these routes.
 */
export function ChannelPlaceholder({ channel }: { channel: 'sms' | 'qr' }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 p-6 text-center">
      <Construction aria-hidden size={56} className="text-warn-fg" />
      <h1 className="text-2xl font-black">{t(`channel.${channel}Title`)}</h1>
      <p className="text-lg">{t('channel.soon')}</p>
      <Button block icon={<ChevronLeft aria-hidden size={24} />} onClick={() => navigate(-1)}>
        {t('common.back')}
      </Button>
    </div>
  );
}
