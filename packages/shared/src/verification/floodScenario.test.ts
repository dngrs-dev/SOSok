import { describe, expect, it } from 'vitest';
import { createFloodScenario, FLOOD_SITES } from './floodScenario.js';
import { verifyIncidents } from './index.js';

const NOW = Date.UTC(2026, 11, 6, 1, 30);

describe('createFloodScenario', () => {
  const scenario = createFloodScenario(NOW);
  const result = verifyIncidents({
    reports: scenario.reports,
    histories: scenario.histories,
    authorLocations: scenario.authorLocations,
    now: NOW,
  });

  it('has 200 reports that become 36 incidents', () => {
    expect(scenario.reports).toHaveLength(200);
    expect(result.limitedReportCount).toBe(0);
    expect(result.incidents).toHaveLength(36);
  });

  it('gives every place exactly one incident', () => {
    for (const site of FLOOD_SITES) {
      const ids = scenario.siteReports.get(site.key)!;
      const holding = result.incidents.filter((i) => i.reportIds.some((id) => ids.includes(id)));
      expect(holding, site.key).toHaveLength(1);
      expect(holding[0]!.reportIds).toHaveLength(ids.length);
    }
  });

  it('keeps the fake bridge reports unverified and the real places credible', () => {
    const fakes = result.incidents.filter((i) =>
      i.reportIds.some((id) => scenario.fakeReportIds.includes(id)),
    );
    expect(fakes).toHaveLength(6);
    for (const fake of fakes) expect(fake.status).toBe('unverified');
    const flood = result.incidents.find((i) =>
      i.reportIds.includes(scenario.siteReports.get('flood-czerniakowska')![0]!),
    )!;
    expect(flood.status).toBe('confirmed');
  });

  it('has two SOS incidents, one report each', () => {
    const sos = result.incidents.filter((i) => i.category.startsWith('sos_'));
    expect(sos.map((i) => i.reportIds.length)).toEqual([1, 1]);
  });

  it('is deterministic', () => {
    const again = createFloodScenario(NOW);
    expect(again.reports.map((r) => r.id)).toEqual(scenario.reports.map((r) => r.id));
  });
});
