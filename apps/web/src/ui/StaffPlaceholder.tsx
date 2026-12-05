import { LayoutDashboard } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

/** Placeholder for the HQ dashboard; M3 mounts `src/features/staff/` here. */
export function StaffPlaceholder() {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
      <LayoutDashboard aria-hidden size={64} />
      <h1 className="text-3xl font-black">{t('staff.title')}</h1>
      <p className="text-lg">{t('staff.soon')}</p>
      <Link
        to="/"
        className="min-h-touch rounded-2xl bg-accent px-5 py-3 text-lg font-bold text-on-accent"
      >
        {t('app.home')}
      </Link>
    </div>
  );
}
