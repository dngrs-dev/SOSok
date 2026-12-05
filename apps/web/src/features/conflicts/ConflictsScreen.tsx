import { CircleCheck, CircleX, GitMerge, Info, Minus, Plus } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  explainConflict,
  parseHlc,
  RESOURCE_STATUSES,
  type Report,
  type Resource,
  type ResourceStatus,
} from '@sosok/shared';
import {
  type ConflictRow,
  type CounterMerge,
  useConflicts,
  useCounterMerges,
  useDeviceId,
  useResources,
} from '@/data';
import { cn } from '@/ui/cn';
import { RESOURCE_ICONS } from '@/ui/icons';
import { StatusBadge } from '@/ui/StatusBadge';

/** Bookkeeping fields that always change together with one shown here. */
const HIDDEN_FIELDS = new Set(['statusConfirmedAt']);

/** Merge rules shown in the legend, in the order of PLAN.md §5.2. */
const RULES = ['lww', 'counter', 'gset', 'state', 'append', 'manual'] as const;

function isStatus(value: unknown): value is ResourceStatus {
  return typeof value === 'string' && (RESOURCE_STATUSES as readonly string[]).includes(value);
}

function wallOf(hlc: string): number {
  try {
    return parseHlc(hlc).wall;
  } catch {
    return 0;
  }
}

/**
 * "Conflicts" demo screen (PLAN.md F4, demo step 5): two offline phones
 * changed the same thing; both versions, the winner and the rule that
 * decided. Every device computes the same result.
 */
export function ConflictsScreen() {
  const { t } = useTranslation();
  const all = useConflicts(30);
  const conflicts = useMemo(() => all?.filter((c) => !HIDDEN_FIELDS.has(c.field)), [all]);
  const counters = useCounterMerges();
  const resources = useResources();
  const byId = useMemo(() => new Map((resources ?? []).map((r) => [r.id, r])), [resources]);

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 p-4 pb-10">
      <header className="flex flex-col gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-black">
          <GitMerge aria-hidden size={28} />
          {t('conflicts.title')}
        </h1>
        <p className="text-lg">{t('conflicts.intro')}</p>
      </header>

      {conflicts && conflicts.length === 0 && (!counters || counters.length === 0) && (
        <p className="flex gap-3 rounded-3xl border-2 border-line bg-surface p-4 text-lg">
          <Info aria-hidden size={28} className="shrink-0" />
          {t('conflicts.empty')}
        </p>
      )}

      {conflicts && conflicts.length > 0 && (
        <ul className="flex flex-col gap-4">
          {conflicts.map((c) => (
            <li key={c.id}>
              <ConflictCard conflict={c} resource={byId.get(c.entityId)} />
            </li>
          ))}
        </ul>
      )}

      {counters && counters.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-black">{t('conflicts.counters.title')}</h2>
          <p className="text-lg">{t('conflicts.counters.desc')}</p>
          <ul className="flex flex-col gap-3">
            {counters.map((m) => (
              <li key={`${m.entityId}/${m.field}`}>
                <CounterCard merge={m} resource={byId.get(m.entityId)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-black">{t('conflicts.rules.title')}</h2>
        <dl className="flex flex-col gap-2">
          {RULES.map((rule) => (
            <div key={rule} className="rounded-2xl border-2 border-line bg-surface p-3">
              <dt className="text-lg font-bold">{t(`conflicts.rules.${rule}.name`)}</dt>
              <dd className="text-base">{t(`conflicts.rules.${rule}.desc`)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

function EntityTitle({
  entity,
  entityId,
  resource,
}: {
  entity: string;
  entityId: string;
  resource?: Resource;
}) {
  const { t } = useTranslation();
  if (resource) {
    const Icon = RESOURCE_ICONS[resource.type];
    return (
      <h2 className="flex items-center gap-2 text-xl font-black">
        <Icon aria-hidden size={24} className="shrink-0" />
        <span className="min-w-0 break-words">
          {resource.name || t(`resourceType.${resource.type}`)}
        </span>
      </h2>
    );
  }
  return (
    <h2 className="text-xl font-black">
      {t(`conflicts.entity.${entity}`, { defaultValue: entity })}{' '}
      <code className="text-base font-bold">{entityId.slice(-6)}</code>
    </h2>
  );
}

function useDeviceLabel(): (deviceId: string) => string {
  const { t } = useTranslation();
  const me = useDeviceId();
  return (deviceId) =>
    deviceId === me
      ? t('conflicts.thisDevice')
      : t('conflicts.device', { id: deviceId.slice(0, 4) });
}

function Value({ field, value }: { field: string; value: unknown }) {
  const { t } = useTranslation();
  if (field === 'status' && isStatus(value)) return <StatusBadge status={value} />;
  if (field === '*' && value && typeof value === 'object' && 'category' in value) {
    const report = value as Report;
    return (
      <span className="font-bold">
        {t(`category.${report.category}`)}
        {report.text ? `: ${report.text}` : ''}
      </span>
    );
  }
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return <span className="break-all font-bold">{text}</span>;
}

function Version({
  won,
  field,
  version,
}: {
  won: boolean;
  field: string;
  version: ConflictRow['winner'];
}) {
  const { t, i18n } = useTranslation();
  const deviceLabel = useDeviceLabel();
  const Icon = won ? CircleCheck : CircleX;
  const time = new Date(wallOf(version.hlc)).toLocaleTimeString(i18n.language, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-2xl border-2 p-3',
        won ? 'border-ok bg-surface-2' : 'border-line opacity-90',
      )}
    >
      <div className="flex items-center gap-2 text-lg font-black">
        <Icon aria-hidden size={24} className={won ? 'text-ok-fg' : 'text-muted'} />
        {won ? t('conflicts.winner') : t('conflicts.loser')}
      </div>
      <Value field={field} value={version.value} />
      <p className="text-base text-muted">
        {deviceLabel(version.deviceId)} · {time}
      </p>
    </div>
  );
}

function ConflictCard({ conflict, resource }: { conflict: ConflictRow; resource?: Resource }) {
  const { t } = useTranslation();
  const why = explainConflict(conflict);
  const seconds = Math.max(1, Math.round(why.deltaMs / 1000));
  const delta =
    seconds < 60
      ? t('conflicts.delta.seconds', { count: seconds })
      : t('conflicts.delta.minutes', { count: Math.round(seconds / 60) });
  const field =
    conflict.field === '*'
      ? ''
      : t(`conflicts.fields.${conflict.field}`, { defaultValue: conflict.field });
  return (
    <article className="flex flex-col gap-3 rounded-3xl border-2 border-line bg-surface p-4">
      <EntityTitle entity={conflict.entity} entityId={conflict.entityId} resource={resource} />
      {field && <p className="text-base font-bold">{t('conflicts.field', { field })}</p>}
      <div className="grid gap-2 min-[420px]:grid-cols-2">
        <Version won field={conflict.field} version={conflict.winner} />
        <Version won={false} field={conflict.field} version={conflict.loser} />
      </div>
      <p className="text-lg">
        <span className="font-black">{t('conflicts.why')} </span>
        {t(why.i18nKey, { delta })}
      </p>
    </article>
  );
}

function CounterCard({ merge, resource }: { merge: CounterMerge; resource?: Resource }) {
  const { t } = useTranslation();
  const deviceLabel = useDeviceLabel();
  return (
    <article className="flex flex-col gap-3 rounded-3xl border-2 border-line bg-surface p-4">
      <EntityTitle entity={merge.entity} entityId={merge.entityId} resource={resource} />
      <ul className="flex flex-col gap-1 text-lg">
        {merge.byDevice.map((d) => (
          <li key={d.deviceId} className="flex items-center gap-2">
            {d.delta >= 0 ? <Plus aria-hidden size={20} /> : <Minus aria-hidden size={20} />}
            <span className="font-bold">{d.delta > 0 ? `+${d.delta}` : d.delta}</span>
            <span className="text-muted">{deviceLabel(d.deviceId)}</span>
          </li>
        ))}
      </ul>
      <p className="text-xl font-black">{t('conflicts.counters.total', { total: merge.total })}</p>
    </article>
  );
}
