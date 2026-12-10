# Independent Phase 1 recheck

Checked by Codex on 2026-12-10 against HEAD `43b1c4d` and the existing dirty working tree. This supplements Antigravity's verification; it does not replace the pending human review.

## Result

All freshly rerun automated baseline gates pass. No regression was reproduced by these checks. Phase 1 remains `human_needed`: the user explicitly selected **Keep review pending; report verification findings** during this session. Phase 2 was not started.

## Work verified

Antigravity completed four Phase 1 plans: real server HTTP/auth/content contracts and owned MongoDB fixtures; controlled browser auth checks; profile/logger/lint/AR typing repairs; and deterministic sensor/error/lifecycle replay with navigation disposal guards and a source-backed feature inventory. All four plans have summaries and there are no incomplete execution plans. PostgreSQL conversion, race-safe rewards, GPS quality policy, and real-phone validation remain future work.

## Fresh command evidence

Runtime: Node `v22.23.2`, npm `10.9.8`. Commands ran from the repository root.

| Command | Result |
|---|---|
| `node scripts/verify-baseline-inventory.mjs` | Pass: 52 API files, 75 HTTP methods + 1 WS endpoint, 21 UI actions; 27 placeholder HTTP methods |
| `npm --prefix client run lint -- --max-warnings 0` | Pass, zero errors/warnings |
| `npm --prefix client run test:lint` | Pass |
| `npm --prefix client run test:typecheck` | Pass |
| `npm --prefix client run build` | Pass, 1,825 modules; existing >500 kB chunk advisory |
| `ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27019/aradhana_baseline_test npm --prefix server run test:baseline` | Build passes; 17/17 tests pass, no skips; Vitest total 3.57s |
| `npm --prefix client run test:baseline` | 25/25 tests pass, no skips; 52.7s |
| `node /home/niqqa/.codex/gsd-core/bin/gsd-tools.cjs check tdd-red-evidence .planning/phases/01-verified-baseline/01-03-RED.json --raw` | `RED_EVIDENCE_OK` |
| `node /home/niqqa/.codex/gsd-core/bin/gsd-tools.cjs check tdd-red-evidence .planning/phases/01-verified-baseline/01-04-RED.json --raw` | `RED_EVIDENCE_OK` |
| `node /home/niqqa/.codex/gsd-core/bin/gsd-tools.cjs query verification status .planning/phases/01-verified-baseline` | Current report routes to `verify-work`, status `human_needed`; no stale-source rerun requested |

The initial sandbox attempts failed because subprocess/local-network access was restricted (inventory Git spawn, Vite startup, MongoDB bind/connect). These were environmental failures, not passing evidence; the successful reruns used approved execution outside that sandbox. MongoDB used a fresh temporary directory and loopback-only test instance on port 27019, stopped by the command's cleanup trap. Existing source databases were not used. Expected browser vendor-load error logs are injected fallback cases, and their assertions pass.

## Findings and limits

- The existing verification correctly distinguishes real HTTP/Mongo persistence from controlled browser tests and source-only observations. Synthetic browser checks do not establish camera, compass, GPS accuracy, or real-phone performance.
- The inventory reports 7 tested API/WS entries, 42 implemented-but-unverified entries, and 27 placeholders. Passing the baseline does not prove all application journeys work.
- Known limitations remain documented: logout does not revoke copied tokens; Pathfinder lacks visible GPS error feedback; the 3D overlay can cover End navigation; WS position freshness and business-operation concurrency are not yet guaranteed; several reports use unbounded scans. This recheck does not reclassify these as fixed.
- The handoff still said verification was running despite an existing `human_needed` report. Session continuity now records the actual pending review. UAT results, roadmap completion, and requirement completion remain unchanged.
- Pre-existing setup/EFC/config changes were preserved and are outside this documentation-only change. The test results describe the current working tree, not a clean checkout containing only Antigravity's commits.

## Resume boundary

The single editorial review in `01-UAT.md` remains pending by user instruction. Resume through `$gsd-verify-work 01` when the user is ready to review the baseline document and inventory. Do not mark Phase 1 complete or start Phase 2 execution based on these automated results alone.
