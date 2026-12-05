# Instructions for AI agents working on SOSok

Read [PLAN.md](PLAN.md) before doing anything. It is the single source of truth.

1. Work only on your module (M1–M4) and only in the folders it owns (PLAN.md §7).
2. Only M2 changes `packages/shared/src/types.ts`; propose contract changes to M2.
3. Finish all P0 tasks of your module before P1/P2. Do not add features outside the plan.
4. UI languages: Polish (default) and English. Every user-facing string goes through i18n keys, added to both `pl.json` and `en.json`.
5. Code, comments, commit messages and docs are in English.
6. Commits follow Conventional Commits with the scopes from PLAN.md §9.1, e.g. `feat(map): show nearest water points offline`.
7. **Never add AI co-authors or attribution**: no `Co-Authored-By:` trailers, no "Generated with" lines, no session links in commits or PRs (PLAN.md §9.2).
8. Add every new dependency/technology to README.md.
9. Every pure function in `packages/shared` has a Vitest test.
