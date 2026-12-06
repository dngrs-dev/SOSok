import { MapPin, UserRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { setVolunteerName, useVolunteerName } from '@/data';
import { Button } from '@/ui/Button';
import { toast } from '@/ui/toast';
import { VOLUNTEER_NAME_MAX } from '@sosok/shared';

/** Set once the volunteer skipped the name question, so it is not asked again. */
const SKIPPED_KEY = 'sosok.volunteerNameSkipped';

/**
 * How HQ sees this volunteer (PLAN.md F8): an optional name or nickname, and
 * a note that HQ sees the approximate position. Asked once on the first
 * visit; "change" edits it later.
 */
export function VolunteerName() {
  const { t } = useTranslation();
  const name = useVolunteerName();
  const [editing, setEditing] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  if (name === undefined) return null;
  const asking = editing ?? (name === '' && localStorage.getItem(SKIPPED_KEY) === null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('name') ?? '');
    setBusy(true);
    try {
      await setVolunteerName(value);
      localStorage.setItem(SKIPPED_KEY, '1');
      setEditing(false);
      toast('volunteer.name.saved');
    } catch (err) {
      console.error(err);
      toast('common.saveFailed', 'warning');
    } finally {
      setBusy(false);
    }
  }

  function skip() {
    localStorage.setItem(SKIPPED_KEY, '1');
    setEditing(false);
  }

  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
      {asking ? (
        <form onSubmit={(event) => void save(event)} className="flex flex-col gap-2">
          <label htmlFor="volunteer-name" className="text-[17px] font-semibold">
            {t('volunteer.name.question')}
          </label>
          <input
            id="volunteer-name"
            name="name"
            defaultValue={name}
            maxLength={VOLUNTEER_NAME_MAX}
            autoComplete="given-name"
            placeholder={t('volunteer.name.placeholder')}
            className="min-h-touch rounded-xl border border-line bg-bg px-3 text-[17px]"
          />
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" disabled={busy} onClick={skip}>
              {name ? t('common.cancel') : t('volunteer.name.skip')}
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {t('volunteer.name.save')}
            </Button>
          </div>
        </form>
      ) : (
        <p className="flex items-center gap-2 text-[15px]">
          <UserRound aria-hidden size={18} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1">
            {name ? t('volunteer.name.seenAs', { name }) : t('volunteer.name.none')}
          </span>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="min-h-touch shrink-0 px-2 font-medium text-accent-fg"
          >
            {name ? t('volunteer.name.change') : t('volunteer.name.add')}
          </button>
        </p>
      )}
      <p className="flex items-start gap-2 text-sm text-muted">
        <MapPin aria-hidden size={16} className="mt-0.5 shrink-0" />
        {t('volunteer.name.location')}
      </p>
    </section>
  );
}
