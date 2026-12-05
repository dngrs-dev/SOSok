import { Clock, MessageSquareText, QrCode, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { ButtonRow, ListGroup } from '@/ui/List';

/**
 * "No network → SMS / QR / wait" (PLAN.md F3/F5). The channel screens live
 * in `src/channels/`.
 */
export function NoNetworkPanel({
  reportId,
  onWait,
  basePath = '',
}: {
  reportId: string;
  onWait: () => void;
  basePath?: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <ListGroup
      title={
        <span className="flex items-center gap-1.5">
          <WifiOff aria-hidden size={14} />
          {t('noNetwork.title')}
        </span>
      }
      footer={t('noNetwork.body')}
    >
      <ButtonRow
        icon={<MessageSquareText aria-hidden size={18} />}
        title={t('noNetwork.sms')}
        subtitle={t('noNetwork.smsHint')}
        onClick={() => navigate(`${basePath}/kanaly/sms/${reportId}`)}
      />
      <ButtonRow
        icon={<QrCode aria-hidden size={18} />}
        title={t('noNetwork.qr')}
        subtitle={t('noNetwork.qrHint')}
        onClick={() => navigate(`${basePath}/kanaly/qr`)}
      />
      <ButtonRow
        icon={<Clock aria-hidden size={18} />}
        title={t('noNetwork.wait')}
        onClick={onWait}
      />
    </ListGroup>
  );
}
