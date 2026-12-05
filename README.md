# SOSok

Offline-first app for neighbourhood mutual aid and crisis response headquarters, built for BEST Hacking League (BHL), track "Cyfrowa Tarcza: Systemy Odporne na Kryzys".

Residents see the nearest working water points, generators, pharmacies and shelters on an offline map and report problems in 2 taps. The crisis staff gets a verified picture of the situation without duplicates or false alarms. Data gets through even without internet: phone-to-phone via QR, via SMS and (bonus) via sound.

UI languages: Polish (default) and English.

- Development plan, modules and task split: [PLAN.md](PLAN.md)
- Rules for AI agents: [AGENTS.md](AGENTS.md)

## Technologies

The planned stack is described in [PLAN.md §3](PLAN.md#3-tech-stack). This section will list every technology actually used, as required by the competition rules.

## Crisis headquarters (M3)

M3 uses TypeScript, React, Vite, MapLibre GL JS, Turf distance, ULID, and Fastify. The tests use Vitest. The scenario script runs through the TSX loader.

With the workspace dependencies installed, run the tests and generate the Mokotów drill data from the repository root.

    pnpm exec vitest run packages/shared/src/verification apps/server/src/verification apps/web/src/features/staff apps/web/src/features/volunteer
    node --import tsx scripts/simulate.ts
    pnpm exec vite

The development preview is at /apps/web/src/features/staff/demo.html on the Vite server. It loads a synthetic drill with 200 reports, six unverified false reports and three SOS incidents. The preview also exercises assignment and volunteer task completion with in-memory data.

### Integration

- Mount StaffDashboard at /sztab with the local reports, resources, tasks, volunteer list and verification result. Pass the Warsaw offline MapLibre style to the map. The component defaults to Polish and takes the active application language.
- Convert staff review and assignment actions to shared operations with reviewIncident and createIncidentTask. The volunteer UI can import listVolunteerTasks, transitionVolunteerTask and confirmResourceOnSite and write the resulting operations through the same sync layer.
- Use publishStaffBroadcast for the dashboard's announcement callback. The HQ endpoint authorizes the sender, signs the announcement, and publishes it for the other channels.
- The Fastify adapter attachVerificationWorker recomputes incidents after each successful sync response. To include new incidents in the current response, call recomputeIncidents after persisting incoming operations and before reading outgoing deltas. Use one integration point. Provide the previous snapshot and explicit staff decisions when reading the verification store so late reports retain the correct task and review references.

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) (see [PLAN.md §9.1](PLAN.md#91-commits-conventional-commits-mandatory)). AI tools must not be added as co-authors.
