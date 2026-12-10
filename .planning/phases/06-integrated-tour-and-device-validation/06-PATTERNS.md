# Phase 6 Implementation Patterns

## Established Local Analogs

- **Playwright full-stack test harness:** `client/tests/baseline.spec.ts` + `client/tests/sensors.spec.ts` + `server/tests/pg-cutover.test.ts`. Phase 6's `client/tests/integrated-tour.spec.ts` runs Playwright against a real local PostgreSQL-backed EFC server (ephemeral port, owned marked schema, no `.env` fallback) combined with deterministic sensor replay.
- **Evidence taxonomy:** `docs/verified-baseline.md` and `docs/postgresql-rehearsal-report.md` separate `verified-automated`, `verified-physical-device`, and `pending-external-device` honestly.

## Explicit Anti-Patterns to Prevent

1. **Never infer physical Android or iPhone passes from desktop Playwright or demo mode** — unavailable phones remain `PENDING`.
2. **Never close the milestone on build success alone** — every v1 requirement must map to verifiable evidence or explicit pending status.
3. **Never include secrets or live credentials in `docs/release-runbook.md` or field-trial reports.**
