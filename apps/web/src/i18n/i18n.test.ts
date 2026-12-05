import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from './en.json';
import pl from './pl.json';

type Tree = { [key: string]: string | Tree };
const PLURAL = /_(zero|one|two|few|many|other)$/;

function flatten(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([k, v]) =>
    typeof v === 'string' ? [`${prefix}${k}`] : flatten(v, `${prefix}${k}.`),
  );
}

const plKeys = new Set(flatten(pl as Tree).map((k) => k.replace(PLURAL, '')));
const enKeys = new Set(flatten(en as Tree).map((k) => k.replace(PLURAL, '')));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) && !name.endsWith('.test.ts') ? [full] : [];
  });
}

describe('i18n dictionaries', () => {
  it('Polish and English have the same keys', () => {
    expect([...plKeys].filter((k) => !enKeys.has(k))).toEqual([]);
    expect([...enKeys].filter((k) => !plKeys.has(k))).toEqual([]);
  });

  it('Polish plurals define one/few/many forms', () => {
    const raw = flatten(pl as Tree);
    for (const key of raw.filter((k) => k.endsWith('_one'))) {
      const base = key.replace(/_one$/, '');
      expect(raw).toContain(`${base}_few`);
      expect(raw).toContain(`${base}_many`);
    }
  });

  it('every literal key used in the code exists', () => {
    const root = join(__dirname, '..');
    const missing: string[] = [];
    for (const file of sourceFiles(root)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/\b(?:t|toast)\(\s*'([a-zA-Z0-9_.]+)'/g)) {
        if (!plKeys.has(m[1]!)) missing.push(`${m[1]} (${file})`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('every dynamic key family is complete', () => {
    const families: Record<string, string[]> = {
      category: [
        'sos_medical',
        'sos_trapped',
        'fire',
        'flood',
        'blocked_road',
        'no_water',
        'no_power',
        'building_damage',
        'resource_status',
        'other',
      ],
      status: ['ok', 'queue', 'empty', 'closed', 'unknown'],
      resourceType: ['water', 'power', 'meds', 'shelter', 'hospital', 'food', 'charging'],
      direction: ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'],
      progress: ['queued', 'sent', 'verified', 'in_progress', 'resolved'],
      taskState: ['open', 'taken', 'done', 'cancelled'],
      filter: [
        'water',
        'power',
        'meds',
        'shelter',
        'waterNearest',
        'powerNearest',
        'medsNearest',
        'shelterNearest',
      ],
      'resource.action': ['ok', 'queue', 'empty'],
      channel: ['smsTitle', 'qrTitle'],
      onboarding: [
        'map.title',
        'map.body',
        'report.title',
        'report.body',
        'offline.title',
        'offline.body',
      ],
    };
    const missing = Object.entries(families).flatMap(([prefix, keys]) =>
      keys.map((k) => `${prefix}.${k}`).filter((k) => !plKeys.has(k)),
    );
    expect(missing).toEqual([]);
  });
});
