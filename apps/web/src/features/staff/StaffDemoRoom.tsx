/**
 * `/sztab/demo`: hidden HQ page that brings the whole system back to the
 * presentation data set. Not linked anywhere. Phones clear their own copy on
 * their next sync, so one press here resets every device in the room.
 */
import { RotateCcw, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { resetLocalData, syncEngine } from '@/data';
import { Button } from '@/ui/Button';
import { ListGroup, Row } from '@/ui/List';
import { setSettings } from '@/ui/settings';
import {
  loadStaffToken,
  resetPresentation,
  saveStaffToken,
  StaffAuthError,
  type PresentationReset,
} from './actions';

type State =
  | { kind: 'idle' }
  | { kind: 'confirm' }
  | { kind: 'busy' }
  | { kind: 'done'; result: PresentationReset }
  | { kind: 'error'; unauthorized: boolean };

export function StaffDemoRoom() {
  const { t } = useTranslation();
  const [token, setToken] = useState(loadStaffToken);
  const [state, setState] = useState<State>({ kind: 'idle' });

  useEffect(() => {
    // HQ runs in the dark theme (night shift, projector).
    setSettings({ theme: 'dark', onboardingDone: true });
  }, []);

  async function restore() {
    setState({ kind: 'busy' });
    try {
      const result = await resetPresentation(token);
      saveStaffToken(token);
      syncEngine.setStaffToken(token);
      await resetLocalData();
      setState({ kind: 'done', result });
    } catch (error) {
      setState({ kind: 'error', unauthorized: error instanceof StaffAuthError });
    }
  }

  return (
    <main className="mx-auto flex min-h-full max-w-xl flex-col gap-6 bg-bg px-4 py-8" lang="pl">
      <header className="flex items-center gap-3">
        <ShieldCheck aria-hidden size={30} className="text-accent-fg" />
        <div>
          <h1 className="text-2xl font-semibold">{t('demo.staffTitle')}</h1>
          <p className="text-muted">{t('demo.staffLead')}</p>
        </div>
      </header>

      <ListGroup title={t('demo.whatYouGet')} footer={t('demo.phonesFollow')}>
        <Row title={t('demo.getReports')} />
        <Row title={t('demo.getResources')} />
        <Row title={t('demo.getTasks')} />
        <Row title={t('demo.getAnnouncement')} />
      </ListGroup>

      <label className="flex flex-col gap-1.5">
        <span className="font-medium">{t('staff.key.label')}</span>
        <input
          type="password"
          autoComplete="off"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          className="min-h-touch rounded-xl border border-line bg-surface px-3 text-base"
        />
      </label>

      {state.kind === 'confirm' ? (
        <div
          className="flex flex-col gap-3 rounded-2xl bg-surface p-4"
          role="alertdialog"
          aria-labelledby="demo-confirm"
        >
          <p id="demo-confirm" className="font-medium">
            {t('demo.confirm')}
          </p>
          <Button variant="danger" size="lg" block onClick={() => void restore()}>
            {t('demo.confirmYes')}
          </Button>
          <Button variant="secondary" block onClick={() => setState({ kind: 'idle' })}>
            {t('common.cancel')}
          </Button>
        </div>
      ) : (
        <Button
          variant="primary"
          size="lg"
          block
          disabled={state.kind === 'busy'}
          icon={<RotateCcw aria-hidden size={20} />}
          onClick={() => setState({ kind: 'confirm' })}
        >
          {state.kind === 'busy' ? t('demo.restoring') : t('demo.restore')}
        </Button>
      )}

      <p role="status" className="text-lg">
        {state.kind === 'done' &&
          t('demo.restored', {
            reports: state.result.reports,
            incidents: state.result.incidents,
            volunteers: state.result.volunteers,
          })}
        {state.kind === 'error' &&
          (state.unauthorized ? t('staff.unauthorized') : t('demo.resetFailed'))}
      </p>

      <Link to="/sztab" className="text-lg font-semibold text-accent-fg underline">
        {t('demo.openDashboard')}
      </Link>
    </main>
  );
}
